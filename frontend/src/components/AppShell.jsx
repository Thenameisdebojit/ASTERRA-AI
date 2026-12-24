import { useRef } from 'react'
import { BookOpen, X, Sun, Moon, Terminal } from 'lucide-react'
import { useApp } from '../store/useAppStore'
import MissionBar from './MissionBar'
import mark from '../assets/mark.svg'

const BRAND_LETTERS = ['A', 'S', 'T', 'E', 'R', 'R', 'A']

export default function AppShell({ children }) {
  const screen = useApp(s => s.screen)
  const setScreen = useApp(s => s.setScreen)
  const backend = useApp(s => s.backendUp)
  const engine = useApp(s => s.backendEngine)
  const light = useApp(s => s.theme === 'light')
  const guide = useRef(null)
  const mission = !['hero', 'workflow'].includes(screen)
  const go = target => {
    useApp.getState().setAssistantOpen(false)
    setScreen(target)
  }
  const themeLabel = light ? 'Switch to dark theme' : 'Switch to light theme'
  const openGuide = () => {
    document.documentElement.classList.add('modal-open')
    guide.current?.showModal()
  }
  const closeGuide = () => {
    guide.current?.close()
    document.documentElement.classList.remove('modal-open')
  }
  return (
    <div className={mission ? 'asterra-shell mission' : 'asterra-shell'}>
      <header className="asterra-topbar">
        <button className="brand" onClick={() => go('hero')} aria-label="ASTERRA home">
          <span className="brand-emblem" aria-hidden="true">
            <img src={mark} alt="" />
          </span>
          <span className="brand-word" aria-label="ASTERRA">
            {BRAND_LETTERS.map((ch, idx) => (
              <span
                key={idx}
                className="brand-char"
                style={{ '--char-i': idx }}
                aria-hidden="true"
              >
                {ch}
              </span>
            ))}
          </span>
          <i className="brand-pulse" aria-hidden="true" />
        </button>
        <nav aria-label="Main navigation">
          <button aria-current={screen === 'hero' ? 'page' : undefined} onClick={() => go('hero')}>Overview</button>
          <button aria-current={screen !== 'hero' ? 'page' : undefined} onClick={() => go('workflow')}>Workflows</button>
          <button onClick={openGuide}>Field guide</button>
        </nav>
        <div className="utilities">
          <span
            className="connection"
            title={
              backend === null
                ? 'Checking the processing service'
                : backend
                  ? engine?.device === 'fallback'
                    ? 'Pseudo-depth fallback'
                    : engine?.device || 'Backend connected'
                  : 'Processing service unavailable. Local demos are available.'
            }
          >
            <i className={backend ? 'online' : ''} />
            {backend === null ? 'Syncing' : backend ? 'Engine online' : 'Local mode'}
          </span>
          <button className="theme" title={themeLabel} aria-label={themeLabel} onClick={() => useApp.getState().setTheme(light ? 'dark' : 'light')}>
            {light ? <Moon size={17} strokeWidth={1.7} /> : <Sun size={17} strokeWidth={1.7} />}
          </button>
          <button className="ask" onClick={() => useApp.getState().setAssistantOpen(true)} aria-label="Open field assistant">
            <Terminal size={14} strokeWidth={1.8} /><span>Assistant</span>
          </button>
        </div>
      </header>
      {mission && <MissionBar />}
      <main className="app-content">{children}</main>
      <dialog
        ref={guide}
        className="field-guide"
        aria-labelledby="guide-title"
        onClose={() => document.documentElement.classList.remove('modal-open')}
      >
        <button aria-label="Close guide" onClick={closeGuide}><X size={18} /></button>
        <h2 id="guide-title"><BookOpen size={20} strokeWidth={1.6} /> Flight Manual</h2>
        <h3>01 // Source acquisition</h3>
        <p>Draw a bounding box on the orbital map and select a satellite scene, or ingest an overhead PNG, JPEG, or GeoTIFF. Map reconstruction requires the processing service.</p>
        <h3>02 // Vertical calibration</h3>
        <p>Georeferenced imagery is scale-anchored against reference DEM terrain (SRTM / AW3D30 / GLO-30) or at least three ground control points. Non-georeferenced inputs produce relative surfaces without metric scale. Local demos use client-derived heights.</p>
        <h3>03 // 3D telemetry &amp; flight</h3>
        <p>Drag to orbit and scroll to zoom. Engage Fly mode and click terrain to steer using WASD + Q/E altitude controls. Press Esc to release the pointer or ? to inspect keyboard commands.</p>
      </dialog>
    </div>
  )
}
