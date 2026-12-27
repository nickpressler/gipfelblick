import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ProbeInfo, SurfaceStyle, TerrainPayload, TerrainSurface } from '../types';
import { DETAIL_TILES } from './terrainArt';
import { utm32ToLonLat } from './geo';

const WORLD = 10;
const HALF = WORLD / 2;
const SLAB_DEPTH = 0.36;
const BASE_Y = -SLAB_DEPTH;
const FOV = 32;
const DEFAULT_THETA = 0.6;
const DEFAULT_POLAR = 0.96;
const MIN_POLAR = 0.24;
const MAX_POLAR = 1.38;
const MARKER_LIME = 0xd9f36b;
const MARKER_CLAY = 0xffb26b;
// Press and hold the ground to move the orbit point and the rendered area there.
const HOLD_MS = 520;
const HOLD_SLOP = 8;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export interface TerrainSceneCallbacks {
  onProbe: (probe: ProbeInfo | null) => void;
  onOutsidePick: () => void;
  onUserInteract: () => void;
  onAzimuth: (angleDeg: number) => void;
  /** A click on the ground: move the rendered area to this spot. */
  onRecenter?: (info: { lat: number; lon: number; height: number }) => void;
  /** Ground point under the centre of the view (for the centre target), or null when none. */
  onCenterSpot?: (info: { lat: number; lon: number; height: number } | null) => void;
}

type FitMode = 'initial' | 'preserve' | 'keep' | 'reset';

interface CameraFly {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  start: number;
  duration: number;
  started: boolean;
}

interface RiseAnimation {
  start: number;
  duration: number;
  fromScale: number;
}

interface ProbeState extends ProbeInfo {
  world: THREE.Vector3;
}

interface DetailEntry {
  col: number;
  row: number;
  group: THREE.Group;
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
  material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
}

function makePin(color: number, stemHeight: number): THREE.Group {
  const group = new THREE.Group();
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0x0b211b, toneMapped: false });
  const brightMat = new THREE.MeshBasicMaterial({ color, toneMapped: false });

  const ringOutline = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.058, 8, 32), outlineMat);
  ringOutline.rotation.x = -Math.PI / 2;
  ringOutline.position.y = 0.028;
  group.add(ringOutline);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.028, 8, 32), brightMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.032;
  group.add(ring);

  const stemOutline = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, stemHeight, 6), outlineMat);
  stemOutline.position.y = stemHeight / 2 + 0.02;
  group.add(stemOutline);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, stemHeight, 6), brightMat);
  stem.position.y = stemHeight / 2 + 0.02;
  group.add(stem);

  const headOutline = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 12), outlineMat);
  headOutline.position.y = stemHeight + 0.08;
  group.add(headOutline);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.078, 16, 12), brightMat);
  head.position.y = stemHeight + 0.08;
  group.add(head);

  return group;
}

export class TerrainScene {
  private container: HTMLElement;
  private callbacks: TerrainSceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private hemiLight: THREE.HemisphereLight;
  private dirLight: THREE.DirectionalLight;

  private modelGroup: THREE.Group;
  private shadowPlane: THREE.Mesh;
  private plinthMesh: THREE.Mesh;
  private topMesh: THREE.Mesh | null = null;
  private wallsMesh: THREE.Mesh | null = null;
  private monumentMesh: THREE.Mesh | null = null;
  private topGeometry: THREE.BufferGeometry | null = null;
  private wallGeometry: THREE.BufferGeometry | null = null;

  private materialAerial: THREE.MeshBasicMaterial;
  private materialShaded: THREE.MeshStandardMaterial;
  private monumentMaterial: THREE.MeshBasicMaterial;
  private monumentTexture: THREE.CanvasTexture | null = null;
  private monumentCanvas: HTMLCanvasElement | null = null;
  private monumentsVisible = false;
  private wallMaterial: THREE.MeshStandardMaterial;
  private plinthMaterial: THREE.MeshStandardMaterial;
  private shadowMaterial: THREE.ShadowMaterial;

  private textures: Partial<Record<TerrainSurface, THREE.CanvasTexture>> = {};
  private detailEntries: Partial<Record<SurfaceStyle, DetailEntry[]>> = {};
  private shownStyle: TerrainSurface | null = null;
  private style: TerrainSurface = 'aerial';
  private payload: TerrainPayload | null = null;
  private exaggeration = 1;
  private heightScale = 1;
  private worldYMax = 0;
  private fitDistance = 30;

  private focusMarker: THREE.Group;
  private probeMarker: THREE.Group;
  private probeData: ProbeState | null = null;
  private probeLabelEl: HTMLElement | null = null;
  private centerProbeEnabled = false;
  private centerProbeAt = 0;
  private centerProbeArmed = false;
  private lastCenterProbe: { lat: number; lon: number; height: number } | null = null;

  private width = 1;
  private height = 1;
  private reserveRightPx = 0;
  private spin = false;
  private dirty = true;
  private disposed = false;
  private raf = 0;
  private lastTime = 0;
  private cameraFly: CameraFly | null = null;
  private rise: RiseAnimation | null = null;
  private pointerDown: { x: number; y: number; t: number; id: number } | null = null;
  private lastClick: { x: number; y: number; t: number } | null = null;
  private holdTimer: number | null = null;
  private holdFired = false;
  private activePointers = new Set<number>();
  private resizeObserver: ResizeObserver;
  private reducedMotion: boolean;
  private lastAzimuth = 9999;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  constructor(container: HTMLElement, callbacks: TerrainSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // The land and the light never move on their own, so draw the shadow map only when the
    // model changes instead of on every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    const canvas = this.renderer.domElement;
    canvas.className = 'webgl-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 220);
    this.camera.position.set(8, 9, 13);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.62;
    this.controls.zoomSpeed = 0.82;
    // Zoom towards the pointer and allow close-ups, so small earthworks can fill the view.
    this.controls.zoomToCursor = true;
    this.controls.minPolarAngle = MIN_POLAR;
    this.controls.maxPolarAngle = MAX_POLAR;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 60;
    this.controls.autoRotateSpeed = 0.5;
    this.controls.target.set(0, 0.6, 0);
    this.controls.update();

    this.hemiLight = new THREE.HemisphereLight(0xfff8ea, 0x1c2e29, 1.75);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff2dc, 2.3);
    this.dirLight.position.set(-7, 13, -5);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.left = -9;
    this.dirLight.shadow.camera.right = 9;
    this.dirLight.shadow.camera.top = 9;
    this.dirLight.shadow.camera.bottom = -9;
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 40;
    this.dirLight.shadow.bias = -0.0008;
    this.dirLight.shadow.normalBias = 0.03;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    this.materialAerial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.materialShaded = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0,
    });
    // A transparent layer that follows the land surface: official monument overlays sit just
    // above the base texture and the sharp tiles, without changing either of them.
    this.monumentMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    this.wallMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    this.plinthMaterial = new THREE.MeshStandardMaterial({ color: 0x081914, roughness: 0.9, metalness: 0 });
    this.shadowMaterial = new THREE.ShadowMaterial({ color: 0x04120e, opacity: 0.34 });

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    this.shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), this.shadowMaterial);
    this.shadowPlane.rotation.x = -Math.PI / 2;
    this.shadowPlane.position.y = BASE_Y - 0.105;
    this.shadowPlane.receiveShadow = true;
    this.scene.add(this.shadowPlane);

    this.plinthMesh = new THREE.Mesh(
      new THREE.BoxGeometry(WORLD + 0.24, 0.085, WORLD + 0.24),
      this.plinthMaterial,
    );
    this.plinthMesh.position.y = BASE_Y - 0.0425;
    this.plinthMesh.castShadow = true;
    this.plinthMesh.receiveShadow = true;
    this.modelGroup.add(this.plinthMesh);

    this.focusMarker = makePin(MARKER_LIME, 0.5);
    this.focusMarker.visible = false;
    this.scene.add(this.focusMarker);

    this.probeMarker = makePin(MARKER_CLAY, 0.24);
    this.probeMarker.visible = false;
    this.scene.add(this.probeMarker);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    this.controls.addEventListener('start', this.onControlsStart);
    this.controls.addEventListener('change', this.onControlsChange);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.handleResize();
    this.dirty = true;
    this.raf = requestAnimationFrame(this.tick);
  }

  // ——— Public API ———

  setTerrain(payload: TerrainPayload, keepView = false): void {
    const prev = this.payload;
    const hadTerrain = !!prev;
    const samePlace = hadTerrain && prev?.placeKey === payload.placeKey;
    // A quiet update is the same land with finer heights: keep the sharp tile textures.
    const quietRefine =
      hadTerrain && samePlace && keepView && payload.quiet === true && prev?.details === payload.details;
    this.payload = payload;
    this.cancelHold();

    this.clearProbeInternal();
    this.lastCenterProbe = null;
    this.centerProbeArmed = this.centerProbeEnabled;
    this.clearMeshes();
    if (quietRefine) {
      for (const style of ['aerial', 'lidar', 'historic', 'heights'] as TerrainSurface[]) {
        const canvas = payload.textures[style];
        const existing = this.textures[style];
        if (!canvas) {
          if (existing) {
            existing.dispose();
            delete this.textures[style];
          }
          continue;
        }
        if (!existing || existing.image !== canvas) {
          existing?.dispose();
          this.textures[style] = this.createTexture(canvas);
        }
      }
    } else {
      this.clearDetails();
      this.disposeTextures();
      for (const style of ['aerial', 'lidar', 'historic', 'heights'] as TerrainSurface[]) {
        const canvas = payload.textures[style];
        if (canvas) this.textures[style] = this.createTexture(canvas);
      }
    }

    this.updateHeightScale();
    this.buildTopAndWalls();
    this.applyMaterial();
    if (quietRefine) {
      for (const style of ['aerial', 'lidar', 'historic'] as SurfaceStyle[]) {
        const list = this.detailEntries[style];
        if (list) for (const entry of list) this.updateTileGeometry(entry, entry.col, entry.row);
      }
    }
    this.syncDetail();
    this.updateFocusMarker();
    this.focusMarker.visible = false;
    this.renderer.shadowMap.needsUpdate = true;

    if (keepView && hadTerrain) {
      // The land moved under the camera after a click: show it at once, without the rise.
      this.modelGroup.scale.y = 1;
      this.rise = null;
    } else {
      this.modelGroup.scale.y = 0.42;
      this.rise = {
        start: performance.now() + (this.reducedMotion ? 0 : 180),
        duration: this.reducedMotion ? 40 : 780,
        fromScale: 0.42,
      };
    }

    const mode: FitMode = !hadTerrain ? 'initial' : keepView ? 'keep' : samePlace ? 'preserve' : 'reset';
    this.fitCamera(mode, hadTerrain && !this.reducedMotion && mode !== 'keep');
    if (keepView && hadTerrain) {
      this.focusMarker.visible = true;
      this.updateFocusMarker();
    }
    this.dirty = true;
  }

  setStyle(style: TerrainSurface): void {
    if (this.style === style) return;
    this.style = style;
    this.applyMaterial();
    this.syncDetail();
  }

  /** Show or hide the monument overlay, and use a new overlay image when the area changed. */
  setMonumentOverlay(canvas: HTMLCanvasElement | null, visible: boolean): void {
    this.monumentsVisible = visible;
    if (canvas !== this.monumentCanvas) {
      this.monumentCanvas = canvas;
      this.monumentTexture?.dispose();
      this.monumentTexture = canvas ? this.createTexture(canvas) : null;
      this.monumentMaterial.map = this.monumentTexture;
      this.monumentMaterial.needsUpdate = true;
    }
    if (this.monumentMesh) {
      this.monumentMesh.visible = visible && !!this.monumentTexture;
    }
    this.dirty = true;
  }

  /** Pick up textures that were built after the terrain loaded (lazy surface loading). */
  syncTextures(): void {
    const payload = this.payload;
    if (!payload) return;
    let changed = false;
    for (const style of ['aerial', 'lidar', 'historic', 'heights'] as TerrainSurface[]) {
      const canvas = payload.textures[style];
      if (!canvas) continue;
            const existing = this.textures[style];
      if (existing && existing.image === canvas) continue;

      existing?.dispose();
      this.textures[style] = this.createTexture(canvas);
      changed = true;
    }
    if (changed) this.applyMaterial();
    this.syncDetail();
  }

  setExaggeration(value: number): void {
    if (Math.abs(value - this.exaggeration) < 1e-6) return;
    this.exaggeration = value;
    if (!this.payload) return;

    this.clearProbeInternal();
    this.clearMeshes();
    this.updateHeightScale();
    this.buildTopAndWalls();
    this.applyMaterial();
    this.updateFocusMarker();
    this.focusMarker.visible = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.modelGroup.scale.y = 0.7;
    this.rise = {
      start: performance.now() + 20,
      duration: this.reducedMotion ? 40 : 460,
      fromScale: 0.7,
    };
    this.fitCamera('preserve', !this.reducedMotion);
  }

  setSpin(spin: boolean): void {
    if (this.spin === spin) return;
    this.spin = spin;
    this.controls.autoRotate = spin;
    this.dirty = true;
  }

  setReserveRight(px: number): void {
    if (Math.abs(this.reserveRightPx - px) < 1) return;
    this.reserveRightPx = px;
    this.applyViewOffset();
    if (this.payload) this.fitCamera('preserve', false);
    this.dirty = true;
  }

  setProbeLabelElement(el: HTMLElement | null): void {
    this.probeLabelEl = el;
    this.updateProbeLabelPosition();
  }

  clearProbe(): void {
    this.clearProbeInternal();
  }

  /** Place the probe card again after its content changed height. */
  refreshProbeLabel(): void {
    this.updateProbeLabelPosition();
    this.dirty = true;
  }

  /** Show or hide live data for the ground under the centre of the view. */
  setCenterProbeEnabled(enabled: boolean): void {
    if (this.centerProbeEnabled === enabled) return;
    this.centerProbeEnabled = enabled;
    this.lastCenterProbe = null;
    this.centerProbeArmed = enabled;
    if (!enabled) this.callbacks.onCenterSpot?.(null);
    this.dirty = true;
  }

  resetView(animated = true): void {
    if (!this.payload) return;
    this.fitCamera('reset', animated && !this.reducedMotion);
  }

  rotateBy(radians: number): void {
    this.changeSpherical((sph) => {
      sph.theta += radians;
    });
  }

  tiltBy(radians: number): void {
    this.changeSpherical((sph) => {
      sph.phi += radians;
    });
  }

  zoomBy(factor: number): void {
    this.changeSpherical((sph) => {
      sph.radius *= factor;
    });
  }

  probeCenter(): void {
    if (!this.payload || this.rise) return;
    this.raycaster.setFromCamera(this.ndc.set(0, 0), this.camera);
    this.pickFromRay();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelHold();
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.controls.removeEventListener('start', this.onControlsStart);
    this.controls.removeEventListener('change', this.onControlsChange);
    this.controls.dispose();
    this.clearMeshes();
    this.clearDetails();
    this.disposeTextures();
    this.monumentTexture?.dispose();
    this.monumentTexture = null;
    this.monumentCanvas = null;
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
    this.materialAerial.dispose();
    this.materialShaded.dispose();
    this.monumentMaterial.dispose();
    this.hemiLight.dispose();
    this.dirLight.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  // ——— Geometry & materials ———

  private updateHeightScale(): void {
    if (!this.payload) return;
    const { heights } = this.payload;
    this.heightScale = (WORLD / heights.bounds.areaMeters) * this.exaggeration;
    this.worldYMax = (heights.max - heights.min) * this.heightScale;
  }

  private createTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
  }

  private disposeTextures(): void {
    for (const key of Object.keys(this.textures) as TerrainSurface[]) {
      this.textures[key]?.dispose();
      delete this.textures[key];
    }
  }

  private clearMeshes(): void {
    if (this.monumentMesh) {
      this.modelGroup.remove(this.monumentMesh);
      this.monumentMesh = null;
    }
    if (this.topMesh) {
      this.modelGroup.remove(this.topMesh);
      this.topMesh = null;
    }
    if (this.wallsMesh) {
      this.modelGroup.remove(this.wallsMesh);
      this.wallsMesh = null;
    }
    this.topGeometry?.dispose();
    this.topGeometry = null;
    this.wallGeometry?.dispose();
    this.wallGeometry = null;
  }

  // ——— Sharp tile overlays ———

  /** Drop every sharp tile mesh and its texture (used when the land itself changes). */
  private clearDetails(): void {
    for (const style of ['aerial', 'lidar', 'historic'] as SurfaceStyle[]) {
      const list = this.detailEntries[style];
      if (!list) continue;
      for (const entry of list) {
        this.modelGroup.remove(entry.group);
        entry.mesh.geometry.dispose();
        entry.material.dispose();
        entry.texture.dispose();
      }
      delete this.detailEntries[style];
    }
  }

  private syncDetailVisibility(): void {
    const shown =
      this.shownStyle === 'aerial' || this.shownStyle === 'lidar' || this.shownStyle === 'historic'
        ? this.shownStyle
        : null;
    for (const style of ['aerial', 'lidar', 'historic'] as SurfaceStyle[]) {
      const list = this.detailEntries[style];
      if (!list) continue;
      const visible = style === shown;
      for (const entry of list) entry.group.visible = visible;
    }
  }

  /** Build the patch of land under one sharp tile from the current height grid. */
  private updateTileGeometry(entry: DetailEntry, col: number, row: number): void {
    const payload = this.payload;
    if (!payload) return;
    const { heights } = payload;
    const n = heights.n;
    const last = n - 1;
    // Coarse and full grids can differ in size: take the grid span of this tile by rounding,
    // so the patch always covers the whole tile even when the grid does not divide evenly.
    const c0 = Math.round((col * last) / DETAIL_TILES);
    const c1 = Math.round(((col + 1) * last) / DETAIL_TILES);
    const r0 = Math.round((row * last) / DETAIL_TILES);
    const r1 = Math.round(((row + 1) * last) / DETAIL_TILES);
    const segC = c1 - c0;
    const segR = r1 - r0;
    const side = segC + 1;
    const rows = segR + 1;
    const stepWorld = WORLD / last;
    const grid = heights.grid;
    const minH = heights.min;
    const hs = this.heightScale;
    const positions = new Float32Array(side * rows * 3);
    const normals = new Float32Array(side * rows * 3);
    const uvs = new Float32Array(side * rows * 2);
    for (let r = 0; r < rows; r++) {
      const gr = r0 + r;
      for (let c = 0; c < side; c++) {
        const gc = c0 + c;
        const k = gr * n + gc;
        const p = (r * side + c) * 3;
        positions[p] = -HALF + gc * stepWorld;
        positions[p + 1] = (grid[k] - minH) * hs;
        positions[p + 2] = -HALF + gr * stepWorld;
        // Same smooth normal as the full land, so tile edges show no shading seam.
        const gcL = Math.max(gc - 1, 0);
        const gcR = Math.min(gc + 1, last);
        const grU = Math.max(gr - 1, 0);
        const grD = Math.min(gr + 1, last);
        const dyx = ((grid[gr * n + gcR] - grid[gr * n + gcL]) * hs) / ((gcR - gcL) * stepWorld);
        const dyz = ((grid[grD * n + gc] - grid[grU * n + gc]) * hs) / ((grD - grU) * stepWorld);
        const inv = 1 / Math.sqrt(dyx * dyx + 1 + dyz * dyz);
        normals[p] = -dyx * inv;
        normals[p + 1] = inv;
        normals[p + 2] = -dyz * inv;
        const u = (r * side + c) * 2;
        uvs[u] = c / segC;
        uvs[u + 1] = 1 - r / segR;
      }
    }
    const indices = new Uint32Array(segC * segR * 6);
    let ptr = 0;
    for (let r = 0; r < segR; r++) {
      for (let c = 0; c < segC; c++) {
        const a = r * side + c;
        const b = a + 1;
        const d = a + side;
        const e = d + 1;
        indices[ptr++] = a;
        indices[ptr++] = d;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = d;
        indices[ptr++] = e;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeBoundingSphere();
    entry.mesh.geometry.dispose();
    entry.mesh.geometry = geo;
  }

  /** Add sharp tiles that arrived since the last check, and show only the active surface's tiles. */
  private syncDetail(): void {
    const payload = this.payload;
    if (!payload) return;
    for (const style of ['aerial', 'lidar', 'historic'] as SurfaceStyle[]) {
      const detail = payload.details?.[style];
      if (!detail) continue;
      let list = this.detailEntries[style];
      if (!list) {
        list = [];
        this.detailEntries[style] = list;
      }
      const has = new Set(list.map((e) => `${e.col}:${e.row}`));
      for (const tile of detail.tiles) {
        const key = `${tile.col}:${tile.row}`;
        if (has.has(key)) continue;
        has.add(key);
        const texture = this.createTexture(tile.canvas);
        const material =
          style === 'lidar'
            ? new THREE.MeshStandardMaterial({
                map: texture,
                roughness: 0.96,
                metalness: 0,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2,
              })
            : new THREE.MeshBasicMaterial({
                map: texture,
                toneMapped: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2,
              });
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        const group = new THREE.Group();
        group.visible = false;
        group.add(mesh);
        this.modelGroup.add(group);
        const entry: DetailEntry = { col: tile.col, row: tile.row, group, mesh, texture, material };
        this.updateTileGeometry(entry, tile.col, tile.row);
        list.push(entry);
      }
    }
    this.syncDetailVisibility();
    this.dirty = true;
  }

  private buildTopAndWalls(): void {
    const payload = this.payload;
    if (!payload) return;
    const { heights } = payload;
    const n = heights.n;
    const grid = heights.grid;
    const minH = heights.min;
    const hs = this.heightScale;
    const step = WORLD / (n - 1);
    const last = n - 1;

    // Top surface: row 0 = north, column 0 = west.
    const positions = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    for (let row = 0; row < n; row++) {
      const z = -HALF + row * step;
      const v = 1 - row / last;
      for (let col = 0; col < n; col++) {
        const k = row * n + col;
        const p = k * 3;
        positions[p] = -HALF + col * step;
        positions[p + 1] = (grid[k] - minH) * hs;
        positions[p + 2] = z;
        const u = k * 2;
        uvs[u] = col / last;
        uvs[u + 1] = v;
      }
    }

    const indices = new Uint32Array(last * last * 6);
    let ptr = 0;
    for (let row = 0; row < last; row++) {
      for (let col = 0; col < last; col++) {
        const a = row * n + col;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.topGeometry = geo;
    this.topMesh = new THREE.Mesh(geo, this.materialAerial);
    this.topMesh.castShadow = true;
    this.topMesh.receiveShadow = true;
    this.topMesh.frustumCulled = false;
    this.modelGroup.add(this.topMesh);

    // Side walls follow the actual edge heights so the model reads as a cut block of land.
    const topColor = new THREE.Color(0x1b4739);
    const bottomColor = new THREE.Color(0x091d17);
    const wPos: number[] = [];
    const wCol: number[] = [];

    const pushVertex = (x: number, y: number, z: number, top: boolean) => {
      wPos.push(x, y, z);
      const c = top ? topColor : bottomColor;
      wCol.push(c.r, c.g, c.b);
    };
    const addQuad = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
    ) => {
      pushVertex(ax, ay, az, true);
      pushVertex(bx, by, bz, true);
      pushVertex(bx, BASE_Y, bz, false);
      pushVertex(ax, ay, az, true);
      pushVertex(bx, BASE_Y, bz, false);
      pushVertex(ax, BASE_Y, az, false);
    };

    const yAt = (row: number, col: number) => (grid[row * n + col] - minH) * hs;

    for (let col = 0; col < last; col++) {
      const x0 = -HALF + col * step;
      const x1 = x0 + step;
      // North wall (row 0, z = -HALF)
      addQuad(x0, yAt(0, col), -HALF, x1, yAt(0, col + 1), -HALF);
      // South wall (row n-1, z = +HALF)
      addQuad(x0, yAt(last, col), HALF, x1, yAt(last, col + 1), HALF);
    }
    for (let row = 0; row < last; row++) {
      const z0 = -HALF + row * step;
      const z1 = z0 + step;
      // West wall (col 0, x = -HALF)
      addQuad(-HALF, yAt(row, 0), z0, -HALF, yAt(row + 1, 0), z1);
      // East wall (col n-1, x = +HALF)
      addQuad(HALF, yAt(row, last), z0, HALF, yAt(row + 1, last), z1);
    }

    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wCol, 3));
    wallGeo.computeVertexNormals();
    this.wallGeometry = wallGeo;
    this.wallsMesh = new THREE.Mesh(wallGeo, this.wallMaterial);
    this.wallsMesh.castShadow = true;
    this.wallsMesh.receiveShadow = true;
    this.wallsMesh.frustumCulled = false;
    this.modelGroup.add(this.wallsMesh);

    // The monument layer shares the land geometry and texture coordinates, so it follows every
    // hill, valley and exaggeration change exactly.
    this.monumentMesh = new THREE.Mesh(geo, this.monumentMaterial);
    this.monumentMesh.frustumCulled = false;
    this.monumentMesh.renderOrder = 3;
    this.monumentMesh.visible = this.monumentsVisible && !!this.monumentTexture;
    this.modelGroup.add(this.monumentMesh);
  }

  private applyMaterial(): void {
    if (!this.topMesh) {
      this.shownStyle = null;
      return;
    }
    const requested = this.style;
    const style: TerrainSurface = this.textures[requested]
      ? requested
      : this.textures.heights
        ? 'heights'
        : requested;

    if (style === 'aerial' || style === 'historic') {
      const tex = this.textures[style];
      if (!tex) {
        this.shownStyle = null;
        return;
      }
      if (this.materialAerial.map !== tex) {
        this.materialAerial.map = tex;
        this.materialAerial.needsUpdate = true;
      }
      this.topMesh.material = this.materialAerial;
    } else {
      const tex = this.textures[style] ?? this.textures.heights;
      if (!tex) {
        this.shownStyle = null;
        return;
      }
      if (this.materialShaded.map !== tex) {
        this.materialShaded.map = tex;
        this.materialShaded.needsUpdate = true;
      }
      this.topMesh.material = this.materialShaded;
    }
    this.shownStyle = style;
    this.syncDetailVisibility();
    this.dirty = true;
  }

  /** Uses the unscaled model coordinates; visual scale is applied by modelGroup.scale.y. */
  private surfaceY(x: number, z: number): number {
    return this.sampleHeightAtWorld(x, z).worldY;
  }

  private sampleGrid(col: number, row: number): number {
    const payload = this.payload!;
    const n = payload.heights.n;
    const last = n - 1;
    const c = clamp(col, 0, last);
    const r = clamp(row, 0, last);
    const c0 = Math.min(last - 1, Math.floor(c));
    const r0 = Math.min(last - 1, Math.floor(r));
    const fx = c - c0;
    const fy = r - r0;
    const grid = payload.heights.grid;
    const g00 = grid[r0 * n + c0];
    const g01 = grid[r0 * n + c0 + 1];
    const g10 = grid[(r0 + 1) * n + c0];
    const g11 = grid[(r0 + 1) * n + c0 + 1];
    return g00 + (g01 - g00) * fx + (g10 + (g11 - g10) * fx - (g00 + (g01 - g00) * fx)) * fy;
  }

  private sampleHeightAtWorld(x: number, z: number): { meters: number; worldY: number } {
    const payload = this.payload!;
    const n = payload.heights.n;
    const last = n - 1;
    const col = ((x + HALF) / WORLD) * last;
    const row = ((z + HALF) / WORLD) * last;
    const meters = this.sampleGrid(col, row);
    return { meters, worldY: (meters - payload.heights.min) * this.heightScale };
  }

  private sampleValidityAtWorld(x: number, z: number): boolean {
    const payload = this.payload!;
    const n = payload.heights.n;
    const last = n - 1;
    const c = clamp(((x + HALF) / WORLD) * last, 0, last);
    const r = clamp(((z + HALF) / WORLD) * last, 0, last);
    const c0 = Math.min(last - 1, Math.floor(c));
    const r0 = Math.min(last - 1, Math.floor(r));
    const fx = c - c0;
    const fy = r - r0;
    const m = payload.heights.validMask;
    const v = (row: number, col: number) => m[row * n + col];
    const top = v(r0, c0) + (v(r0, c0 + 1) - v(r0, c0)) * fx;
    const bottom = v(r0 + 1, c0) + (v(r0 + 1, c0 + 1) - v(r0 + 1, c0)) * fx;
    return top + (bottom - top) * fy >= 0.5;
  }

  private updateFocusMarker(): void {
    if (!this.payload) {
      this.focusMarker.visible = false;
      return;
    }
    const d = this.payload.heights;
    const fx = (d.pinUtmE - d.bounds.minE) / d.bounds.areaMeters;
    const fz = (d.bounds.maxN - d.pinUtmN) / d.bounds.areaMeters;
    const x = -HALF + clamp(fx, 0.015, 0.985) * WORLD;
    const z = -HALF + clamp(fz, 0.015, 0.985) * WORLD;
    this.focusMarker.position.set(x, this.surfaceY(x, z) + 0.02, z);
  }

  // ——— Camera ———

  private applyViewOffset(): void {
    const w = this.width;
    const h = this.height;
    // When the desktop settings dock floats on the right, move the model center left.
    const shift = this.reserveRightPx > 0 && w > 560 ? Math.min(this.reserveRightPx * 0.5, w * 0.22) : 0;
    if (shift > 0.5) {
      this.camera.setViewOffset(w + 2 * shift, h, 2 * shift, 0, w, h);
    } else {
      this.camera.clearViewOffset();
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  private computeFit(): { distance: number; targetY: number } {
    const yMax = Math.max(this.worldYMax, 0.05);
    const targetY = yMax * 0.36;
    const halfVert = Math.max(yMax - targetY, targetY - BASE_Y, 0.6) + 0.15;
    const radius = Math.sqrt(2 * HALF * HALF + halfVert * halfVert);
    const vFov = THREE.MathUtils.degToRad(FOV);
    const aspect = this.camera.aspect || 1;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const fov = Math.min(vFov, hFov);
    const distance = radius / Math.sin(fov / 2);
    return { distance, targetY };
  }

  private fitCamera(mode: FitMode, animated: boolean): void {
    if (!this.payload) return;
    const { distance, targetY } = this.computeFit();
    let theta = DEFAULT_THETA;
    let phi = DEFAULT_POLAR;
    let keptRadius: number | null = null;
    let keptTargetY: number | null = null;

    if (mode === 'preserve' || mode === 'keep') {
      const current = new THREE.Spherical().setFromVector3(
        new THREE.Vector3().subVectors(this.camera.position, this.controls.target),
      );
      theta = current.theta;
      phi = clamp(current.phi, MIN_POLAR, MAX_POLAR);
      if (mode === 'keep') {
        // The clicked spot is now the middle of the rendered land: orbit around it and keep
        // the same distance, so the view does not jump when the new area arrives.
        keptRadius = current.radius;
        keptTargetY = this.sampleHeightAtWorld(0, 0).worldY + 0.03;
      }
    }

    const target = new THREE.Vector3(0, keptTargetY ?? targetY, 0);
    const radius = keptRadius ?? distance;
    const sinPhi = Math.sin(phi);
    const toPos = new THREE.Vector3(
      target.x + radius * sinPhi * Math.sin(theta),
      target.y + radius * Math.cos(phi),
      target.z + radius * sinPhi * Math.cos(theta),
    );

    // The full model fits at `distance`. Let the camera come in far closer than that, down to a
    // single slope, while the wheel and pinch stop before the 2048 px texture turns to mush.
    this.fitDistance = distance;
    this.controls.minDistance = Math.max(1.8, distance * 0.065);
    this.controls.maxDistance = distance * 1.75;

    if (animated && !this.reducedMotion) {
      this.cameraFly = {
        fromPos: this.camera.position.clone(),
        toPos,
        fromTarget: this.controls.target.clone(),
        toTarget: target,
        start: 0,
        duration: 760,
        started: false,
      };
    } else {
      this.cameraFly = null;
      this.camera.position.copy(toPos);
      this.controls.target.copy(target);
      this.camera.lookAt(target);
      this.controls.update();
    }
    this.dirty = true;
  }

  /**
   * Move the camera in on one spot on the ground, keeping the current viewing angle.
   * Used when a spot is double-clicked. A second double-click moves in again.
   */
  private focusAtClient(clientX: number, clientY: number): void {
    if (!this.payload || !this.topMesh || this.rise) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc.set(x, y), this.camera);
    const hits = this.raycaster.intersectObject(this.topMesh, false);
    if (hits.length === 0) return;

    const hit = hits[0].point;
    const px = clamp(hit.x, -HALF, HALF);
    const pz = clamp(hit.z, -HALF, HALF);
    const target = new THREE.Vector3(px, this.surfaceY(px, pz) + 0.02, pz);
    const offset = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const distance = offset.length();
    if (distance < 0.05) return;
    const direction = offset.clone().normalize();
    const nextDistance = clamp(distance * 0.55, this.controls.minDistance, this.controls.maxDistance);
    const toPos = target.clone().addScaledVector(direction, nextDistance);
    // Keep the camera above the ground if the slope under it is higher than the view line.
    toPos.y = Math.max(toPos.y, this.groundFloorAt(toPos.x, toPos.z));

    this.callbacks.onUserInteract();
    if (this.reducedMotion) {
      this.cameraFly = null;
      this.controls.target.copy(target);
      this.camera.position.copy(toPos);
      this.camera.lookAt(target);
      this.controls.update();
      this.dirty = true;
      return;
    }
    this.cameraFly = {
      fromPos: this.camera.position.clone(),
      toPos,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      start: 0,
      duration: 520,
      started: false,
    };
    this.dirty = true;
  }

  /**
   * Keep the orbit centre on the model and the camera above the ground. Zooming towards the
   * pointer can move both; this stops the camera from slipping under the land in a close-up.
   */
  private keepCameraClear(): boolean {
    if (!this.payload) return false;
    const target = this.controls.target;
    const cam = this.camera.position;
    let changed = false;

    const tx = clamp(target.x, -HALF * 0.97, HALF * 0.97);
    const tz = clamp(target.z, -HALF * 0.97, HALF * 0.97);
    const ty = clamp(target.y, BASE_Y, Math.max(this.worldYMax, 0.2) + 0.5);
    const dx = tx - target.x;
    const dy = ty - target.y;
    const dz = tz - target.z;
    if (dx !== 0 || dy !== 0 || dz !== 0) {
      target.set(tx, ty, tz);
      cam.x += dx;
      cam.y += dy;
      cam.z += dz;
      changed = true;
    }

    // In a close-up, keep the orbit centre on the ground. Zooming towards the pointer can
    // otherwise leave it inside a slope, which pushes the camera nose-first into the land.
    if (cam.distanceTo(target) < this.fitDistance * 0.62) {
      const ground = this.sampleHeightAtWorld(target.x, target.z).worldY + 0.04;
      if (target.y < ground) {
        const lift = ground - target.y;
        target.y = ground;
        cam.y += lift;
        changed = true;
      }
    }

    const floor = this.groundFloorAt(cam.x, cam.z);
    if (cam.y < floor) {
      cam.y = floor;
      changed = true;
    }

    if (changed) this.camera.lookAt(target);
    return changed;
  }

  /** Lowest camera height that stays above the land (or the plinth outside the land). */
  private groundFloorAt(x: number, z: number): number {
    if (Math.abs(x) <= HALF && Math.abs(z) <= HALF) {
      return this.sampleHeightAtWorld(x, z).worldY + 0.3;
    }
    return BASE_Y + 0.3;
  }

  private cancelFly(): void {
    if (!this.cameraFly) return;
    this.cameraFly = null;
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.dirty = true;
  }

  private changeSpherical(change: (sph: THREE.Spherical) => void): void {
    if (!this.payload) return;
    this.cancelFly();
    const offset = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    change(sph);
    sph.phi = clamp(sph.phi, MIN_POLAR + 0.02, MAX_POLAR - 0.02);
    sph.radius = clamp(sph.radius, this.controls.minDistance, this.controls.maxDistance);
    offset.setFromSpherical(sph);
    this.camera.position.copy(this.controls.target).add(offset);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
    this.dirty = true;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.applyViewOffset();
    if (this.payload) this.fitCamera('preserve', false);
    this.dirty = true;
  }

  /**
   * Keep the map pins readable at any zoom: full size from far away, smaller in close-ups so a
   * pin at the view centre does not fill the screen.
   */
  private scaleMarkers(): void {
    const cam = this.camera.position;
    if (this.probeMarker.visible) {
      const d = cam.distanceTo(this.probeMarker.position);
      this.probeMarker.scale.setScalar(clamp(d * 0.05, 0.12, 1));
    }
    if (this.focusMarker.visible) {
      const d = cam.distanceTo(this.focusMarker.position);
      this.focusMarker.scale.setScalar(clamp(d * 0.045, 0.15, 1));
    }
  }

  // ——— Probe ———

  private clearProbeInternal(): void {
    this.probeData = null;
    this.probeMarker.visible = false;
    if (this.probeLabelEl) {
      this.probeLabelEl.style.opacity = '0';
      this.probeLabelEl.style.visibility = 'hidden';
    }
    this.dirty = true;
  }

  private pickAtClient(clientX: number, clientY: number): void {
    if (!this.payload || this.rise || this.cameraFly) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc.set(x, y), this.camera);
    this.pickFromRay();
  }

  private pickFromRay(): void {
    if (!this.payload || !this.topMesh) return;
    const hits = this.raycaster.intersectObject(this.topMesh, false);
    if (hits.length === 0) {
      this.clearProbeInternal();
      this.callbacks.onProbe(null);
      return;
    }

    const hit = hits[0].point;
    const x = clamp(hit.x, -HALF, HALF);
    const z = clamp(hit.z, -HALF, HALF);

    if (!this.sampleValidityAtWorld(x, z)) {
      this.clearProbeInternal();
      this.callbacks.onProbe(null);
      this.callbacks.onOutsidePick();
      return;
    }

    const d = this.payload.heights;
    const sample = this.sampleHeightAtWorld(x, z);
    const easting = d.bounds.minE + ((x + HALF) / WORLD) * d.bounds.areaMeters;
    const northing = d.bounds.maxN - ((z + HALF) / WORLD) * d.bounds.areaMeters;
    const ll = utm32ToLonLat(easting, northing);

    const y = sample.worldY + 0.03;
    this.probeMarker.position.set(x, y, z);
    this.probeMarker.visible = true;
    this.probeData = {
      height: sample.meters,
      lat: ll.lat,
      lon: ll.lon,
      world: new THREE.Vector3(x, y, z),
    };
    this.callbacks.onProbe({ height: sample.meters, lat: ll.lat, lon: ll.lon });
    this.updateProbeLabelPosition();
    this.dirty = true;
  }

  private updateProbeLabelPosition(): void {
    const el = this.probeLabelEl;
    if (!el) return;
    if (!this.probeData || this.rise) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      return;
    }
    const v = this.probeData.world.clone();
    v.y += 0.55;
    v.project(this.camera);
    if (v.z < -1 || v.z > 1) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      return;
    }
    const px = (v.x * 0.5 + 0.5) * this.width;
    const py = (-v.y * 0.5 + 0.5) * this.height;
    // Use the real card size, so taller cards with monument text stay inside the view.
    const narrow = this.width <= 560;
    const w = el.offsetWidth || 200;
    const h = el.offsetHeight || 90;
    const halfW = w / 2;
    const minX = Math.min(halfW + 8, this.width / 2);
    const maxX = Math.max(this.width / 2, this.width - halfW - 8);
    const x = clamp(px, minX, maxX);
    const topPad = narrow ? 102 : 76;
    const bottomPad = narrow ? 38 : 12;
    const maxY = Math.max(topPad + 40, this.height - bottomPad);
    const minY = Math.min(topPad + h, maxY);
    const y = clamp(py - 8, minY, maxY);
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    el.style.opacity = '1';
    el.style.visibility = 'visible';
  }

  /** ——— Centre target ——— */
  private updateCenterProbe(time: number, force: boolean): void {
    if (!this.centerProbeEnabled) return;
    if (!force && time - this.centerProbeAt < 130) return;
    this.centerProbeAt = time;
    if (!this.payload || !this.topMesh || this.rise || this.cameraFly) return;
    this.raycaster.setFromCamera(this.ndc.set(0, 0), this.camera);
    const hits = this.raycaster.intersectObject(this.topMesh, false);
    if (hits.length === 0) {
      if (this.lastCenterProbe) {
        this.lastCenterProbe = null;
        this.callbacks.onCenterSpot?.(null);
      }
      return;
    }
    const hit = hits[0].point;
    const x = clamp(hit.x, -HALF, HALF);
    const z = clamp(hit.z, -HALF, HALF);
    if (!this.sampleValidityAtWorld(x, z)) {
      if (this.lastCenterProbe) {
        this.lastCenterProbe = null;
        this.callbacks.onCenterSpot?.(null);
      }
      return;
    }
    const d = this.payload.heights;
    const sample = this.sampleHeightAtWorld(x, z);
    const easting = d.bounds.minE + ((x + HALF) / WORLD) * d.bounds.areaMeters;
    const northing = d.bounds.maxN - ((z + HALF) / WORLD) * d.bounds.areaMeters;
    const ll = utm32ToLonLat(easting, northing);
    const last = this.lastCenterProbe;
    if (
      last &&
      Math.abs(last.lat - ll.lat) * 111320 < 0.6 &&
      Math.abs(last.lon - ll.lon) * 111320 * Math.cos((ll.lat * Math.PI) / 180) < 0.6 &&
      Math.abs(last.height - sample.meters) < 0.3
    ) {
      return;
    }
    this.lastCenterProbe = { height: sample.meters, lat: ll.lat, lon: ll.lon };
    this.callbacks.onCenterSpot?.(this.lastCenterProbe);
  }

  private updateCompass(): void {
    const center = this.controls.target.clone().project(this.camera);
    const north = this.controls.target
      .clone()
      .add(new THREE.Vector3(0, 0, -1))
      .project(this.camera);
    const dx = north.x - center.x;
    const dy = north.y - center.y;
    const angle = (Math.atan2(dx, dy) * 180) / Math.PI;
    if (!Number.isFinite(angle)) return;
    if (Math.abs(angle - this.lastAzimuth) > 0.35) {
      this.lastAzimuth = angle;
      this.callbacks.onAzimuth(angle);
    }
  }

  // ——— Events ———

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.activePointers.add(e.pointerId);
    // A second finger means pinch or twist, not a hold.
    if (this.activePointers.size > 1) {
      this.cancelHold();
      this.pointerDown = null;
      return;
    }
    this.pointerDown = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    this.holdFired = false;
    this.cancelHold();
    const id = e.pointerId;
    const x = e.clientX;
    const y = e.clientY;
    this.holdTimer = window.setTimeout(() => {
      this.holdTimer = null;
      const down = this.pointerDown;
      if (!down || down.id !== id || this.holdFired) return;
      this.fireHold(x, y);
    }, HOLD_MS);
  };

  private onPointerMove = (e: PointerEvent): void => {
    const down = this.pointerDown;
    if (!down || down.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > HOLD_SLOP) this.cancelHold();
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    this.cancelHold();
    const down = this.pointerDown;
    const held = this.holdFired && down?.id === e.pointerId;
    this.pointerDown = null;
    this.holdFired = false;
    // A hold already moved the orbit point; do not read it as a click too.
    if (held) return;
    if (!down || down.id !== e.pointerId || e.button !== 0) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    const moved = Math.sqrt(dx * dx + dy * dy);
    const elapsed = performance.now() - down.t;
    if (moved > HOLD_SLOP || elapsed > 600) return;
    const now = performance.now();
    const last = this.lastClick;
    const double =
      last !== null && now - last.t < 360 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
    if (double) {
      this.lastClick = null;
      this.pickAtClient(e.clientX, e.clientY);
      this.focusAtClient(e.clientX, e.clientY);
      return;
    }
    // One click only marks the spot and reads its height. Zooming never moves the land.
    this.lastClick = { x: e.clientX, y: e.clientY, t: now };
    this.pickAtClient(e.clientX, e.clientY);
  };

  /**
   * A press and hold on the ground: mark the spot, move the orbit point there and keep the view
   * direction. The rendered land is then loaded around this spot.
   */
  private fireHold(clientX: number, clientY: number): void {
    if (this.disposed || !this.payload) return;
    this.holdFired = true;
    this.lastClick = null;
    this.cancelFly();
    if (this.rise) return;
    this.pickAtClient(clientX, clientY);
    const probe = this.probeData;
    if (!probe) return;
    this.holdFired = true;
    const target = this.controls.target;
    const dx = probe.world.x - target.x;
    const dy = probe.world.y - target.y;
    const dz = probe.world.z - target.z;
    target.set(probe.world.x, probe.world.y, probe.world.z);
    this.camera.position.x += dx;
    this.camera.position.y += dy;
    this.camera.position.z += dz;
    this.camera.lookAt(target);
    this.controls.update();
    this.dirty = true;
    this.callbacks.onUserInteract();
    this.callbacks.onRecenter?.({ lat: probe.lat, lon: probe.lon, height: probe.height });
  }

  private cancelHold(): void {
    if (this.holdTimer != null) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  private onPointerCancel = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    this.cancelHold();
    if (this.pointerDown?.id === e.pointerId) this.pointerDown = null;
    this.holdFired = false;
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onControlsStart = (): void => {
    this.cancelFly();
    this.callbacks.onUserInteract();
  };

  private onControlsChange = (): void => {
    this.dirty = true;
  };

  // ——— Frame loop ———

  private tick = (time: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, this.lastTime ? (time - this.lastTime) / 1000 : 0.016);
    this.lastTime = time;

    let needs = this.dirty;
    let flyActive = false;

    if (this.cameraFly) {
      if (!this.cameraFly.started) {
        this.cameraFly.started = true;
        this.cameraFly.start = time;
      }
      const t = clamp((time - this.cameraFly.start) / this.cameraFly.duration, 0, 1);
      const e = easeInOutCubic(t);
      this.camera.position.lerpVectors(this.cameraFly.fromPos, this.cameraFly.toPos, e);
      this.controls.target.lerpVectors(this.cameraFly.fromTarget, this.cameraFly.toTarget, e);
      this.camera.lookAt(this.controls.target);
      flyActive = true;
      needs = true;
      if (t >= 1) {
        this.camera.position.copy(this.cameraFly.toPos);
        this.controls.target.copy(this.cameraFly.toTarget);
        this.camera.lookAt(this.controls.target);
        this.cameraFly = null;
        flyActive = false;
        this.controls.update(dt);
      }
      if (this.keepCameraClear()) needs = true;
    }

    if (this.rise) {
      const t = clamp((time - this.rise.start) / this.rise.duration, 0, 1);
      const e = easeOutCubic(t);
      this.modelGroup.scale.y = this.rise.fromScale + (1 - this.rise.fromScale) * e;
      this.renderer.shadowMap.needsUpdate = true;
      needs = true;
      if (t >= 1) {
        this.modelGroup.scale.y = 1;
        this.rise = null;
        if (this.payload) {
          this.focusMarker.visible = true;
          this.updateFocusMarker();
        }
        this.dirty = true;
      }
    }

    if (!flyActive) {
      const changed = this.controls.update(dt);
      if (changed) needs = true;
      if (this.payload && this.keepCameraClear()) needs = true;
      if (this.spin && this.payload) needs = true;
    }

    if (needs) {
      if (this.centerProbeEnabled) this.centerProbeArmed = true;
      this.updateCenterProbe(time, false);
    } else if (this.centerProbeArmed) {
      this.centerProbeArmed = false;
      this.updateCenterProbe(time, true);
    }

    if (!needs) return;
    this.dirty = false;
    this.scaleMarkers();
    this.renderer.render(this.scene, this.camera);
    this.updateProbeLabelPosition();
    this.updateCompass();
  };
}
