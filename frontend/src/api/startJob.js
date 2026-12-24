import { useApp } from '../store/useAppStore'
import { api, API_URL, JobSocket } from './client'
import { beginJob, delay } from './jobSession'

const STAGE_ORDER = ['ingest', 'depth', 'calibrate', 'mesh']

export async function startJob({ fileInfo, previewUrl, isSample = false }) {
  const signal = beginJob()
  const store = useApp.getState()
  const { resetJob, setScreen } = store
  resetJob()
  setScreen('progress')

  const { setJobMeta } = useApp.getState()
  try {
    if (!isSample) await refreshEngine(signal)
    if (signal.aborted) return
    if (isSample || !useApp.getState().backendUp) {
      const { runDemoPipeline } = await import('./demoEngine')
      signal.throwIfAborted()
      const dsm = await runDemoPipeline({
        file: isSample ? null : store.upload.blob,
        previewUrl,
        hasCRS: !!fileInfo?.hasCRS,
        signal,
      })
      if (!signal.aborted) finish(dsm)
      return
    }
    // Forensic fix: truthiness dropped valid 0 values (equator lon 0,
    // sea-level elev 0). Mirror the Uploader's explicit validity instead.
    const gcpOk = (g) => {
      const lat = parseFloat(g?.lat)
      const lon = parseFloat(g?.lon)
      const elev = parseFloat(g?.elev)
      return Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(elev) &&
        Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    }
    const gcps = store.gcps.filter(gcpOk).map((g) => ({ lat: +g.lat, lon: +g.lon, elev: +g.elev }))
    const res = await api.uploadImage(store.upload.blob, gcps, signal)
    if (signal.aborted) return
    setJobMeta({ id: res.job_id, demo: false, fileToken: res.file_token || null, startedAt: performance.now() })
    useApp.getState().setStage('ingest', 'active', 'uploaded')
    watchJob(res.job_id, signal)
  } catch (err) {
    if (!signal.aborted) setJobMeta({ error: 'Processing failed — ' + err.message })
  }
}

async function refreshEngine(signal) {
  const info = await api.engineInfo(signal)
  if (!signal.aborted) useApp.setState({ backendUp: info.up, backendEngine: info.up ? info : null })
}

export async function startMapJob({ aoi, provider = "auto", itemId = null, maxCloud = null, quality = "medium" }) {
  const signal = beginJob()
  const { resetJob, setJobMeta, setMapJob } = useApp.getState()
  resetJob()
  await refreshEngine(signal)
  if (signal.aborted) return { ok: false }
  if (!useApp.getState().backendUp) {
    const error = 'Backend unavailable — map reconstruction needs the processing service.'
    useApp.getState().setJobMeta({ error })
    return { ok: false, error }
  }
  try {
    const res = await api.createMapJob({ aoi, provider, itemId, maxCloud, quality }, signal)
    if (signal.aborted) return { ok: false }
    setJobMeta({ id: res.job_id, demo: false, fileToken: null, startedAt: performance.now() })
    setMapJob({ jobId: res.job_id, aoi, status: res.reused ? 'complete' : 'running', reused: !!res.reused })
    useApp.getState().setStage('ingest', 'active', res.reused ? 'opening existing reconstruction' : 'finding imagery')
    watchJob(res.job_id, signal)
    return { ok: true, jobId: res.job_id }
  } catch (err) {
    if (signal.aborted) return { ok: false }
    const error = `Map reconstruction failed — ${err.message}`
    useApp.getState().setJobMeta({ error })
    return { ok: false, error }
  }
}

function watchJob(jobId, signal) {
  const { setStage } = useApp.getState()
  const socket = new JobSocket(jobId, {
    onEvent: (evt) => {
      if (STAGE_ORDER.includes(evt.stage)) {
        setStage(evt.stage, evt.status || 'active', evt.sub || '')
      }
      if (evt.type === 'job_complete') {
        socket.close()
        finishFromReal(jobId, signal)
      }
      if (evt.type === 'job_error') {
        socket.close()
        useApp.getState().setJobMeta({ error: evt.message })
      }
    },
    onDead: () => {
      socket.close()
      finishFromReal(jobId, signal)
    },
  })
  signal.addEventListener('abort', () => socket.close(), { once: true })
}

export async function retryJob(jobId) {
  const signal = beginJob()
  const { setStage, setJobMeta, setScreen } = useApp.getState()
  setJobMeta({ id: jobId, demo: false, error: null, startedAt: performance.now() })
  for (const st of STAGE_ORDER) setStage(st, 'queued', '')
  setScreen('progress')
  try {
    await api.retry(jobId, signal)
    if (!signal.aborted) watchJob(jobId, signal)
  } catch (err) {
    if (!signal.aborted) setJobMeta({ error: `Retry failed — ${err.message}` })
  }
}

async function finishFromReal(jobId, signal) {
  try {
    const status = await pollJob(jobId, signal)
    const meta = status.result || {}
    const fileToken = meta.file_token || useApp.getState().job.fileToken || null
    const withToken = (path) =>
      !path ? path : `${API_URL}${path}${fileToken ? `?token=${encodeURIComponent(fileToken)}` : ''}`
    const heights = await api.getGrid(jobId, 'dsm', fileToken, signal)
    const width = meta.width || 256
    const height = meta.height || 256
    if (heights.length !== width * height) throw new Error('Incomplete elevation grid')
    // Older jobs use the same grid for analysis and visualization.
    let terrainHeights = heights
    try {
      const terrain = await api.getGrid(jobId, 'terrain', fileToken, signal)
      if (terrain.length === heights.length) terrainHeights = terrain
    } catch {
      signal.throwIfAborted()
    }
    if (signal.aborted) return
    finish({
      id: jobId,
      heights,
      terrainHeights,
      width,
      height,
      textureSrc: withToken(meta.texture_url),
      normalSrc: withToken(meta.normal_url) || null,
      landscape: meta.landscape || 'mixed',
      crs: meta.crs || null,
      stats: meta.stats || {},
      model: meta.model || null,
      metadata: meta.metadata || null,
      reconstruction: meta.reconstruction || null,
      buildings: meta.buildings || [],
      environment: meta.environment || {},
      segmentation: meta.segmentation || meta.reconstruction?.segmentation || null,
      source: meta.source || null,
      georeference: meta.georeference || null,
      pixelSizeM: meta.metadata?.pixel_size_m || null,
      fileToken,
    })
  } catch (e) {
    if (signal.aborted) return
    useApp.getState().setJobMeta({ error: `Result retrieval failed — ${e.message}` })
  }
}

async function pollJob(jobId, signal, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const s = await api.getJob(jobId, signal)
      if (s.status === 'complete') return s
      if (s.status === 'error') throw new Error(s.message || 'backend error')
      await delay(1000, signal)
    } catch (err) {
      if (signal.aborted) throw err
      const msg = String(err?.message || '')
      if (msg.includes('404') || msg.includes('unknown job') || msg.includes('Processing session expired')) {
        const expired = 'Processing session expired. Please start a new reconstruction.'
        useApp.getState().setJobMeta({ error: expired })
        useApp.getState().setScreen('upload')
        throw new Error(expired)
      }
      throw err
    }
  }
  throw new Error('timed out waiting for result')
}

function finish(dsm) {
  const { setDsm, setScreen, setJobMeta } = useApp.getState()
  setJobMeta({ endedAt: performance.now() })
  const { mapJob, setMapJob } = useApp.getState()
  if (mapJob) setMapJob({ ...mapJob, status: 'complete' })
  setDsm(dsm)
  setScreen('viewer')
}
