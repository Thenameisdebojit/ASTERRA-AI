import { create } from 'zustand'
import { cancelJob } from '../api/jobSession'

function releasePreview(upload) {
  if (upload.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(upload.previewUrl)
}

export const useApp = create((set, get) => ({
  theme:
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  setTheme: (t) => {
    const theme = t === 'light' ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('dw-theme', theme)
    } catch {
      /* storage unavailable */
    }
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', theme === 'light' ? '#f2f7fb' : '#050d19')
    set({ theme })
  },

  tier: { auto: 'high', override: null, resolved: 'high', reason: '' },
  setTier: (tier) => {
    try {
      if (tier.override) localStorage.setItem('dw-tier-override', tier.override)
      else localStorage.removeItem('dw-tier-override')
    } catch { /* private session */ }
    set({ tier })
  },
  reducedMotion: false,
  setReducedMotion: (v) => set({ reducedMotion: v }),

  screen: 'hero',
  setScreen: (screen) => {
    if (screen !== 'progress') cancelJob()
    if (screen === 'hero' || screen === 'workflow') {
      get().setUploaderFile(null, null)
    }
    set({ screen, presentation: false })
  },

  banner: null,
  setBanner: (b) => set({ banner: b }),

  backendUp: null,
  backendEngine: null,
  setBackendEngine: (e) => set({ backendEngine: e }),

  upload: { fileInfo: null, previewUrl: null, blob: null },
  setUploaderFile: (fileInfo, previewUrl, blob = null) => {
    const state = get()
    if (state.upload.previewUrl !== previewUrl) releasePreview(state.upload)
    state.resetHazard()
    state.setHazard({ panelOpen: false })
    set({ upload: { fileInfo, previewUrl, blob }, job: freshJob(), gcps: [], validation: null, dsm: null, mapJob: null })
  },

  gcps: [],
  addGcp: () => set((s) => ({ gcps: [...s.gcps, { id: s.gcps.length + 1, lat: '', lon: '', elev: '' }] })),
  updateGcp: (id, key, val) =>
    set((s) => ({ gcps: s.gcps.map((g) => (g.id === id ? { ...g, [key]: val } : g)) })),
  removeGcp: (id) => set((s) => ({ gcps: s.gcps.filter((g) => g.id !== id).map((g, i) => ({ ...g, id: i + 1 })) })),

  job: freshJob(),
  setStage: (stage, state, sub) =>
    set((s) => ({ job: { ...s.job, stages: { ...s.job.stages, [stage]: { state, sub } } } })),
  setJobMeta: (meta) => set((s) => ({ job: { ...s.job, ...meta } })),
  resetJob: () => {
    get().resetHazard()
    get().setHazard({ panelOpen: false })
    set(s => ({
      job: freshJob(), validation: null, dsm: null, mapJob: null,
      viewer: { ...s.viewer, mode: 'orbit', panelOpen: null, zScale: 1.75 }
    }))
  },

  dsm: null,
  setDsm: (dsm) => set({ dsm }),

  viewer: {
    mode: 'orbit',
    zScale: 1.0,
    hillshade: true,
    slopeView: false,
    colorMode: 'rgb',
    isolines: false,
    revealedFor: null,
    panelOpen: null,
  },
  setViewer: (patch) => set((s) => ({ viewer: { ...s.viewer, ...patch } })),

  viewerApi: null,
  setViewerApi: (api) => set({ viewerApi: api }),

  presentation: false,
  setPresentation: (v) => set({ presentation: !!v }),

  assistantOpen: false,
  setAssistantOpen: (v) =>
    set((s) => ({ assistantOpen: v, ...(v && s.viewer.panelOpen ? { viewer: { ...s.viewer, panelOpen: null } } : {}) })),

  transcript: [],
  pushMessage: (msg) => set((s) => ({ transcript: [...s.transcript.slice(-99), msg] })),
  clearTranscript: () => set({ transcript: [] }),

  validation: null,
  setValidation: (v) => set({ validation: v }),

  map: {
    center: [85.8245, 20.2961],
    zoom: 12,
    basemap: 'satellite',
    aoi: null,
    imagery: null,
  },
  setMap: (patch) => set((s) => ({ map: { ...s.map, ...patch } })),
  setMapAoi: (aoi) => set((s) => ({ map: { ...s.map, aoi } })),
  clearMapAoi: () => set((s) => ({ map: { ...s.map, aoi: null, imagery: null } })),

  mapJob: null,
  setMapJob: (mj) => set({ mapJob: mj }),

  // Map → Pipeline departure cinematic (AOI lock, highlight, dive, handoff).
  mapLeaving: false,
  setMapLeaving: (v) => set({ mapLeaving: !!v }),

  hazard: {
    panelOpen: false,
    type: 'coastal_inundation',
    status: 'idle',
    error: null,
    result: null,
    layers: { water: true, shoreline: true, scar: true, debris: true, deposition: true, particles: true },
    animT: 0,
    showSimulated: true,
    storm: false,
    quake: null,
    evac: null,
    evacRequest: 0,
    mission: { playing: false, t: 0, speed: 1 },
  },
  setHazard: (patch) => set((s) => ({ hazard: { ...s.hazard, ...patch } })),
  setHazardLayers: (patch) => set((s) => ({ hazard: { ...s.hazard, layers: { ...s.hazard.layers, ...patch } } })),
  resetHazard: () => set((s) => ({ hazard: { ...s.hazard, generation: (s.hazard.generation || 0) + 1, status: 'idle', error: null, result: null, animT: 0, showSimulated: true, storm: false, quake: null, evac: null, mission: { playing: false, t: 0, speed: 1 } } })),
}))

function freshJob() {
  return {
    id: null,
    demo: false,
    startedAt: null,
    stages: {
      ingest: { state: 'queued', sub: '' },
      depth: { state: 'queued', sub: '' },
      calibrate: { state: 'queued', sub: '' },
      mesh: { state: 'queued', sub: '' },
    },
    error: null,
  }
}
