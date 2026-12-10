import * as THREE from 'three';
import type { MapId, MapObstacleAssetKey } from '../config/assetsManifest';
import {
  MAP_PREVIEW_DIORAMA_CONFIG,
  MUD_DEPTH_CONFIG,
} from '../config/gameConfig';
import {
  AssetManager,
  safeDisposeResource,
  yieldAnimationFrame,
} from '../core/AssetManager';
import type { AssetLoader } from '../utils/AssetLoader';
import {
  createLowPolyGrassTuftGeometry,
  createLowPolyRockGeometry,
  sampleTextureAverageColor,
} from './ObstacleDressingBuilder';

const SKY_DOME_VERT = /* glsl */ `
varying vec3 vLocalDir;
void main() {
  vLocalDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_DOME_FRAG = /* glsl */ `
uniform vec3 uTopColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunHazeColor;
uniform vec3 uSunDir;
uniform float uSunHazeStrength;

varying vec3 vLocalDir;

void main() {
  vec3 dir = normalize(vLocalDir);
  float h = clamp(dir.y * 1.65, 0.0, 1.0);
  float gradT = pow(h, 0.62);
  vec3 col = mix(uHorizonColor, uTopColor, gradT);

  if (uSunHazeStrength > 0.001) {
    float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
    float halo = pow(sunDot, 5.0) * uSunHazeStrength;
    float core = pow(sunDot, 28.0) * uSunHazeStrength * 0.65;
    col += uSunHazeColor * (halo + core);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const DIORAMA_POINT_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;

uniform float uTime;
uniform float uTwinkleSpeed;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  float depthScale = clamp(12.0 / max(2.0, -mvPos.z), 0.38, 1.55);
  gl_PointSize = aSize * uPixelRatio * depthScale;
  vAlpha = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * uTwinkleSpeed + aPhase));
  gl_Position = projectionMatrix * mvPos;
}
`;

const DIORAMA_POINT_FRAG = /* glsl */ `
uniform vec3 uColorCore;
uniform vec3 uColorGlow;
uniform float uOpacity;

varying float vAlpha;

void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.06, r);
  float core = smoothstep(0.24, 0.0, r);
  vec3 col = mix(uColorGlow, uColorCore, core);
  gl_FragColor = vec4(col, (soft * soft * 0.78 + core * 0.45) * vAlpha * uOpacity);
}
`;

const WIND_RIBBON_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WIND_RIBBON_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uPhase;

varying vec2 vUv;

void main() {
  float endFade = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
  float edgeFade = smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  float wisp = 0.58 + 0.42 * sin(vUv.x * 11.0 - uTime * 3.4 + uPhase);
  float alpha = endFade * edgeFade * wisp * uOpacity;
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

const SHOOTING_STAR_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHOOTING_STAR_FRAG = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float trail = smoothstep(0.0, 0.85, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  float width = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
  vec3 col = mix(vec3(0.55, 0.82, 1.0), vec3(1.0), smoothstep(0.55, 0.92, vUv.x));
  gl_FragColor = vec4(col, trail * width * uOpacity);
}
`;

interface FloatingMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
}

interface FallingLeafItem {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  spin: number;
  phase: number;
  scale: number;
}

interface DesertRibbonItem {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  baseY: number;
  speed: number;
  phase: number;
}

interface ShootingStarItem {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  active: boolean;
  cooldown: number;
  age: number;
  duration: number;
  startX: number;
  startY: number;
  startZ: number;
  dirX: number;
  dirY: number;
}

interface DioramaSceneBundle {
  readonly mapId: MapId;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly groundMesh: THREE.Mesh;
  readonly assetsGroup: THREE.Group;
  terrainLoaded: boolean;
  readonly loadedAssetKeys: Set<string>;
}

function deterministicRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Renders 3 live low-angle photographic 3D Map Preview Dioramas (`rung-ram`, `sa-mac`, `mat-trang`)
 * into the 3 Map Selection card canvases using **ONE single shared offscreen `WebGLRenderer`**.
 *
 * - Strictly fixed photographic cameras (zero hover parallax, zero drag).
 * - Uses real map ground textures (`rung-v02`, `samac-v2`, `map-mat-trang`) and real `.glb`
 *   landmarks (`tram-rung`, `thap-samac`, `ten-lua-map-mtrang`, `tram-mtrang`, rocks, bushes)
 *   deduplicated through `AssetLoader`'s cache.
 * - Immediately cancels `requestAnimationFrame` when leaving `MAP_SELECT` -> 0% GPU in combat.
 */
export class MapPreviewDiorama {
  private readonly assetLoader: AssetLoader;
  private readonly targetCanvases = new Map<MapId, HTMLCanvasElement>();
  private readonly targetContexts = new Map<MapId, CanvasRenderingContext2D>();
  private readonly bundles = new Map<MapId, DioramaSceneBundle>();

  private renderer: THREE.WebGLRenderer | null = null;
  private readonly disposables: (
    | THREE.BufferGeometry
    | THREE.Material
    | THREE.Texture
    | THREE.InstancedMesh
  )[] = [];

  // Jungle live VFX
  private jungleFireflyPos: Float32Array | null = null;
  private jungleFireflyAttr: THREE.BufferAttribute | null = null;
  private jungleFireflyMat: THREE.ShaderMaterial | null = null;
  private readonly jungleFireflies: FloatingMote[] = [];
  private jungleLeavesMesh: THREE.InstancedMesh | null = null;
  private readonly jungleLeaves: FallingLeafItem[] = [];

  // Desert live VFX
  private readonly desertRibbons: DesertRibbonItem[] = [];
  private desertSandPos: Float32Array | null = null;
  private desertSandAttr: THREE.BufferAttribute | null = null;
  private desertSandMat: THREE.ShaderMaterial | null = null;
  private readonly desertSandMotes: FloatingMote[] = [];

  // Moon live VFX
  private moonStarsMat: THREE.ShaderMaterial | null = null;
  private moonDustPos: Float32Array | null = null;
  private moonDustAttr: THREE.BufferAttribute | null = null;
  private moonDustMat: THREE.ShaderMaterial | null = null;
  private readonly moonDustMotes: FloatingMote[] = [];
  private moonShootingStar: ShootingStarItem | null = null;

  private readonly tmpDummy = new THREE.Object3D();
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private elapsedSec = 0;
  private active = false;
  private assetsLoadStarted = false;
  private disposed = false;

  private readonly mapOrder: readonly MapId[] = ['rung-ram', 'sa-mac', 'mat-trang'];

  constructor(
    assetLoader: AssetLoader,
    canvases: ReadonlyMap<MapId, HTMLCanvasElement>
  ) {
    this.assetLoader = assetLoader;

    const cfg = MAP_PREVIEW_DIORAMA_CONFIG;
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio);
    const backingW = Math.round(cfg.renderWidthCss * dpr);
    const backingH = Math.round(cfg.renderHeightCss * dpr);

    canvases.forEach((canvas, mapId) => {
      canvas.width = backingW;
      canvas.height = backingH;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        this.targetCanvases.set(mapId, canvas);
        this.targetContexts.set(mapId, ctx);
      }
    });

    // Build all 3 lightweight photographic scenes (real .glb meshes hydrate asynchronously on first open)
    for (let i = 0; i < this.mapOrder.length; i++) {
      const mapId = this.mapOrder[i];
      const bundle = this.createSceneBundle(mapId);
      this.bundles.set(mapId, bundle);
    }
  }

  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (this.disposed) {
      return null;
    }
    if (this.renderer) {
      return this.renderer;
    }

    const cfg = MAP_PREVIEW_DIORAMA_CONFIG;
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(dpr);
    renderer.setSize(cfg.renderWidthCss, cfg.renderHeightCss, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = cfg.toneMappingExposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;
    return renderer;
  }

  private createSceneBundle(mapId: MapId): DioramaSceneBundle {
    const cfg = MAP_PREVIEW_DIORAMA_CONFIG;
    const biomeCfg = cfg.byMap[mapId];
    const aspect = cfg.renderWidthCss / Math.max(1, cfg.renderHeightCss);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(biomeCfg.sky.horizonColor);
    scene.fog = new THREE.Fog(
      biomeCfg.sky.horizonColor,
      biomeCfg.sky.fogNear,
      biomeCfg.sky.fogFar
    );

    const camera = new THREE.PerspectiveCamera(biomeCfg.camera.fov, aspect, 0.25, 130);
    camera.position.set(
      biomeCfg.camera.position.x,
      biomeCfg.camera.position.y,
      biomeCfg.camera.position.z
    );
    camera.lookAt(
      biomeCfg.camera.lookAt.x,
      biomeCfg.camera.lookAt.y,
      biomeCfg.camera.lookAt.z
    );
    camera.updateMatrixWorld();

    // 1. Procedural Sky Dome fading seamlessly into horizon Fog
    const skyGeo = new THREE.SphereGeometry(85, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      uniforms: {
        uTopColor: { value: new THREE.Color(biomeCfg.sky.topColor) },
        uHorizonColor: { value: new THREE.Color(biomeCfg.sky.horizonColor) },
        uSunHazeColor: {
          value: new THREE.Color(biomeCfg.sky.sunHazeColor ?? 0x000000),
        },
        uSunDir: {
          value: biomeCfg.sky.sunHazeDir
            ? new THREE.Vector3(
                biomeCfg.sky.sunHazeDir.x,
                biomeCfg.sky.sunHazeDir.y,
                biomeCfg.sky.sunHazeDir.z
              ).normalize()
            : new THREE.Vector3(0, 1, 0),
        },
        uSunHazeStrength: { value: biomeCfg.sky.sunHazeStrength ?? 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.position.set(0, 0, biomeCfg.ground.centerZ * 0.4);
    scene.add(skyMesh);
    this.disposables.push(skyGeo, skyMat);

    // 2. Photographic lighting rig (key directional sun casting soft low-angle shadows + hemi + optional rim)
    const lCfg = biomeCfg.lights;
    scene.add(new THREE.AmbientLight(lCfg.ambientColor, lCfg.ambientIntensity));
    scene.add(
      new THREE.HemisphereLight(
        lCfg.hemiSkyColor,
        lCfg.hemiGroundColor,
        lCfg.hemiIntensity
      )
    );

    const dirLight = new THREE.DirectionalLight(lCfg.dirColor, lCfg.dirIntensity);
    dirLight.position.set(lCfg.dirPosition.x, lCfg.dirPosition.y, lCfg.dirPosition.z);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.camera.left = -16;
    dirLight.shadow.camera.right = 16;
    dirLight.shadow.camera.top = 16;
    dirLight.shadow.camera.bottom = -16;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 55;
    dirLight.target.position.set(0, 0, -5);
    scene.add(dirLight);
    scene.add(dirLight.target);

    if (lCfg.rimColor && lCfg.rimIntensity && lCfg.rimPosition) {
      const rimLight = new THREE.DirectionalLight(lCfg.rimColor, lCfg.rimIntensity);
      rimLight.position.set(lCfg.rimPosition.x, lCfg.rimPosition.y, lCfg.rimPosition.z);
      scene.add(rimLight);
    }

    // 3. Wide ground plane (hydrated immediately when real terrain `.glb` texture resolves)
    const groundGeo = new THREE.PlaneGeometry(biomeCfg.ground.size, biomeCfg.ground.size);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: biomeCfg.ground.fallbackColor,
      roughness: 0.9,
      metalness: 0.04,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.set(0, 0, biomeCfg.ground.centerZ);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);
    this.disposables.push(groundGeo, groundMat);

    const assetsGroup = new THREE.Group();
    scene.add(assetsGroup);

    // 4. Biome-specific ground details & live VFX
    if (mapId === 'rung-ram') {
      this.buildJungleDioramaDetails(scene);
    } else if (mapId === 'sa-mac') {
      this.buildDesertDioramaVfx(scene);
    } else if (mapId === 'mat-trang') {
      this.buildMoonDioramaVfx(scene);
    }

    return {
      mapId,
      scene,
      camera,
      groundMesh,
      assetsGroup,
      terrainLoaded: false,
      loadedAssetKeys: new Set<string>(),
    };
  }

  // ============================================================================
  // JUNGLE DIORAMA: MATTE WARM-BROWN MUD PIT + GRASS TUFTS + FIREFLIES + LEAVES
  // ============================================================================

  private createDioramaMudTexture(): THREE.CanvasTexture {
    const mCfg = MUD_DEPTH_CONFIG;
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const px = img.data;

    const edgeCol = new THREE.Color(mCfg.edgeDirtColor);
    const bankLightCol = new THREE.Color(mCfg.bankLightColor);
    const bankMidCol = new THREE.Color(mCfg.bankMidColor);
    const bankShadowCol = new THREE.Color(mCfg.bankShadowColor);
    const centerCol = new THREE.Color(mCfg.centerMudColor);
    const deepCol = new THREE.Color(mCfg.deepMireColor);
    const tmpCol = new THREE.Color();
    const srgbTmp = new THREE.Color();

    for (let cy = 0; cy < size; cy++) {
      const ny = (cy / (size - 1)) * 2 - 1;
      for (let cx = 0; cx < size; cx++) {
        const nx = (cx / (size - 1)) * 2 - 1;
        const pIdx = (cy * size + cx) * 4;

        // Curved elongated mud bog profile
        const curve = Math.sin(nx * 2.0 + 0.5) * 0.14;
        const clampedX = Math.max(-0.42, Math.min(0.42, nx));
        const baseD = Math.hypot((nx - clampedX) * 1.6, (ny - curve) * 1.15);
        const grain =
          (Math.sin(nx * 22 + ny * 17) * Math.cos(ny * 26 - nx * 13)) * 0.045 +
          (deterministicRand(cx * 31 + cy * 97) - 0.5) * 0.04;
        const rn = baseD + grain;

        if (rn >= 1.0) {
          px[pIdx + 3] = 0;
          continue;
        }

        const alpha = rn < 0.8 ? 1.0 : Math.pow(1 - (rn - 0.8) / 0.2, 1.3);
        if (rn >= 0.8) {
          tmpCol.copy(bankMidCol).lerp(edgeCol, (rn - 0.8) / 0.2);
        } else if (rn >= 0.64) {
          tmpCol.copy(centerCol).lerp(bankMidCol, (rn - 0.64) / 0.16);
        } else {
          tmpCol.copy(deepCol).lerp(centerCol, rn / 0.64);
        }

        // Gentle 2.5D concave depth shading
        const invR = Math.max(0.001, Math.hypot(nx, ny));
        const dirAlign = (nx / invR) * -0.75 + (ny / invR) * -0.66;
        if (dirAlign > 0 && rn > 0.45 && rn < 0.86) {
          tmpCol.lerp(bankShadowCol, dirAlign * 0.36);
        } else if (dirAlign < 0 && rn > 0.62 && rn < 0.88) {
          tmpCol.lerp(bankLightCol, -dirAlign * 0.42);
        }

        tmpCol.multiplyScalar(1 + grain * 1.6);
        srgbTmp.copy(tmpCol).convertLinearToSRGB();
        px[pIdx] = Math.round(Math.max(0, Math.min(1, srgbTmp.r)) * 255);
        px[pIdx + 1] = Math.round(Math.max(0, Math.min(1, srgbTmp.g)) * 255);
        px[pIdx + 2] = Math.round(Math.max(0, Math.min(1, srgbTmp.b)) * 255);
        px[pIdx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
      }
    }

    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.disposables.push(tex);
    return tex;
  }

  private buildJungleDioramaDetails(scene: THREE.Scene): void {
    const mudCfg = MAP_PREVIEW_DIORAMA_CONFIG.jungleMudPatch;
    const vfxCfg = MAP_PREVIEW_DIORAMA_CONFIG.vfx.jungle;

    // 1. Matte-damp warm-brown mud pit sweeping diagonally across foreground-to-midground (zero white specular)
    const mudTex = AssetManager.getInstance().getOrCreateProceduralTexture(
      'mud:diorama',
      () => this.createDioramaMudTexture()
    );
    const mudGeo = new THREE.PlaneGeometry(2, 2);
    mudGeo.rotateX(-Math.PI / 2);
    const mudMat = new THREE.MeshLambertMaterial({
      map: mudTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    const mudMesh = new THREE.Mesh(mudGeo, mudMat);
    mudMesh.position.set(mudCfg.x, 0.025, mudCfg.z);
    mudMesh.rotation.y = mudCfg.rotationY;
    mudMesh.scale.set(mudCfg.spanX, 1, mudCfg.spanZ);
    mudMesh.receiveShadow = true;
    mudMesh.renderOrder = 1;
    scene.add(mudMesh);
    this.disposables.push(mudGeo, mudMat);

    // 2. Sparse dark-moss 3D grass tufts tucked around the foreground rock & mud rim
    const grassGeo = createLowPolyGrassTuftGeometry('#2c401a', '#3e5925', 53);
    const grassMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    const tuftSpots: [number, number, number][] = [
      [-1.7, 1.4, 0.42],
      [-2.3, 2.8, 0.36],
      [-3.7, 2.2, 0.48],
      [-1.1, 3.1, 0.32],
      [-3.3, 0.7, 0.44],
      [1.8, 1.9, 0.35],
      [2.5, -0.3, 0.38],
      [-0.6, 3.2, 0.28],
    ];
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, tuftSpots.length);
    for (let i = 0; i < tuftSpots.length; i++) {
      const [gx, gz, sc] = tuftSpots[i];
      this.tmpDummy.position.set(gx, 0, gz);
      this.tmpDummy.rotation.set(0, deterministicRand(i * 13 + 7) * Math.PI * 2, 0);
      this.tmpDummy.scale.set(sc * 1.15, sc, sc * 1.15);
      this.tmpDummy.updateMatrix();
      grassInst.setMatrixAt(i, this.tmpDummy.matrix);
    }
    grassInst.instanceMatrix.needsUpdate = true;
    grassInst.receiveShadow = true;
    scene.add(grassInst);
    this.disposables.push(grassGeo, grassMat, grassInst);

    // 3. Glowing yellow-green fireflies floating across foreground & distant station
    const fCount = vfxCfg.fireflyCount;
    const fPos = new Float32Array(fCount * 3);
    const fSizes = new Float32Array(fCount);
    const fPhases = new Float32Array(fCount);
    for (let i = 0; i < fCount; i++) {
      const x = -6.5 + deterministicRand(i * 17 + 1) * 13.0;
      const y = 0.35 + deterministicRand(i * 17 + 2) * 3.4;
      const z = -15.0 + deterministicRand(i * 17 + 3) * 19.5;
      fPos[i * 3] = x;
      fPos[i * 3 + 1] = y;
      fPos[i * 3 + 2] = z;
      fSizes[i] = 4.0 + deterministicRand(i * 17 + 4) * 5.0;
      fPhases[i] = deterministicRand(i * 17 + 5) * Math.PI * 2;
      this.jungleFireflies.push({
        x,
        y,
        z,
        vx: (deterministicRand(i * 17 + 6) - 0.5) * 0.28,
        vy: (deterministicRand(i * 17 + 7) - 0.5) * 0.14,
        vz: (deterministicRand(i * 17 + 8) - 0.5) * 0.22,
        swayAmp: 0.14 + deterministicRand(i * 17 + 9) * 0.22,
        swayFreq: 0.6 + deterministicRand(i * 17 + 10) * 0.8,
        phase: fPhases[i],
      });
    }
    const fGeo = new THREE.BufferGeometry();
    const fAttr = new THREE.BufferAttribute(fPos, 3);
    fAttr.setUsage(THREE.DynamicDrawUsage);
    fGeo.setAttribute('position', fAttr);
    fGeo.setAttribute('aSize', new THREE.BufferAttribute(fSizes, 1));
    fGeo.setAttribute('aPhase', new THREE.BufferAttribute(fPhases, 1));
    const fMat = new THREE.ShaderMaterial({
      vertexShader: DIORAMA_POINT_VERT,
      fragmentShader: DIORAMA_POINT_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTwinkleSpeed: { value: 2.3 },
        uPixelRatio: {
          value: Math.min(
            window.devicePixelRatio || 1,
            MAP_PREVIEW_DIORAMA_CONFIG.maxPixelRatio
          ),
        },
        uColorCore: { value: new THREE.Color(0xecfccb) },
        uColorGlow: { value: new THREE.Color(0x84cc16) },
        uOpacity: { value: 0.92 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const fPoints = new THREE.Points(fGeo, fMat);
    fPoints.renderOrder = 5;
    scene.add(fPoints);
    this.disposables.push(fGeo, fMat);
    this.jungleFireflyPos = fPos;
    this.jungleFireflyAttr = fAttr;
    this.jungleFireflyMat = fMat;

    // 4. Gently drifting forest leaves (InstancedMesh)
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, -0.14);
    leafShape.quadraticCurveTo(0.09, 0, 0, 0.14);
    leafShape.quadraticCurveTo(-0.09, 0, 0, -0.14);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 4);
    const leafMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, vfxCfg.leafCount);
    const leafPalette = [0x4c6e2c, 0x628032, 0x7f7932];
    const tmpCol = new THREE.Color();
    for (let i = 0; i < vfxCfg.leafCount; i++) {
      const item: FallingLeafItem = {
        x: -6.0 + deterministicRand(i * 23 + 1) * 12.0,
        y: 0.4 + deterministicRand(i * 23 + 2) * 4.2,
        z: -10.0 + deterministicRand(i * 23 + 3) * 14.5,
        vx: 0.45 + deterministicRand(i * 23 + 4) * 0.35,
        vy: -(0.35 + deterministicRand(i * 23 + 5) * 0.25),
        vz: 0.08 + deterministicRand(i * 23 + 6) * 0.14,
        rx: deterministicRand(i * 23 + 7) * Math.PI,
        ry: deterministicRand(i * 23 + 8) * Math.PI,
        rz: deterministicRand(i * 23 + 9) * Math.PI,
        spin: 0.9 + deterministicRand(i * 23 + 10) * 1.4,
        phase: deterministicRand(i * 23 + 11) * Math.PI * 2,
        scale: 0.75 + deterministicRand(i * 23 + 12) * 0.65,
      };
      this.jungleLeaves.push(item);
      tmpCol.setHex(leafPalette[i % leafPalette.length]);
      leafInst.setColorAt(i, tmpCol);
    }
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    leafInst.frustumCulled = false;
    scene.add(leafInst);
    this.disposables.push(leafGeo, leafMat, leafInst);
    this.jungleLeavesMesh = leafInst;
  }

  // ============================================================================
  // DESERT DIORAMA: PASSING WARM SAND-WIND STREAK RIBBONS & BLOWING SAND MOTES
  // ============================================================================

  private buildDesertDioramaVfx(scene: THREE.Scene): void {
    const vfxCfg = MAP_PREVIEW_DIORAMA_CONFIG.vfx.desert;

    // 1. Slender warm sunlit sand-wind streak ribbons gliding horizontally across frame
    const ribbonGeo = new THREE.PlaneGeometry(5.8, 0.16, 12, 1);
    const rPos = ribbonGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rPos.count; i++) {
      const px = rPos.getX(i);
      const py = rPos.getY(i);
      rPos.setY(i, py + Math.sin((px / 2.9) * Math.PI * 0.5) * 0.12);
    }
    rPos.needsUpdate = true;
    this.disposables.push(ribbonGeo);

    for (let i = 0; i < vfxCfg.ribbonCount; i++) {
      const phase = deterministicRand(i * 31 + 1) * Math.PI * 2;
      const mat = new THREE.ShaderMaterial({
        vertexShader: WIND_RIBBON_VERT,
        fragmentShader: WIND_RIBBON_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(0xf5dcaf) },
          uOpacity: { value: 0.18 + deterministicRand(i * 31 + 2) * 0.12 },
          uTime: { value: 0 },
          uPhase: { value: phase },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.disposables.push(mat);

      const mesh = new THREE.Mesh(ribbonGeo, mat);
      const x = -10 + deterministicRand(i * 31 + 3) * 20;
      const y = 0.55 + deterministicRand(i * 31 + 4) * 3.1;
      const z = -12.0 + deterministicRand(i * 31 + 5) * 15.5;
      mesh.position.set(x, y, z);
      mesh.rotation.y = -0.08 + (deterministicRand(i * 31 + 6) - 0.5) * 0.14;
      mesh.scale.set(0.7 + deterministicRand(i * 31 + 7) * 0.65, 1, 1);
      mesh.renderOrder = 4;
      scene.add(mesh);

      this.desertRibbons.push({
        mesh,
        mat,
        baseY: y,
        speed: 3.0 + deterministicRand(i * 31 + 8) * 2.2,
        phase,
      });
    }

    // 2. Fine golden blowing sand motes drifting along the wind
    const sCount = vfxCfg.sandMoteCount;
    const sPos = new Float32Array(sCount * 3);
    const sSizes = new Float32Array(sCount);
    const sPhases = new Float32Array(sCount);
    for (let i = 0; i < sCount; i++) {
      const x = -9.0 + deterministicRand(i * 41 + 1) * 18.0;
      const y = 0.25 + deterministicRand(i * 41 + 2) * 3.8;
      const z = -13.0 + deterministicRand(i * 41 + 3) * 17.5;
      sPos[i * 3] = x;
      sPos[i * 3 + 1] = y;
      sPos[i * 3 + 2] = z;
      sSizes[i] = 2.4 + deterministicRand(i * 41 + 4) * 3.2;
      sPhases[i] = deterministicRand(i * 41 + 5) * Math.PI * 2;
      this.desertSandMotes.push({
        x,
        y,
        z,
        vx: 2.2 + deterministicRand(i * 41 + 6) * 2.0,
        vy: (deterministicRand(i * 41 + 7) - 0.45) * 0.2,
        vz: 0.2 + deterministicRand(i * 41 + 8) * 0.35,
        swayAmp: 0.12,
        swayFreq: 1.4,
        phase: sPhases[i],
      });
    }
    const sGeo = new THREE.BufferGeometry();
    const sAttr = new THREE.BufferAttribute(sPos, 3);
    sAttr.setUsage(THREE.DynamicDrawUsage);
    sGeo.setAttribute('position', sAttr);
    sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSizes, 1));
    sGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhases, 1));
    const sMat = new THREE.ShaderMaterial({
      vertexShader: DIORAMA_POINT_VERT,
      fragmentShader: DIORAMA_POINT_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTwinkleSpeed: { value: 1.5 },
        uPixelRatio: {
          value: Math.min(
            window.devicePixelRatio || 1,
            MAP_PREVIEW_DIORAMA_CONFIG.maxPixelRatio
          ),
        },
        uColorCore: { value: new THREE.Color(0xfef0c7) },
        uColorGlow: { value: new THREE.Color(0xdca860) },
        uOpacity: { value: 0.62 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sPoints = new THREE.Points(sGeo, sMat);
    sPoints.renderOrder = 5;
    scene.add(sPoints);
    this.disposables.push(sGeo, sMat);
    this.desertSandPos = sPos;
    this.desertSandAttr = sAttr;
    this.desertSandMat = sMat;
  }

  // ============================================================================
  // MOON DIORAMA: CRISP STARFIELD + ZERO-G SILVER DUST + DISTANT SHOOTING STAR
  // ============================================================================

  private buildMoonDioramaVfx(scene: THREE.Scene): void {
    const vfxCfg = MAP_PREVIEW_DIORAMA_CONFIG.vfx.moon;

    // 1. Crisp starry night sky points across the upper cosmic dome
    const starCount = vfxCfg.starCount;
    const starPos = new Float32Array(starCount * 3);
    const starSizes = new Float32Array(starCount);
    const starPhases = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const azimuth = -0.82 + deterministicRand(i * 53 + 1) * 1.64;
      const elev = 0.05 + Math.pow(deterministicRand(i * 53 + 2), 0.78) * 0.62;
      const dist = 68;
      starPos[i * 3] = Math.sin(azimuth) * Math.cos(elev) * dist;
      starPos[i * 3 + 1] = Math.sin(elev) * dist;
      starPos[i * 3 + 2] = -Math.cos(azimuth) * Math.cos(elev) * dist;
      starSizes[i] = 1.6 + Math.pow(deterministicRand(i * 53 + 3), 2.2) * 3.8;
      starPhases[i] = deterministicRand(i * 53 + 4) * Math.PI * 2;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
    const starMat = new THREE.ShaderMaterial({
      vertexShader: DIORAMA_POINT_VERT,
      fragmentShader: DIORAMA_POINT_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTwinkleSpeed: { value: 1.35 },
        uPixelRatio: {
          value: Math.min(
            window.devicePixelRatio || 1,
            MAP_PREVIEW_DIORAMA_CONFIG.maxPixelRatio
          ),
        },
        uColorCore: { value: new THREE.Color(0xffffff) },
        uColorGlow: { value: new THREE.Color(0x93c5fd) },
        uOpacity: { value: 0.92 },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.renderOrder = 1;
    scene.add(stars);
    this.disposables.push(starGeo, starMat);
    this.moonStarsMat = starMat;

    // 2. Silvery zero-gravity regolith dust motes drifting slowly upward across frame
    const dCount = vfxCfg.dustCount;
    const dPos = new Float32Array(dCount * 3);
    const dSizes = new Float32Array(dCount);
    const dPhases = new Float32Array(dCount);
    for (let i = 0; i < dCount; i++) {
      const x = -7.0 + deterministicRand(i * 61 + 1) * 14.0;
      const y = 0.2 + deterministicRand(i * 61 + 2) * 4.4;
      const z = -15.0 + deterministicRand(i * 61 + 3) * 19.5;
      dPos[i * 3] = x;
      dPos[i * 3 + 1] = y;
      dPos[i * 3 + 2] = z;
      dSizes[i] = 2.4 + deterministicRand(i * 61 + 4) * 3.4;
      dPhases[i] = deterministicRand(i * 61 + 5) * Math.PI * 2;
      this.moonDustMotes.push({
        x,
        y,
        z,
        vx: (deterministicRand(i * 61 + 6) - 0.5) * 0.14,
        vy: 0.08 + deterministicRand(i * 61 + 7) * 0.14,
        vz: (deterministicRand(i * 61 + 8) - 0.5) * 0.12,
        swayAmp: 0.08 + deterministicRand(i * 61 + 9) * 0.12,
        swayFreq: 0.45 + deterministicRand(i * 61 + 10) * 0.45,
        phase: dPhases[i],
      });
    }
    const dGeo = new THREE.BufferGeometry();
    const dAttr = new THREE.BufferAttribute(dPos, 3);
    dAttr.setUsage(THREE.DynamicDrawUsage);
    dGeo.setAttribute('position', dAttr);
    dGeo.setAttribute('aSize', new THREE.BufferAttribute(dSizes, 1));
    dGeo.setAttribute('aPhase', new THREE.BufferAttribute(dPhases, 1));
    const dMat = new THREE.ShaderMaterial({
      vertexShader: DIORAMA_POINT_VERT,
      fragmentShader: DIORAMA_POINT_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTwinkleSpeed: { value: 1.1 },
        uPixelRatio: {
          value: Math.min(
            window.devicePixelRatio || 1,
            MAP_PREVIEW_DIORAMA_CONFIG.maxPixelRatio
          ),
        },
        uColorCore: { value: new THREE.Color(0xf1f5f9) },
        uColorGlow: { value: new THREE.Color(0x93c5fd) },
        uOpacity: { value: 0.68 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dPoints = new THREE.Points(dGeo, dMat);
    dPoints.renderOrder = 5;
    scene.add(dPoints);
    this.disposables.push(dGeo, dMat);
    this.moonDustPos = dPos;
    this.moonDustAttr = dAttr;
    this.moonDustMat = dMat;

    // 3. Occasional distant shooting star streaking across the upper cosmic sky
    const shootGeo = new THREE.PlaneGeometry(7.2, 0.14);
    const shootMat = new THREE.ShaderMaterial({
      vertexShader: SHOOTING_STAR_VERT,
      fragmentShader: SHOOTING_STAR_FRAG,
      uniforms: { uOpacity: { value: 0 } },
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const shootMesh = new THREE.Mesh(shootGeo, shootMat);
    shootMesh.visible = false;
    shootMesh.renderOrder = 2;
    scene.add(shootMesh);
    this.disposables.push(shootGeo, shootMat);

    this.moonShootingStar = {
      mesh: shootMesh,
      mat: shootMat,
      active: false,
      cooldown: 1.8,
      age: 0,
      duration: 0.72,
      startX: -14,
      startY: 16,
      startZ: -44,
      dirX: 1,
      dirY: -0.35,
    };
  }

  // ============================================================================
  // ASYNC REAL `.glb` ASSET HYDRATION (SHARED VIA AssetLoader CACHE)
  // ============================================================================

  private startAssetHydration(): void {
    if (this.assetsLoadStarted || this.disposed) {
      return;
    }
    this.assetsLoadStarted = true;

    // Load small obstacle landmarks immediately, and hydrate heavy terrain GLBs sequentially
    // to keep peak RAM & GPU upload spikes low.
    for (let i = 0; i < this.mapOrder.length; i++) {
      const mapId = this.mapOrder[i];
      void this.hydrateMapObstacles(mapId);
    }
    void this.hydrateMapTerrainsSequentially();
  }

  private async hydrateMapTerrainsSequentially(): Promise<void> {
    for (let i = 0; i < this.mapOrder.length; i++) {
      if (this.disposed) {
        return;
      }
      const mapId = this.mapOrder[i];
      const bundle = this.bundles.get(mapId);
      if (!bundle || bundle.terrainLoaded) {
        continue;
      }
      const template = await this.assetLoader.ensureMapTerrainLoaded(mapId);
      if (!this.disposed && template && !bundle.terrainLoaded) {
        this.applyRealTerrainMaterial(bundle, template);
      }
    }
  }

  private async hydrateMapObstacles(mapId: MapId): Promise<void> {
    const bundle = this.bundles.get(mapId);
    if (!bundle || this.disposed) {
      return;
    }

    const biomeCfg = MAP_PREVIEW_DIORAMA_CONFIG.byMap[mapId];
    const uniqueKeys = new Set<MapObstacleAssetKey>();
    for (let i = 0; i < biomeCfg.assets.length; i++) {
      uniqueKeys.add(biomeCfg.assets[i].assetKey);
    }

    await Promise.all(
      Array.from(uniqueKeys).map((assetKey) =>
        this.assetLoader.ensureMapObstacleLoaded(assetKey).then((ok) => {
          if (!this.disposed && ok) {
            this.mountResolvedAsset(bundle, assetKey);
          }
        })
      )
    );
  }

  /**
   * Downsamples a heavy 2048x2048 terrain albedo into an independent 512x512 CanvasTexture
   * for the small offscreen preview card so the secondary WebGLRenderer never shares huge
   * GPU textures or ImageBitmaps with the main gameplay WebGLRenderer.
   */
  private createDownsampledAlbedoTexture(
    srcTex: THREE.Texture | null,
    repeat: number
  ): THREE.Texture | null {
    const img = srcTex?.image as CanvasImageSource | undefined;
    if (!srcTex || !img) {
      return null;
    }

    try {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, size, size);
        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
        tex.anisotropy = 4;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        this.disposables.push(tex);
        return tex;
      }
    } catch {
      // Fall back to cloned texture below if canvas readback is blocked
    }

    const fallback = srcTex.clone();
    fallback.wrapS = THREE.RepeatWrapping;
    fallback.wrapT = THREE.RepeatWrapping;
    fallback.repeat.set(repeat, repeat);
    fallback.anisotropy = 4;
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    this.disposables.push(fallback);
    return fallback;
  }

  private applyRealTerrainMaterial(
    bundle: DioramaSceneBundle,
    terrainTemplate: THREE.Group
  ): void {
    const gCfg = MAP_PREVIEW_DIORAMA_CONFIG.byMap[bundle.mapId].ground;
    let sourceMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
    terrainTemplate.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (
          m instanceof THREE.MeshStandardMaterial ||
          m instanceof THREE.MeshPhysicalMaterial
        ) {
          if (!sourceMat || (!sourceMat.map && m.map)) {
            sourceMat = m;
          }
        }
      }
    });

    if (!sourceMat) {
      return;
    }
    const src = sourceMat as THREE.MeshStandardMaterial;
    const bright = gCfg.surfaceBrightness;
    const brightCol = new THREE.Color().setRGB(
      bright,
      bright,
      bright,
      THREE.SRGBColorSpace
    );

    const albedoMap = this.createDownsampledAlbedoTexture(src.map, gCfg.textureRepeat);
    const matColor = albedoMap
      ? src.color.clone().multiply(brightCol)
      : new THREE.Color(gCfg.fallbackColor);

    const mat = new THREE.MeshStandardMaterial({
      color: matColor,
      map: albedoMap,
      roughness: Math.max(0.84, src.roughness),
      metalness: Math.min(0.12, src.metalness),
    });

    this.disposables.push(mat);
    bundle.groundMesh.material = mat;
    bundle.terrainLoaded = true;
  }

  private mountResolvedAsset(
    bundle: DioramaSceneBundle,
    assetKey: MapObstacleAssetKey
  ): void {
    const placements = MAP_PREVIEW_DIORAMA_CONFIG.byMap[bundle.mapId].assets;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      if (p.assetKey !== assetKey) continue;
      const slotId = `${assetKey}#${i}`;
      if (bundle.loadedAssetKeys.has(slotId)) continue;

      const meshGroup = this.assetLoader.createMapObstacleSync(
        p.assetKey,
        p.visualRadius
      );
      if (!meshGroup) continue;

      let sampledRockColor: THREE.Color | null = null;
      meshGroup.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = p.castShadow;
          child.receiveShadow = true;
          if (child.material) {
            const cloneOne = (m: THREE.Material): THREE.Material => {
              const cm = m.clone();
              this.disposables.push(cm);
              if (
                !sampledRockColor &&
                (cm instanceof THREE.MeshStandardMaterial ||
                  cm instanceof THREE.MeshPhysicalMaterial)
              ) {
                const texCol = sampleTextureAverageColor(cm.map);
                sampledRockColor = texCol
                  ? texCol.multiply(cm.color)
                  : cm.color.clone();
              }
              return cm;
            };
            child.material = Array.isArray(child.material)
              ? child.material.map(cloneOne)
              : cloneOne(child.material);
          }
        }
      });

      meshGroup.position.set(p.position.x, p.position.y, p.position.z);
      meshGroup.rotation.y = p.rotationY;
      bundle.assetsGroup.add(meshGroup);
      bundle.loadedAssetKeys.add(slotId);

      // Add 3-4 tiny color-synced low-poly pebbles around foreground rocks/rocket to ground them cleanly
      if (i === 0) {
        this.addForegroundPebbles(
          bundle,
          p.position.x,
          p.position.z,
          p.visualRadius,
          sampledRockColor ?? new THREE.Color(0x6b7280)
        );
      }
    }
  }

  private addForegroundPebbles(
    bundle: DioramaSceneBundle,
    cx: number,
    cz: number,
    radius: number,
    rockColor: THREE.Color
  ): void {
    const pebGeo = createLowPolyRockGeometry(47 + cx * 10, 0.24, 0.56);
    const pebMat = new THREE.MeshStandardMaterial({
      color: rockColor,
      roughness: 0.88,
      metalness: 0.05,
      flatShading: true,
    });
    const count = 5;
    const inst = new THREE.InstancedMesh(pebGeo, pebMat, count);
    for (let i = 0; i < count; i++) {
      const ang = -0.6 + (i / (count - 1)) * 2.9;
      const dist = radius * (0.85 + deterministicRand(i * 19 + 3) * 0.45);
      const pr = 0.14 + deterministicRand(i * 19 + 7) * 0.18;
      this.tmpDummy.position.set(
        cx + Math.cos(ang) * dist,
        pr * 0.2,
        cz + Math.sin(ang) * dist
      );
      this.tmpDummy.rotation.set(
        (deterministicRand(i * 19 + 9) - 0.5) * 0.4,
        deterministicRand(i * 19 + 11) * Math.PI * 2,
        0
      );
      this.tmpDummy.scale.set(pr * 1.2, pr * 0.6, pr);
      this.tmpDummy.updateMatrix();
      inst.setMatrixAt(i, this.tmpDummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.receiveShadow = true;
    bundle.assetsGroup.add(inst);
    this.disposables.push(pebGeo, pebMat, inst);
  }

  // ============================================================================
  // ANIMATION LOOP & LIFECYCLE (ONLY RUNS WHILE MAP SELECT IS OPEN)
  // ============================================================================

  /**
   * Synchronously hydrates all 3 diorama scenes from already-cached `AssetManager` models/terrains,
   * pre-compiles their GPU shaders, and paints frame 1 onto all 3 Map Select canvases during
   * Boot Loading Phase 4 so opening Map Select displays live 3D thumbnails in 0ms.
   */
  public async prebuildAndWarmup(): Promise<void> {
    if (this.disposed) {
      return;
    }
    if (!this.ensureRenderer()) {
      return;
    }
    const renderer = this.renderer!;
    this.assetsLoadStarted = true;

    for (let i = 0; i < this.mapOrder.length; i++) {
      if (this.disposed) {
        return;
      }
      const mapId = this.mapOrder[i];
      const bundle = this.bundles.get(mapId);
      if (!bundle) {
        continue;
      }

      // 1. Apply cached terrain material immediately from RAM
      const terrainTemplate =
        this.assetLoader.getMapTerrainTemplate(mapId) ??
        (await this.assetLoader.ensureMapTerrainLoaded(mapId));
      if (!this.disposed && terrainTemplate && !bundle.terrainLoaded) {
        this.applyRealTerrainMaterial(bundle, terrainTemplate);
      }

      // 2. Mount cached obstacle landmarks & rocks immediately from RAM
      const biomeCfg = MAP_PREVIEW_DIORAMA_CONFIG.byMap[mapId];
      const uniqueKeys = new Set<MapObstacleAssetKey>();
      for (let k = 0; k < biomeCfg.assets.length; k++) {
        uniqueKeys.add(biomeCfg.assets[k].assetKey);
      }
      for (const assetKey of uniqueKeys) {
        if (this.disposed) {
          return;
        }
        const ok =
          this.assetLoader.getMapObstacleTemplate(assetKey) !== null ||
          (await this.assetLoader.ensureMapObstacleLoaded(assetKey));
        if (!this.disposed && ok) {
          this.mountResolvedAsset(bundle, assetKey);
        }
      }

      // 3. Force GPU shader compilation + paint crisp initial frame onto this card's `<canvas>`
      renderer.compile(bundle.scene, bundle.camera);
      this.updateVfx(0.016);
      const dstCanvas = this.targetCanvases.get(mapId);
      const ctx = this.targetContexts.get(mapId);
      if (dstCanvas && ctx) {
        renderer.render(bundle.scene, bundle.camera);
        ctx.drawImage(renderer.domElement, 0, 0, dstCanvas.width, dstCanvas.height);
        dstCanvas.classList.add('is-ready');
      }
      await yieldAnimationFrame();
    }
  }

  public start(): void {
    if (this.disposed || this.active) {
      return;
    }
    if (!this.ensureRenderer()) {
      return;
    }
    this.active = true;
    this.startAssetHydration();
    this.lastFrameTime = performance.now();
    this.renderAllFrames();

    const targetIntervalMs = 1000 / Math.max(15, MAP_PREVIEW_DIORAMA_CONFIG.targetFps);
    let lastRenderMs = this.lastFrameTime;

    const tick = (now: number): void => {
      if (!this.active || this.disposed) {
        this.rafId = null;
        return;
      }
      const elapsedSinceRender = now - lastRenderMs;
      if (elapsedSinceRender >= targetIntervalMs - 1) {
        const dt = Math.min(0.08, Math.max(0.001, (now - this.lastFrameTime) / 1000));
        this.lastFrameTime = now;
        lastRenderMs = now;
        this.updateVfx(dt);
        this.renderAllFrames();
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public stop(): void {
    this.active = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateVfx(dt: number): void {
    this.elapsedSec += dt;
    const t = this.elapsedSec;

    // 1. Jungle fireflies + falling leaves
    if (this.jungleFireflyPos && this.jungleFireflyAttr && this.jungleFireflyMat) {
      for (let i = 0; i < this.jungleFireflies.length; i++) {
        const f = this.jungleFireflies[i];
        f.x += (f.vx + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp) * dt;
        f.y += (f.vy + Math.cos(t * f.swayFreq * 0.8 + f.phase) * f.swayAmp * 0.5) * dt;
        f.z += f.vz * dt;
        if (f.x < -7) f.x = 7;
        else if (f.x > 7) f.x = -7;
        if (f.y < 0.3) f.y = 3.8;
        else if (f.y > 3.9) f.y = 0.35;
        if (f.z < -16) f.z = 4.5;
        else if (f.z > 5) f.z = -15.5;
        const i3 = i * 3;
        this.jungleFireflyPos[i3] = f.x;
        this.jungleFireflyPos[i3 + 1] = f.y;
        this.jungleFireflyPos[i3 + 2] = f.z;
      }
      this.jungleFireflyAttr.needsUpdate = true;
      this.jungleFireflyMat.uniforms.uTime.value = t;
    }

    if (this.jungleLeavesMesh) {
      for (let i = 0; i < this.jungleLeaves.length; i++) {
        const lf = this.jungleLeaves[i];
        lf.x += (lf.vx + Math.sin(t * 1.4 + lf.phase) * 0.3) * dt;
        lf.y += lf.vy * dt;
        lf.z += lf.vz * dt;
        lf.rx += lf.spin * dt;
        lf.ry += lf.spin * 0.7 * dt;
        if (lf.y < 0.08 || lf.x > 7.5) {
          lf.y = 4.3 + (i % 3) * 0.4;
          lf.x = -6.8 + (i % 5) * 2.2;
          lf.z = -9.5 + (i % 4) * 3.5;
        }
        this.tmpDummy.position.set(lf.x, lf.y, lf.z);
        this.tmpDummy.rotation.set(lf.rx, lf.ry, lf.rz);
        this.tmpDummy.scale.setScalar(lf.scale);
        this.tmpDummy.updateMatrix();
        this.jungleLeavesMesh.setMatrixAt(i, this.tmpDummy.matrix);
      }
      this.jungleLeavesMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Desert wind ribbons + blowing sand motes
    for (let i = 0; i < this.desertRibbons.length; i++) {
      const r = this.desertRibbons[i];
      r.mesh.position.x += r.speed * dt;
      if (r.mesh.position.x > 11.5) {
        r.mesh.position.x = -11.5;
      }
      r.mesh.position.y = r.baseY + Math.sin(t * 1.3 + r.phase) * 0.12;
      r.mat.uniforms.uTime.value = t;
    }

    if (this.desertSandPos && this.desertSandAttr && this.desertSandMat) {
      for (let i = 0; i < this.desertSandMotes.length; i++) {
        const m = this.desertSandMotes[i];
        m.x += m.vx * dt;
        m.y += (m.vy + Math.sin(t * m.swayFreq + m.phase) * m.swayAmp) * dt;
        m.z += m.vz * dt;
        if (m.x > 9.5) m.x = -9.5;
        if (m.y < 0.2) m.y = 3.9;
        else if (m.y > 4.0) m.y = 0.25;
        if (m.z > 5.0) m.z = -13.0;
        const i3 = i * 3;
        this.desertSandPos[i3] = m.x;
        this.desertSandPos[i3 + 1] = m.y;
        this.desertSandPos[i3 + 2] = m.z;
      }
      this.desertSandAttr.needsUpdate = true;
      this.desertSandMat.uniforms.uTime.value = t;
    }

    // 3. Moon twinkling stars + zero-G silver dust + occasional distant shooting star
    if (this.moonStarsMat) {
      this.moonStarsMat.uniforms.uTime.value = t;
    }

    if (this.moonDustPos && this.moonDustAttr && this.moonDustMat) {
      for (let i = 0; i < this.moonDustMotes.length; i++) {
        const m = this.moonDustMotes[i];
        m.x += (m.vx + Math.sin(t * m.swayFreq + m.phase) * m.swayAmp) * dt;
        m.y += m.vy * dt;
        m.z += m.vz * dt;
        if (m.y > 4.6) m.y = 0.2;
        if (m.x < -7.5) m.x = 7.5;
        else if (m.x > 7.5) m.x = -7.5;
        const i3 = i * 3;
        this.moonDustPos[i3] = m.x;
        this.moonDustPos[i3 + 1] = m.y;
        this.moonDustPos[i3 + 2] = m.z;
      }
      this.moonDustAttr.needsUpdate = true;
      this.moonDustMat.uniforms.uTime.value = t;
    }

    if (this.moonShootingStar) {
      const st = this.moonShootingStar;
      const mCfg = MAP_PREVIEW_DIORAMA_CONFIG.vfx.moon;
      if (!st.active) {
        st.cooldown -= dt;
        if (st.cooldown <= 0) {
          st.active = true;
          st.age = 0;
          st.startX = -18 + Math.random() * 14;
          st.startY = 13 + Math.random() * 6;
          st.startZ = -42;
          st.dirX = 0.92;
          st.dirY = -0.34 - Math.random() * 0.14;
          st.mesh.rotation.set(0, 0, Math.atan2(st.dirY, st.dirX));
          st.mesh.visible = true;
        }
      } else {
        st.age += dt;
        if (st.age >= st.duration) {
          st.active = false;
          st.mesh.visible = false;
          st.mat.uniforms.uOpacity.value = 0;
          st.cooldown =
            mCfg.shootingStarIntervalMin +
            Math.random() * (mCfg.shootingStarIntervalMax - mCfg.shootingStarIntervalMin);
        } else {
          const u = st.age / st.duration;
          const dist = u * 26;
          st.mesh.position.set(
            st.startX + st.dirX * dist,
            st.startY + st.dirY * dist,
            st.startZ
          );
          st.mat.uniforms.uOpacity.value = Math.sin(u * Math.PI) * 0.9;
        }
      }
    }
  }

  private renderAllFrames(): void {
    const renderer = this.renderer;
    if (!renderer) {
      return;
    }
    const srcCanvas = renderer.domElement;

    for (let i = 0; i < this.mapOrder.length; i++) {
      const mapId = this.mapOrder[i];
      const bundle = this.bundles.get(mapId);
      const dstCanvas = this.targetCanvases.get(mapId);
      const ctx = this.targetContexts.get(mapId);
      if (!bundle || !dstCanvas || !ctx) {
        continue;
      }
      renderer.render(bundle.scene, bundle.camera);
      ctx.drawImage(srcCanvas, 0, 0, dstCanvas.width, dstCanvas.height);
      if (!dstCanvas.classList.contains('is-ready')) {
        dstCanvas.classList.add('is-ready');
      }
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stop();

    for (let i = 0; i < this.disposables.length; i++) {
      safeDisposeResource(this.disposables[i]);
    }
    this.disposables.length = 0;
    this.bundles.clear();
    this.targetCanvases.clear();
    this.targetContexts.clear();

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}
