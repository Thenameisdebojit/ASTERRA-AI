<p align="center">
  <img src="docs/assets/asterra-banner.svg" alt="ASTERRA — Single-View Height Estimation and 3D Geospatial Reconstruction" width="100%" />
</p>

<p align="center">
  <a href="#interface">Interface</a> ·
  <a href="#pipeline">Pipeline</a> ·
  <a href="#model--calibration">Model &amp; Calibration</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#repository-layout">Layout</a> ·
  <a href="#configuration">Config</a>
</p>

---

**ASTERRA** (built for SIH PS 26175 — *DepthWizard*) turns a single overhead RGB image or a selected map AOI into a calibrated metric elevation model (**DSM / nDSM**) and a flyable 3D scene in the browser.

Monocular depth models are good at relative scene structure, not absolute elevation. ASTERRA keeps those two jobs separate: a fine-tuned **Depth Anything V2 Large** (`DINOv2 ViT-L/14` + `DPT`) predicts tiled relative height, and a dedicated geospatial calibration step anchors it against real terrain references (**SRTM**, **AW3D30**, **Copernicus GLO-30**) or **GCPs** before exporting GeoTIFFs, GeoJSON layers, and a textured `.glb` twin.

---

## Interface

The web client runs in two palettes — **Orbital Noir** (dark) and **Daylight Mission Slate** (light) — with a React + Vite + MapLibre GL + Three.js viewer, hazard simulations (coastal inundation, landslide, earthquake, evacuation routes), and an optional geospatial assistant.

<p align="center">
  <img src="docs/screenshots/hero-dark.jpg" alt="ASTERRA landing screen — Orbital Noir dark theme" width="100%" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/workflows.jpg" alt="Acquisition source selector — Orbital AOI vs Direct Ingest" width="100%" />
      <sub><strong>Workflow Selector</strong> — Bound an AOI on the satellite map or upload a local GeoTIFF / RGB frame.</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/flight-manual.jpg" alt="Flight Manual modal" width="100%" />
      <sub><strong>Flight Manual</strong> — Acquisition rules, vertical calibration references, and 3D flight controls.</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <img src="docs/screenshots/hero-light.jpg" alt="ASTERRA landing screen — Daylight Mission Slate light theme" width="100%" />
      <sub><strong>Light Mode</strong> — Low-glare brushed titanium slate palette with etched graphite relief.</sub>
    </td>
  </tr>
</table>

---

## Pipeline

Every upload and map job runs through the same FastAPI worker pipeline in [`backend/pipeline.py`](backend/pipeline.py):

<p align="center">
  <img src="docs/assets/pipeline-flow.svg" alt="ASTERRA 4-stage pipeline: Ingest, Depth, Calibrate, Mesh" width="100%" />
</p>

1. **Ingest & Imagery** (`backend/services/imagery_service.py`, `metadata_service.py`) — Validates uploaded PNG/JPEG/GeoTIFF files or fetches and clips satellite imagery (Esri World Imagery / Sentinel-2 STAC) for a drawn map AOI.
2. **Semantic Land Cover** (`backend/segmentation/engine.py`) — Runs optional SegFormer (`ade20k`) land-cover segmentation with a deterministic RGB fallback when local weights are not cached.
3. **Tiled Depth Inference** (`asterra_tiled_inference.py`) — Runs 512×512 overlapping tiles (128 px overlap, feathered blending) through ASTERRA Stage 5 (`Depth Anything V2 Large`) so large scenes fit in memory.
4. **Metric Calibration** (`calibration/calibration_engine.py`, `backend/services/dem_service.py`) — Fits `D_metric = s · D_relative + b` and builds `DSM = DTM + nDSM` against SRTM / AW3D30 / GLO-30 or ≥3 GCPs. If an input has no CRS or reachable DEM, it honestly labels the output as a relative surface (`rDSM`) instead of fabricating meters. Coarse scenes (>5 m/px GSD) render against the DEM terrain rather than inventing noisy buildings from upsampled pixels.
5. **3D Reconstruction & Export** (`visualization/generate_3d.py`, `visualization/terrain_surface.py`, `backend/services/building_service.py`) — Pulls OpenStreetMap buildings, roads, water, and trees when georeferenced, separates bare-earth terrain from structures, and writes `dsm.tif`, `terrain_surface.tif`, `model.glb`, `buildings.geojson`, `environment.geojson`, and WebGL preview textures.

---

## Model & Calibration

The depth backbone was adapted progressively across aerial, satellite, and urban elevation datasets (`phase0/`, `phase1/`, `phase2/`):

| Stage | Focus | Datasets |
| :--- | :--- | :--- |
| **Stage 1** | Aerial geometry adaptation | GeoNRW → ISPRS Potsdam → ISPRS Vaihingen |
| **Stage 2** | Satellite domain transfer | S-EO |
| **Stage 3** | Single-view urban heights | US3D / DFC2019 |
| **Stage 4** | Elevation-context alignment | AW3D30 / SRTM / Copernicus GLO-30 |
| **Stage 5** | Urban target refinement | Urban3D (`ASTERRA_FINAL_HEIGHT_MODEL.pth`) |

**Why calibration is a separate subsystem:** on a recorded Urban3D check (`JAX_Tile_004_DSM.tif`, 2048×2048 at 0.5 m/px, `EPSG:32617`), raw prediction correlation against ground truth was **`0.882`**, yet uncalibrated vertical bias was **`33.14 m`** (`RMSE 33.24 m`). Structural accuracy alone does not produce a usable geospatial surface. Recorded Stage-5 Urban3D validation (1,690 samples, epoch 3) reached **`MAE 0.863 m` / `RMSE 1.510 m`**.

---

## Quick Start

### Prerequisites

- **Python 3.11+** (tested on 3.13)
- **Node.js 20+** and **npm**
- **Git** (with submodule support)
- Optional: CUDA GPU for fast tiled inference (CPU works for API/UI dev)

### 1. Clone with the Depth-Anything-V2 submodule

```bash
git clone --recurse-submodules https://github.com/dukebismaya/ASTERRA-AI.git
cd ASTERRA-AI
```

Already cloned without `--recurse-submodules`? Pull the submodule in place:

```bash
git submodule update --init --recursive
```

### 2. Backend setup

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

> **Model weights:** Trained checkpoints are not committed to Git. Place `ASTERRA_FINAL_HEIGHT_MODEL.pth` at `models/asterra_stage5/urban3d_v3_1/ASTERRA_FINAL_HEIGHT_MODEL.pth` (or point `ASTERRA_MODEL_PATH` to it). Without the checkpoint, the backend starts in `degraded` health while the full UI, map workspace, geospatial assistant, and client-side **Explore demo** mode still run normally.

### 3. Frontend setup

```bash
npm --prefix frontend ci
```

### 4. Run locally

Start backend and frontend in two terminals:

```powershell
# Terminal 1 — FastAPI API (http://127.0.0.1:8000, Swagger at /docs)
.\.venv\Scripts\python.exe -m backend.main

# Terminal 2 — Vite dev server (http://127.0.0.1:5173)
npm --prefix frontend run dev -- --host 127.0.0.1
```

On Windows, you can also use the bundled launcher [`start_asterra_app.bat`](start_asterra_app.bat).

> **Port 8000 blocked on Windows (`WinError 10013`)?** Hyper-V / WSL2 occasionally reserves port 8000. Run on another port without changing code:
> ```powershell
> $env:ASTERRA_PORT=8001; .\.venv\Scripts\python.exe -m backend.main
> $env:VITE_API_URL="http://127.0.0.1:8001"; npm --prefix frontend run dev -- --host 127.0.0.1
> ```

### 5. Tests & production build

```bash
npm --prefix frontend test              # Vitest unit suite
npm --prefix frontend run build         # Production bundle (dist/)
npm --prefix frontend run test:lifecycle # Playwright WebGL memory & lifecycle E2E
```

---

## Repository Layout

```text
ASTERRA-AI/
├── backend/                     FastAPI app, job queue, pipeline, DEM/imagery/OSM/chat services
│   ├── main.py                  HTTP + WebSocket entry point
│   ├── pipeline.py              End-to-end ingest → depth → calibrate → mesh orchestration
│   ├── segmentation/            SegFormer wrapper + deterministic RGB fallback
│   └── tests/                   Backend pytest suite
├── frontend/                    React + Vite + MapLibre GL + Three.js client
│   ├── src/components/          Hero, WorkflowSelect, Uploader, MapScreen, ViewerScreen, Hazards
│   ├── src/three/               TerrainViewer, StructureViewer, flyControls, renderLoop
│   └── e2e/                     Playwright lifecycle and memory-leak verification
├── calibration/                 Metric affine fit, DEM processing, SRTM/AW3D30/GLO-30 providers
├── visualization/               Bare-earth terrain separation and textured GLB reconstruction
├── external/Depth-Anything-V2/  Upstream Depth Anything V2 submodule
├── phase0/ phase1/ phase2/      Progressive multi-stage training & evaluation scripts
├── asterra_tiled_inference.py   Shared 512×512 tiled inference engine (CLI + backend)
└── start_asterra_app.bat        Windows one-click dev launcher
```

---

## Configuration

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ASTERRA_HOST` / `ASTERRA_PORT` | `127.0.0.1` / `8000` | FastAPI bind address and port |
| `ASTERRA_MODEL_PATH` | `models/asterra_stage5/urban3d_v3_1/ASTERRA_FINAL_HEIGHT_MODEL.pth` | Path to Stage-5 depth checkpoint |
| `ASTERRA_PRELOAD_MODEL` | `0` | Load depth & segmentation models on startup |
| `ASTERRA_DEM_PROVIDER` | `auto` | Reference DEM (`auto`, `srtm`, `aw3d30`, `glo30`) |
| `ASTERRA_SEGMENTATION_LOCAL_ONLY` | `1` | Avoid blocking startup on Hugging Face downloads (`0` to fetch SegFormer) |
| `VITE_API_URL` | `http://127.0.0.1:8000` | Backend base URL used by the frontend |
