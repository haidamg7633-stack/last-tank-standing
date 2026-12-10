import * as THREE from 'three';
import type { MapId } from '../config/assetsManifest';
import {
  GAME_CONFIG,
  HEADLIGHT_CONFIG,
  PAUSE_ENV_CONFIG,
} from '../config/gameConfig';
import { safeDisposeResource } from '../core/AssetManager';
import type { TankColorId } from '../core/SettingsManager';
import type { ModuleId } from '../systems/UpgradeSystem';
import type { AssetLoader } from '../utils/AssetLoader';
import {
  ALL_MODULE_PREFIXES,
  MODULE_ID_TO_PREFIX,
  TankModelController,
  type TankModulePrefix,
} from '../utils/TankModelController';
import { PauseMapBackdropVisual } from './PauseMapBackdropVisual';

export interface TurntableScreenAnchor {
  /** Normalized horizontal screen center (0..1) of the 3D tank anchor */
  readonly centerXNorm: number;
  /** Normalized vertical screen center (0..1) of the 3D tank anchor */
  readonly centerYNorm: number;
  /** Normalized vertical screen position (0..1) just below the tank's front footprint */
  readonly plateTopYNorm: number;
}

const PAUSE_HEADLIGHT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PAUSE_HEADLIGHT_FRAG = /* glsl */ `
  uniform float uLength;
  uniform float uNearWidth;
  uniform float uFarWidth;
  uniform float uOpacity;
  uniform vec3 uCoreColor;
  uniform vec3 uEdgeColor;

  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    if (uOpacity <= 0.002) discard;

    float v = clamp(vLocalPos.z / max(0.001, uLength), 0.0, 1.0);
    float widthAtV = mix(uNearWidth, uFarWidth, v);
    float u = 0.5 + vLocalPos.x / max(0.001, widthAtV);
    if (u <= 0.0 || u >= 1.0) discard;

    float lensOnset = smoothstep(0.0, 0.025, v);
    float longDecay = pow(1.0 - v, 1.8);
    float nearBoost = 1.0 + 0.32 * (1.0 - smoothstep(0.0, 0.14, v));
    float longitudinal = lensOnset * longDecay * nearBoost;

    float distFromCenter = abs(u - 0.5) * 2.0;
    float edgeSoftBase = 1.0 - smoothstep(0.14, 1.0, distFromCenter);
    float lateral = pow(edgeSoftBase, mix(1.05, 1.48, v));

    float fanRadius = length(vec2((u - 0.5) * 0.92, v));
    float arcEnvelope = 1.0 - smoothstep(0.74, 1.02, fanRadius);

    vec2 hotDelta = vec2((u - 0.5) * 2.4, (v - 0.018) * 6.8);
    float hotspot = exp(-dot(hotDelta, hotDelta) * 2.5) * 0.72 * edgeSoftBase;

    float intensity = longitudinal * lateral * arcEnvelope + hotspot;
    float alpha = clamp(intensity * uOpacity, 0.0, 0.95);
    if (alpha <= 0.003) discard;

    float colorT = clamp(v * 0.85 + distFromCenter * 0.35 - hotspot * 0.45, 0.0, 1.0);
    vec3 beamColor = mix(uCoreColor, uEdgeColor, colorT);

    gl_FragColor = vec4(beamColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createPauseHeadlightGeometry(
  nearWidth: number,
  farWidth: number,
  length: number,
  yStart: number,
  yEnd: number,
  segX: number,
  segZ: number
): THREE.BufferGeometry {
  const cols = Math.max(2, segX);
  const rows = Math.max(2, segZ);
  const vertCount = (cols + 1) * (rows + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  let pIdx = 0;
  let uvIdx = 0;
  for (let iz = 0; iz <= rows; iz++) {
    const v = iz / rows;
    const z = v * length;
    const y = yStart + (yEnd - yStart) * v;
    const halfW = (nearWidth + (farWidth - nearWidth) * v) * 0.5;

    for (let ix = 0; ix <= cols; ix++) {
      const u = ix / cols;
      const x = (u - 0.5) * 2 * halfW;
      positions[pIdx++] = x;
      positions[pIdx++] = y;
      positions[pIdx++] = z;
      uvs[uvIdx++] = u;
      uvs[uvIdx++] = v;
    }
  }

  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iz * (cols + 1) + ix;
      const b = a + 1;
      const c = a + (cols + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Isolated 3D Pause Screen Showcase rendered on the shared WebGLRenderer whenever
 * the game is in `PAUSED` state (never mutates gameplay Scene, Camera, or Logic):
 * - Places the live player tank (exact paint + unlocked 3D upgrade modules + twin GLSL
 *   headlight beams) directly onto a circular real-map terrain patch (`PauseMapBackdropVisual`)
 *   with smooth radial alpha fade and per-map live ambient VFX running on `pauseDt`.
 * - Renders full-screen via `camera.setViewOffset` centered optically at ~30% X so the
 *   diorama fades seamlessly into `#070a0f` behind the right upgrades panel & buttons.
 * - Supports 360-degree horizontal rotation strictly on active left-drag (zero hover sway).
 */
export class PauseVisual {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly mapBackdrop: PauseMapBackdropVisual;
  private readonly turntableGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly headlightsMount = new THREE.Group();
  private readonly headlightBeams: [THREE.Mesh, THREE.Mesh];
  private readonly headlightMat: THREE.ShaderMaterial;
  private readonly tankController: TankModelController;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private hullNode: THREE.Object3D | null = null;
  private turretNode: THREE.Object3D | null = null;

  private overheadSpotLight!: THREE.SpotLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;

  private active = false;
  private dragSurfaceEl: HTMLElement | null = null;
  private onFlickerCallback: ((factor: number) => void) | null = null;

  private isDragging = false;
  private lastPointerX = 0;
  private currentYaw: number = GAME_CONFIG.pauseScreen.initialYawRad;
  private targetYaw: number = GAME_CONFIG.pauseScreen.initialYawRad;
  private angularVelocity = 0;

  private flickerClock = 0;
  private lastFlickerFactor = 1;

  private fullWidth = 1280;
  private fullHeight = 720;

  private readonly projVec = new THREE.Vector3();
  private readonly tmpRendererSize = new THREE.Vector2();
  private readonly tmpPrevClearColor = new THREE.Color();

  private readonly onPointerDownBound: (event: PointerEvent) => void;
  private readonly onPointerMoveBound: (event: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;

  constructor(
    assetLoader: AssetLoader,
    environmentTexture: THREE.Texture | null,
    width: number,
    height: number,
    initialColor: TankColorId
  ) {
    const cfg = GAME_CONFIG.pauseScreen;

    // 1. Deep tactical Pause scene matching Pause overlay `#070a0f` bit-for-bit
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PAUSE_ENV_CONFIG.backgroundColor);
    this.scene.fog = new THREE.FogExp2(
      PAUSE_ENV_CONFIG.backgroundColor,
      PAUSE_ENV_CONFIG.fogDensity
    );
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    // 2. Full-screen off-axis PerspectiveCamera centered optically on the left tank axis
    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1, 0.2, 100);
    this.syncViewportSize(width, height);

    // 3. Synchronized Overhead SpotLight + studio fill & rim lights sculpting tank contours
    this.buildShowroomLights();

    // 4. Real-map circular terrain disc + per-map live ambient VFX (loaded on Pause enter)
    this.mapBackdrop = new PauseMapBackdropVisual();
    this.scene.add(this.mapBackdrop.root);

    // 5. Player tank model centered strictly on optical axis (0, 0, 0) flush on terrain y = 0
    this.turntableGroup.position.set(0, 0, 0);
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.modelSlot.position.set(0, 0, 0);
    this.modelSlot.rotation.set(0, 0, 0);
    this.turntableGroup.add(this.modelSlot);
    this.scene.add(this.turntableGroup);

    const model = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh()
    );
    this.modelSlot.add(model);
    this.hullNode = this.findNamedPart(model, 'duoi');
    this.turretNode = this.findNamedPart(model, 'tren');

    // 6. Symmetrical GLSL Headlight Beams mounted directly under hull (`p-duoi`)
    const hlCfg = HEADLIGHT_CONFIG;
    const hlGeo = createPauseHeadlightGeometry(
      hlCfg.nearWidth,
      hlCfg.farWidth,
      hlCfg.length,
      hlCfg.yStart,
      hlCfg.yEnd,
      hlCfg.segmentsX,
      hlCfg.segmentsZ
    );
    this.disposableGeos.push(hlGeo);

    this.headlightMat = new THREE.ShaderMaterial({
      vertexShader: PAUSE_HEADLIGHT_VERT,
      fragmentShader: PAUSE_HEADLIGHT_FRAG,
      uniforms: {
        uLength: { value: hlCfg.length },
        uNearWidth: { value: hlCfg.nearWidth },
        uFarWidth: { value: hlCfg.farWidth },
        uOpacity: { value: hlCfg.opacityByMap['rung-ram'] ?? hlCfg.opacity },
        uCoreColor: { value: new THREE.Color(hlCfg.coreColor) },
        uEdgeColor: { value: new THREE.Color(hlCfg.edgeColor) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.disposableMats.push(this.headlightMat);

    const leftBeam = new THREE.Mesh(hlGeo, this.headlightMat);
    leftBeam.position.set(-hlCfg.sideOffset, 0, hlCfg.fallbackForwardOffset);
    leftBeam.renderOrder = 3;
    const rightBeam = new THREE.Mesh(hlGeo, this.headlightMat);
    rightBeam.position.set(hlCfg.sideOffset, 0, hlCfg.fallbackForwardOffset);
    rightBeam.renderOrder = 3;
    this.headlightBeams = [leftBeam, rightBeam];
    this.headlightsMount.add(leftBeam, rightBeam);

    if (this.hullNode) {
      this.hullNode.add(this.headlightsMount);
    } else {
      this.modelSlot.add(this.headlightsMount);
    }

    this.tankController = new TankModelController(model, initialColor, 'Pause');
    this.calibrateHeadlightsToHull();

    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
  }

  private findNamedPart(
    root: THREE.Object3D,
    suffix: 'duoi' | 'tren'
  ): THREE.Object3D | null {
    const exactPattern = new RegExp(`^p[-_.]?${suffix}$`, 'i');
    const loosePattern = new RegExp(`(^|[^a-z0-9])p[-_.]?${suffix}([^a-z0-9]|$)`, 'i');
    let fallback: THREE.Object3D | null = null;
    let found: THREE.Object3D | null = null;

    root.traverse((obj) => {
      if (found || !obj.name) return;
      const n = obj.name.trim();
      if (exactPattern.test(n)) {
        found = obj;
      } else if (!fallback && loosePattern.test(n)) {
        fallback = obj;
      }
    });
    return found ?? fallback;
  }

  private isDescendantOf(child: THREE.Object3D, ancestor: THREE.Object3D): boolean {
    let cur = child.parent;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parent;
    }
    return false;
  }

  private isVisibleUpTo(obj: THREE.Object3D, stopAt: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      if (cur === stopAt) return true;
      cur = cur.parent;
    }
    return true;
  }

  private calibrateHeadlightsToHull(): void {
    const hullRef = this.hullNode ?? this.modelSlot;
    const prevYaw = this.turntableGroup.rotation.y;
    this.turntableGroup.rotation.y = 0;
    this.turntableGroup.updateMatrixWorld(true);

    const hullBox = new THREE.Box3();
    const meshBox = new THREE.Box3();

    hullRef.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      if (!this.isVisibleUpTo(obj, hullRef)) return;
      if (
        (this.turretNode &&
          (obj === this.turretNode || this.isDescendantOf(obj, this.turretNode))) ||
        this.isDescendantOf(obj, this.headlightsMount)
      ) {
        return;
      }
      if (!obj.geometry.boundingBox) {
        obj.geometry.computeBoundingBox();
      }
      if (!obj.geometry.boundingBox) return;
      meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
      hullBox.union(meshBox);
    });

    if (!hullBox.isEmpty()) {
      const center = new THREE.Vector3();
      hullBox.getCenter(center);

      const invHullWorld = new THREE.Matrix4().copy(hullRef.matrixWorld).invert();
      invHullWorld.decompose(
        this.headlightsMount.position,
        this.headlightsMount.quaternion,
        this.headlightsMount.scale
      );

      const hlCfg = HEADLIGHT_CONFIG;
      const lampZ = hullBox.max.z + hlCfg.forwardInset;
      this.headlightBeams[0].position.set(center.x - hlCfg.sideOffset, 0, lampZ);
      this.headlightBeams[1].position.set(center.x + hlCfg.sideOffset, 0, lampZ);
    }

    this.turntableGroup.rotation.y = prevYaw;
    this.turntableGroup.updateMatrixWorld(true);
  }

  /**
   * Synchronizes the 3D tank with the exact live match state:
   * active Garage paint color + all unlocked 3D upgrade modules (`atk/def/spd`).
   */
  public syncPlayerState(
    colorId: TankColorId,
    unlockedModules: ReadonlySet<ModuleId>
  ): void {
    this.tankController.setTankColor(colorId);

    const visiblePrefixes = new Set<TankModulePrefix>();
    unlockedModules.forEach((modId) => {
      const prefix = MODULE_ID_TO_PREFIX[modId];
      if (prefix) {
        visiblePrefixes.add(prefix);
      }
    });

    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      const prefix = ALL_MODULE_PREFIXES[i];
      this.tankController.setModuleVisible(prefix, visiblePrefixes.has(prefix));
    }
  }

  /**
   * Mounts the real circular terrain patch, biome surfaceBrightness, headlight intensity,
   * and per-map live ambient VFX matching the currently active combat map.
   */
  public syncMapEnvironment(
    mapId: MapId,
    terrainTemplate: THREE.Object3D | null,
    maxAnisotropy: number
  ): void {
    this.mapBackdrop.loadForMap(mapId, terrainTemplate, maxAnisotropy);
    const hlOpacity =
      HEADLIGHT_CONFIG.opacityByMap[mapId] ?? HEADLIGHT_CONFIG.opacity;
    this.headlightMat.uniforms.uOpacity.value = hlOpacity;
  }

  private syncViewportSize(width: number, height: number): void {
    this.fullWidth = Math.max(1, Math.round(width));
    this.fullHeight = Math.max(1, Math.round(height));
    this.updateCameraFraming();
  }

  /**
   * Full-screen off-axis framing (`camera.setViewOffset`) keeping the tank strictly centered
   * optically at `viewportWidthRatio * 0.5` (~30% X) with zero roll and zero vertical seam.
   */
  private updateCameraFraming(): void {
    const cfg = GAME_CONFIG.pauseScreen;
    const fullAspect = Math.max(0.5, this.fullWidth / Math.max(1, this.fullHeight));
    const centerXNorm = cfg.viewportWidthRatio * 0.5;
    const leftShowcaseWidth = Math.max(1, this.fullWidth * cfg.viewportWidthRatio);
    const leftShowcaseAspect = Math.max(
      0.4,
      leftShowcaseWidth / Math.max(1, this.fullHeight)
    );

    this.camera.aspect = fullAspect;
    const viewOffsetX = (0.5 - centerXNorm) * this.fullWidth;
    this.camera.setViewOffset(
      this.fullWidth,
      this.fullHeight,
      viewOffsetX,
      0,
      this.fullWidth,
      this.fullHeight
    );

    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(cfg.cameraFov * 0.5));
    const minHalfWidthWorld =
      (cfg.pedestalRadius + cfg.pedestalFitMargin) / leftShowcaseAspect;
    const minDistForWidth = minHalfWidthWorld / halfFovTan;
    const effectiveDistance = Math.max(cfg.cameraDistance, minDistForWidth);

    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    const camY = cfg.lookAtY + Math.sin(elevRad) * effectiveDistance;
    const camZ = Math.cos(elevRad) * effectiveDistance;

    this.camera.up.set(0, 1, 0);
    this.camera.position.set(0, camY, camZ);
    this.camera.lookAt(0, cfg.lookAtY, 0);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
  }

  public render(renderer: THREE.WebGLRenderer): void {
    renderer.getSize(this.tmpRendererSize);
    const fullWidth = Math.max(1, Math.round(this.tmpRendererSize.x));
    const fullHeight = Math.max(1, Math.round(this.tmpRendererSize.y));

    if (fullWidth !== this.fullWidth || fullHeight !== this.fullHeight) {
      this.syncViewportSize(fullWidth, fullHeight);
    }

    renderer.getClearColor(this.tmpPrevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(PAUSE_ENV_CONFIG.backgroundColor, 1);
    renderer.clear(true, true, true);
    renderer.render(this.scene, this.camera);

    renderer.setClearColor(this.tmpPrevClearColor, prevClearAlpha);
  }

  /**
   * Projects the 3D tank center & lower footprint into normalized viewport coordinates
   * so PauseUI aligns its radial mask, spotlight cone, and cream nameplate accurately.
   */
  public getTurntableScreenAnchor(): TurntableScreenAnchor {
    const cfg = GAME_CONFIG.pauseScreen;
    const clamp = cfg.anchorClamp;
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();

    this.projVec.set(0, 0, 0).project(this.camera);
    const centerXNorm = (this.projVec.x + 1) * 0.5;
    const centerYNorm = (1 - this.projVec.y) * 0.5;

    this.projVec
      .set(0, -cfg.pedestalHeight, cfg.pedestalRadius + cfg.nameplateOffsetZ)
      .project(this.camera);
    const plateTopYNorm = (1 - this.projVec.y) * 0.5;

    return {
      centerXNorm: Math.max(clamp.minXNorm, Math.min(clamp.maxXNorm, centerXNorm)),
      centerYNorm: Math.max(0.45, Math.min(0.7, centerYNorm)),
      plateTopYNorm: Math.max(
        clamp.minPlateYNorm,
        Math.min(clamp.maxPlateYNorm, plateTopYNorm)
      ),
    };
  }

  public setActive(
    active: boolean,
    dragSurfaceEl: HTMLElement | null = null,
    onFlickerUpdate: ((factor: number) => void) | null = null
  ): void {
    if (!active) {
      this.detachDragListeners();
      this.active = false;
      this.isDragging = false;
      this.angularVelocity = 0;
      this.onFlickerCallback = null;
      this.mapBackdrop.clearActiveMap();
      return;
    }

    this.detachDragListeners();
    this.active = true;
    this.dragSurfaceEl = dragSurfaceEl;
    this.onFlickerCallback = onFlickerUpdate;

    // Reset viewing angle & restart 5-second spotlight cycle cleanly
    this.currentYaw = GAME_CONFIG.pauseScreen.initialYawRad;
    this.targetYaw = this.currentYaw;
    this.angularVelocity = 0;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.isDragging = false;
    this.flickerClock = 0;
    this.lastFlickerFactor = 1;
    this.applySpotlightIntensity(1);
    this.onFlickerCallback?.(1);

    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grab';
      this.dragSurfaceEl.addEventListener('pointerdown', this.onPointerDownBound);
      window.addEventListener('pointermove', this.onPointerMoveBound);
      window.addEventListener('pointerup', this.onPointerUpBound);
      window.addEventListener('pointercancel', this.onPointerUpBound);
      window.addEventListener('blur', this.onPointerUpBound);
    }
  }

  private detachDragListeners(): void {
    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = '';
      this.dragSurfaceEl.removeEventListener('pointerdown', this.onPointerDownBound);
      this.dragSurfaceEl = null;
    }
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    window.removeEventListener('blur', this.onPointerUpBound);
  }

  private handlePointerDown(event: PointerEvent): void {
    if (!this.active || event.button !== 0) {
      return;
    }
    this.isDragging = true;
    this.lastPointerX = event.clientX;
    this.angularVelocity = 0;
    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grabbing';
    }
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.active || !this.isDragging) {
      return;
    }
    const deltaX = event.clientX - this.lastPointerX;
    this.lastPointerX = event.clientX;

    const deltaAngle = deltaX * GAME_CONFIG.pauseScreen.dragSensitivity;
    this.targetYaw += deltaAngle;
    this.angularVelocity = deltaAngle * 48;
  }

  private handlePointerUp(): void {
    if (!this.isDragging) {
      return;
    }
    this.isDragging = false;
    if (this.active && this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grab';
    }
  }

  /**
   * Runs strictly on live `pauseDt` while combat simulation stays frozen:
   * updates tank drag inertia, synchronized spotlight flicker, and per-map ambient VFX.
   */
  public update(pauseDt: number): void {
    if (!this.active) {
      return;
    }

    const cfg = GAME_CONFIG.pauseScreen;
    const dt = Math.min(0.05, Math.max(0, pauseDt));

    // 1. Smooth 360-degree tank drag + glide inertia (only when actively dragged)
    if (!this.isDragging && Math.abs(this.angularVelocity) > 0.001) {
      this.targetYaw += this.angularVelocity * dt;
      this.angularVelocity *= Math.exp(-cfg.inertiaDamping * dt);
    } else if (!this.isDragging) {
      this.angularVelocity = 0;
    }

    const alpha = 1 - Math.exp(-cfg.rotationFollowSpeed * dt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * alpha;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);

    // 2. 5.0-second cycle Double-Flicker synchronized between 3D SpotLight & 2D Volumetric Cone
    const fl = cfg.spotlightFlicker;
    const totalCycle =
      fl.steadyDurationSec + fl.firstDipSec + fl.midRecoverSec + fl.secondDipSec;
    this.flickerClock = (this.flickerClock + dt) % totalCycle;

    let factor = 1.0;
    if (this.flickerClock >= fl.steadyDurationSec) {
      const t = this.flickerClock - fl.steadyDurationSec;
      if (t < fl.firstDipSec) {
        factor = fl.dipFactor;
      } else if (t < fl.firstDipSec + fl.midRecoverSec) {
        factor = fl.midRecoverFactor;
      } else {
        factor = fl.dipFactor;
      }
    }

    if (Math.abs(factor - this.lastFlickerFactor) > 0.001) {
      this.lastFlickerFactor = factor;
      this.applySpotlightIntensity(factor);
      this.onFlickerCallback?.(factor);
    }

    // 3. Advance per-map live ambient VFX (fireflies / lunar zero-G dust / desert wind)
    this.mapBackdrop.update(dt);
  }

  private applySpotlightIntensity(factor: number): void {
    const cfg = GAME_CONFIG.pauseScreen;
    this.overheadSpotLight.intensity = cfg.spotLightIntensity * factor;
    this.rimLight.intensity = cfg.rimLightIntensity * (0.3 + 0.7 * factor);
    this.fillLight.intensity = cfg.fillLightIntensity * (0.45 + 0.55 * factor);
    this.hemiLight.intensity = cfg.ambientIntensity * (0.55 + 0.45 * factor);
  }

  private buildShowroomLights(): void {
    const cfg = GAME_CONFIG.pauseScreen;

    this.hemiLight = new THREE.HemisphereLight(
      0xcbd5e1,
      0x0b111b,
      cfg.ambientIntensity
    );
    this.scene.add(this.hemiLight);

    // Primary overhead SpotLight casting crisp soft shadows onto the real map terrain
    this.overheadSpotLight = new THREE.SpotLight(
      cfg.spotLightColor,
      cfg.spotLightIntensity,
      cfg.spotLightDistance,
      cfg.spotLightAngleRad,
      cfg.spotLightPenumbra,
      1.35
    );
    this.overheadSpotLight.position.set(
      cfg.spotLightPosition.x,
      cfg.spotLightPosition.y,
      cfg.spotLightPosition.z
    );
    this.overheadSpotLight.target.position.set(0, cfg.spotLightTargetY, 0);
    this.overheadSpotLight.castShadow = true;
    this.overheadSpotLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
    this.overheadSpotLight.shadow.bias = -0.0004;
    this.overheadSpotLight.shadow.camera.near = 2;
    this.overheadSpotLight.shadow.camera.far = 22;
    this.scene.add(this.overheadSpotLight);
    this.scene.add(this.overheadSpotLight.target);

    // Subtle cool front-left fill so hull silhouettes remain legible even on dark paint
    this.fillLight = new THREE.DirectionalLight(0x93c5fd, cfg.fillLightIntensity);
    this.fillLight.position.set(-5.5, 4.2, 4.5);
    this.scene.add(this.fillLight);

    // Cool blue-white rim light sculpting turret & barrel contours
    this.rimLight = new THREE.DirectionalLight(0x60a5fa, cfg.rimLightIntensity);
    this.rimLight.position.set(-2.2, 5.2, -7.2);
    this.scene.add(this.rimLight);
  }

  private createPlaceholderMesh(): THREE.Object3D {
    const p = GAME_CONFIG.player.placeholder;
    const group = new THREE.Group();

    const bodyGeo = new THREE.CylinderGeometry(
      p.bodyRadius * 0.88,
      p.bodyRadius,
      p.bodyHeight,
      20
    );
    const bodyMat = new THREE.MeshStandardMaterial({
      color: p.bodyColor,
      roughness: 0.45,
      metalness: 0.15,
    });
    this.disposableGeos.push(bodyGeo);
    this.disposableMats.push(bodyMat);

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = p.bodyHeight / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const visorGeo = new THREE.BoxGeometry(
      p.visorWidth,
      p.visorHeight,
      p.visorDepth
    );
    const visorMat = new THREE.MeshStandardMaterial({
      color: p.visorColor,
      roughness: 0.3,
      metalness: 0.2,
    });
    this.disposableGeos.push(visorGeo);
    this.disposableMats.push(visorMat);

    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, p.visorY, p.visorZ);
    visor.castShadow = true;
    group.add(visor);

    return group;
  }

  public handleResize(width: number, height: number): void {
    this.syncViewportSize(width, height);
    this.mapBackdrop.handleResize();
  }

  public async warmupShaders(renderer: THREE.WebGLRenderer): Promise<void> {
    if (typeof renderer.compileAsync === 'function') {
      await renderer.compileAsync(this.scene, this.camera);
    } else {
      renderer.compile(this.scene, this.camera);
    }
  }

  public dispose(): void {
    this.setActive(false);
    this.mapBackdrop.dispose();
    for (const geo of this.disposableGeos) {
      safeDisposeResource(geo);
    }
    for (const mat of this.disposableMats) {
      safeDisposeResource(mat);
    }
  }
}
