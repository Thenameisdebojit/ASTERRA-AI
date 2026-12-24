import { useApp } from '../store/useAppStore'
import { makeSyntheticCity, computeStats, fromImageBitmap } from '../utils/sampleScene'
import { fmtInt } from '../utils/inspect'
import { ClientImageAnalyzer } from '../utils/clientImageAnalysis'

import { delay } from './jobSession'

const analyzer = new ClientImageAnalyzer({
  downscale: 256,
  buildingBoost: 1.8,
  edgeThreshold: 25,
  roadSuppression: 0.2,
  vegetationFactor: 0.8
})

export async function runDemoPipeline({ file, previewUrl, signal }) {
  const { setStage, setJobMeta } = useApp.getState()
  setJobMeta({ startedAt: performance.now(), demo: true, sample: !file })
  setStage('ingest', 'active', file ? 'reading image' : 'loading sample')
  await delay(40, signal)
  setStage('ingest', 'done', file ? 'local image' : 'sample city')
  setStage('depth', 'active', 'building relative surface')

  let scene
  if (file) {
    let bitmap
    try {
      const { width, height } = useApp.getState().upload.fileInfo || {}
      const limit = { low: 1024, medium: 2048, high: 4096 }[useApp.getState().tier.resolved]
      const ratio = Math.min(1, limit / Math.max(width || 1, height || 1))
      bitmap = await createImageBitmap(file, ratio < 1 ? {
        resizeWidth: Math.max(1, Math.round(width * ratio)),
        resizeHeight: Math.max(1, Math.round(height * ratio)),
      } : {})
      signal.throwIfAborted()
      try {
        const result = await analyzer.analyze(bitmap)
        scene = {
          heights: result.heightMap, width: result.width, height: result.height,
          textureSrc: ratio < 1 ? null : previewUrl,
          textureCanvas: previewUrl ? null : result.textureCanvas,
          landscape: 'auto-detected', masks: result.masks,
        }
      } catch {
        scene = fromImageBitmap(bitmap)
      }
      if (ratio < 1) {
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        canvas.getContext('2d').drawImage(bitmap, 0, 0)
        scene.textureCanvas = canvas
        scene.textureSrc = null
      }
    } catch (error) {
      if (signal.aborted) throw error
      throw new Error('Cannot read this image locally. Use a PNG or JPEG, or connect the engine for TIFF processing.')
    } finally {
      bitmap?.close()
    }
  } else scene = makeSyntheticCity()

  signal.throwIfAborted()
  setStage('depth', 'done', fmtInt(scene.heights.length) + ' samples')
  setStage('calibrate', 'done', 'relative scale only')
  setStage('mesh', 'done', 'ready for 3D')
  const stats = computeStats(scene.heights)
  return {
    id: `OFFLINE-${Math.floor(Math.random() * 90000 + 10000)}`,
    heights: scene.heights,
    width: scene.width,
    height: scene.height,
    textureSrc: scene.textureSrc,
    sample: !file,
    landscape: scene.landscape,
    masks: scene.masks,
    // No CRS is ever claimed for demo output: heuristic heights have no
    // georeferencing, so crs stays null and metadata forces non-metric.
    crs: null,
    stats,
    offline: true,
    model: 'client heuristic (no depth model)',
    metadata: {
      mode: 'demo',
      is_metric: false,
      metric_valid: false,
      unit: 'relative',
      crs: null,
      vertical_reference: null,
      calibration: { available: false, method: 'demo' },
    },
    textureCanvas: scene.textureCanvas
  }
}