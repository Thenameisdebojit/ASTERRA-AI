import { attachRenderLoop } from './renderLoop'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { FlyControls } from './flyControls'
import { formatScale, niceScale } from '../utils/scaleBar'

const SKY_VERT = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
}`

const SKY_FRAG = `
varying vec3 vDir;
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunTint;
void main(){
  float t = smoothstep(-0.08, 0.55, vDir.y);
  vec3 col = mix(uHorizon, uTop, t);
  float glow = pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 18.0);
  col += uSunTint * glow * 0.5;
  gl_FragColor = vec4(col, 1.0);
}`

const SLOPE_VERT = `
varying vec3 vNormalW;
void main(){
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const SLOPE_FRAG = `
varying vec3 vNormalW;
uniform vec3 uSunDir;
vec3 ramp(float t){
  t = clamp(t, 0.0, 1.0);
  vec3 c1 = vec3(0.310, 0.851, 0.769);
  vec3 c2 = vec3(0.929, 0.906, 0.839);
  vec3 c3 = vec3(0.910, 0.639, 0.239);
  vec3 c4 = vec3(0.886, 0.329, 0.227);
  if(t < 0.33) return mix(c1, c2, t / 0.33);
  if(t < 0.66) return mix(c2, c3, (t - 0.33) / 0.33);
  return mix(c3, c4, (t - 0.66) / 0.34);
}
void main(){
  float slope = 1.0 - clamp(abs(vNormalW.y), 0.0, 1.0);
  float shade = 0.45 + 0.55 * max(dot(normalize(vNormalW), normalize(uSunDir)), 0.0);
  gl_FragColor = vec4(ramp(pow(slope, 0.7)) * shade, 1.0);
}`

const ELEV_VERT = `
varying float vH;
varying vec3 vNormalW;
varying vec2 vUvW;
void main(){
  vH = (modelMatrix * vec4(position, 1.0)).y;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vUvW = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const ELEV_FRAG = `
varying float vH;
varying vec3 vNormalW;
varying vec2 vUvW;
uniform float uHMin;
uniform float uHMax;
uniform vec3 uSunDir;
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uMixMap;
vec3 hramp(float t){
  t = clamp(t, 0.0, 1.0);
  vec3 c1 = vec3(0.075, 0.216, 0.224);
  vec3 c2 = vec3(0.180, 0.420, 0.380);
  vec3 c3 = vec3(0.550, 0.560, 0.420);
  vec3 c4 = vec3(0.720, 0.480, 0.300);
  vec3 c5 = vec3(0.920, 0.900, 0.860);
  if(t < 0.25) return mix(c1, c2, t / 0.25);
  if(t < 0.50) return mix(c2, c3, (t - 0.25) / 0.25);
  if(t < 0.75) return mix(c3, c4, (t - 0.50) / 0.25);
  return mix(c4, c5, (t - 0.75) / 0.25);
}
void main(){
  float t = (vH - uHMin) / max(uHMax - uHMin, 1e-6);
  vec3 tint = hramp(t);
  float shade = 0.55 + 0.45 * max(dot(normalize(vNormalW), normalize(uSunDir)), 0.0);
  vec3 col = tint;
  if (uHasMap > 0.5) {
    vec3 tex = texture2D(uMap, vUvW).rgb;
    col = mix(tint, tex, uMixMap);
  }
  gl_FragColor = vec4(col * shade, 1.0);
}`

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function easeInOutBack(t, s = 1.1) {
  const c = s
  const inOut = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
  return inOut + (t > 0.55 ? Math.sin(((t - 0.55) * Math.PI) / 0.45) * 0.035 * c : 0)
}

const SCENE_THEMES = {
  dark: {
    bg: '#071529',
    fog: '#152c42',
    skyTop: '#06142a',
    skyHorizon: '#43678b',
    sunTint: '#e8a33d',
    hemiSky: '#b5d6ff',
    hemiGround: '#425e79',
    sunIntensity: 2.5,
    exposure: 1.12,
    fillColor: '#9accff',
    fillIntensity: 0.35,
  },
  light: {
    bg: '#dfe3d2',
    fog: '#cfd8cc',
    skyTop: '#a9c4cf',
    skyHorizon: '#ece5cf',
    sunTint: '#f7dfae',
    hemiSky: '#e6ecdd',
    hemiGround: '#97906f',
    sunIntensity: 1.55,
    exposure: 0.95,
    fillColor: '#fff4e0',
    fillIntensity: 0.3,
  },
}

export class TerrainViewer {
  constructor(container, opts = {}) {
    this.container = container
    this.tier = opts.tier || 'high'
    this.reducedMotion = !!opts.reducedMotion
    this.caps = opts.caps
    this.revealPlayedFor = opts.revealedForJobId ?? null
    this.onProbe = opts.onProbe || (() => {})
    this.onMeasure = opts.onMeasure || (() => {})
    this.onRevealProgress = opts.onRevealProgress || (() => {})
    this.onFlyLock = opts.onFlyLock || (() => {})
    this.onTourChange = opts.onTourChange || (() => {})
    this.tour = null

    this.renderer = new THREE.WebGLRenderer({ antialias: this.tier !== 'low' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.caps.dprCap))
    this.renderer.shadowMap.enabled = this.caps.shadows
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.domElement.className = 'main'
    container.appendChild(this.renderer.domElement)
    this.dom = this.renderer.domElement

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 50000)

    this.orbit = new OrbitControls(this.camera, this.dom)
    this.orbit.enableDamping = true
    this.orbit.dampingFactor = 0.08
    this.orbit.maxPolarAngle = Math.PI * 0.495
    this.orbit.enabled = false

    this.fly = new FlyControls(this.camera, this.dom)
    this.fly.enabled = false
    this.fly.onLockChange = (locked) => this.onFlyLock(locked)

    this.mesh = null
    this.structGroup = null
    this.groundPlane = null
    this.baseHeights = null
    this.baseValid = null
    this.gridW = 0
    this.gridH = 0
    this.zScale = Number.isFinite(opts.zScale) ? opts.zScale : 1.0
    this.mode = 'orbit'
    this.transitioning = false
    this.measurePts = []
    this.measureGroup = null
    this.probeRay = new THREE.Raycaster()
    this.probePending = false
    this.lastProbeAt = 0
    this.downInfo = null
    this.disposed = false
    this.contextLost = false

    // Active owned resources for safe disposal.
    this._ownedTextures = new Set()
    this._ownedMaterials = new Set()
    this._ownedGeometries = new Set()
    this._ownedRenderTargets = new Set()
    this._zAnim = 0
    this._revealRaf = 0
    this._loadToken = 0

    this._buildEnvironment()

    this.listeners = new AbortController()
    this.ro = new ResizeObserver(() => this._resize())
    this.ro.observe(container)
    this._resize()

    this.dom.addEventListener('pointermove', (e) => this._onPointerMove(e), { signal: this.listeners.signal })
    this.dom.addEventListener('pointerdown', (e) => (this.downInfo = { x: e.clientX, y: e.clientY, t: performance.now() }), { signal: this.listeners.signal })
    this.dom.addEventListener('pointerup', (e) => this._onPointerUp(e), { signal: this.listeners.signal })
    this._onContextLost = (e) => {
      e.preventDefault()
      this.contextLost = true
      if (this._revealRaf) {
        cancelAnimationFrame(this._revealRaf)
        this._revealRaf = 0
      }
      if (this._zAnim) {
        cancelAnimationFrame(this._zAnim)
        this._zAnim = 0
      }
      this.transitioning = false
    }
    this._onContextRestored = () => {
      this.contextLost = false
      this.invalidate()
      try {
        this.renderer.resetState?.()
      } catch {
        /* renderer may not be ready yet */
      }
      // Re-upload the terrain geometry so the displaced Y values are visible.
      if (this.mesh) {
        this.mesh.geometry.attributes.position.needsUpdate = true
        this.mesh.geometry.computeVertexNormals?.()
      }
    }
    this.dom.addEventListener('webglcontextlost', this._onContextLost, false)
    this.dom.addEventListener('webglcontextrestored', this._onContextRestored, false)
    window.addEventListener('keydown', this._onKey)

    attachRenderLoop(this, opts.adaptive)
  }

  _buildEnvironment() {
    const caps = this.caps
    this.themeName = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
    const th = SCENE_THEMES[this.themeName]
    this.scene.background = new THREE.Color(th.bg)
    this.renderer.toneMappingExposure = th.exposure
    // Gradient sky dome on every tier — one static draw call, so even the
    // lowest tier sits in atmosphere instead of a black void. Fog stays
    // tier-gated for fill-rate reasons.
    if (caps.fog === 'full') {
      this.scene.fog = new THREE.FogExp2(new THREE.Color(th.fog), 0.00022)
    } else if (caps.fog === 'flat') {
      this.scene.fog = new THREE.FogExp2(new THREE.Color(th.fog), 0.00028)
    } else {
      this.scene.fog = null
    }
    {
      const sky = new THREE.Mesh(
        new THREE.SphereGeometry(18000, 32, 20),
        new THREE.ShaderMaterial({
          vertexShader: SKY_VERT,
          fragmentShader: SKY_FRAG,
          side: THREE.BackSide,
          depthWrite: false,
          uniforms: {
            uTop: { value: new THREE.Color(th.skyTop) },
            uHorizon: { value: new THREE.Color(th.skyHorizon) },
            uSunDir: { value: new THREE.Vector3(-0.55, 0.28, 0.4).normalize() },
            uSunTint: { value: new THREE.Color(th.sunTint) },
          },
        }),
      )
      this.skyMesh = sky
      this.scene.add(sky)
    }

    this.sun = new THREE.DirectionalLight('#f5faff', th.sunIntensity)
    this.scene.add(this.sun)
    this.hemi = new THREE.HemisphereLight(th.hemiSky, th.hemiGround, 0.5)
    this.scene.add(this.hemi)
    // Faint cool counter-fill so shadow sides hold depth instead of
    // crushing to black. Kept dim so the terrain stays the focus.
    this.fill = new THREE.DirectionalLight(th.fillColor, th.fillIntensity)
    this.fill.position.set(140, 50, 160)
    this.scene.add(this.fill)
    if (!this.caps.shadows) {
      this.hemi.intensity = 0.75
      this.sun.intensity = 1.6
    }
    this._applyHillshade(true)
  }

  /** Phase 11: grid→world mapping for hazard overlays. */
  getHeightMapping() {
    const m = this.gridMapping || {}
    return { minH: m.minH ?? 0, maxH: m.maxH ?? 1, gw: m.gw ?? 0, gh: m.gh ?? 0, zScale: this.zScale ?? 1, sx: m.sx ?? 1, sy: m.sy ?? 1 }
  }

  setTheme(name) {
    this.invalidate?.()
    const th = SCENE_THEMES[name === 'light' ? 'light' : 'dark']
    this.themeName = name === 'light' ? 'light' : 'dark'
    this.scene.background = new THREE.Color(th.bg)
    if (this.scene.fog) this.scene.fog.color = new THREE.Color(th.fog)
    if (this.groundPlane) this.groundPlane.material.color = new THREE.Color(th.fog)
    if (this.skyMesh) {
      const u = this.skyMesh.material.uniforms
      u.uTop.value = new THREE.Color(th.skyTop)
      u.uHorizon.value = new THREE.Color(th.skyHorizon)
      u.uSunTint.value = new THREE.Color(th.sunTint)
    }
    this.renderer.toneMappingExposure = th.exposure
    // Lights were previously left at their boot-theme values on toggle, so a
    // mid-session theme switch kept the old lighting. Re-apply themed lights.
    if (this.sun) {
      this.sun.intensity = th.sunIntensity
      if (this.hemi) {
        this.hemi.color = new THREE.Color(th.hemiSky)
        this.hemi.groundColor = new THREE.Color(th.hemiGround)
        this.hemi.intensity = 0.5
      }
      this._applyHillshade(this.hillshadeOn ?? true)
      if (this.fill) {
        this.fill.color = new THREE.Color(th.fillColor)
        this.fill.intensity = th.fillIntensity
      }
    }
  }

  _applyHillshade(on) {
    this.invalidate?.()
    this.hillshadeOn = !!on
    this.sun.castShadow = this.caps.shadows && on
    this.hemi.intensity = on ? (this.caps.shadows ? 0.5 : 0.75) : 1.25
    this.sun.intensity = on ? (this.caps.shadows ? 2.5 : 1.6) : 0.35
  }

  _resize() {
    this.invalidate?.()
    if (this.disposed) return
    const w = this.container.clientWidth || 1
    const h = this.container.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.skyMesh) this.skyMesh.position.copy(this.camera.position)
  }

  load(dsm) {
    if (this.disposed || this.contextLost) return
    // Tokenize the load so a stale finish (e.g. mid-disposal) cannot mutate
    // the viewer after a new DSM has been kicked off.
    this._loadToken += 1
    const myToken = this._loadToken
    this.stopTour(true)

    const heights = dsm.terrainHeights || dsm.heights
    const { width: gw, height: gh, textureSrc, textureCanvas, normalSrc } = dsm
    const jId = dsm.id || dsm.jobId || null
    this.gridW = gw
    this.gridH = gh

    // Dispose the previous terrain before registering resources for the new
    // one. Disposing after creation also disposes the new material and leaves
    // the mesh without a usable material.
    this._disposePriorResources()

    // Validate and sanitize height data. Cells that are NaN, non-finite, or
    // the -9999 nodata marker are INVALID (masked), never zero elevation:
    // they are filled with the valid-grid minimum for interpolation safety
    // and later cut out of the mesh index as true holes (see below).
    const NODATA = -9999
    const rawValid = new Uint8Array(heights.length)
    const sanitizedHeights = new Float32Array(heights.length)
    let minH = Infinity, maxH = -Infinity
    let invalidCells = 0
    for (let i = 0; i < heights.length; i++) {
      const v = heights[i]
      const ok = Number.isFinite(v) && v !== NODATA
      rawValid[i] = ok ? 1 : 0
      if (!ok) {
        invalidCells++
        continue
      }
      sanitizedHeights[i] = v
      if (v < minH) minH = v
      if (v > maxH) maxH = v
    }
    if (minH === Infinity) {
      minH = 0
      maxH = 1
    }
    for (let i = 0; i < heights.length; i++) {
      if (!rawValid[i]) sanitizedHeights[i] = minH
    }
    if (myToken !== this._loadToken) return
    // Forensic P0-2: world units for X/Z. Backend reports ground sampling
    // distance in result.metadata.pixel_size_m; when known the plane is
    // metric (X/Z meters like Y), otherwise honest pixel units.
    let sx = 1
    let sy = 1
    const ps = dsm.pixelSizeM
    if (Array.isArray(ps) && ps.length >= 2) {
      sx = Number(ps[0])
      sy = Number(ps[1])
    } else if (typeof ps === 'number') {
      sx = sy = ps
    }
    if (!Number.isFinite(sx) || sx <= 0) sx = 1
    if (!Number.isFinite(sy) || sy <= 0) sy = 1
    this.sx = sx
    this.sy = sy
    // Phase 11: expose the grid→world mapping for hazard overlays (additive).
    this.gridMapping = { minH, maxH, gw, gh, sx, sy }

    const segCap = this.caps.meshSegments
    const k = Math.min(1, segCap / Math.max(gw, gh))
    const segX = Math.max(32, Math.round((gw - 1) * k))
    const segY = Math.max(32, Math.round((gh - 1) * k))

    const geo = new THREE.PlaneGeometry((gw - 1) * sx, (gh - 1) * sy, segX, segY)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    const nVerts = pos.count
    this.vertexCount = nVerts

    const sampler = this._makeSampler(sanitizedHeights, gw, gh)
    this.samplerFn = sampler
    this.R = Math.max((gw - 1) * sx, (gh - 1) * sy) * 0.95 || Math.max(gw, gh) * 0.95
    if (this.caps.fog === 'full') this.scene.fog.density = 0.85 / (this.R * 4.6)

    const spanH = (maxH - minH) || 1.0

    this.baseHeights = new Float32Array(nVerts)
    this.baseValid = new Uint8Array(nVerts)
    let minBH = Infinity, maxBH = -Infinity
    let invalidVerts = 0
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i)
      const wz = pos.getZ(i)
      const hv = sampler(wx / sx + (gw - 1) / 2, wz / sy + (gh - 1) / 2)
      // Nearest source cell decides validity: bilinear blends are for valid
      // terrain only; masked cells must not leak zero-pits into the surface.
      const gx = Math.min(gw - 1, Math.max(0, Math.round(wx / sx + (gw - 1) / 2)))
      const gy = Math.min(gh - 1, Math.max(0, Math.round(wz / sy + (gh - 1) / 2)))
      const valid = rawValid[gy * gw + gx] === 1
      this.baseValid[i] = valid ? 1 : 0
      if (!valid) {
        invalidVerts++
        this.baseHeights[i] = 0
        pos.setY(i, 0)
        continue
      }
      const hvSafe = isNaN(hv) || !isFinite(hv) ? minH : hv
      const normalizedH = hvSafe - minH
      this.baseHeights[i] = normalizedH
      if (normalizedH < minBH) minBH = normalizedH
      if (normalizedH > maxBH) maxBH = normalizedH
      pos.setY(i, 0)
    }
    if (myToken !== this._loadToken) return
    // Cut masked cells out of the mesh: drop every triangle touching an
    // invalid vertex, leaving a true hole instead of a zero-elevation pit.
    // All other systems (reveal, z-scale, probe, measure) are untouched —
    // invalid vertices keep finite baseHeights so their math stays safe.
    if (invalidVerts > 0 && geo.getIndex()) {
      const srcIdx = geo.getIndex().array
      const kept = new (srcIdx instanceof Uint32Array ? Uint32Array : Uint16Array)(srcIdx.length)
      let n = 0
      for (let t = 0; t < srcIdx.length; t += 3) {
        if (this.baseValid[srcIdx[t]] && this.baseValid[srcIdx[t + 1]] && this.baseValid[srcIdx[t + 2]]) {
          kept[n++] = srcIdx[t]
          kept[n++] = srcIdx[t + 1]
          kept[n++] = srcIdx[t + 2]
        }
      }
      geo.setIndex(new THREE.BufferAttribute(kept.slice(0, n), 1))
    }
    geo.computeVertexNormals()

    // Prioritize high-resolution user image texture
    let tex
    if (textureSrc) {
      tex = new THREE.TextureLoader().load(textureSrc, this.invalidate)
    } else if (textureCanvas && textureCanvas instanceof HTMLCanvasElement) {
      tex = new THREE.CanvasTexture(textureCanvas)
    } else {
      tex = new THREE.Texture()
    }
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = Math.min(this.tier === 'low' ? 1 : 4, this.renderer.capabilities.getMaxAnisotropy())
    this._ownedTextures.add(tex)

    let normalMap = null
    if (normalSrc) {
      normalMap = new THREE.TextureLoader().load(normalSrc, this.invalidate)
      normalMap.anisotropy = Math.min(this.tier === 'low' ? 1 : 4, this.renderer.capabilities.getMaxAnisotropy())
      this._ownedTextures.add(normalMap)
    }

    this.matTexture = new THREE.MeshStandardMaterial({
      map: tex,
      normalMap: normalMap,
      normalScale: new THREE.Vector2(1.8, 1.8),
      roughness: 0.68,
      metalness: 0.04,
    })
    this.matSlope = new THREE.ShaderMaterial({
      vertexShader: SLOPE_VERT,
      fragmentShader: SLOPE_FRAG,
      uniforms: { uSunDir: { value: this.sun.position.clone().normalize() } },
    })
    const elevUniforms = () => ({
      uHMin: { value: 0 },
      uHMax: { value: Math.max(maxBH - minBH, 1e-6) },
      uSunDir: { value: this.sun.position.clone().normalize() },
      uMap: { value: tex },
      uHasMap: { value: 1 },
      uMixMap: { value: 0 },
    })
    this.matElev = new THREE.ShaderMaterial({
      vertexShader: ELEV_VERT,
      fragmentShader: ELEV_FRAG,
      uniforms: elevUniforms(),
    })
    this.matHybrid = new THREE.ShaderMaterial({
      vertexShader: ELEV_VERT,
      fragmentShader: ELEV_FRAG,
      uniforms: { ...elevUniforms(), uMixMap: { value: 0.55 } },
    })
    this.matWire = new THREE.MeshBasicMaterial({ wireframe: true, color: '#4fd9c4', transparent: true, opacity: 0.35 })
    this._ownedMaterials.add(this.matTexture)
    this._ownedMaterials.add(this.matSlope)
    this._ownedMaterials.add(this.matElev)
    this._ownedMaterials.add(this.matHybrid)
    this._ownedMaterials.add(this.matWire)
    this.colorMode = this.colorMode || 'rgb'
    this.slopeOn = !!this.slopeOn
    this._applyMaterial()
    // World-size + unit honesty for the HUD scale bar (display-only).
    const _meta = dsm.metadata || null
    const _metric = _meta ? !!_meta.is_metric : !!dsm.crs
    this.worldInfo = {
      sizeX: (gw - 1) * sx,
      sizeZ: (gh - 1) * sy,
      unit: _meta && dsm.offline ? 'demo' : _metric ? 'm' : 'rel',
      peakH: maxBH,
    }

    this.mesh = new THREE.Mesh(geo, this.matCurrent)
    this._ownedGeometries.add(geo)
    this.mesh.receiveShadow = this.caps.shadows
    this.mesh.castShadow = this.caps.shadows
    this.scene.add(this.mesh)

    // Believable context from real scene data only: the terrain is the
    // persisted bare-earth surface, while massing blocks are extruded from
    // the raw metric building records.  The raw DSM remains available for
    // inspection/export but never becomes the ground underneath a roof.
    this._buildGroundPlane(spanH)
    this._buildStructures(dsm, { minH, sx, sy, gw, gh })

    this.sun.position.set(-(gw - 1) * sx * 0.55, (gh - 1) * sy * 0.6, (gh - 1) * sy * 0.62)
    if (this.caps.shadows) {
      this.sun.castShadow = true
      const cam = this.sun.shadow.camera
      const ext = Math.max((gw - 1) * sx, (gh - 1) * sy) * 0.75
      cam.left = -ext
      cam.right = ext
      cam.top = ext
      cam.bottom = -ext
      cam.near = Math.max(1, this.R * 0.001)
      cam.far = Math.max((gw - 1) * sx, (gh - 1) * sy) * 3
      this.sun.shadow.mapSize.set(2048, 2048)
      this.sun.shadow.bias = -0.0001
      this.sun.shadow.normalBias = 0.02
      cam.updateProjectionMatrix()
    }

    const peakH = maxBH * Math.max(0.0001, this.zScale)
    const spanScaled = spanH * Math.max(0.0001, this.zScale)
    const halfR = Math.max((gw - 1) * sx, (gh - 1) * sy) * 0.5
    const boundRadius = Math.sqrt(halfR * halfR + spanScaled * spanScaled * 0.25)
    const fov = THREE.MathUtils.degToRad(this.camera.fov)
    const aspect = (this.container.clientWidth || 1) / Math.max(1, this.container.clientHeight || 1)
    const tanV = Math.tan(fov * 0.5)
    const tanH = tanV * aspect
    const tanFov = Math.min(tanV, tanH)
    const distFromTarget = (boundRadius * 1.38) / Math.max(0.001, tanFov)
    const heightClearance = peakH * 0.5
    this.orbitTarget = new THREE.Vector3(0, peakH * 0.5, 0)
    this.orbitHome = new THREE.Vector3().setFromSphericalCoords(
      distFromTarget,
      Math.PI * 0.32,
      -Math.PI * 0.36,
    ).add(this.orbitTarget)
    if (this.orbitHome.y < peakH + heightClearance) {
      this.orbitHome.y = peakH + heightClearance
    }
    this.orbit.target.copy(this.orbitTarget)

    this.measurePts = []
    this._updateMeasureLine()
    this.onMeasure(null)

    this.applyZScaleImmediate(this.zScale, 1)
    this.camera.position.copy(this.orbitHome)
    this.camera.lookAt(this.orbitTarget)
    this.orbit.update()

    if (myToken !== this._loadToken) return
    const firstReveal = !this.revealedForJob(jId)
    if (firstReveal && !this.reducedMotion && this.caps.reveal !== 'instant') {
      this._runReveal(jId)
    } else {
      this.revealedForJob(jId)
      this.onRevealProgress(this.vertexCount, true)
      this._settle()
    }
  }

  _buildGroundPlane(spanH) {
    this._removeContext()
    const span = Number.isFinite(spanH) && spanH > 0 ? spanH : 1
    const geo = new THREE.CircleGeometry(this.R * 2.4, 48)
    geo.rotateX(-Math.PI / 2)
    // Tinted to the theme fog color (not hard black): at grazing angles the
    // disc used to read as a black wall behind the tile. Still catches
    // shadows and fills the void beneath tile edges.
    const fogColor = SCENE_THEMES[this.themeName]?.fog ?? '#141714'
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(fogColor), roughness: 1.0, metalness: 0.0 })
    const plane = new THREE.Mesh(geo, mat)
    plane.position.y = -Math.max(1.5, span * 0.03)
    plane.receiveShadow = this.caps.shadows
    this._ownedGeometries.add(geo)
    this._ownedMaterials.add(mat)
    this.groundPlane = plane
    this.scene.add(plane)
  }

  _buildStructures(dsm, { minH, sx, sy, gw, gh }) {
    this._removeStructures()
    const list = Array.isArray(dsm?.buildings) ? dsm.buildings : []
    // Only measured footprints with usable elevations — never invented.
    const usable = list.filter((b) => {
      if (!Array.isArray(b.polygon) || b.polygon.length < 3) return false
      const roof = Number(b.roof_elevation)
      const gnd = Number(b.ground_elevation)
      const h = Number(b.height)
      return Number.isFinite(roof) || (Number.isFinite(gnd) && Number.isFinite(h) && h > 0)
    })
    if (!usable.length) return
    usable.sort((a, b) => (Number(b.area_m2) || Number(b.area_px) || 0) - (Number(a.area_m2) || Number(a.area_px) || 0))
    const group = new THREE.Group()
    const mat = new THREE.MeshStandardMaterial({ color: '#938d82', roughness: 0.9, metalness: 0.0 })
    this._ownedMaterials.add(mat)
    const ox = ((gw - 1) * sx) / 2
    const oz = ((gh - 1) * sy) / 2
    let added = 0
    for (const b of usable) {
      if (added >= 150) break
      const roof = Number(b.roof_elevation)
      const gnd = Number(b.ground_elevation)
      const h = Number(b.height)
      const ground = (Number.isFinite(gnd) ? gnd : minH) - minH
      const top = (Number.isFinite(roof) ? roof : gnd + Math.max(h, 0.5)) - minH
      if (!(top > ground)) continue
      const shape = new THREE.Shape()
      b.polygon.forEach(([col, row], i) => {
        const wx = Number(col) * sx - ox
        const wz = -(Number(row) * sy - oz)
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) return
        if (i === 0) shape.moveTo(wx, wz)
        else shape.lineTo(wx, wz)
      })
      if (shape.getPoints().length < 3) continue
      let geo
      try {
        geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(top - ground, 0.5), bevelEnabled: false })
      } catch {
        continue
      }
      geo.rotateX(-Math.PI / 2)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.y = ground
      mesh.castShadow = this.caps.shadows
      mesh.receiveShadow = this.caps.shadows
      this._ownedGeometries.add(geo)
      group.add(mesh)
      added++
    }
    if (!added) return
    group.scale.y = this.zScale
    this.structGroup = group
    this.scene.add(group)
  }

  _removeStructures() {
    if (this.structGroup) {
      this.scene.remove(this.structGroup)
      this.structGroup = null
    }
  }

  _removeContext() {
    this._removeStructures()
    if (this.groundPlane) {
      this.scene.remove(this.groundPlane)
      this.groundPlane = null
    }
  }

  _disposePriorResources() {
    if (this.mesh) {
      this.scene.remove(this.mesh)
    }
    this.contours = null
    this._removeContext()
    // Free anything that was registered as owned by THIS viewer instance.
    // We do not free the newly-created matTexture / its maps because they
    // were just registered into _ownedTextures/_ownedMaterials and are
    // currently in use.
    for (const t of this._ownedTextures) {
      try { t.dispose?.() } catch { /* shared */ }
    }
    this._ownedTextures.clear()

    for (const m of this._ownedMaterials) {
      try { m.dispose?.() } catch { /* shared */ }
    }
    this._ownedMaterials.clear()

    for (const g of this._ownedGeometries) {
      try { g.dispose?.() } catch { /* shared */ }
    }
    this._ownedGeometries.clear()

    for (const rt of this._ownedRenderTargets) {
      try { rt.dispose?.() } catch { /* shared */ }
    }
    this._ownedRenderTargets.clear()

    this.matTexture = null
    this.matSlope = null
    this.matElev = null
    this.matHybrid = null
    this.matWire = null
    this.matCurrent = null
    this.mesh = null
  }

  _generateNormalMap(heights, gw, gh) {
    const normalMapData = new Uint8Array(gw * gh * 4)
    const scale = 1.0 / Math.max(gw, gh) * 100.0

    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x

        const xl = x > 0 ? x - 1 : 0
        const xr = x < gw - 1 ? x + 1 : gw - 1
        const yb = y > 0 ? y - 1 : 0
        const yt = y < gh - 1 ? y + 1 : gh - 1

        const hl = heights[y * gw + xl]
        const hr = heights[y * gw + xr]
        const hb = heights[yb * gw + x]
        const ht = heights[yt * gw + x]

        const dzdx = (hr - hl) * 0.5 * scale
        const dzdy = (ht - hb) * 0.5 * scale

        const nx = -dzdx
        const ny = -dzdy
        const nz = 1.0

        const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
        const invLen = 1.0 / (len || 1)

        const idx = (y * gw + x) * 4
        normalMapData[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255)
        normalMapData[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255)
        normalMapData[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255)
        normalMapData[idx + 3] = 255
      }
    }

    const normalMap = new THREE.DataTexture(normalMapData, gw, gh, THREE.RGBAFormat, THREE.UnsignedByteType)
    normalMap.wrapS = THREE.ClampToEdgeWrapping
    normalMap.wrapT = THREE.ClampToEdgeWrapping
    normalMap.anisotropy = Math.min(this.tier === 'low' ? 1 : 4, this.renderer.capabilities.getMaxAnisotropy())
    normalMap.needsUpdate = true
    return normalMap
  }

  revealedForJob(jobId) {
    if (!jobId) return false
    if (this.revealPlayedFor === jobId) return true
    this.revealPlayedFor = jobId
    return false
  }

  _makeSampler(heights, gw, gh) {
    return (u, v) => {
      const x = Math.min(gw - 1, Math.max(0, u))
      const y = Math.min(gh - 1, Math.max(0, v))
      const x0 = Math.floor(x)
      const y0 = Math.floor(y)
      const x1 = Math.min(gw - 1, x0 + 1)
      const y1 = Math.min(gh - 1, y0 + 1)
      const fx = x - x0
      const fy = y - y0
      const h00 = heights[y0 * gw + x0]
      const h10 = heights[y0 * gw + x1]
      const h01 = heights[y1 * gw + x0]
      const h11 = heights[y1 * gw + x1]

      const h00v = isNaN(h00) ? 0 : h00
      const h10v = isNaN(h10) ? 0 : h10
      const h01v = isNaN(h01) ? 0 : h01
      const h11v = isNaN(h11) ? 0 : h11

      const result = (h00v * (1 - fx) + h10v * fx) * (1 - fy) + (h01v * (1 - fx) + h11v * fx) * fy
      return isNaN(result) ? 0 : result
    }
  }

  _runReveal(jobId) {
    this.revealPlayedFor = jobId
    this.transitioning = true
    this.orbit.enabled = false
    this.fly.enabled = false

    const dur = this.caps.reveal === 'full' ? 3200 : 1800
    const camMove = this.caps.reveal === 'full'
    const startPos = camMove
      ? this.orbitHome.clone().add(new THREE.Vector3(0, this.R * 0.25, 0))
      : this.orbitHome.clone()
    const endPos = this.orbitHome.clone()
    // Terrain emerges from darkness: exposure ramps with reveal progress.
    const baseExposure = this.renderer.toneMappingExposure
    this.renderer.toneMappingExposure = baseExposure * 0.04
    const t0 = performance.now()

    const finalize = (reason) => {
      if (this.disposed) return
      this.applyZScaleImmediate(this.zScale, 1, true)
      this.renderer.toneMappingExposure = baseExposure
      this.camera.position.copy(this.orbitHome)
      this.camera.lookAt(this.orbitTarget)
      this.transitioning = false
      this._settle()
      this.onRevealProgress(this.vertexCount, true)
      this._revealRaf = 0
    }

    // frame is declared in the outer scope so the closure can mutate it.
    let frame = 0
    const tick = () => {
      if (this.disposed) {
        this._revealRaf = 0
        return
      }
      if (this.contextLost) {
        // Pause until restore; do not finalize yet.
        this._revealRaf = requestAnimationFrame(tick)
        return
      }
      if (document.hidden) {
        finalize('tab hidden')
        return
      }
      const raw = Math.min(1, (performance.now() - t0) / dur)
      const k = easeInOutCubic(raw)
      const disp = easeInOutBack(raw)
      frame++
      const needNormals = frame % 6 === 0 || raw >= 1
      this.applyZScaleImmediate(this.zScale, disp, needNormals)
      this.renderer.toneMappingExposure = baseExposure * (0.04 + 0.96 * k)
      if (camMove) {
        this.camera.position.lerpVectors(startPos, endPos, k)
        this.camera.lookAt(this.orbitTarget)
      }
      this.onRevealProgress(Math.floor(k * this.vertexCount), false)
      if (raw < 1) {
        this._revealRaf = requestAnimationFrame(tick)
      } else {
        finalize('done')
      }
    }
    try {
      if (camMove) {
        this.camera.position.copy(startPos)
        this.camera.lookAt(this.orbitTarget)
      }
      this._revealRaf = requestAnimationFrame(tick)
    } catch (exc) {
      console.error('[TerrainViewer] reveal start failed:', exc)
      finalize('exception')
    }
  }

  _settle() {
    if (this.mode === 'orbit') {
      this.orbit.enabled = true
      this.orbit.update()
    }
  }

  applyZScaleImmediate(scale, dispFactor = 1, recomputeNormals = true) {
    this.invalidate?.()
    if (this.disposed || !this.mesh) return
    const pos = this.mesh.geometry.attributes.position
    let minY = Infinity, maxY = -Infinity
    for (let i = 0; i < pos.count; i++) {
      const h = this.baseHeights[i]
      const y = (isNaN(h) || !isFinite(h) ? 0 : h) * scale * dispFactor
      pos.setY(i, y)
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    pos.needsUpdate = true
    // Building massing lives in the same normalized-height space, so it
    // rides exaggeration and the reveal displacement exactly.
    if (this.structGroup) this.structGroup.scale.y = scale * dispFactor
    this.mesh.geometry.boundingSphere = null
    if (recomputeNormals) this.mesh.geometry.computeVertexNormals()
  }

  setZScale(target, animate = true) {
    if (this.disposed) return
    const from = this.zScale
    const to = target
    if (from === to && !this._zAnim) return
    if (this._zAnim) cancelAnimationFrame(this._zAnim)
    this._zAnim = 0
    this.zScale = to
    if (!animate || this.reducedMotion || this.tier === 'low') {
      this.applyZScaleImmediate(to, 1)
      return
    }
    const t0 = performance.now()
    const dur = 400
    const stepFn = () => {
      if (this.disposed) {
        this._zAnim = 0
        return
      }
      if (this.contextLost) {
        this._zAnim = 0
        return
      }
      const raw = Math.min(1, (performance.now() - t0) / dur)
      const k = easeInOutCubic(raw)
      this.zScale = from + (to - from) * k
      this.applyZScaleImmediate(this.zScale, 1)
      if (raw < 1) this._zAnim = requestAnimationFrame(stepFn)
      else this._zAnim = 0
    }
    stepFn()
  }

  setMode(next) {
    if (this.disposed) return
    if (!this.mesh || next === this.mode || this.transitioning) return
    this.stopTour(true)
    const ms = this.caps.modeTransitionMs
    this.fly.stop()
    this.fly.releaseLock()
    if (ms <= 0 || this.reducedMotion) {
      this.mode = next
      this._enableMode(next)
      return
    }
    this.transitioning = true
    this.orbit.enabled = false
    this.fly.enabled = false
    const startPos = this.camera.position.clone()
    const startQ = this.camera.quaternion.clone()
    let endPos
    let endLook
    if (next === 'fly') {
      const dir = new THREE.Vector3().subVectors(this.orbit.target, startPos).normalize()
      endPos = this.orbit.target.clone().addScaledVector(dir, -this.R * 0.4)
      endPos.y = this.terrainHeightAt(endPos.x, endPos.z) + this.R * 0.15 + 25
      endLook = this.orbit.target.clone()
    } else {
      endPos = this.orbitHome.clone()
      endLook = this.orbitTarget.clone()
    }
    const t0 = performance.now()
    const stepFn = () => {
      if (this.disposed) return
      const raw = Math.min(1, (performance.now() - t0) / ms)
      const k = easeInOutCubic(raw)
      this.camera.position.lerpVectors(startPos, endPos, k)
      const m = new THREE.Matrix4().lookAt(this.camera.position, endLook, new THREE.Vector3(0, 1, 0))
      const q = new THREE.Quaternion().setFromRotationMatrix(m)
      this.camera.quaternion.slerpQuaternions(startQ, q, k)
      this.invalidate()
      if (raw < 1) this.modeFrame = requestAnimationFrame(stepFn)
      else {
        this.mode = next
        this.transitioning = false
        this._enableMode(next)
      }
    }
    stepFn()
  }

  _enableMode(next) {
    this.invalidate?.()
    if (next === 'orbit') {
      this.fly.enabled = false
      this.orbit.target.copy(this.orbitTarget)
      this.orbit.enabled = true
      this.orbit.update()
    } else {
      this.orbit.enabled = false
      this.fly.speed = this.R * 0.045
      this.fly.enabled = true
      this.fly.velocity.set(0, 0, 0)
      this.fly.setFromCamera()
    }
  }

  terrainHeightAt(wx, wz) {
    if (this.disposed || !this.samplerFn) return 0
    const sx = this.sx || 1
    const sy = this.sy || 1
    const u = wx / sx + (this.gridW - 1) / 2
    const v = wz / sy + (this.gridH - 1) / 2
    return this.samplerFn(u, v)
  }

  _pick(e) {
    if (this.disposed || !this.mesh) return null
    const rect = this.dom.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.probeRay.setFromCamera(ndc, this.camera)
    const hits = this.probeRay.intersectObject(this.mesh, false)
    return hits.length ? hits[0] : null
  }

  _onPointerMove(e) {
    if (this.disposed) return
    if (this.transitioning || !this.mesh) return
    if (this.mode === 'fly' && this.fly.locked) return
    if (e.buttons) return
    const now = performance.now()
    if (now - this.lastProbeAt < 30) return
    this.lastProbeAt = now
    if (!this.probePending) {
      this.probePending = true
      this.probeFrame = requestAnimationFrame(() => {
        this.probePending = false
        if (this.disposed) return
        const hit = this._pick(e)
        if (hit) {
          this.onProbe({
            x: e.clientX,
            y: e.clientY,
            height: hit.point.y,
            ground: this.terrainHeightAt(hit.point.x, hit.point.z),
          })
        } else {
          this.onProbe(null)
        }
      })
    }
  }

  _onPointerUp(e) {
    if (this.disposed) return
    if (this.transitioning || !this.mesh) return
    if (this.mode === 'fly' && !this.fly.locked) {
      try {
        this.fly.requestLock()
      } catch {
        /* pointer lock requires gesture */
      }
      return
    }
    if (this.downInfo) {
      const moved = Math.hypot(e.clientX - this.downInfo.x, e.clientY - this.downInfo.y)
      const dt = performance.now() - this.downInfo.t
      this.downInfo = null
      if (moved > 5 || dt > 400) return
    }
    const hit = this._pick(e)
    if (!hit) return
    if (this.mode === 'fly' && this.fly.locked) return
    this.measurePts.push({ x: hit.point.x, y: hit.point.y, z: hit.point.z })
    if (this.measurePts.length > 2) this.measurePts = [this.measurePts[2]]
    this._updateMeasureLine()
    if (this.measurePts.length === 2) {
      const [a, b] = this.measurePts
      const dh = Math.abs(a.y - b.y)
      const dist = Math.hypot(b.x - a.x, b.z - a.z)
      const midScreen = this._worldToScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 4, z: (a.z + b.z) / 2 })
      this.onMeasure(midScreen ? { ...midScreen, dh, dist } : null)
    } else {
      this.onMeasure(null)
    }
  }

  _worldToScreen(p) {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera)
    if (v.z > 1) return null
    const rect = this.dom.getBoundingClientRect()
    return {
      x: rect.left + ((v.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - v.y) / 2) * rect.height,
    }
  }

  _updateMeasureLine() {
    this.invalidate?.()
    if (this.measureGroup) {
      this.scene.remove(this.measureGroup)
      this.measureGroup.traverse(o => {
        o.geometry?.dispose()
        o.material?.dispose()
      })
      this.measureGroup = null
    }
    if (!this.measurePts.length) return
    this.measureGroup = new THREE.Group()
    for (const p of this.measurePts) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(2, this.R * 0.004), 10, 10),
        new THREE.MeshBasicMaterial({ color: '#4fd9c4' }),
      )
      m.position.set(p.x, p.y + this.R * 0.006, p.z)
      this.measureGroup.add(m)
    }
    if (this.measurePts.length === 2) {
      const [a, b] = this.measurePts
      const lift = this.R * 0.006
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(a.x, a.y + lift, a.z),
        new THREE.Vector3(b.x, b.y + lift, b.z),
      ])
      this.measureGroup.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#4fd9c4' })))
    }
    this.scene.add(this.measureGroup)
  }

  clearMeasure() {
    this.measurePts = []
    this._updateMeasureLine()
    this.onMeasure(null)
  }

  _onKey = (e) => {
    if (e.key === 'Escape') this.clearMeasure()
  }

  // Share the existing displaced geometry. The contour pass follows the
  // camera and masked cells without a second canvas, context or height grid.
  setIsolines(on) {
    if (!this.mesh) return
    if (on && !this.contours) {
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: { peak: { value: 1 } },
        vertexShader: `
          varying float height;
          uniform float peak;
          void main() {
            height = position.y * 15.0 / peak;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          varying float height;
          void main() {
            float width = max(fwidth(height), 0.0001);
            float d = abs(fract(height) - 0.5);
            float alpha = (1.0 - smoothstep(0.0, width, d)) * (1.0 - smoothstep(0.3, 0.9, width));
            gl_FragColor = vec4(0.38, 0.93, 1.0, alpha * 0.85);
          }`,
      })
      this._ownedMaterials.add(material)
      this.contours = new THREE.Mesh(this.mesh.geometry, material)
      this.mesh.add(this.contours)
    }
    if (this.contours) this.contours.visible = on
    this.invalidate()
  }

  _applyMaterial() {
    this.invalidate?.()
    const base = { rgb: this.matTexture, elevation: this.matElev, hybrid: this.matHybrid, wire: this.matWire }[this.colorMode] || this.matTexture
    this.matCurrent = this.slopeOn && this.matSlope ? this.matSlope : base
    if (!this.mesh) return
    this.mesh.material = this.matCurrent
  }

  setColorMode(mode) {
    if (!['rgb', 'elevation', 'hybrid', 'wire'].includes(mode)) return
    this.colorMode = mode
    this._applyMaterial()
  }

  setSlopeView(on) {
    this.slopeOn = !!on
    if (!this.mesh) return
    this._applyMaterial()
  }

  setHillshade(on) {
    this._applyHillshade(on)
  }

  resetView() {
    if (this.disposed) return
    if (this.mode === 'fly') {
      this.setMode('orbit')
    } else {
      this.orbit.target.copy(this.orbitTarget)
      this.camera.position.copy(this.orbitHome)
      this.orbit.update()
    }
  }

  getOrientation() {
    if (this.mode === 'fly') {
      return { heading: this.fly.getHeading(), speed: this.fly.getSpeed() }
    }
    const az = this.orbit.getAzimuthalAngle()
    let deg = (-az * 180) / Math.PI + 180
    deg = ((deg % 360) + 360) % 360
    return { heading: deg, speed: 0 }
  }

  getScaleBar() {    // Display-only scale estimate from the current orbit framing.
    if (this.disposed || !this.mesh || !this.orbitTarget) return null
    const hPx = this.container.clientHeight || 1
    const dist = this.camera.position.distanceTo(this.orbit.target)
    const worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5)) / Math.max(1, hPx)
    const targetPx = 110
    const raw = worldPerPx * targetPx
    const val = niceScale(raw)
    const unit = this.worldInfo?.unit || 'rel'
    const label = formatScale(val, unit)
    return { label, px: Math.max(36, (val / Math.max(worldPerPx, 1e-9))) }
  }

  getCamRange() {
    // Honest camera-to-focus distance in world units (m when metric).
    if (this.disposed || !this.mesh || !this.orbitTarget) return null
    const dist = this.camera.position.distanceTo(this.orbit.target)
    const unit = this.worldInfo?.unit || 'rel'
    return { dist, label: formatScale(dist, unit) }
  }

  flyTo(pos, target, dur = 900) {
    if (this.disposed || !this.mesh) return
    if (this.reducedMotion || dur <= 0) {
      this.camera.position.copy(pos)
      this.orbit.target.copy(target)
      this.camera.lookAt(target)
      this.orbit.update()
      return
    }
    cancelAnimationFrame(this.flightFrame)
    const p0 = this.camera.position.clone()
    const t0 = this.orbit.target.clone()
    const start = performance.now()
    const step = (now) => {
      if (this.disposed) return
      const k = Math.min(1, (now - start) / dur)
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
      this.camera.position.lerpVectors(p0, pos, e)
      this.orbit.target.lerpVectors(t0, target, e)
      this.camera.lookAt(this.orbit.target)
      this.orbit.update()
      if (k < 1) this.flightFrame = requestAnimationFrame(step)
    }
    this.flightFrame = requestAnimationFrame(step)
  }

  setPreset(name) {
    if (this.disposed || !this.mesh || !this.orbitTarget) return
    if (this.mode === 'fly') return
    const T = this.orbitTarget.clone()
    const d = Math.max(this.R * 1.1, 10)
    const h = Math.max(this.R * 0.9, 10)
    const P = {
      top: [new THREE.Vector3(T.x, T.y + d * 1.35, T.z + 0.001), T],
      north: [new THREE.Vector3(T.x, h * 0.55, T.z - d), T],
      south: [new THREE.Vector3(T.x, h * 0.55, T.z + d), T],
      east: [new THREE.Vector3(T.x + d, h * 0.55, T.z), T],
      west: [new THREE.Vector3(T.x - d, h * 0.55, T.z), T],
      iso: [this.orbitHome.clone(), T],
    }[name]
    if (!P) return
    this.stopTour()
    this.flyTo(P[0], P[1])
  }

  // ---- auto flythrough tour (display motion; data untouched) ----
  startTour(speed = 1) {
    this.invalidate?.()
    if (this.disposed || !this.mesh || this.mode === 'fly') return
    this.stopTour(true)
    this.tour = { angle: Math.atan2(this.camera.position.x - this.orbitTarget.x, this.camera.position.z - this.orbitTarget.z), speed }
    this.orbit.enabled = false
    this.onTourChange?.(true)
  }

  pauseTour() {
    if (this.tour) {
      this.tour.paused = true
      this.onTourChange?.(true)
    }
  }

  resumeTour() {
    this.invalidate?.()
    if (this.tour) {
      this.tour.paused = false
      this.onTourChange?.(true)
    }
  }

  stopTour(silent) {
    if (!this.tour) return
    this.tour = null
    if (this.mode === 'orbit' && !this.transitioning) {
      this.orbit.enabled = true
      this.orbit.update()
    }
    if (!silent) this.onTourChange?.(false)
  }

  setTourSpeed(speed) {
    if (this.tour) this.tour.speed = speed
  }

  _tourTick(dt) {
    const t = this.tour
    if (!t || t.paused || this.disposed || !this.mesh) return
    t.angle += dt * 0.14 * (t.speed || 1)
    const r = Math.max(this.R * 0.62, 20)
    const x = this.orbitTarget.x + Math.sin(t.angle) * r
    const z = this.orbitTarget.z + Math.cos(t.angle) * r
    const ground = this.terrainHeightAt(x, z)
    const y = Math.max(ground + Math.max(this.R * 0.16, 14), this.orbitTarget.y + 8)
    this.camera.position.set(x, y, z)
    this.camera.lookAt(this.orbitTarget)
  }

  screenshot() {
    this.renderer.render(this.scene, this.camera)
    return this.dom.toDataURL('image/png')
  }

  draw(dt) {
    if (this.contours) this.contours.material.uniforms.peak.value = Math.max(0.001, this.worldInfo.peakH * this.zScale)
    if (this.tour) this._tourTick(dt)
    else if (this.mode === 'orbit' && this.orbit.enabled) this.orbit.update()
    if (this.mode === 'fly' && this.fly.enabled) this.fly.update(dt)
    if (this.skyMesh) this.skyMesh.position.copy(this.camera.position)
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    this.stopRendering()
    this.listeners.abort()
    this.sun.shadow.dispose()
    this.stopTour(true)
    if (this._revealRaf) {
      cancelAnimationFrame(this._revealRaf)
      this._revealRaf = 0
    }
    if (this._zAnim) {
      cancelAnimationFrame(this._zAnim)
      this._zAnim = 0
    }
    if (this.ro) {
      this.ro.disconnect()
      this.ro = null
    }
    if (this._onContextLost) this.dom.removeEventListener('webglcontextlost', this._onContextLost)
    if (this._onContextRestored) this.dom.removeEventListener('webglcontextrestored', this._onContextRestored)
    window.removeEventListener('keydown', this._onKey)
    cancelAnimationFrame(this.flightFrame)
    cancelAnimationFrame(this.modeFrame)
    cancelAnimationFrame(this.probeFrame)
    this.measurePts = []
    this._updateMeasureLine()
    this.fly.dispose()
    this.orbit.dispose()
    this._disposePriorResources()
    if (this.skyMesh && this.skyMesh.material) this.skyMesh.material.dispose()
    this.skyMesh?.geometry.dispose()
    this.skyMesh = null
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.dom.remove()
  }
}

function statsMax(arr) {
  let mx = -Infinity
  for (let i = 0; i < arr.length; i += 7) if (arr[i] > mx) mx = arr[i]
  return mx
}
