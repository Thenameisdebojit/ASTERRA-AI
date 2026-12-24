import { useEffect, useRef } from 'react'
import { useApp } from '../store/useAppStore'

const INTERACTIVE_SELECTOR =
  'button, a, [role="button"], .pipeline li'
const SUPPRESS_SELECTOR = 'dialog, input, textarea, select, canvas'

/**
 * Precision aerospace targeting cursor — scoped strictly to the Hero landing page.
 * - Pure DOM/SVG (zero <canvas>, zero React re-renders on pointermove).
 * - Idle-stopping rAF loop: stops ticking as soon as damped ring settles.
 * - Mounted once at app root with full cleanup; automatically yields on non-hero screens,
 *   open modals (<dialog open>), Assistant dock, touch devices, and reduced-motion.
 */
export default function SciFiCursor() {
  const onLanding = useApp(s => s.screen === 'hero' && !s.assistantOpen)
  const activeRef = useRef(onLanding)
  activeRef.current = onLanding

  const rootRef = useRef(null)
  const dotRef = useRef(null)
  const ringRef = useRef(null)
  const coordRef = useRef(null)

  // Toggle document cursor class cleanly whenever screen/assistant changes.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const fine = window.matchMedia('(pointer: fine)').matches
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const enable = onLanding && fine && !reduced
    document.documentElement.classList.toggle('scifi-cursor-on', enable)
    if (!enable && rootRef.current) {
      rootRef.current.classList.remove('is-visible', 'is-hover', 'is-press')
      document.documentElement.classList.remove('scifi-cursor-yield')
    }
  }, [onLanding])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const finePointer = window.matchMedia('(pointer: fine)')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!finePointer.matches || reducedMotion.matches) return

    const root = rootRef.current
    const dot = dotRef.current
    const ring = ringRef.current
    const coord = coordRef.current
    if (!root || !dot || !ring) return

    let tx = -200
    let ty = -200
    let rx = -200
    let ry = -200
    let visible = false
    let hovered = false
    let pressed = false
    let suppressed = false
    let rafId = 0

    const syncClasses = () => {
      const show = activeRef.current && visible && !suppressed
      root.classList.toggle('is-visible', show)
      root.classList.toggle('is-hover', show && hovered)
      root.classList.toggle('is-press', show && pressed)
      document.documentElement.classList.toggle('scifi-cursor-yield', !activeRef.current || suppressed)
    }

    const tick = () => {
      rafId = 0
      if (!activeRef.current) return
      const dx = tx - rx
      const dy = ty - ry
      rx += dx * 0.2
      ry += dy * 0.2
      ring.style.transform = `translate3d(${rx.toFixed(2)}px, ${ry.toFixed(2)}px, 0)`
      if (Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15) {
        rafId = window.requestAnimationFrame(tick)
      } else {
        rx = tx
        ry = ty
        ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`
      }
    }

    const schedule = () => {
      if (!rafId && activeRef.current) rafId = window.requestAnimationFrame(tick)
    }

    const onMove = (e) => {
      if (!activeRef.current) return
      const modalOpen = Boolean(document.querySelector('dialog[open]'))
      const target = e.target instanceof Element ? e.target : null
      const nextSuppressed = Boolean(
        modalOpen ||
        document.pointerLockElement ||
        (target && target.closest(SUPPRESS_SELECTOR)),
      )
      tx = e.clientX
      ty = e.clientY
      if (!visible) {
        rx = tx
        ry = ty
        visible = true
      }
      dot.style.transform = `translate3d(${tx}px, ${ty}px, 0)`
      if (coord) {
        coord.textContent = `${String(Math.round(tx)).padStart(4, '0')} · ${String(Math.round(ty)).padStart(4, '0')}`
      }
      const nextHovered = !nextSuppressed && Boolean(target && target.closest(INTERACTIVE_SELECTOR))
      if (nextSuppressed !== suppressed || nextHovered !== hovered || !root.classList.contains('is-visible')) {
        suppressed = nextSuppressed
        hovered = nextHovered
        syncClasses()
      }
      if (!nextSuppressed) schedule()
    }

    const onDown = () => {
      if (!activeRef.current) return
      pressed = true
      syncClasses()
    }

    const onUp = () => {
      if (!pressed) return
      pressed = false
      syncClasses()
    }

    const onLeave = () => {
      visible = false
      pressed = false
      hovered = false
      syncClasses()
    }

    const onMotionChange = () => {
      if (reducedMotion.matches) {
        visible = false
        syncClasses()
        document.documentElement.classList.remove('scifi-cursor-on', 'scifi-cursor-yield')
      }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointerup', onUp, { passive: true })
    document.addEventListener('pointerleave', onLeave, { passive: true })
    reducedMotion.addEventListener('change', onMotionChange)

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointerleave', onLeave)
      reducedMotion.removeEventListener('change', onMotionChange)
      document.documentElement.classList.remove('scifi-cursor-on', 'scifi-cursor-yield')
    }
  }, [])

  return (
    <div ref={rootRef} className="scifi-cursor" aria-hidden="true">
      <div ref={ringRef} className="scifi-cursor-ring">
        <span className="cr-corner tl" />
        <span className="cr-corner tr" />
        <span className="cr-corner bl" />
        <span className="cr-corner br" />
        <span className="cr-readout" ref={coordRef}>0000 · 0000</span>
      </div>
      <div ref={dotRef} className="scifi-cursor-dot" />
    </div>
  )
}
