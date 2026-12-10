import * as THREE from 'three';
import {
  GAME_CONFIG,
  GARAGE_ENV_CONFIG,
  HEADLIGHT_CONFIG,
} from '../config/gameConfig';
import { safeDisposeResource } from '../core/AssetManager';
import type { AssetLoader } from '../utils/AssetLoader';
import {
  ALL_MODULE_PREFIXES,
  TankModelController,
} from '../utils/TankModelController';

type LightCyclePhase = 'STEADY_LIT' | 'FLICKER_OFF' | 'BLACKOUT' | 'FLICKER_ON';

export interface MainMenuVisualCallbacks {
  onFlickerSfx?: () => void;
  onLightFactorChange?: (factor: number, isBlackout: boolean) => void;
}

const MENU_HEADLIGHT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MENU_HEADLIGHT_FRAG = /* glsl */ `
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

function createMenuHeadlightGeometry(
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
 * Isolated 3D Main Menu Static Turntable Showcase:
 * - Mirrors Pause's exact full-height camera framing, lighting, and twin GLSL headlights
 *   using a full-screen off-axis frustum (`camera.setViewOffset`) centered optically on
 *   the right showcase half (`centerXNorm = 0.69`), clear of the left menu column.
 * - Pure `#000000` background with the exact Garage turntable (dark slate disc, dual
 *   luminous blue rings, beveled weathered yellow-black hazard collar, 8 steel clamps,
 *   and 4 low blue underglow guidance lights).
 * - Strictly locked original 3/4 yaw angle (`lockedYawRad = 2.18`, zero drag/rotation).
 * - Preserves the exact 4-phase infinite fluorescent flicker & Base/Full-Module tank swap loop.
 */
export class MainMenuVisual {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly envTexture: THREE.Texture | null;
  private readonly showcaseRoot = new THREE.Group();
  private readonly tankPivot = new THREE.Group();
  private readonly baseTankGroup = new THREE.Group();
  private readonly fullModuleTankGroup = new THREE.Group();

  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];

  private overheadSpotLight!: THREE.SpotLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private pedestalRimMat!: THREE.MeshBasicMaterial;
  private pedestalInnerRimMat!: THREE.MeshBasicMaterial;
  private underglowLensMat!: THREE.MeshBasicMaterial;
  private readonly underglowLights: THREE.PointLight[] = [];
  private headlightMat!: THREE.ShaderMaterial;

  private active = false;
  private callbacks: MainMenuVisualCallbacks = {};

  // 4-phase fluorescent light & model-swap state machine (preserved identically)
  private phase: LightCyclePhase = 'STEADY_LIT';
  private phaseTimer = 0;
  private flickerStepIndex = 0;
  private showingFullModules = false;
  private currentLightFactor = 1;

  private fullWidth = 1280;
  private fullHeight = 720;

  private readonly tmpRendererSize = new THREE.Vector2();
  private readonly tmpPrevClearColor = new THREE.Color();

  constructor(
    assetLoader: AssetLoader,
    environmentTexture: THREE.Texture | null,
    width: number,
    height: number
  ) {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    this.envTexture = environmentTexture;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(cfg.backgroundColor);
    this.scene.fog = new THREE.FogExp2(cfg.backgroundColor, cfg.fogDensity);
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1, 0.2, 100);
    this.syncViewportSize(width, height);

    this.buildLights();
    this.buildGarageTurntable();

    // Locked original 3/4 orientation (strictly static — zero user rotation or hover sway)
    this.tankPivot.position.set(0, 0, 0);
    this.tankPivot.rotation.set(0, cfg.lockedYawRad, 0);
    this.showcaseRoot.add(this.tankPivot);
    this.scene.add(this.showcaseRoot);

    // Preload BOTH black (`m-den`) tank models + symmetrical GLSL headlights once
    this.buildPreloadedTankModels(assetLoader);
    this.resetCycleToPhase1();
  }

  private deterministicHash(n: number): number {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  private createHazardStripeTexture(): THREE.CanvasTexture {
    const tCfg = GARAGE_ENV_CONFIG.textures;
    const size = tCfg.hazardSize;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = tCfg.hazardBlackHex;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = tCfg.hazardYellowHex;
    const stripeW = size / 8;
    for (let i = -size; i < size * 2; i += stripeW * 2) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + stripeW, 0);
      ctx.lineTo(i + stripeW - size, size);
      ctx.lineTo(i - size, size);
      ctx.closePath();
      ctx.fill();
    }

    for (let i = 0; i < 360; i++) {
      const rx = this.deterministicHash(i * 6.7 + 4) * size;
      const ry = this.deterministicHash(i * 6.7 + 9) * size;
      const rw = 2 + this.deterministicHash(i * 6.7 + 13) * 9;
      const rh = 1 + this.deterministicHash(i * 6.7 + 17) * 4;
      ctx.fillStyle =
        i % 4 === 0 ? 'rgba(18, 22, 28, 0.34)' : 'rgba(28, 34, 42, 0.18)';
      ctx.fillRect(rx, ry, rw, rh);
    }

    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    ctx.fillRect(0, 0, size, 8);
    ctx.fillRect(0, size - 8, size, 8);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 1);
    tex.anisotropy = 4;
    this.disposableTextures.push(tex);
    return tex;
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

  private attachCalibratedHeadlights(
    tankRoot: THREE.Object3D,
    headlightGeo: THREE.BufferGeometry
  ): void {
    const hullNode = this.findNamedPart(tankRoot, 'duoi');
    const turretNode = this.findNamedPart(tankRoot, 'tren');
    const hullRef = hullNode ?? tankRoot;

    const hlCfg = HEADLIGHT_CONFIG;
    const mount = new THREE.Group();
    const leftBeam = new THREE.Mesh(headlightGeo, this.headlightMat);
    leftBeam.position.set(-hlCfg.sideOffset, 0, hlCfg.fallbackForwardOffset);
    leftBeam.renderOrder = 3;
    const rightBeam = new THREE.Mesh(headlightGeo, this.headlightMat);
    rightBeam.position.set(hlCfg.sideOffset, 0, hlCfg.fallbackForwardOffset);
    rightBeam.renderOrder = 3;
    mount.add(leftBeam, rightBeam);
    hullRef.add(mount);

    // Measure visible base hull Box3 in unrotated local pose to seat lamp origins flush on hull front bow
    const prevYaw = this.tankPivot.rotation.y;
    this.tankPivot.rotation.y = 0;
    this.tankPivot.updateMatrixWorld(true);

    const hullBox = new THREE.Box3();
    const meshBox = new THREE.Box3();
    hullRef.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      if (!this.isVisibleUpTo(obj, hullRef)) return;
      if (
        (turretNode && (obj === turretNode || this.isDescendantOf(obj, turretNode))) ||
        this.isDescendantOf(obj, mount)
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
      invHullWorld.decompose(mount.position, mount.quaternion, mount.scale);

      const lampZ = hullBox.max.z + hlCfg.forwardInset;
      leftBeam.position.set(center.x - hlCfg.sideOffset, 0, lampZ);
      rightBeam.position.set(center.x + hlCfg.sideOffset, 0, lampZ);
    }

    this.tankPivot.rotation.y = prevYaw;
    this.tankPivot.updateMatrixWorld(true);
  }

  private buildPreloadedTankModels(assetLoader: AssetLoader): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    const paintId = cfg.tankColor;
    const hlCfg = HEADLIGHT_CONFIG;

    const headlightGeo = createMenuHeadlightGeometry(
      hlCfg.nearWidth,
      hlCfg.farWidth,
      hlCfg.length,
      hlCfg.yStart,
      hlCfg.yEnd,
      hlCfg.segmentsX,
      hlCfg.segmentsZ
    );
    this.disposableGeos.push(headlightGeo);

    this.headlightMat = new THREE.ShaderMaterial({
      vertexShader: MENU_HEADLIGHT_VERT,
      fragmentShader: MENU_HEADLIGHT_FRAG,
      uniforms: {
        uLength: { value: hlCfg.length },
        uNearWidth: { value: hlCfg.nearWidth },
        uFarWidth: { value: hlCfg.farWidth },
        uOpacity: { value: cfg.headlightOpacity },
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

    // 1. Base Tank (`m-den`, zero modules attached)
    const baseModel = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh(false)
    );
    const baseCtrl = new TankModelController(baseModel, paintId, 'MainMenuBase');
    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      baseCtrl.setModuleVisible(ALL_MODULE_PREFIXES[i], false);
    }
    this.baseTankGroup.add(baseModel);
    this.tankPivot.add(this.baseTankGroup);
    this.attachCalibratedHeadlights(baseModel, headlightGeo);

    // 2. Full-Module Tank (`m-den`, all 3 branches equipped)
    const fullModel = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh(true)
    );
    const fullCtrl = new TankModelController(fullModel, paintId, 'MainMenuFull');
    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      fullCtrl.setModuleVisible(ALL_MODULE_PREFIXES[i], false);
    }
    this.fullModuleTankGroup.add(fullModel);
    this.tankPivot.add(this.fullModuleTankGroup);
    // Calibrate headlights against base hull Box3 BEFORE enabling outer upgrade modules
    this.attachCalibratedHeadlights(fullModel, headlightGeo);
    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      fullCtrl.setModuleVisible(ALL_MODULE_PREFIXES[i], true);
    }
    // Re-apply color after toggling modules so every newly revealed module mesh shares `m-den`
    fullCtrl.setTankColor(paintId);
  }

  private buildLights(): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;

    // Exact Pause-style studio lighting setup
    this.hemiLight = new THREE.HemisphereLight(
      0xcbd5e1,
      0x0b111b,
      cfg.ambientIntensity
    );
    this.scene.add(this.hemiLight);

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

    // Cool front-left fill sculpting matte-black armor bevels
    this.fillLight = new THREE.DirectionalLight(0x93c5fd, cfg.fillLightIntensity);
    this.fillLight.position.set(-5.5, 4.2, 4.5);
    this.scene.add(this.fillLight);

    // Crisp blue-white rim light separating dark hull & turret from pure black background
    this.rimLight = new THREE.DirectionalLight(0x60a5fa, cfg.rimLightIntensity);
    this.rimLight.position.set(-2.2, 5.2, -7.2);
    this.scene.add(this.rimLight);
  }

  /**
   * Builds the exact Garage turntable inside `showcaseRoot` so the entire platform
   * vanishes cleanly during the 2.0s pitch blackout and lights up with the tank:
   * - Dark slate circular plate (`r = 3.15`, top flush at `y = 0`) + stepped bezel
   * - Dual luminous blue inset rings (`pedestalRimColor` & `pedestalInnerRimColor`)
   * - Beveled steel hazard-stripe collar + 8 bolted anchor clamps + 4 low `#5da9e9` underglow lights
   */
  private buildGarageTurntable(): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    const envLayout = GARAGE_ENV_CONFIG.layout;
    const envMat = GARAGE_ENV_CONFIG.materials;
    const envLights = GARAGE_ENV_CONFIG.lights;
    const floorY = -cfg.pedestalHeight;

    // 1. Ground shadow catcher plane inside showcaseRoot
    const floorGeo = new THREE.PlaneGeometry(32, 32);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShadowMaterial({
      color: 0x000000,
      opacity: cfg.floorShadowOpacity,
    });
    this.disposableGeos.push(floorGeo);
    this.disposableMats.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = floorY;
    floorMesh.receiveShadow = true;
    this.showcaseRoot.add(floorMesh);

    // 2. Outer dark stepped bezel under main turntable disc
    const outerGeo = new THREE.CylinderGeometry(
      cfg.pedestalRadius + 0.12,
      cfg.pedestalRadius + 0.16,
      cfg.pedestalHeight,
      72
    );
    const outerMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalOuterColor,
      roughness: 0.72,
      metalness: 0.3,
    });
    this.disposableGeos.push(outerGeo);
    this.disposableMats.push(outerMat);

    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.y = -cfg.pedestalHeight * 0.5 - 0.015;
    outerMesh.receiveShadow = true;
    this.showcaseRoot.add(outerMesh);

    // 3. Main circular dark slate turntable top plate strictly at y = 0 (identical to Garage)
    const pedGeo = new THREE.CylinderGeometry(
      cfg.pedestalRadius,
      cfg.pedestalRadius + 0.05,
      cfg.pedestalHeight,
      72
    );
    const pedMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalColor,
      roughness: 0.62,
      metalness: 0.34,
    });
    this.disposableGeos.push(pedGeo);
    this.disposableMats.push(pedMat);

    const pedestalMesh = new THREE.Mesh(pedGeo, pedMat);
    pedestalMesh.position.y = -cfg.pedestalHeight * 0.5;
    pedestalMesh.receiveShadow = true;
    this.showcaseRoot.add(pedestalMesh);

    // 4. Dual luminous blue inset rings matching Garage turntable
    const rimGeo = new THREE.RingGeometry(
      cfg.pedestalRadius * 0.855,
      cfg.pedestalRadius * 0.88,
      80
    );
    rimGeo.rotateX(-Math.PI / 2);
    this.pedestalRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalRimColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(rimGeo);
    this.disposableMats.push(this.pedestalRimMat);

    const rimMesh = new THREE.Mesh(rimGeo, this.pedestalRimMat);
    rimMesh.position.y = 0.005;
    this.showcaseRoot.add(rimMesh);

    const innerRimGeo = new THREE.RingGeometry(
      cfg.pedestalRadius * 0.665,
      cfg.pedestalRadius * 0.678,
      80
    );
    innerRimGeo.rotateX(-Math.PI / 2);
    this.pedestalInnerRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalInnerRimColor,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(innerRimGeo);
    this.disposableMats.push(this.pedestalInnerRimMat);

    const innerRimMesh = new THREE.Mesh(innerRimGeo, this.pedestalInnerRimMat);
    innerRimMesh.position.y = 0.004;
    this.showcaseRoot.add(innerRimMesh);

    // 5. Beveled steel hazard-stripe collar + outer locking lip + 8 clamps (matching Garage)
    const hazardTex = this.createHazardStripeTexture();
    const collarMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      color: envMat.hazardTint,
      roughness: 0.72,
      metalness: 0.24,
    });
    const collarGeo = new THREE.CylinderGeometry(
      envLayout.hazardCollarInnerRadius,
      envLayout.hazardCollarOuterRadius,
      envLayout.hazardCollarHeight,
      56,
      1,
      true
    );
    this.disposableGeos.push(collarGeo);
    this.disposableMats.push(collarMat);

    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.position.set(0, floorY + envLayout.hazardCollarHeight * 0.5, 0);
    collarMesh.receiveShadow = true;
    this.showcaseRoot.add(collarMesh);

    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: envMat.darkTrimColor,
      roughness: 0.76,
      metalness: 0.42,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: envMat.steelBeamColor,
      roughness: envMat.steelBeamRoughness,
      metalness: envMat.steelBeamMetalness,
    });
    this.disposableMats.push(darkTrimMat, steelMat);

    const lipGeo = new THREE.RingGeometry(
      envLayout.hazardCollarOuterRadius - 0.04,
      envLayout.hazardCollarOuterRadius + 0.16,
      56
    );
    lipGeo.rotateX(-Math.PI / 2);
    this.disposableGeos.push(lipGeo);
    const lipMesh = new THREE.Mesh(lipGeo, darkTrimMat);
    lipMesh.position.set(0, floorY + 0.006, 0);
    this.showcaseRoot.add(lipMesh);

    const clampGeo = new THREE.BoxGeometry(0.28, 0.11, 0.22);
    this.disposableGeos.push(clampGeo);
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const r = envLayout.hazardCollarOuterRadius + 0.03;
      const clamp = new THREE.Mesh(clampGeo, steelMat);
      clamp.position.set(Math.sin(angle) * r, floorY + 0.055, Math.cos(angle) * r);
      clamp.rotation.y = angle;
      this.showcaseRoot.add(clamp);
    }

    // 6. Four low perimeter blue guidance lights (`#5da9e9`) casting subtle underglow onto chassis
    const housingGeo = new THREE.BoxGeometry(0.46, 0.12, 0.2);
    const lensGeo = new THREE.BoxGeometry(0.36, 0.05, 0.04);
    this.underglowLensMat = new THREE.MeshBasicMaterial({
      color: envLights.underglowColor,
      transparent: true,
      opacity: 1,
    });
    this.disposableGeos.push(housingGeo, lensGeo);
    this.disposableMats.push(this.underglowLensMat);

    for (let i = 0; i < envLayout.underglowLightAnglesDeg.length; i++) {
      const rad = THREE.MathUtils.degToRad(envLayout.underglowLightAnglesDeg[i]);
      const gx = Math.sin(rad) * envLayout.underglowLightRadius;
      const gz = Math.cos(rad) * envLayout.underglowLightRadius;

      const fixture = new THREE.Group();
      fixture.position.set(gx, floorY + 0.06, gz);
      fixture.lookAt(0, floorY + 0.28, 0);

      fixture.add(new THREE.Mesh(housingGeo, darkTrimMat));
      const lens = new THREE.Mesh(lensGeo, this.underglowLensMat);
      lens.position.set(0, 0.015, 0.095);
      fixture.add(lens);
      this.showcaseRoot.add(fixture);

      const pt = new THREE.PointLight(
        envLights.underglowColor,
        envLights.underglowIntensity,
        envLights.underglowDistance,
        envLights.underglowDecay
      );
      pt.position.set(Math.sin(rad) * 3.1, floorY + 0.34, Math.cos(rad) * 3.1);
      this.showcaseRoot.add(pt);
      this.underglowLights.push(pt);
    }
  }

  private createPlaceholderMesh(fullModules: boolean): THREE.Object3D {
    const p = GAME_CONFIG.player.placeholder;
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.48,
      metalness: 0.35,
    });
    this.disposableMats.push(mat);

    const hullGeo = new THREE.BoxGeometry(
      p.bodyRadius * 1.9,
      p.bodyHeight,
      p.bodyRadius * 2.5
    );
    this.disposableGeos.push(hullGeo);
    const hull = new THREE.Mesh(hullGeo, mat);
    hull.position.y = p.bodyHeight * 0.5;
    hull.castShadow = true;
    group.add(hull);

    const turretGeo = new THREE.BoxGeometry(
      p.bodyRadius * (fullModules ? 1.35 : 1.05),
      p.bodyHeight * 0.65,
      p.bodyRadius * 1.35
    );
    this.disposableGeos.push(turretGeo);
    const turret = new THREE.Mesh(turretGeo, mat);
    turret.position.y = p.bodyHeight + p.bodyHeight * 0.32;
    turret.castShadow = true;
    group.add(turret);

    return group;
  }

  private syncViewportSize(width: number, height: number): void {
    this.fullWidth = Math.max(1, Math.round(width));
    this.fullHeight = Math.max(1, Math.round(height));
    this.updateCameraFraming();
  }

  /**
   * Full-screen off-axis framing (`camera.setViewOffset`) matching Pause's exact camera
   * distance, FOV, and elevation while centering the Garage turntable optically on the
   * right showcase half (`centerXNorm = 0.69`, zero roll, zero oval cropping).
   */
  private updateCameraFraming(): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    const fullAspect = Math.max(0.5, this.fullWidth / Math.max(1, this.fullHeight));
    const rightShowcaseWidth = Math.max(1, this.fullWidth * cfg.showcaseWidthRatio);
    const rightShowcaseAspect = Math.max(
      0.4,
      rightShowcaseWidth / Math.max(1, this.fullHeight)
    );

    this.camera.aspect = fullAspect;
    const viewOffsetX = (0.5 - cfg.centerXNorm) * this.fullWidth;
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
      (cfg.pedestalRadius + cfg.pedestalFitMargin) / rightShowcaseAspect;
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

  public handleResize(width: number, height: number): void {
    this.syncViewportSize(width, height);
  }

  /**
   * Activates or pauses the Main Menu 3D showcase.
   * Entering Main Menu ALWAYS resets cleanly to Phase 1 (Base Tank steady lit for 5.0s).
   * Leaving Main Menu immediately stops the cycle so zero GPU/CPU work runs in background.
   */
  public setActive(active: boolean, callbacks: MainMenuVisualCallbacks = {}): void {
    this.active = active;
    this.callbacks = active ? callbacks : {};
    if (active) {
      this.resetCycleToPhase1();
    } else {
      this.showcaseRoot.visible = false;
      this.applyLightFactor(0, true);
    }
  }

  private resetCycleToPhase1(): void {
    this.showingFullModules = false;
    this.baseTankGroup.visible = true;
    this.fullModuleTankGroup.visible = false;
    this.showcaseRoot.visible = true;
    this.phase = 'STEADY_LIT';
    this.phaseTimer = 0;
    this.flickerStepIndex = 0;
    this.applyLightFactor(1.0, false);
  }

  private applyLightFactor(factor: number, isBlackout: boolean): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    const envLights = GARAGE_ENV_CONFIG.lights;
    const clamped = isBlackout ? 0 : Math.max(0, Math.min(1, factor));
    this.currentLightFactor = clamped;

    // Disable PMREM environment completely during blackout for 100% pure #000000
    this.scene.environment = isBlackout ? null : this.envTexture;

    this.overheadSpotLight.intensity = cfg.spotLightIntensity * clamped;
    this.hemiLight.intensity = cfg.ambientIntensity * clamped;
    this.fillLight.intensity = cfg.fillLightIntensity * clamped;
    this.rimLight.intensity = cfg.rimLightIntensity * clamped;

    this.pedestalRimMat.opacity = 0.9 * clamped;
    this.pedestalInnerRimMat.opacity = 0.45 * clamped;
    this.underglowLensMat.opacity = clamped;
    for (let i = 0; i < this.underglowLights.length; i++) {
      this.underglowLights[i].intensity = envLights.underglowIntensity * clamped;
    }
    if (this.headlightMat) {
      this.headlightMat.uniforms.uOpacity.value = cfg.headlightOpacity * clamped;
    }

    this.callbacks.onLightFactorChange?.(clamped, isBlackout);
  }

  public update(dt: number): void {
    if (!this.active || dt <= 0) {
      return;
    }

    const cycle = GAME_CONFIG.mainMenuShowcase.lightCycle;
    const clampedDt = Math.min(dt, 0.1);
    this.phaseTimer += clampedDt;

    if (this.phase === 'STEADY_LIT') {
      if (this.phaseTimer >= cycle.steadyDurationSec) {
        this.phase = 'FLICKER_OFF';
        this.phaseTimer = 0;
        this.flickerStepIndex = 0;
        const firstStep = cycle.flickerOffSteps[0];
        if (firstStep) {
          this.showcaseRoot.visible = true;
          this.applyLightFactor(firstStep.factor, false);
          if (firstStep.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        }
      }
      return;
    }

    if (this.phase === 'FLICKER_OFF') {
      const steps = cycle.flickerOffSteps;
      const step = steps[this.flickerStepIndex];
      if (!step || this.phaseTimer >= step.durationSec) {
        this.phaseTimer -= step ? step.durationSec : 0;
        this.flickerStepIndex += 1;
        if (this.flickerStepIndex < steps.length) {
          const next = steps[this.flickerStepIndex];
          this.showcaseRoot.visible = true;
          this.applyLightFactor(next.factor, false);
          if (next.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        } else {
          // Enter 2.0s pitch blackout: hide turntable + tank completely, swap model silently
          this.phase = 'BLACKOUT';
          this.phaseTimer = 0;
          this.showcaseRoot.visible = false;
          this.applyLightFactor(0, true);

          this.showingFullModules = !this.showingFullModules;
          this.baseTankGroup.visible = !this.showingFullModules;
          this.fullModuleTankGroup.visible = this.showingFullModules;
        }
      }
      return;
    }

    if (this.phase === 'BLACKOUT') {
      if (this.phaseTimer >= cycle.blackoutDurationSec) {
        // Enter Flicker On: immediately reveal swapped model + turntable on the very first flash
        this.phase = 'FLICKER_ON';
        this.phaseTimer = 0;
        this.flickerStepIndex = 0;
        this.showcaseRoot.visible = true;
        const firstOn = cycle.flickerOnSteps[0];
        if (firstOn) {
          this.applyLightFactor(firstOn.factor, false);
          if (firstOn.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        } else {
          this.phase = 'STEADY_LIT';
          this.applyLightFactor(1.0, false);
        }
      }
      return;
    }

    if (this.phase === 'FLICKER_ON') {
      const steps = cycle.flickerOnSteps;
      const step = steps[this.flickerStepIndex];
      if (!step || this.phaseTimer >= step.durationSec) {
        this.phaseTimer -= step ? step.durationSec : 0;
        this.flickerStepIndex += 1;
        if (this.flickerStepIndex < steps.length) {
          const next = steps[this.flickerStepIndex];
          this.showcaseRoot.visible = true;
          this.applyLightFactor(next.factor, false);
          if (next.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        } else {
          // Lock steady lit for 5.0s showing the newly revealed model
          this.phase = 'STEADY_LIT';
          this.phaseTimer = 0;
          this.showcaseRoot.visible = true;
          this.applyLightFactor(1.0, false);
        }
      }
    }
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

    // Step 1: Clear full canvas to pure pitch black #000000
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(GAME_CONFIG.mainMenuShowcase.backgroundColor, 1);
    renderer.clear(true, true, true);

    // Step 2: Render full-screen Pause-framed Garage turntable + locked tank when lit
    if (this.showcaseRoot.visible && this.currentLightFactor > 0.001) {
      renderer.render(this.scene, this.camera);
    }

    // Step 3: Always restore previous clear color & alpha
    renderer.setClearColor(this.tmpPrevClearColor, prevClearAlpha);
  }

  public async warmupShaders(renderer: THREE.WebGLRenderer): Promise<void> {
    if (typeof renderer.compileAsync === 'function') {
      await renderer.compileAsync(this.scene, this.camera);
    } else {
      renderer.compile(this.scene, this.camera);
    }
  }

  public dispose(): void {
    this.active = false;
    this.callbacks = {};
    for (let i = 0; i < this.disposableGeos.length; i++) {
      safeDisposeResource(this.disposableGeos[i]);
    }
    for (let i = 0; i < this.disposableMats.length; i++) {
      safeDisposeResource(this.disposableMats[i]);
    }
    for (let i = 0; i < this.disposableTextures.length; i++) {
      safeDisposeResource(this.disposableTextures[i]);
    }
    this.disposableGeos.length = 0;
    this.disposableMats.length = 0;
    this.disposableTextures.length = 0;
    this.underglowLights.length = 0;
  }
}
