import { useApp } from '../store/useAppStore'
import area from '../assets/area.webp'
import surface from '../assets/surface.webp'
import mapVisual from '../assets/workflow-map.svg'
import reconstructionVisual from '../assets/workflow-reconstruction.svg'

export default function WorkflowSelect() {
  const setScreen = useApp((s) => s.setScreen)

  return (
    <section className="wf" aria-label="Choose your workflow">
      <div className="wf-inner">
        <button type="button" className="wf-back" onClick={() => setScreen('hero')}>
          ← Entry
        </button>
        <p className="wf-eyebrow wf-enter e1">Mission profile // begin reconstruction</p>
        <h1 className="wf-title wf-enter e2">Select acquisition source</h1>
        <p className="wf-sub wf-enter e3">
          Lock a target footprint on the orbital map or ingest your own overhead imagery.
        </p>

        <div className="wf-grid">
          <button
            type="button"
            className="wf-card wf-teal wf-enter e4"
            onClick={() => setScreen('map')}
          >
            <span className="wf-bar" aria-hidden="true" />
            <span className="wf-brackets" aria-hidden="true" />
            <span className="wf-visual">
              <picture><source srcSet={area} type="image/webp" /><img src={mapVisual} alt="" /></picture>
              <span className="wf-sheen" aria-hidden="true" />
            </span>
            <span className="wf-body">
              <span className="wf-num">01 // ORBITAL AOI</span>
              <span className="wf-name" data-text="Geospatial Workspace">Geospatial Workspace</span>
              <span className="wf-desc">
                Locate coordinates, bound an area of interest, and select satellite imagery for calibrated 3D reconstruction.
              </span>
              <span className="wf-go">Initialize map <span aria-hidden="true">→</span></span>
            </span>
          </button>

          <button
            type="button"
            className="wf-card wf-amber wf-enter e5"
            onClick={() => setScreen('upload')}
          >
            <span className="wf-bar" aria-hidden="true" />
            <span className="wf-brackets" aria-hidden="true" />
            <span className="wf-visual">
              <picture><source srcSet={surface} type="image/webp" /><img src={reconstructionVisual} alt="" /></picture>
              <span className="wf-sheen" aria-hidden="true" />
            </span>
            <span className="wf-body">
              <span className="wf-num">02 // DIRECT INGEST</span>
              <span className="wf-name" data-text="Image → 3D Reconstruction">Image → 3D Reconstruction</span>
              <span className="wf-desc">
                Upload an aerial frame or GeoTIFF, verify CRS and ground control points, and synthesize a flyable surface.
              </span>
              <span className="wf-go">Ingest imagery <span aria-hidden="true">→</span></span>
            </span>
          </button>
        </div>
      </div>
    </section>
  )
}
