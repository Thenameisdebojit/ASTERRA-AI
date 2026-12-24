import { useEffect, useRef } from 'react'
import { ArrowRight, Play, Crosshair, Layers } from 'lucide-react'
import { useApp } from '../store/useAppStore'
import { startJob } from '../api/startJob'
import terrain from '../assets/alpine.webp'

const stages = [
  ['01', 'Source imagery', 'Satellite / aerial RGB'],
  ['02', 'Depth inference', 'Depth Anything V2'],
  ['03', 'Metric calibration', 'DEM / GCP affine fit'],
  ['04', '3D Digital Twin', 'Mesh & flight telemetry'],
]

const WAYPOINTS = [
  { id: 'W1', x: '56%', y: '20%', code: 'N34.05' },
  { id: 'W2', x: '63%', y: '41%', code: 'Z+3840' },
  { id: 'W3', x: '54%', y: '71%', code: 'EGM96' },
  { id: 'W4', x: '89%', y: '44%', code: 'GSD.50' },
]

// Isometric topographic mesh projected once for crisp monochrome telemetry art.
function meshPath(relief) {
  const points = Array.from({ length: 13 }, (_, i) => Array.from({ length: 13 }, (_, j) => {
    const peak = (x, y, r) => Math.exp(-((i - x) ** 2 + (j - y) ** 2) / r)
    const height = relief ? 30 * peak(5, 6, 8) + 15 * peak(8, 3, 5) + 11 * peak(8, 8, 4) : 0
    return [40 + (i - j) * 3, +(23 + (i + j) * 1.45 - height).toFixed(1)].join(',')
  }))
  return points.map((row, i) => 'M' + row.join(' ') + 'M' + points.map(r => r[i]).join(' ')).join('')
}
const plane = meshPath(false)
const surface = meshPath(true)

function Illustration({ step }) {
  return (
    <svg className="stage-art" viewBox="0 0 80 70" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={'noirfill' + step} x2="0.2" y2="1">
          <stop stopColor="currentColor" stopOpacity=".28" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
        </linearGradient>
      </defs>
      <path d="M4 45 40 63 76 45" opacity=".28" />
      <path d="M4 41 40 59 76 41" opacity=".55" />
      {step === 0 && <>
        <path d="M4 36 40 17 76 36 40 55Z" fill="url(#noirfill0)" />
        <path d="m15 35 11-2 8-9 9 9 5-3 16 7-24 13Z" fill="currentColor" fillOpacity=".24" />
        <rect x="49.5" y="26.5" width="3" height="3" fill="#FF5C28" stroke="none" />
        <path d="m4 26 36-19 36 19M4 30v-5l7-4m58 0 7 4v5" opacity=".45" />
      </>}
      {step === 1 && [0, 1, 2, 3].map(i =>
        <path key={i} transform={'translate(0 ' + (-8 * i) + ')'} d="M5 37 40 19 75 37 40 55Z" fill="url(#noirfill1)" opacity={0.3 + i * .22} />
      )}
      {step === 2 && <>
        <path d={plane} strokeWidth=".55" opacity=".5" />
        {[[19,39,22],[31,35,9],[43,44,25],[58,36,13]].map(([x,y,z], idx) =>
          <g key={x}>
            <path d={'M' + x + ' ' + y + ' V' + z} />
            <rect x={x - 1.8} y={z - 1.8} width="3.6" height="3.6" fill={idx === 1 ? '#FF5C28' : 'currentColor'} stroke="none" />
          </g>
        )}
      </>}
      {step === 3 && <path d={surface} strokeWidth=".85" />}
    </svg>
  )
}

export default function Hero() {
  const setScreen = useApp(s => s.setScreen)
  const landscapeRef = useRef(null)
  const azmRef = useRef(null)

  // Leak-free mouse-responsive orbital telemetry field & parallax.
  // Drives CSS variables directly with an idle-stopping rAF loop (zero React re-renders, zero <canvas>).
  useEffect(() => {
    const el = landscapeRef.current
    if (!el || typeof window === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let targetMx = 0
    let targetMy = 0
    let targetPx = 0
    let targetPy = 0
    let curMx = 0
    let curMy = 0
    let curPx = 0
    let curPy = 0
    let rafId = 0
    let active = false

    const tick = () => {
      rafId = 0
      curMx += (targetMx - curMx) * 0.16
      curMy += (targetMy - curMy) * 0.16
      curPx += (targetPx - curPx) * 0.08
      curPy += (targetPy - curPy) * 0.08

      el.style.setProperty('--mx', `${curMx.toFixed(1)}px`)
      el.style.setProperty('--my', `${curMy.toFixed(1)}px`)
      el.style.setProperty('--px', curPx.toFixed(4))
      el.style.setProperty('--py', curPy.toFixed(4))

      const moving =
        Math.abs(targetMx - curMx) > 0.25 ||
        Math.abs(targetMy - curMy) > 0.25 ||
        Math.abs(targetPx - curPx) > 0.002 ||
        Math.abs(targetPy - curPy) > 0.002
      if (moving) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(tick)
    }

    const onMove = (e) => {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      targetMx = x
      targetMy = y
      targetPx = (x / rect.width - 0.5) * 2
      targetPy = (y / rect.height - 0.5) * 2
      if (!active) {
        curMx = x
        curMy = y
        active = true
        el.classList.add('pointer-active')
      }
      if (azmRef.current) {
        const azm = ((x / rect.width) * 360).toFixed(1).padStart(5, '0')
        const elv = (90 - (y / rect.height) * 60).toFixed(1).padStart(4, '0')
        azmRef.current.textContent = `AZM ${azm}° · ELV ${elv}°`
      }
      schedule()
    }

    const onLeave = () => {
      active = false
      el.classList.remove('pointer-active')
      targetPx = 0
      targetPy = 0
      schedule()
    }

    el.addEventListener('pointermove', onMove, { passive: true })
    el.addEventListener('pointerleave', onLeave, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  return (
    <section className="asterra-hero" aria-label="ASTERRA overview">
      <div className="landscape" ref={landscapeRef}>
        <div className="mountain" aria-hidden="true">
          <img src={terrain} alt="" fetchPriority="high" />
          <div className="orbital-scan" />
          <div className="hero-grid-glow" />
          <div className="hero-axis hero-axis-x" />
          <div className="hero-axis hero-axis-y" />
          <div className="hero-waypoints">
            {WAYPOINTS.map((wp) => (
              <span key={wp.id} className="hero-wp" style={{ left: wp.x, top: wp.y }}>
                <i className="wp-cross" />
                <em>{wp.code}</em>
              </span>
            ))}
          </div>
          <span className="annotation source"><Crosshair size={13} strokeWidth={1.7} /> NADIR RGB // 0.50M</span>
          <span className="annotation model"><Layers size={13} strokeWidth={1.7} /> METRIC DSM // MESH</span>
        </div>

        <div className="hero-telemetry" aria-hidden="true">
          <span><i className="tel-pip" /> ORBITAL RECON // V5</span>
          <span ref={azmRef}>AZM 142.0° · ELV 58.4°</span>
          <span>EGM96</span>
        </div>

        <div className="hero-copy">
          <p className="kicker hero-reveal r1">Geospatial intelligence // single-view DSM</p>
          <h1>
            <span className="h1-line"><span className="h1-inner hero-reveal r2">From imagery</span></span>
            <span className="h1-line"><span className="h1-inner accent hero-reveal r3">to 3D terrain.</span></span>
          </h1>
          <p className="intro hero-reveal r4">
            Transform a single overhead satellite or aerial frame into a calibrated metric elevation model.
            Inspect relief, fly across reconstructed terrain, and run hazard simulations.
          </p>
          <div className="actions hero-reveal r5">
            <button className="launch" aria-label="Choose your workflow" onClick={() => setScreen('workflow')}>
              <span className="btn-label">Choose workflow <ArrowRight size={16} strokeWidth={2} /></span>
            </button>
            <button className="demo" onClick={() => startJob({ isSample: true })}>
              <span className="btn-label"><Play size={14} strokeWidth={2} /> Explore demo</span>
            </button>
          </div>
        </div>
      </div>

      <section className="pipeline" aria-label="Reconstruction pipeline">
        <div className="pipeline-head">
          <h2>Reconstruction architecture</h2>
          <span className="pipeline-tag" aria-hidden="true">STAGE 01 — 04</span>
        </div>
        <ol>
          {stages.map(([code, title, detail], i) => (
            <li key={title} style={{ '--stage-i': i }}>
              <Illustration step={i} />
              <div>
                <span className="stage-index">{code} //</span>
                <h3>{title}</h3>
                <p>{detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </section>
  )
}
