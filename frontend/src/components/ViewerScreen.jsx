import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import { useApp } from '../store/useAppStore'
import { dsmModeInfo } from '../utils/dsmMode'
import { API_URL } from '../api/client'
import { TerrainViewer } from '../three/TerrainViewer'
import { StructureViewer } from '../three/StructureViewer'
import { TIER_CAPS } from '../quality/detectTier'
import LeftRail from './LeftRail'
import CameraDock from './CameraDock'
import MetaHud from './MetaHud'
import PresentationMode from './PresentationMode'
import HudOverlays from './HudOverlays'
import AnalysisPanel from '../panels/AnalysisPanel'
import ValidationPanel from '../panels/ValidationPanel'
import SettingsPanel from '../panels/SettingsPanel'
import HazardPanel from './hazards/HazardPanel'
import { useHazardScene } from './hazards/useHazardScene'

function HazardSceneBridge() {
  useHazardScene()
  return null
}

const SHORTCUTS = {
  'KeyO': () => ({ mode: 'orbit' }),
  'KeyF': () => ({ mode: 'fly' }),
  'KeyH': state => ({ hillshade: !state.hillshade }),
  'KeyS': state => ({ slopeView: !state.slopeView }),
  'KeyC': 'colorMode',
  'KeyI': state => ({ isolines: !state.isolines }),
  'KeyR': 'reset',
  'KeyE': 'export',
  'KeyA': 'assistant',
  'Escape': 'clearMeasure',
  'Slash': 'shortcuts', // ? key
}

const SHORTCUT_LABELS = {
  'KeyO': 'O - Orbit mode',
  'KeyF': 'F - Fly mode',
  'KeyH': 'H - Hillshade',
  'KeyS': 'S - Slope view',
  'KeyI': 'I - Isolines',
  'KeyR': 'R - Reset view',
  'KeyC': 'C - Cycle visualization',
  'KeyE': 'E - Export panel',
  'KeyA': 'A - Assistant',
  'Escape': 'Esc - Clear measurement',
  'Slash': '? - Show shortcuts',
}

export default function ViewerScreen() {
  const containerRef = useRef(null)
  const [api, setApi] = useState(null)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const tier = useApp((s) => s.tier)
  const reduced = useApp((s) => s.reducedMotion)
  const themeArg = useApp((s) => s.theme)
  const dsm = useApp((s) => s.dsm)
  const dsmLoadKey = dsm ? `${dsm.id ?? 'offline'}:${dsm.width ?? 0}x${dsm.height ?? 0}:${dsm.heights?.length ?? 0}` : null
  const viewer = useApp((s) => s.viewer)
  const hazardOpen = useApp((s) => s.hazard.panelOpen)
  const presentation = useApp((s) => s.presentation)
  const setPresentation = useApp((s) => s.setPresentation)
  const setViewer = useApp((s) => s.setViewer)
  const zVal = viewer.zScale
  // A completed GLB is the canonical structure-aware scene. Older jobs used
  // the dsm-terrain mode label even though their GLB was already valid, so
  // availability is based on the artifact contract instead of that label.
  const structAvail = !!(dsm && !dsm.offline && dsm.reconstruction?.has_glb && (dsm.reconstruction?.glb_url || dsm.glb_url))
  const [structMode, setStructMode] = useState(structAvail)
  const [structLayers, setStructLayers] = useState([])
  const [layersOpen, setLayersOpen] = useState(true)
  const [structError, setStructError] = useState(null)
  const [pickedId, setPickedId] = useState(null)
  const structContainerRef = useRef(null)
  const structApiRef = useRef(null)
  const [structApi, setStructApi] = useState(null)
  const activeApi = structMode ? structApi : api

  useEffect(() => {
    setStructMode(!!structAvail)
    setPickedId(null)
    setStructError(null)
  }, [dsmLoadKey, structAvail])

  // Dispose OrbitControls before React detaches its canvas. The controls
  // look up their document with getRootNode() when removing key listeners.
  useLayoutEffect(() => {
    if (!structMode || !structAvail || !structContainerRef.current || !dsm) return
    setStructError(null)
    const v = new StructureViewer(structContainerRef.current, {
      tier: tier.resolved,
      caps: TIER_CAPS[tier.resolved],
      adaptive: !tier.override,
      legacyZUp: dsm.reconstruction?.coordinate_system !== 'Local Y-up mesh coordinates',
      gridW: dsm.width,
      gridH: dsm.height,
      pixelSizeM: dsm.pixelSizeM,
      sceneAlignment: dsm.reconstruction?.scene_alignment,
      verticalOrigin: dsm.reconstruction?.vertical_origin_m ?? dsm.metadata?.vertical_origin_m ?? dsm.stats?.min ?? 0,
      maxH: dsm.stats?.max ?? dsm.reconstruction?.vertical_origin_m ?? 1,
      onPick: (id) => setPickedId(id),
      onLoad: (info) => {
        if (info.ok) setStructLayers(info.groups)
        else {
          setStructError(info.error || '3D scene failed to load')
          setStructMode(false)
        }
      },
    })
    structApiRef.current = v
    setStructApi(v)
    const glbPath = dsm.reconstruction?.glb_url || dsm.glb_url || `/api/jobs/${dsm.id}/export/model.glb`
    const token = dsm.fileToken ? `?token=${encodeURIComponent(dsm.fileToken)}` : ''
    v.load(`${API_URL}${glbPath}${glbPath.includes('?') ? '&' : token ? '?' : ''}${token ? `token=${encodeURIComponent(dsm.fileToken)}` : ''}`)
    v.setDisplayScale?.(zVal)
    return () => {
      v.dispose()
      structApiRef.current = null
      setStructApi(null)
    }
  }, [structMode, structAvail, dsmLoadKey, tier.resolved, tier.override])

  useEffect(() => {
    useApp.getState().setViewerApi(activeApi)
    return () => {
      if (useApp.getState().viewerApi === activeApi) useApp.getState().setViewerApi(null)
    }
  }, [activeApi])

  useLayoutEffect(() => {
    if (structMode || !containerRef.current) return
    const v = new TerrainViewer(containerRef.current, {
      tier: tier.resolved,
      caps: TIER_CAPS[tier.resolved],
      adaptive: !tier.override,
      reducedMotion: reduced,
      revealedForJobId: dsm?.id,
      zScale: zVal,
    })
    setApi(v)
    return () => {
      v.dispose()
      setApi(null)
    }
  }, [structMode, tier.resolved, tier.override, reduced])

  useEffect(() => {
    if (!api || !dsmLoadKey) return
    api.load(dsm)
    api.setMode(useApp.getState().viewer.mode)
  }, [api, dsmLoadKey, dsm])

  useEffect(() => {
    if (!activeApi) return
    const id = requestAnimationFrame(() => {
      activeApi.setZScale?.(zVal, false)
      activeApi.setDisplayScale?.(zVal)
    })
    return () => cancelAnimationFrame(id)
  }, [activeApi, zVal])

  useEffect(() => {
    if (!activeApi || !dsm) return
    activeApi.setIsolines?.(viewer.isolines)
    activeApi.setSlopeView(viewer.slopeView)
    activeApi.setHillshade(viewer.hillshade)
    activeApi.setColorMode?.(viewer.colorMode || 'rgb')
  }, [activeApi, viewer.isolines, viewer.slopeView, viewer.hillshade, viewer.colorMode, dsm])

  useEffect(() => {
    api?.setTheme(themeArg)
    structApi?.setTheme?.(themeArg)
  }, [api, structApi, themeArg])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (document.querySelector('dialog[open]') || useApp.getState().assistantOpen) return
      if (viewer.mode === 'fly' && ['KeyA', 'KeyS', 'KeyE'].includes(e.code)) return
      const activeElement = document.activeElement
      if (activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA')) return

      const action = SHORTCUTS[e.code]
      if (!action) return

      if (action === 'shortcuts') {
        setShowShortcuts(!showShortcuts)
        return
      }

      if (action === 'reset') {
        activeApi?.resetView()
      } else if (action === 'export') {
        setViewer({ panelOpen: viewer.panelOpen === 'settings' ? null : 'settings' })
      } else if (action === 'assistant') {
        useApp.getState().setAssistantOpen(!useApp.getState().assistantOpen)
      } else if (action === 'clearMeasure') {
        activeApi?.clearMeasure()
      } else if (action === 'colorMode') {
        const order = ['rgb', 'elevation', 'hybrid', 'wire']
        const next = order[(order.indexOf(viewer.colorMode) + 1) % order.length]
        setViewer({ colorMode: next })
        activeApi?.setColorMode(next)
      } else if (typeof action === 'function') {
        const patch = action(viewer)
        setViewer(patch)
        if (patch.mode) activeApi?.setMode(patch.mode)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeApi, viewer, showShortcuts])

  const openPanel = (name) => {
    if (hazardOpen) useApp.getState().setHazard({ panelOpen: false })
    if (name && useApp.getState().assistantOpen) useApp.getState().setAssistantOpen(false)
    setViewer({ panelOpen: viewer.panelOpen === name ? null : name })
  }

  // Decide which semantic mode the current DSM is in, via the shared helper
  // (utils/dsmMode.js) so all panels agree on REAL vs DEMO labeling.
  const mode = dsmModeInfo(dsm)
  const isMetric = mode.isMetric
  const dsmModeLabel = mode.modeLabel
  const backendEngine = useApp((s) => s.backendEngine)
  // Basename on both POSIX and Windows separators: a Windows absolute path
  // (C:\...\dav2-large-hf) has no '/', so split('/') alone leaks the full
  // path into the chip and pushes Validation/Export off the topbar.
  const engineModelShort = backendEngine?.model
    ? String(backendEngine.model).split(/[/\\]/).pop()
    : null

  return (
    <div className={`viewer-root${presentation ? ' presenting' : ''}`}>
      <div
        ref={containerRef}
        style={{ position: 'absolute', inset: 0, display: structMode ? 'none' : 'block' }}
      />
      <div
        ref={structContainerRef}
        style={{ position: 'absolute', inset: 0, display: structMode ? 'block' : 'none' }}
      />
      <div className="topbar">
        {dsm && (
          <>
            <span className="job-chip mono" title="Project job and surface mode">
              JOB {dsm.id} · {mode.offline ? 'DEMO · NOT METRIC' : isMetric ? 'ABS' : 'REL (rDSM)'}
            </span>
            <span className="hud-chip mono" title="Coordinate reference system">
              {mode.crs || 'LOCAL GRID'}
            </span>
          </>
        )}
        <span className="hud-chip mono view-chip" title="Current camera and scene view">
          {(viewer.mode || 'orbit').toUpperCase()} · {structMode ? 'STRUCTURES' : 'TERRAIN'}
        </span>
        <button className="back-link" onClick={() => useApp.getState().setScreen('progress')}>
          ← back
        </button>
        {dsm?.source?.type === 'map' && (
          <button
            className="back-link"
            title="Center the 2D map on this reconstruction's AOI"
            onClick={() => {
              const st = useApp.getState()
              const a = dsm.source.aoi
              if (a) st.setMapAoi({ north: a.north, south: a.south, east: a.east, west: a.west })
              st.setScreen('map')
            }}
          >
            Show on map
          </button>
        )}
        <div className="topbar-spacer" />
        {backendEngine?.up !== false && engineModelShort && (
          <span
            className="model-chip mono"
            title={backendEngine.device === 'fallback' ? 'Backend in pseudo-depth fallback — not neural inference' : `Depth backbone ready on ${backendEngine.device || 'unknown device'}`}
          >
            <span className={`model-dot${backendEngine.device === 'fallback' ? ' warn' : ''}`} aria-hidden="true" />
            {engineModelShort} · {backendEngine.device === 'fallback' ? 'fallback' : backendEngine.device || '?'}
          </span>
        )}

        <button className={`btn ghost${viewer.panelOpen === 'analysis' ? ' active' : ''}`} onClick={() => openPanel('analysis')}>
          Analysis
        </button>
        <button
          className={`btn ghost${hazardOpen ? ' active' : ''}`}
          onClick={() => {
            setViewer({ panelOpen: null })
            useApp.getState().setHazard({ panelOpen: !hazardOpen })
          }}
        >
          Hazards
        </button>
        <button className={`btn ghost${viewer.panelOpen === 'validation' ? ' active' : ''}`} onClick={() => openPanel('validation')}>
          Validation
        </button>
        <button className={`btn${viewer.panelOpen === 'settings' ? ' active' : ''}`} onClick={() => openPanel('settings')}>
          Export · Settings
        </button>
        <button className="btn ghost" onClick={() => setPresentation(true)} title="Cinematic mission briefing">
          Present
        </button>
      </div>

      <LeftRail viewerApi={activeApi} />

      <CameraDock key={'camera-' + structMode + tier.resolved} viewerApi={activeApi} />

      <div className="display-stack" aria-label="Display controls">
        <div className="viewswitch" role="tablist" aria-label="Scene view">
          <button
            role="tab"
            aria-selected={!structMode}
            className={!structMode ? 'active' : ''}
            onClick={() => setStructMode(false)}
          >
            TERRAIN
          </button>
          <button
            role="tab"
            aria-selected={structMode}
            className={structMode ? 'active' : ''}
            disabled={!structAvail}
            title={
              structAvail
                ? 'Structure-aware 3D scene (metric geometry)'
                : 'Structures appear when the backend detects buildings in this job'
            }
            onClick={() => structAvail && setStructMode(true)}
          >
            STRUCTURES
          </button>
        </div>

        <div
          className="zslider"
          title="Visualization-only elevation exaggeration. Does not modify source DSM values."
        >
          <label htmlFor="zscale">Vertical exaggeration</label>
          <input
            id="zscale"
            type="range"
            min="0.2"
            max="10"
            step="0.05"
            value={zVal}
            onChange={(e) => setViewer({ zScale: parseFloat(e.target.value) })}
          />
          <span className="val">{zVal.toFixed(1)}×</span>
        </div>
      </div>

      {structMode && (
        <div className={`layerbox${layersOpen ? '' : ' collapsed'}`} aria-label="Scene layers">
          <button
            type="button"
            className="layer-toggle"
            aria-expanded={layersOpen}
            onClick={() => setLayersOpen((open) => !open)}
          >
            <span>Metric geometry</span>
            <span aria-hidden="true">{layersOpen ? '−' : '+'}</span>
          </button>
          {layersOpen && (
            <>
          {structLayers.filter((l) => l.id !== 'SEGMENTATION').map((l) => (
            <label key={l.id} className="layer-row">
              <input
                type="checkbox"
                defaultChecked
                onChange={(e) => structApiRef.current?.setLayerVisible(l.id, e.target.checked)}
              />
              {l.label} <span className="mono">×{l.count}</span>
            </label>
          ))}
          <span className="mono layer-note">metric geometry · click a building to inspect</span>
            </>
          )}
        </div>
      )}

      {structMode && pickedId != null && (
        <BuildingCard
          building={(dsm?.buildings || []).find((b) => b.id === pickedId)}
          onClose={() => setPickedId(null)}
        />
      )}
      {structError && (
        <div className="job-error struct-error" role="alert">
          3D scene unavailable — {structError}. Terrain view still works.
        </div>
      )}

      {dsm && (
        <MetaHud dsm={dsm} viewerApi={activeApi} />
      )}

      <HudOverlays key={'hud-' + structMode + tier.resolved} viewerApi={activeApi} />

      {showShortcuts && (
        <div className="shortcuts-panel" role="dialog" aria-label="Keyboard shortcuts">
          <div className="shortcuts-content">
            <div className="shortcuts-header">
              <h3>Keyboard Shortcuts</h3>
              <button className="shortcuts-close" onClick={() => setShowShortcuts(false)} aria-label="Close shortcuts">
                ✕
              </button>
            </div>
            <div className="shortcuts-list">
              {Object.entries(SHORTCUT_LABELS).map(([key, label]) => (
                <div key={key} className="shortcut-item">
                  <kbd className="shortcut-key">{label.split(' - ')[0]}</kbd>
                  <span className="shortcut-desc">{label.split(' - ')[1]}</span>
                </div>
              ))}
            </div>
            <p className="shortcuts-hint">Press <kbd>?</kbd> again to close</p>
          </div>
        </div>
      )}

      <div className={`panel-host${viewer.panelOpen ? ' open' : ''}`} aria-hidden={!viewer.panelOpen}>
        <div className="panel-inner">
          {viewer.panelOpen === 'analysis' && <AnalysisPanel />}
          {viewer.panelOpen === 'validation' && <ValidationPanel />}
          {viewer.panelOpen === 'settings' && <SettingsPanel />}
        </div>
      </div>
      <HazardPanel />
      <HazardSceneBridge />
      {presentation && <PresentationMode />}
    </div>
  )
}

function BuildingCard({ building, onClose }) {
  if (!building) return null
  const row = (k, v) => (
    <div className="bld-row" key={k}>
      <span className="mono">{k}</span>
      <b>{v}</b>
    </div>
  )
  return (
    <div className="building-card" role="dialog" aria-label={`Building ${building.id}`}>
      <div className="bld-head">
        <h3>Building {building.id}</h3>
        <button className="panel-close" onClick={onClose} aria-label="Close building card">
          ✕
        </button>
      </div>
      {row('Height', building.height != null ? `${building.height.toFixed(1)} m` : 'withheld — unstable estimate')}
      {row('Roof', building.roof_elevation != null ? `${building.roof_elevation.toFixed(1)} m (${building.roof_type})` : 'unknown')}
      {row('Ground', building.ground_elevation != null ? `${building.ground_elevation.toFixed(1)} m` : 'unknown')}
      {row('Area', building.area_m2 != null ? `${Math.round(building.area_m2)} m²` : `${building.area_px} px`)}
      {row('Confidence', `${Math.round((building.confidence || 0) * 100)}%`)}
    </div>
  )
}
