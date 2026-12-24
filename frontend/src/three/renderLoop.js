// OrbitControls emits "change" during damping. Redraw only while something
// changes. A single pending frame coalesces input, overlays and texture loads.
export function attachRenderLoop(view, adaptive) {
  let frame = null
  let last = 0
  let slow = 0
  const render = now => {
    frame = null
    if (view.disposed || view.contextLost || document.hidden) return
    const elapsed = now - last
    last = now
    // Ignore gaps between interactions and isolated shader compilation stalls.
    if (adaptive && elapsed > 0 && elapsed < 180) {
      slow = elapsed > 38 ? slow + 1 : Math.max(0, slow - 2)
      if (slow >= 24) {
        const ratio = view.renderer.getPixelRatio()
        if (ratio > 0.75) view.renderer.setPixelRatio(Math.max(0.75, ratio * 0.8))
        slow = 0
      }
    } else slow = 0
    view.draw(Math.min(elapsed / 1000, 0.08))
    view.onFrame?.(now)
    if ((view.tour && !view.tour.paused) || view.fly?.moving) invalidate()
  }
  function invalidate() {
    if (!view.disposed && frame === null) frame = requestAnimationFrame(render)
  }
  view.invalidate = invalidate
  if (view.fly) view.fly.invalidate = invalidate
  view.orbit.addEventListener('change', invalidate)
  document.addEventListener('visibilitychange', invalidate)
  view.stopRendering = () => {
    cancelAnimationFrame(frame)
    view.orbit.removeEventListener('change', invalidate)
    // Three r169 leaves a temporary keyup hook if Ctrl is held at teardown.
    if (view.orbit._interceptControlUp) {
      document.removeEventListener('keyup', view.orbit._interceptControlUp, true)
    }
    document.removeEventListener('visibilitychange', invalidate)
  }
  invalidate()
}
