import * as THREE from 'three';
import type { MapId } from '../config/assetsManifest';
import { PAUSE_ENV_CONFIG } from '../config/gameConfig';
import { AssetManager, safeDisposeResource } from '../core/AssetManager';

const FIREFLY_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;

uniform float uTime;
uniform float uTwinkleSpeed;
uniform float uPixelRatio;

varying float vTwinkle;

void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  float depthScale = clamp(10.5 / max(1.5, -mvPos.z), 0.55, 1.55);
  gl_PointSize = aSize * uPixelRatio * depthScale;
  vTwinkle = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * uTwinkleSpeed + aPhase));
  gl_Position = projectionMatrix * mvPos;
}
`;

const FIREFLY_FRAG = /* glsl */ `
uniform vec3 uColorCore;
uniform vec3 uColorGlow;
uniform float uOpacity;

varying float vTwinkle;

void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;

  float halo = smoothstep(0.5, 0.04, r);
  float core = smoothstep(0.24, 0.0, r);
  vec3 col = mix(uColorGlow, uColorCore, core);
  float alpha = (halo * halo * 0.72 + core * 0.6) * vTwinkle * uOpacity;
  gl_FragColor = vec4(col, alpha);
}
`;

const SOFT_MOTE_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;

uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  float depthScale = clamp(10.5 / max(1.5, -mvPos.z), 0.55, 1.5);
  gl_PointSize = aSize * uPixelRatio * depthScale;
  vAlpha = 0.55 + 0.45 * sin(uTime * 1.15 + aPhase);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SOFT_MOTE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;

varying float vAlpha;

void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.08, r);
  gl_FragColor = vec4(uColor, soft * soft * vAlpha * uOpacity);
}
`;

const DESERT_RIBBON_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DESERT_RIBBON_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uPhase;

varying vec2 vUv;

void main() {
  // Soft taper along both length ends (u) and thin vertical edges (v)
  float endFade = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
  float edgeFade = smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  // Subtle travelling wind wisp density modulation
  float wisp = 0.55 + 0.45 * sin(vUv.x * 12.566 - uTime * 3.2 + uPhase);
  float alpha = endFade * edgeFade * wisp * uOpacity;
  if (alpha <= 0.003) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

interface OrbitParticle {
  angle: number;
  radius: number;
  y: number;
  angSpeed: number;
  bobAmp: number;
  bobFreq: number;
  radialAmp: number;
  phase: number;
}

interface MoonRockItem {
  x: number;
  y: number;
  z: number;
  vy: number;
  rx: number;
  ry: number;
  rz: number;
  spinX: number;
  spinY: number;
  scale: number;
  phase: number;
}

interface DesertRibbonItem {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  baseY: number;
  baseZ: number;
  speed: number;
  phase: number;
}

interface DesertMoteItem {
  vx: number;
  vy: number;
  vz: number;
  phase: number;
}

/**
 * Isolated 3D Pause Screen Map Diorama & Ambient VFX layer:
 * - Renders a circular real-map terrain ground disc flush at `y = 0` using cloned
 *   PBR textures from the active map's `.glb` (`rung-v02`, `samac-v2`, Moon regolith)
 *   with exact `surfaceBrightness` and a smooth procedural radial alpha falloff mask.
 * - Runs lightweight per-map live VFX on `pauseDt` while combat simulation is frozen:
 *     - Jungle (`rung-ram`): slow glowing yellow-green fireflies.
 *     - Moon (`mat-trang`): zero-gravity floating silver dust & micro-rock flecks.
 *     - Desert (`sa-mac`): delicate passing sand-wind streak ribbons & fine sand motes.
 * - `clearActiveMap()` disposes all per-map cloned textures, materials & VFX buffers
 *   immediately on Resume / Restart / Exit so zero memory or objects leak into gameplay.
 */
export function createPauseRadialAlphaTexture(): THREE.CanvasTexture {
  const gCfg = PAUSE_ENV_CONFIG.ground;
  const size = gCfg.alphaMapSize;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const half = (size - 1) * 0.5;
  const rInner = gCfg.fadeInnerRadiusNorm;
  const rOuter = gCfg.fadeOuterRadiusNorm;
  const span = Math.max(0.001, rOuter - rInner);

  for (let y = 0; y < size; y++) {
    const dy = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dist = Math.hypot(dx, dy);

      let alpha = 1;
      if (dist >= rOuter) {
        alpha = 0;
      } else if (dist > rInner) {
        const t = (dist - rInner) / span;
        // Smooth quintic-like falloff so circular terrain dissolves seamlessly into dark background
        const smooth = t * t * (3 - 2 * t);
        alpha = Math.pow(1 - smooth, 1.35);
      }

      const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = byte;
      data[idx + 1] = byte;
      data[idx + 2] = byte;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1, 1);
  tex.needsUpdate = true;
  return tex;
}

export class PauseMapBackdropVisual {
  public readonly root = new THREE.Group();

  private readonly sharedGroundGeo: THREE.CircleGeometry;
  private readonly sharedRadialAlphaMap: THREE.CanvasTexture;

  private activeMapId: MapId | null = null;
  private activeGroundMesh: THREE.Mesh | null = null;
  private readonly activeVfxGroup = new THREE.Group();
  private readonly activeDisposables: (
    | THREE.BufferGeometry
    | THREE.Material
    | THREE.Texture
  )[] = [];

  // Jungle fireflies state
  private fireflyPositions: Float32Array | null = null;
  private fireflyPosAttr: THREE.BufferAttribute | null = null;
  private fireflyMat: THREE.ShaderMaterial | null = null;
  private readonly fireflyItems: OrbitParticle[] = [];

  // Moon zero-G dust + micro-rocks state
  private moonDustPositions: Float32Array | null = null;
  private moonDustPosAttr: THREE.BufferAttribute | null = null;
  private moonDustMat: THREE.ShaderMaterial | null = null;
  private readonly moonDustItems: OrbitParticle[] = [];
  private moonRocksMesh: THREE.InstancedMesh | null = null;
  private readonly moonRockItems: MoonRockItem[] = [];

  // Desert sand wind ribbons + fine blowing sand motes state
  private readonly desertRibbons: DesertRibbonItem[] = [];
  private desertMotePositions: Float32Array | null = null;
  private desertMotePosAttr: THREE.BufferAttribute | null = null;
  private desertMoteMat: THREE.ShaderMaterial | null = null;
  private readonly desertMoteItems: DesertMoteItem[] = [];

  private readonly tmpDummy = new THREE.Object3D();
  private elapsedSec = 0;
  private disposed = false;

  constructor() {
    this.root.name = 'PauseMapBackdropGroup';
    this.activeVfxGroup.name = 'PauseMapAmbientVfx';
    this.root.add(this.activeVfxGroup);

    const gCfg = PAUSE_ENV_CONFIG.ground;
    this.sharedGroundGeo = new THREE.CircleGeometry(gCfg.radius, gCfg.radialSegments);
    this.sharedGroundGeo.rotateX(-Math.PI / 2);

    this.sharedRadialAlphaMap = AssetManager.getInstance().getOrCreateProceduralTexture(
      'pause:radial-alpha',
      () => createPauseRadialAlphaTexture()
    );
  }

  private deterministicHash(n: number): number {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  public loadForMap(
    mapId: MapId,
    terrainTemplate: THREE.Object3D | null,
    maxAnisotropy: number
  ): void {
    if (this.disposed) {
      return;
    }

    this.clearActiveMap();
    this.activeMapId = mapId;
    this.elapsedSec = 0;

    this.buildCircularMapGround(mapId, terrainTemplate, maxAnisotropy);
    this.buildBiomeVfx(mapId);
    this.root.visible = true;
  }

  private buildCircularMapGround(
    mapId: MapId,
    terrainTemplate: THREE.Object3D | null,
    maxAnisotropy: number
  ): void {
    const gCfg = PAUSE_ENV_CONFIG.ground;
    const clampedAniso = Math.min(8, Math.max(1, maxAnisotropy));
    const brightness = gCfg.surfaceBrightnessByMap[mapId] ?? 0.85;
    const brightnessColor = new THREE.Color().setRGB(
      brightness,
      brightness,
      brightness,
      THREE.SRGBColorSpace
    );

    // Find primary PBR terrain material from loaded map `.glb` (`rung-v02`, `samac-v2`, Moon regolith)
    let sourceStdMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
    if (terrainTemplate) {
      terrainTemplate.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || !child.material) {
          return;
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (
            m instanceof THREE.MeshStandardMaterial ||
            m instanceof THREE.MeshPhysicalMaterial
          ) {
            if (!sourceStdMat || (!sourceStdMat.map && m.map)) {
              sourceStdMat = m;
            }
          }
        }
      });
    }

    const cloneTiledTex = (
      tex: THREE.Texture | null,
      isAlbedo: boolean
    ): THREE.Texture | null => {
      if (!tex) {
        return null;
      }
      const cloned = tex.clone();
      cloned.wrapS = THREE.RepeatWrapping;
      cloned.wrapT = THREE.RepeatWrapping;
      cloned.repeat.set(gCfg.textureRepeat, gCfg.textureRepeat);
      cloned.anisotropy = clampedAniso;
      if (isAlbedo) {
        cloned.colorSpace = THREE.SRGBColorSpace;
      }
      cloned.needsUpdate = true;
      this.activeDisposables.push(cloned);
      return cloned;
    };

    let groundMat: THREE.MeshStandardMaterial;
    if (sourceStdMat) {
      const src = sourceStdMat as THREE.MeshStandardMaterial;
      groundMat = new THREE.MeshStandardMaterial({
        color: src.color.clone().multiply(brightnessColor),
        map: cloneTiledTex(src.map, true),
        normalMap: cloneTiledTex(src.normalMap, false),
        normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
        roughnessMap: cloneTiledTex(src.roughnessMap, false),
        metalnessMap: cloneTiledTex(src.metalnessMap, false),
        aoMap: cloneTiledTex(src.aoMap, false),
        roughness: Math.max(0.65, src.roughness),
        metalness: Math.min(0.25, src.metalness),
        alphaMap: this.sharedRadialAlphaMap,
        transparent: true,
        depthWrite: false,
      });
    } else {
      groundMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(gCfg.fallbackColorByMap[mapId]).multiply(brightnessColor),
        roughness: 0.88,
        metalness: 0.08,
        alphaMap: this.sharedRadialAlphaMap,
        transparent: true,
        depthWrite: false,
      });
    }

    this.activeDisposables.push(groundMat);

    const mesh = new THREE.Mesh(this.sharedGroundGeo, groundMat);
    mesh.position.set(0, -0.004, 0);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 0;

    this.activeGroundMesh = mesh;
    this.root.add(mesh);
  }

  private buildBiomeVfx(mapId: MapId): void {
    switch (mapId) {
      case 'rung-ram':
        this.buildJungleFireflies();
        break;
      case 'mat-trang':
        this.buildMoonZeroGravityVfx();
        break;
      case 'sa-mac':
        this.buildDesertSandWindVfx();
        break;
    }
  }

  // ---- JUNGLE (`rung-ram`): WARM YELLOW-GREEN FLOATING FIREFLIES ----
  private buildJungleFireflies(): void {
    const cfg = PAUSE_ENV_CONFIG.vfx.jungle;
    const count = cfg.fireflyCount;

    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const angle = this.deterministicHash(i * 11.3 + 1) * Math.PI * 2;
      const radius =
        cfg.minRadius +
        this.deterministicHash(i * 11.3 + 2) * (cfg.maxRadius - cfg.minRadius);
      const y = cfg.minY + this.deterministicHash(i * 11.3 + 3) * (cfg.maxY - cfg.minY);
      const phase = this.deterministicHash(i * 11.3 + 4) * Math.PI * 2;
      const dir = this.deterministicHash(i * 11.3 + 5) > 0.5 ? 1 : -1;

      this.fireflyItems.push({
        angle,
        radius,
        y,
        angSpeed: dir * (0.1 + this.deterministicHash(i * 11.3 + 6) * 0.22) * cfg.driftSpeed,
        bobAmp: 0.14 + this.deterministicHash(i * 11.3 + 7) * 0.24,
        bobFreq: 0.6 + this.deterministicHash(i * 11.3 + 8) * 0.8,
        radialAmp: 0.12 + this.deterministicHash(i * 11.3 + 9) * 0.22,
        phase,
      });

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      sizes[i] =
        cfg.minSizePx + this.deterministicHash(i * 11.3 + 10) * (cfg.maxSizePx - cfg.minSizePx);
      phases[i] = phase;
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: FIREFLY_VERT,
      fragmentShader: FIREFLY_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uTwinkleSpeed: { value: cfg.twinkleSpeed },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColorCore: { value: new THREE.Color(cfg.colorCore) },
        uColorGlow: { value: new THREE.Color(cfg.colorGlow) },
        uOpacity: { value: cfg.opacity },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.activeDisposables.push(geo, mat);
    this.fireflyPositions = positions;
    this.fireflyPosAttr = posAttr;
    this.fireflyMat = mat;

    const points = new THREE.Points(geo, mat);
    points.renderOrder = 4;
    points.frustumCulled = false;
    this.activeVfxGroup.add(points);
  }

  // ---- MOON (`mat-trang`): ZERO-GRAVITY SILVER DUST & MICRO-ROCK FLECKS ----
  private buildMoonZeroGravityVfx(): void {
    const cfg = PAUSE_ENV_CONFIG.vfx.moon;

    // 1. Silvery zero-G suspended dust motes
    const dCount = cfg.dustCount;
    const positions = new Float32Array(dCount * 3);
    const sizes = new Float32Array(dCount);
    const phases = new Float32Array(dCount);

    for (let i = 0; i < dCount; i++) {
      const angle = this.deterministicHash(i * 17.7 + 1) * Math.PI * 2;
      const radius =
        cfg.minRadius +
        this.deterministicHash(i * 17.7 + 2) * (cfg.maxRadius - cfg.minRadius);
      const y = cfg.minY + this.deterministicHash(i * 17.7 + 3) * (cfg.maxY - cfg.minY);
      const phase = this.deterministicHash(i * 17.7 + 4) * Math.PI * 2;
      const dir = this.deterministicHash(i * 17.7 + 5) > 0.5 ? 1 : -1;

      this.moonDustItems.push({
        angle,
        radius,
        y,
        angSpeed: dir * (0.05 + this.deterministicHash(i * 17.7 + 6) * 0.1) * cfg.driftSpeed,
        bobAmp: 0.08 + this.deterministicHash(i * 17.7 + 7) * 0.14,
        bobFreq: 0.35 + this.deterministicHash(i * 17.7 + 8) * 0.45,
        radialAmp: 0.06 + this.deterministicHash(i * 17.7 + 9) * 0.12,
        phase,
      });

      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      sizes[i] =
        cfg.minSizePx + this.deterministicHash(i * 17.7 + 10) * (cfg.maxSizePx - cfg.minSizePx);
      phases[i] = phase;
    }

    const dustGeo = new THREE.BufferGeometry();
    const dustPosAttr = new THREE.BufferAttribute(positions, 3);
    dustPosAttr.setUsage(THREE.DynamicDrawUsage);
    dustGeo.setAttribute('position', dustPosAttr);
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const dustMat = new THREE.ShaderMaterial({
      vertexShader: SOFT_MOTE_VERT,
      fragmentShader: SOFT_MOTE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColor: { value: new THREE.Color(cfg.dustColor) },
        uOpacity: { value: cfg.dustOpacity },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.activeDisposables.push(dustGeo, dustMat);
    this.moonDustPositions = positions;
    this.moonDustPosAttr = dustPosAttr;
    this.moonDustMat = dustMat;

    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.renderOrder = 4;
    dustPoints.frustumCulled = false;
    this.activeVfxGroup.add(dustPoints);

    // 2. Tiny zero-gravity tumbling lunar micro-rock fragments (single InstancedMesh)
    const rockGeo = new THREE.OctahedronGeometry(0.048, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: cfg.rockColor,
      roughness: 0.78,
      metalness: 0.18,
    });
    this.activeDisposables.push(rockGeo, rockMat);

    const instanced = new THREE.InstancedMesh(rockGeo, rockMat, cfg.rockCount);
    instanced.frustumCulled = false;
    for (let i = 0; i < cfg.rockCount; i++) {
      const ang = (i / cfg.rockCount) * Math.PI * 2 + this.deterministicHash(i * 23.1) * 0.5;
      const rad =
        cfg.minRadius +
        0.25 +
        this.deterministicHash(i * 23.1 + 1) * (cfg.maxRadius - cfg.minRadius - 0.5);
      const item: MoonRockItem = {
        x: Math.cos(ang) * rad,
        y: cfg.minY + this.deterministicHash(i * 23.1 + 2) * (cfg.maxY - cfg.minY),
        z: Math.sin(ang) * rad,
        vy: 0.045 + this.deterministicHash(i * 23.1 + 3) * 0.06,
        rx: this.deterministicHash(i * 23.1 + 4) * Math.PI,
        ry: this.deterministicHash(i * 23.1 + 5) * Math.PI,
        rz: this.deterministicHash(i * 23.1 + 6) * Math.PI,
        spinX: (this.deterministicHash(i * 23.1 + 7) - 0.5) * cfg.tumbleSpeed,
        spinY: (this.deterministicHash(i * 23.1 + 8) - 0.5) * cfg.tumbleSpeed,
        scale: 0.65 + this.deterministicHash(i * 23.1 + 9) * 0.85,
        phase: this.deterministicHash(i * 23.1 + 10) * Math.PI * 2,
      };
      this.moonRockItems.push(item);
      this.tmpDummy.position.set(item.x, item.y, item.z);
      this.tmpDummy.rotation.set(item.rx, item.ry, item.rz);
      this.tmpDummy.scale.setScalar(item.scale);
      this.tmpDummy.updateMatrix();
      instanced.setMatrixAt(i, this.tmpDummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    this.moonRocksMesh = instanced;
    this.activeVfxGroup.add(instanced);
  }

  // ---- DESERT (`sa-mac`): SUBTLE SAND-WIND STREAK RIBBONS & FINE BLOWING SAND ----
  private buildDesertSandWindVfx(): void {
    const cfg = PAUSE_ENV_CONFIG.vfx.desert;

    // 1. Delicate passing sand-wind streak ribbons
    const ribbonGeo = new THREE.PlaneGeometry(3.4, 0.14, 10, 1);
    // Gentle graceful wave arch in ribbon strip
    const posArr = ribbonGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posArr.count; i++) {
      const px = posArr.getX(i);
      const py = posArr.getY(i);
      posArr.setY(i, py + Math.sin((px / 1.7) * Math.PI * 0.5) * 0.08);
    }
    posArr.needsUpdate = true;
    this.activeDisposables.push(ribbonGeo);

    for (let i = 0; i < cfg.ribbonCount; i++) {
      const phase = this.deterministicHash(i * 31.3 + 1) * Math.PI * 2;
      const mat = new THREE.ShaderMaterial({
        vertexShader: DESERT_RIBBON_VERT,
        fragmentShader: DESERT_RIBBON_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(cfg.ribbonColor) },
          uOpacity: { value: cfg.ribbonOpacity * (0.75 + this.deterministicHash(i * 31.3 + 2) * 0.5) },
          uTime: { value: 0 },
          uPhase: { value: phase },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.activeDisposables.push(mat);

      const mesh = new THREE.Mesh(ribbonGeo, mat);
      const x = -cfg.areaHalfX + this.deterministicHash(i * 31.3 + 3) * cfg.areaHalfX * 2;
      const y = cfg.minY + 0.1 + this.deterministicHash(i * 31.3 + 4) * (cfg.maxY - cfg.minY - 0.35);
      // Place ribbons mostly behind/around tank so they never cloud the tank chassis
      const zRaw = -cfg.areaHalfZ + this.deterministicHash(i * 31.3 + 5) * cfg.areaHalfZ * 2;
      const z = Math.abs(zRaw) < 1.1 ? (zRaw < 0 ? -1.45 : 1.55) : zRaw;

      mesh.position.set(x, y, z);
      mesh.rotation.y = -0.18 + (this.deterministicHash(i * 31.3 + 6) - 0.5) * 0.16;
      mesh.rotation.x = -0.14;
      mesh.scale.set(
        0.75 + this.deterministicHash(i * 31.3 + 7) * 0.55,
        0.7 + this.deterministicHash(i * 31.3 + 8) * 0.5,
        1
      );
      mesh.renderOrder = 4;

      this.activeVfxGroup.add(mesh);
      this.desertRibbons.push({
        mesh,
        mat,
        baseY: y,
        baseZ: z,
        speed: cfg.ribbonSpeed * (0.78 + this.deterministicHash(i * 31.3 + 9) * 0.48),
        phase,
      });
    }

    // 2. Fine drifting warm sand motes
    const mCount = cfg.sandMoteCount;
    const positions = new Float32Array(mCount * 3);
    const sizes = new Float32Array(mCount);
    const phases = new Float32Array(mCount);

    for (let i = 0; i < mCount; i++) {
      positions[i * 3] =
        -cfg.areaHalfX + this.deterministicHash(i * 41.1 + 1) * cfg.areaHalfX * 2;
      positions[i * 3 + 1] =
        cfg.minY + this.deterministicHash(i * 41.1 + 2) * (cfg.maxY - cfg.minY);
      positions[i * 3 + 2] =
        -cfg.areaHalfZ + this.deterministicHash(i * 41.1 + 3) * cfg.areaHalfZ * 2;

      sizes[i] =
        cfg.minSizePx + this.deterministicHash(i * 41.1 + 4) * (cfg.maxSizePx - cfg.minSizePx);
      phases[i] = this.deterministicHash(i * 41.1 + 5) * Math.PI * 2;

      this.desertMoteItems.push({
        vx: cfg.sandSpeed * (0.7 + this.deterministicHash(i * 41.1 + 6) * 0.65),
        vy: (this.deterministicHash(i * 41.1 + 7) - 0.45) * 0.16,
        vz: 0.25 + this.deterministicHash(i * 41.1 + 8) * 0.35,
        phase: phases[i],
      });
    }

    const moteGeo = new THREE.BufferGeometry();
    const motePosAttr = new THREE.BufferAttribute(positions, 3);
    motePosAttr.setUsage(THREE.DynamicDrawUsage);
    moteGeo.setAttribute('position', motePosAttr);
    moteGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const moteMat = new THREE.ShaderMaterial({
      vertexShader: SOFT_MOTE_VERT,
      fragmentShader: SOFT_MOTE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColor: { value: new THREE.Color(cfg.sandMoteColor) },
        uOpacity: { value: cfg.sandMoteOpacity },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.activeDisposables.push(moteGeo, moteMat);
    this.desertMotePositions = positions;
    this.desertMotePosAttr = motePosAttr;
    this.desertMoteMat = moteMat;

    const motePoints = new THREE.Points(moteGeo, moteMat);
    motePoints.renderOrder = 4;
    motePoints.frustumCulled = false;
    this.activeVfxGroup.add(motePoints);
  }

  public update(pauseDt: number): void {
    if (this.disposed || !this.root.visible || !this.activeMapId) {
      return;
    }
    const dt = Math.min(0.05, Math.max(0, pauseDt));
    this.elapsedSec += dt;

    if (this.activeMapId === 'rung-ram') {
      this.updateJungleFireflies(dt);
    } else if (this.activeMapId === 'mat-trang') {
      this.updateMoonZeroGravityVfx(dt);
    } else if (this.activeMapId === 'sa-mac') {
      this.updateDesertSandWindVfx(dt);
    }
  }

  private updateJungleFireflies(dt: number): void {
    if (!this.fireflyPositions || !this.fireflyPosAttr || !this.fireflyMat) {
      return;
    }
    const t = this.elapsedSec;
    for (let i = 0; i < this.fireflyItems.length; i++) {
      const f = this.fireflyItems[i];
      f.angle += f.angSpeed * dt;
      const r = f.radius + Math.sin(t * f.bobFreq * 0.7 + f.phase) * f.radialAmp;
      const y = f.y + Math.sin(t * f.bobFreq + f.phase) * f.bobAmp;
      const i3 = i * 3;
      this.fireflyPositions[i3] = Math.cos(f.angle) * r;
      this.fireflyPositions[i3 + 1] = y;
      this.fireflyPositions[i3 + 2] = Math.sin(f.angle) * r;
    }
    this.fireflyPosAttr.needsUpdate = true;
    this.fireflyMat.uniforms.uTime.value = t;
  }

  private updateMoonZeroGravityVfx(dt: number): void {
    const cfg = PAUSE_ENV_CONFIG.vfx.moon;
    const t = this.elapsedSec;

    if (this.moonDustPositions && this.moonDustPosAttr && this.moonDustMat) {
      for (let i = 0; i < this.moonDustItems.length; i++) {
        const d = this.moonDustItems[i];
        d.angle += d.angSpeed * dt;
        d.y += 0.035 * dt;
        if (d.y > cfg.maxY) {
          d.y = cfg.minY;
        }
        const r = d.radius + Math.sin(t * d.bobFreq + d.phase) * d.radialAmp;
        const i3 = i * 3;
        this.moonDustPositions[i3] = Math.cos(d.angle) * r;
        this.moonDustPositions[i3 + 1] = d.y + Math.sin(t * d.bobFreq + d.phase) * d.bobAmp;
        this.moonDustPositions[i3 + 2] = Math.sin(d.angle) * r;
      }
      this.moonDustPosAttr.needsUpdate = true;
      this.moonDustMat.uniforms.uTime.value = t;
    }

    if (this.moonRocksMesh) {
      for (let i = 0; i < this.moonRockItems.length; i++) {
        const rock = this.moonRockItems[i];
        rock.y += rock.vy * dt;
        if (rock.y > cfg.maxY) {
          rock.y = cfg.minY;
        }
        rock.rx += rock.spinX * dt;
        rock.ry += rock.spinY * dt;
        const swayX = Math.sin(t * 0.45 + rock.phase) * 0.14;
        const swayZ = Math.cos(t * 0.38 + rock.phase) * 0.14;

        this.tmpDummy.position.set(rock.x + swayX, rock.y, rock.z + swayZ);
        this.tmpDummy.rotation.set(rock.rx, rock.ry, rock.rz);
        this.tmpDummy.scale.setScalar(rock.scale);
        this.tmpDummy.updateMatrix();
        this.moonRocksMesh.setMatrixAt(i, this.tmpDummy.matrix);
      }
      this.moonRocksMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateDesertSandWindVfx(dt: number): void {
    const cfg = PAUSE_ENV_CONFIG.vfx.desert;
    const t = this.elapsedSec;
    const limitX = cfg.areaHalfX + 1.8;

    for (let i = 0; i < this.desertRibbons.length; i++) {
      const r = this.desertRibbons[i];
      r.mesh.position.x += r.speed * dt;
      if (r.mesh.position.x > limitX) {
        r.mesh.position.x = -limitX;
      }
      r.mesh.position.y = r.baseY + Math.sin(t * 1.4 + r.phase) * 0.12;
      r.mat.uniforms.uTime.value = t;
    }

    if (this.desertMotePositions && this.desertMotePosAttr && this.desertMoteMat) {
      for (let i = 0; i < this.desertMoteItems.length; i++) {
        const m = this.desertMoteItems[i];
        const i3 = i * 3;
        let x = this.desertMotePositions[i3] + m.vx * dt;
        let y =
          this.desertMotePositions[i3 + 1] +
          (m.vy + Math.sin(t * 2.1 + m.phase) * 0.14) * dt;
        let z = this.desertMotePositions[i3 + 2] + m.vz * dt;

        if (x > cfg.areaHalfX) x = -cfg.areaHalfX;
        if (y < cfg.minY) y = cfg.maxY;
        else if (y > cfg.maxY) y = cfg.minY;
        if (z > cfg.areaHalfZ) z = -cfg.areaHalfZ;

        this.desertMotePositions[i3] = x;
        this.desertMotePositions[i3 + 1] = y;
        this.desertMotePositions[i3 + 2] = z;
      }
      this.desertMotePosAttr.needsUpdate = true;
      this.desertMoteMat.uniforms.uTime.value = t;
    }
  }

  public handleResize(): void {
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.fireflyMat) this.fireflyMat.uniforms.uPixelRatio.value = pr;
    if (this.moonDustMat) this.moonDustMat.uniforms.uPixelRatio.value = pr;
    if (this.desertMoteMat) this.desertMoteMat.uniforms.uPixelRatio.value = pr;
  }

  /**
   * Immediately unmounts and disposes all per-map cloned terrain materials, textures,
   * and biome VFX buffers so zero resources linger after Resume / Restart / Exit.
   */
  public clearActiveMap(): void {
    this.root.visible = false;
    this.activeMapId = null;

    if (this.activeGroundMesh) {
      this.root.remove(this.activeGroundMesh);
      this.activeGroundMesh = null;
    }

    while (this.activeVfxGroup.children.length > 0) {
      this.activeVfxGroup.remove(this.activeVfxGroup.children[0]);
    }

    for (const item of this.activeDisposables) {
      safeDisposeResource(item);
    }
    this.activeDisposables.length = 0;

    this.fireflyPositions = null;
    this.fireflyPosAttr = null;
    this.fireflyMat = null;
    this.fireflyItems.length = 0;

    this.moonDustPositions = null;
    this.moonDustPosAttr = null;
    this.moonDustMat = null;
    this.moonDustItems.length = 0;
    this.moonRocksMesh = null;
    this.moonRockItems.length = 0;

    this.desertRibbons.length = 0;
    this.desertMotePositions = null;
    this.desertMotePosAttr = null;
    this.desertMoteMat = null;
    this.desertMoteItems.length = 0;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearActiveMap();
    safeDisposeResource(this.sharedGroundGeo);
    safeDisposeResource(this.sharedRadialAlphaMap);
  }
}
