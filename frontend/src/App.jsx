import { lazy, Suspense, useEffect } from 'react'
import { useApp } from './store/useAppStore'
import { detectQualityTier, resolveTier } from './quality/detectTier'
import { api } from './api/client'
import ErrorBoundary from './components/ErrorBoundary'
import AppShell from './components/AppShell'
import Hero from './components/Hero'
import WorkflowSelect from './components/WorkflowSelect'
import Uploader from './components/Uploader'
import JobProgress from './components/JobProgress'
import AssistantDock from './components/AssistantDock'
import SciFiCursor from './components/SciFiCursor'

const MapScreen = lazy(() => import('./components/map/MapScreen'))
const ViewerScreen = lazy(() => import('./components/ViewerScreen'))

export default function App() {
  const screen = useApp(s => s.screen)
  const banner = useApp(s => s.banner)

  useEffect(() => {
    const { setTier, setReducedMotion } = useApp.getState()
    const { level, reason } = detectQualityTier()
    let override = null
    try { override = localStorage.getItem('dw-tier-override') } catch { /* private session */ }
    setTier({ auto: level, override, resolved: resolveTier(level, override), reason })
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReducedMotion(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    const ctrl = new AbortController()
    api.engineInfo(ctrl.signal).then(info => {
      if (!ctrl.signal.aborted) useApp.setState({ backendUp: info.up, backendEngine: info.up ? info : null })
    })
    return () => {
      ctrl.abort()
      mq.removeEventListener('change', sync)
    }
  }, [])

  useEffect(() => {
    if (!banner) return
    const id = setTimeout(() => useApp.getState().setBanner(null), 6000)
    return () => clearTimeout(id)
  }, [banner])

  // SPA navigation: each screen starts at the top instead of inheriting the
  // previous screen's scroll position.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [screen])

  return (
    <>
      <div className="boot-scanbar" aria-hidden="true" />
      {banner && <div className="banner" role="alert">{banner}</div>}
      <ErrorBoundary key={screen}>
        <AppShell>
          <Suspense fallback={<div className="route-loading" role="status">{screen === 'map' ? 'Opening map…' : 'Preparing 3D viewer…'}</div>}>
            {screen === 'hero' && <Hero />}
            {screen === 'workflow' && <WorkflowSelect />}
            {screen === 'upload' && <Uploader />}
            {screen === 'map' && <MapScreen />}
            {screen === 'progress' && <JobProgress />}
            {screen === 'viewer' && <ViewerScreen />}
          </Suspense>
        </AppShell>
      </ErrorBoundary>
      <AssistantDock />
      <SciFiCursor />
    </>
  )
}
