import * as THREE from 'three';
import type { MapId } from '../config/assetsManifest';
import {
  GAME_CONFIG,
  MAP_GROUND_TILING_CONFIG,
  MUD_DEPTH_CONFIG,
} from '../config/gameConfig';
import {
  AssetManager,
  safeDisposeResource,
  type ProceduralTextureKey,
} from '../core/AssetManager';
import type { MapObstacleLogic } from '../core/MapObstacleSystem';
import type { PlayerLogic } from '../entities/player/PlayerLogic';
import type {
  MapEnvironmentLogic,
  MeteorStrikeLogic,
  MudPatchLogic,
  MudPatchShapeKind,
} from '../logic/MapEnvironmentLogic';
import type { AssetLoader } from '../utils/AssetLoader';
import { LunarCratersVfx } from '../vfx/LunarCratersVfx';
import {
  ObstacleDressingBuilder,
  createLowPolyGrassTuftGeometry,
} from './ObstacleDressingBuilder';

interface GroundTileRecord {
  readonly x: number;
  readonly z: number;
  readonly matrix: THREE.Matrix4;
  readonly color: THREE.Color | null;
}

const MAP_TILING_SEEDS: Record<MapId, number> = {
  'mat-trang': 101,
  'rung-ram': 202,
  'sa-mac': 303,
};

function hashTile2D(ix: number, iz: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iz, 668265263) ^
    Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

interface DesertWindRibbon {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  speed: number;
  length: number;
  phase: number;
}

interface MeteorVisualSlot {
  group: THREE.Group;
  borderMat: THREE.MeshBasicMaterial;
  baseMat: THREE.MeshBasicMaterial;
  fillMesh: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  meteorGroup: THREE.Group;
  rockMesh: THREE.Mesh;
  rockMat: THREE.MeshStandardMaterial;
  auraMat: THREE.MeshBasicMaterial;
  trailOuterMat: THREE.MeshBasicMaterial;
  trailInnerMat: THREE.MeshBasicMaterial;
}

interface ObstacleMoteData {
  readonly obstacleId: number;
  readonly anchorX: number;
  readonly anchorZ: number;
  readonly orbitRadius: number;
  readonly orbitSpeed: number;
  readonly baseY: number;
  readonly phase: number;
  readonly blinkSpeed: number;
  readonly blinkPhase: number;
  readonly maxOpacity: number;
  x: number;
  y: number;
  z: number;
  scattering: boolean;
  dead: boolean;
  scatterAge: number;
  scatterDuration: number;
  svx: number;
  svy: number;
  svz: number;
}

interface MudBubbleSlot {
  readonly group: THREE.Group;
  readonly ringMesh: THREE.Mesh;
  readonly ringMat: THREE.MeshBasicMaterial;
  readonly coreMesh: THREE.Mesh;
  readonly coreMat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
}

interface DappledLightPatch {
  readonly mesh: THREE.Mesh;
  readonly baseX: number;
  readonly baseZ: number;
  readonly phase: number;
  readonly speedMul: number;
}

interface LightShaftBeam {
  readonly mesh: THREE.Mesh;
  readonly baseRotZ: number;
  readonly phase: number;
}

interface FallingLeafData {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  rotVx: number;
  rotVy: number;
  rotVz: number;
  speedMul: number;
  swayPhase: number;
  scale: number;
}

interface LunarVentEmitter {
  readonly obstacleId: number;
  readonly x: number;
  readonly z: number;
  destroyed: boolean;
}

interface LunarVentPlume {
  readonly ventIndex: number;
  age: number;
  readonly lifetime: number;
  readonly driftX: number;
  readonly driftZ: number;
  readonly phase: number;
}

interface ShootingStarState {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  cooldown: number;
  startX: number;
  startY: number;
  startZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
}

interface RockSandStreak {
  readonly obstacleId: number;
  readonly mesh: THREE.Mesh;
  readonly anchorX: number;
  readonly anchorZ: number;
  readonly lateralOffset: number;
  readonly span: number;
  progress: number;
  readonly speedMul: number;
  destroyed: boolean;
}

interface DustDevilVisual {
  readonly group: THREE.Group;
  readonly tierMeshes: THREE.Mesh[];
  angle: number;
  readonly orbitRadius: number;
  readonly angularSpeed: number;
  readonly phase: number;
}

const OBSTACLE_MOTE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aOpacity;
  attribute vec3 aColor;
  varying float vOpacity;
  varying vec3 vColor;

  void main() {
    vOpacity = aOpacity;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize * (320.0 / max(1.0, -mvPosition.z));
  }
`;

const OBSTACLE_MOTE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vOpacity;
  varying vec3 vColor;

  void main() {
    if (vOpacity <= 0.004) discard;
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float alpha = tex.a * vOpacity;
    if (alpha <= 0.004) discard;
    gl_FragColor = vec4(vColor * tex.rgb, alpha);
  }
`;

function createShootingStarTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 24;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const hGrad = ctx.createLinearGradient(0, 0, width, 0);
    hGrad.addColorStop(0.0, 'rgba(56, 189, 248, 0.0)');
    hGrad.addColorStop(0.35, 'rgba(56, 189, 248, 0.45)');
    hGrad.addColorStop(0.75, 'rgba(186, 230, 253, 0.92)');
    hGrad.addColorStop(0.92, 'rgba(255, 255, 255, 1.0)');
    hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'destination-in';
    const vGrad = ctx.createLinearGradient(0, 0, 0, height);
    vGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    vGrad.addColorStop(0.32, 'rgba(255,255,255,0.85)');
    vGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
    vGrad.addColorStop(0.68, 'rgba(255,255,255,0.85)');
    vGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createLightShaftTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const vGrad = ctx.createLinearGradient(0, 0, 0, height);
    vGrad.addColorStop(0.0, 'rgba(254, 240, 138, 0.0)');
    vGrad.addColorStop(0.22, 'rgba(254, 240, 138, 0.72)');
    vGrad.addColorStop(0.75, 'rgba(254, 240, 138, 0.45)');
    vGrad.addColorStop(1.0, 'rgba(254, 240, 138, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'destination-in';
    const hGrad = ctx.createLinearGradient(0, 0, width, 0);
    hGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    hGrad.addColorStop(0.3, 'rgba(255,255,255,0.9)');
    hGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
    hGrad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
    hGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createLeafGeometry(length: number, width: number): THREE.BufferGeometry {
  const hl = length * 0.5;
  const hw = width * 0.5;
  const positions = new Float32Array([
    0, 0, -hl,
    hw, 0, 0,
    0, 0, hl,
    -hw, 0, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.computeVertexNormals();
  return geo;
}

function createDustDevilTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    // Bold swirling translucent golden-sand funnel bands wrapped seamlessly across U
    ctx.lineCap = 'round';
    for (let i = -2; i < 6; i++) {
      const startX = (i / 4) * width;
      const grad = ctx.createLinearGradient(startX, height, startX + width * 0.45, 0);
      grad.addColorStop(0.0, 'rgba(231, 200, 150, 0.0)');
      grad.addColorStop(0.28, 'rgba(245, 208, 138, 0.92)');
      grad.addColorStop(0.68, 'rgba(214, 180, 130, 0.72)');
      grad.addColorStop(1.0, 'rgba(214, 180, 130, 0.0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 18 + (i % 2) * 6;
      ctx.beginPath();
      ctx.moveTo(startX, height + 8);
      ctx.lineTo(startX + width * 0.58, -8);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'destination-in';
    const vMask = ctx.createLinearGradient(0, 0, 0, height);
    vMask.addColorStop(0.0, 'rgba(255,255,255,0)');
    vMask.addColorStop(0.18, 'rgba(255,255,255,0.92)');
    vMask.addColorStop(0.82, 'rgba(255,255,255,1.0)');
    vMask.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = vMask;
    ctx.fillRect(0, 0, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSoftCircleTexture(
  stops: ReadonlyArray<[number, string]>,
  size = 128
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (let i = 0; i < stops.length; i++) {
      grad.addColorStop(stops[i][0], stops[i][1]);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function mudHash2D(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function mudValueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = mudHash2D(ix, iy, seed);
  const b = mudHash2D(ix + 1, iy, seed);
  const c = mudHash2D(ix, iy + 1, seed);
  const d = mudHash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function mudFbm2D(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += mudValueNoise2D(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum / Math.max(0.001, norm);
}

function smoothMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/**
 * Evaluates a normalized signed-distance-like radial field `rn` (`0` = deepest interior,
 * `1.0` = organic outer mud boundary, `> 1.0` = outside on dry grass) for any of the 4
 * randomized Jungle mud archetypes (`elongated_trench`, `kidney_bog`, `twin_lobe`, `organic_pool`),
 * evaluated in the patch's rotated local coordinates while preserving world-aligned lighting!
 */
function evalMudPatchField(
  worldNormX: number,
  worldNormY: number,
  patch: MudPatchLogic,
  maxRadiusNorm: number
): number {
  // Transform from world-aligned square canvas coords [-1, 1] into patch-local rotated space
  const wx = worldNormX * maxRadiusNorm;
  const wz = worldNormY * maxRadiusNorm;
  const cosR = Math.cos(-patch.rotationY);
  const sinR = Math.sin(-patch.rotationY);
  const lx = wx * cosR - wz * sinR;
  const lz = wx * sinR + wz * cosR;

  const rx = Math.max(0.25, patch.radius * patch.aspectX);
  const rz = Math.max(0.25, patch.radius * patch.aspectZ);
  // Local elliptical normalized coords where unit ellipse boundary is at u^2 + v^2 = 1
  const ux = lx / rx;
  const uz = lz / rz;

  const seed = patch.shapeSeed || patch.id * 97;
  const p1 = (seed * 1.73) % 6.28318;
  const p2 = (seed * 3.19) % 6.28318;
  const p3 = (seed * 5.41) % 6.28318;

  let baseDist = 0;

  if (patch.shapeKind === 'elongated_trench') {
    // Gently meandering muddy channel/trench (curved spine along local X)
    const bendAmp = 0.14 + (mudHash2D(patch.id, 4, seed) - 0.5) * 0.18;
    const spineZ = Math.sin(ux * 2.1 + p1) * bendAmp;
    const clampedX = Math.max(-0.56, Math.min(0.56, ux));
    const dx = (ux - clampedX) * 1.48;
    const dz = (uz - spineZ) * 1.08;
    // Slight organic width taper along the trench length
    const widthMod = 0.88 + 0.16 * Math.cos(ux * 3.2 + p2);
    baseDist = Math.hypot(dx, dz) / widthMod;
  } else if (patch.shapeKind === 'kidney_bog') {
    // Curved crescent / kidney-bean forest swamp
    const curveSign = mudHash2D(patch.id, 9, seed) > 0.5 ? 1 : -1;
    const arcZ = curveSign * (0.28 * ux * ux - 0.1);
    const clampedX = Math.max(-0.46, Math.min(0.46, ux));
    const dx = (ux - clampedX) * 1.55;
    const dz = (uz - arcZ) * 1.15;
    const widthMod = 0.9 + 0.15 * Math.sin(ux * 2.4 + p1);
    baseDist = Math.hypot(dx, dz) / widthMod;
  } else if (patch.shapeKind === 'twin_lobe') {
    // Smoothly merged twin-lobe / peanut swamp with organic waist pinch
    const offZ = (mudHash2D(patch.id, 13, seed) - 0.5) * 0.24;
    const d1 = Math.hypot((ux + 0.42) * 1.28, (uz - offZ) * 1.05);
    const d2 = Math.hypot((ux - 0.42) * 1.22, (uz + offZ) * 1.12);
    baseDist = smoothMin(d1, d2, 0.36);
  } else {
    // Classic irregular multi-lobe organic mud pond
    const r = Math.hypot(ux, uz);
    const theta = Math.atan2(uz, ux);
    const lobeWarp =
      0.08 * Math.sin(2 * theta + p1) +
      0.055 * Math.cos(3 * theta + p2) +
      0.032 * Math.sin(5 * theta + p3);
    baseDist = r / Math.max(0.5, 0.94 + lobeWarp);
  }

  // Natural multi-octave FBM edge erosion across every shape archetype
  const fbmEdge =
    (mudFbm2D(ux * 2.7 + 4.3, uz * 2.7 + 7.1, seed + 17, 4) - 0.5) * 0.22;
  return baseDist + fbmEdge;
}

/**
 * Pre-generates a cached 512x512 matte-damp earthy mud archetype texture so Jungle matches
 * instantiate mud pits in <1ms without re-running FBM noise on the main thread.
 */
export function createCachedMudArchetypeTexture(
  shapeKind: MudPatchShapeKind
): THREE.CanvasTexture {
  const seedByKind: Record<MudPatchShapeKind, number> = {
    organic_pool: 4109,
    elongated_trench: 5237,
    kidney_bog: 6389,
    twin_lobe: 7451,
  };
  const syntheticPatch: MudPatchLogic = {
    id: 1,
    x: 0,
    z: 0,
    radius: 1.0,
    aspectX: 1.0,
    aspectZ: 1.0,
    rotationY: 0,
    shapeKind,
    shapeSeed: seedByKind[shapeKind],
  };
  return createMatteEarthyMudTexture(syntheticPatch, 1.24);
}

function getMudArchetypeCacheKey(shapeKind: MudPatchShapeKind): ProceduralTextureKey {
  switch (shapeKind) {
    case 'elongated_trench':
      return 'mud:elongated_trench';
    case 'kidney_bog':
      return 'mud:kidney_bog';
    case 'twin_lobe':
      return 'mud:twin_lobe';
    default:
      return 'mud:organic_pool';
  }
}

/**
 * Generates a unique high-resolution `512x512` matte-damp earthy mud pit `CanvasTexture`
 * tailored to each patch's exact randomized silhouette (`elongated_trench`, `kidney_bog`,
 * `twin_lobe`, `organic_pool`) with world-aligned 2.5D SDF-gradient directional depth shading
 * and balanced warm forest earth-brown tones harmonized with `rung-v02`.
 */
function createMatteEarthyMudTexture(
  patch: MudPatchLogic,
  maxRadiusNorm: number
): THREE.CanvasTexture {
  const cfg = MUD_DEPTH_CONFIG;
  const size = cfg.textureSize;
  const seed = patch.shapeSeed || patch.id * 101;

  const edgeCol = new THREE.Color(cfg.edgeDirtColor);
  const bankLightCol = new THREE.Color(cfg.bankLightColor);
  const bankMidCol = new THREE.Color(cfg.bankMidColor);
  const bankShadowCol = new THREE.Color(cfg.bankShadowColor);
  const centerCol = new THREE.Color(cfg.centerMudColor);
  const deepCol = new THREE.Color(cfg.deepMireColor);

  // Top-left (-X, -Z) shaded lip vs warm sunlit bottom-right (+X, +Z) sloped earthen bank
  const shadowDirX = -0.78;
  const shadowDirY = -0.62;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  // Precompute normalized SDF field across 512x512 so we can compute exact smooth outward normals via gradient
  const rnField = new Float32Array(size * size);
  for (let cy = 0; cy < size; cy++) {
    const ny = (cy / (size - 1)) * 2 - 1;
    for (let cx = 0; cx < size; cx++) {
      const nx = (cx / (size - 1)) * 2 - 1;
      rnField[cy * size + cx] = evalMudPatchField(nx, ny, patch, maxRadiusNorm);
    }
  }

  const tmpCol = new THREE.Color();
  const srgbTmp = new THREE.Color();
  const feather = cfg.edgeFeather;

  for (let cy = 0; cy < size; cy++) {
    const ny = (cy / (size - 1)) * 2 - 1;
    const yPrev = Math.max(0, cy - 2);
    const yNext = Math.min(size - 1, cy + 2);
    for (let cx = 0; cx < size; cx++) {
      const nx = (cx / (size - 1)) * 2 - 1;
      const xPrev = Math.max(0, cx - 2);
      const xNext = Math.min(size - 1, cx + 2);
      const idx = cy * size + cx;
      const pIdx = idx * 4;

      const rn = rnField[idx];

      // Fine earthy soil grain & mottled patches matching `rung-v02`
      const fineGrain = mudFbm2D(nx * 26.0 + 13.4, ny * 26.0 - 9.2, seed + 47, 3) - 0.5;
      const midMottle = mudFbm2D(nx * 7.5 - 4.2, ny * 7.5 + 6.8, seed + 29, 3) - 0.5;
      const microSpeck = mudHash2D(cx, cy, seed + 73) - 0.5;

      // Layer 1: Organic feathered edge with fine eroded earth speckle dissolving into grass
      const edgeNoise = fineGrain * 0.13 + midMottle * 0.09;
      const alphaEnd = 1.0 + edgeNoise;
      const alphaStart = Math.max(0.66, 1.0 - feather + edgeNoise * 0.65);

      if (rn >= alphaEnd) {
        px[pIdx] = 0;
        px[pIdx + 1] = 0;
        px[pIdx + 2] = 0;
        px[pIdx + 3] = 0;
        continue;
      }

      let alpha = 1.0;
      if (rn > alphaStart) {
        const t = (rn - alphaStart) / Math.max(0.02, alphaEnd - alphaStart);
        const smooth = t * t * (3 - 2 * t);
        const speckCut = Math.max(0, Math.min(1, 1 - smooth + fineGrain * 0.22));
        alpha = Math.pow(speckCut, 1.15);
      }

      if (alpha <= 0.005) {
        px[pIdx] = 0;
        px[pIdx + 1] = 0;
        px[pIdx + 2] = 0;
        px[pIdx + 3] = 0;
        continue;
      }

      // Layer 2 & 3: Balanced warm earth-brown ramp (outer mossy earth -> sloped bank -> rich brown mud)
      if (rn >= 0.84) {
        const t = Math.min(1, (rn - 0.84) / 0.16);
        tmpCol.copy(bankMidCol).lerp(edgeCol, t);
      } else if (rn >= 0.68) {
        const t = (rn - 0.68) / 0.16;
        tmpCol.copy(centerCol).lerp(bankMidCol, t * t * (3 - 2 * t));
      } else {
        const t = Math.max(0, rn) / 0.68;
        tmpCol.copy(deepCol).lerp(centerCol, t * t);
      }

      // Exact outward normal of this elongated/curved shape from SDF finite-difference gradient
      const gx = rnField[cy * size + xNext] - rnField[cy * size + xPrev];
      const gy = rnField[yNext * size + cx] - rnField[yPrev * size + cx];
      const gLen = Math.hypot(gx, gy) || 1;
      const outNx = gx / gLen;
      const outNy = gy / gLen;
      const dirAlign = outNx * shadowDirX + outNy * shadowDirY;

      // Soft warm-brown inner drop-shadow along top-left bank lip (NEVER black!)
      if (dirAlign > 0 && rn > 0.46 && rn < 0.88) {
        const wallProx =
          rn < 0.78
            ? Math.pow((rn - 0.46) / 0.32, 1.45)
            : 1.0 - (rn - 0.78) / 0.1;
        const shAmt =
          Math.max(0, Math.min(1, wallProx)) *
          Math.pow(dirAlign, 1.1) *
          cfg.shadowStrength;
        tmpCol.lerp(bankShadowCol, shAmt);
      }

      // Subtle warm oblique sunlit bank on opposing bottom-right sloped wall
      if (dirAlign < 0 && rn > 0.64 && rn < 0.9) {
        const bankPeak = Math.sin(((rn - 0.64) / 0.26) * Math.PI);
        const litAmt = bankPeak * Math.pow(-dirAlign, 1.15) * 0.56;
        tmpCol.lerp(bankLightCol, litAmt);
      }

      // Subtle inner bank toe crease for 2.5D sunken depth readability
      const toeDist = Math.abs(rn - 0.7);
      if (toeDist < 0.08) {
        tmpCol.multiplyScalar(1 - (1 - toeDist / 0.08) * 0.09);
      }

      // Fine earthy mud grain + mottled warm-brown mud pockets (±13% natural texture contrast)
      const puddleMask = rn < 0.64 ? Math.max(0, -midMottle - 0.12) * 0.32 : 0;
      const grainMod = 1.0 + midMottle * 0.22 + fineGrain * 0.14 + microSpeck * 0.04 - puddleMask;
      tmpCol.multiplyScalar(Math.max(0.68, grainMod));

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
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createWindRibbonTexture(): THREE.CanvasTexture {
  const width = 256;
  const height = 40;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Tapered bright cream-sand core with crisp leading/trailing wisps visible over `samac-v2`
    const hGrad = ctx.createLinearGradient(0, 0, width, 0);
    hGrad.addColorStop(0.0, 'rgba(255, 243, 209, 0.0)');
    hGrad.addColorStop(0.18, 'rgba(255, 243, 209, 0.68)');
    hGrad.addColorStop(0.55, 'rgba(255, 250, 234, 0.98)');
    hGrad.addColorStop(0.84, 'rgba(245, 208, 138, 0.64)');
    hGrad.addColorStop(1.0, 'rgba(245, 208, 138, 0.0)');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, width, height);

    // Softly tapered vertical profile with denser luminous core
    ctx.globalCompositeOperation = 'destination-in';
    const vGrad = ctx.createLinearGradient(0, 0, 0, height);
    vGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    vGrad.addColorStop(0.28, 'rgba(255,255,255,0.68)');
    vGrad.addColorStop(0.5, 'rgba(255,255,255,1)');
    vGrad.addColorStop(0.72, 'rgba(255,255,255,0.68)');
    vGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Read-only Three.js Map Environment & Atmospheric VFX renderer paired with `MapEnvironmentLogic`:
 * - Moon (`mat-trang`): Pooled zero-gravity floating dust `Points` + slow-floating track dust behind treads.
 * - Jungle (`rung-ram`): Soft organic Mud Patch decals + warm glowing forest fireflies/spores + mud splatter particles.
 * - Desert (`sa-mac`): Warm sandy `FogExp2` + blowing sand `Points` + sweeping translucent sandstorm wind ribbons (`#e7c896`).
 * Zero gameplay state mutation; `disposeMapEnvironment()` completely cleans up every GPU resource & scene fog.
 */
export interface MapEnvironmentSfxHooks {
  onShootingStar?: () => void;
  onLunarVent?: () => void;
  onMudBubble?: () => void;
  onFireflyShimmer?: () => void;
  onDustDevil?: () => void;
}

export class MapEnvironmentVisual {
  public readonly root = new THREE.Group();

  private scene: THREE.Scene | null = null;
  private activeMapId: MapId | null = null;
  private elapsed = 0;

  // Owned GPU resources disposed on `disposeMapEnvironment()`
  private readonly disposables: Array<{ dispose: () => void }> = [];

  // Unified true-scale InstancedMesh tiled ground (Moon, Jungle, Desert `samac-v2`)
  private groundInstancedMeshes: THREE.InstancedMesh[] = [];
  private groundTiles: GroundTileRecord[] = [];
  private groundUseColorJitter = false;
  private groundCullCenterX = Number.NaN;
  private groundCullCenterZ = Number.NaN;
  private groundCullStepThreshold = 7;

  // Pooled ambient Points particle field (Moon dust / Jungle fireflies / Desert sand)
  private ambientPoints: THREE.Points | null = null;
  private ambientPositions: Float32Array | null = null;
  private ambientSeeds: Float32Array | null = null;
  private ambientMaterial: THREE.PointsMaterial | null = null;
  private ambientCount = 0;
  private ambientAreaHalf = 44;

  // Shared scratch dummy for instanced environment visuals (falling leaves, lunar vents)
  private readonly tmpDummy = new THREE.Object3D();

  // Desert sandstorm wind ribbons + dedicated fast warm wind dust + FogExp2
  private desertFog: THREE.FogExp2 | null = null;
  private windRibbons: DesertWindRibbon[] = [];
  private windRibbonMaterial: THREE.MeshBasicMaterial | null = null;
  private desertWindDustPoints: THREE.Points | null = null;
  private desertWindDustPositions: Float32Array | null = null;
  private desertWindDustSeeds: Float32Array | null = null;
  private desertWindDustMaterial: THREE.PointsMaterial | null = null;

  // Moon periodic meteor shower (Boss Attack 2 red expanding AOE + diagonal blazing meteor)
  private readonly meteorSlots = new Map<number, MeteorVisualSlot>();
  private meteorRingGeo: THREE.RingGeometry | null = null;
  private meteorDiscGeo: THREE.CircleGeometry | null = null;
  private meteorRockGeo: THREE.DodecahedronGeometry | null = null;
  private meteorAuraGeo: THREE.SphereGeometry | null = null;
  private meteorTrailOuterGeo: THREE.ConeGeometry | null = null;
  private meteorTrailInnerGeo: THREE.ConeGeometry | null = null;
  private readonly tmpDirVec = new THREE.Vector3();
  private readonly tmpUpVec = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  // Visual Polish Layer 1: Obstacle-anchored motes (Jungle fireflies / Moon crystal dust) in 1 draw call
  private obstacleMotePoints: THREE.Points | null = null;
  private obstacleMotePositions: Float32Array | null = null;
  private obstacleMoteOpacities: Float32Array | null = null;
  private obstacleMotes: ObstacleMoteData[] = [];

  // Visual Polish Layer 1A: Jungle mud bubbles, dappled canopy light, diagonal sunbeams & falling leaves
  private mudBubblePool: MudBubbleSlot[] = [];
  private mudBubbleCursor = 0;
  private mudBubbleTimer = 0;
  private dappledLights: DappledLightPatch[] = [];
  private lightShafts: LightShaftBeam[] = [];
  private fallingLeavesMesh: THREE.InstancedMesh | null = null;
  private fallingLeaves: FallingLeafData[] = [];

  // Visual Polish Layer 1B: Moon outer-space shooting star, cold lunar gas vents & color-matched impact craters
  private shootingStar: ShootingStarState | null = null;
  private lunarVents: LunarVentEmitter[] = [];
  private lunarVentPlumes: LunarVentPlume[] = [];
  private lunarVentMesh: THREE.InstancedMesh | null = null;
  private lunarCratersVfx: LunarCratersVfx | null = null;

  // Visual Polish Layer 1C: Desert rock-base ground sand streaks, decorative dust devils & sandstorm screen overlay
  private rockSandStreaks: RockSandStreak[] = [];
  private rockSandMaterial: THREE.MeshBasicMaterial | null = null;
  private dustDevils: DustDevilVisual[] = [];
  private sandstormOverlayEl: HTMLDivElement | null = null;
  private obstacleDressing: ObstacleDressingBuilder | null = null;
  private sandstormTintEl: HTMLDivElement | null = null;
  private sandstormStreaksEl: HTMLDivElement | null = null;
  private sfxHooks: MapEnvironmentSfxHooks | null = null;

  public setSfxHooks(hooks: MapEnvironmentSfxHooks | null): void {
    this.sfxHooks = hooks;
  }

  public loadMapEnvironment(
    mapId: MapId,
    logic: MapEnvironmentLogic,
    scene: THREE.Scene,
    obstacles: readonly MapObstacleLogic[] = [],
    terrainTemplate: THREE.Group | null = null,
    maxAnisotropy = 8,
    assetLoader: AssetLoader | null = null
  ): void {
    this.disposeMapEnvironment();
    this.scene = scene;
    this.activeMapId = mapId;
    this.elapsed = 0;

    if (terrainTemplate) {
      this.buildInstancedGroundGrid(mapId, terrainTemplate, maxAnisotropy);
    }

    // Ground all playable rock obstacles (`da-*`) with auto color-synced InstancedMesh dressing
    if (obstacles.length > 0) {
      this.obstacleDressing = new ObstacleDressingBuilder(
        mapId,
        obstacles,
        assetLoader,
        terrainTemplate
      );
      this.root.add(this.obstacleDressing.root);
    }

    if (mapId === 'mat-trang') {
      this.buildMoonEnvironment(obstacles, terrainTemplate, maxAnisotropy);
    } else if (mapId === 'rung-ram') {
      this.buildJungleEnvironment(logic, obstacles);
    } else if (mapId === 'sa-mac') {
      this.buildDesertEnvironment(scene, obstacles);
    }

    scene.add(this.root);
  }

  /**
   * Builds a unified true-scale `THREE.InstancedMesh` tiled ground grid for any map
   * (`mat-trang`, `rung-ram`, `sa-mac` with `samac-v2`):
   * - Measures raw `.glb` dimensions via `Box3` and scales each tile to `tileWorldSize`
   *   (anchored to Player tank size, never stretched across the entire arena).
   * - Bakes child transforms + top-surface alignment (`box.max.y * scaleY` strictly at `y = 0 + yOffset`)
   *   so tanks, mud patches, tracks, and scorch marks (`y = 0.05..0.08`) never sink or z-fight.
   * - Applies deterministic 90 deg rotation + subtle color jitter + 0.2% tile overlap (zero 1px seams).
   * - Uses `SRGBColorSpace` on albedo maps and `Math.min(8, maxAnisotropy)` for crisp angled sampling.
   */
  private buildInstancedGroundGrid(
    mapId: MapId,
    terrainTemplate: THREE.Group,
    maxAnisotropy: number
  ): void {
    const cfg = MAP_GROUND_TILING_CONFIG[mapId];
    if (!cfg) {
      return;
    }

    terrainTemplate.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(terrainTemplate);
    if (rawBox.isEmpty()) {
      return;
    }

    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);

    const origSizeX = Math.max(rawSize.x, 0.001);
    const origSizeZ = Math.max(rawSize.z, 0.001);
    const uniformScale = cfg.tileWorldSize / Math.max(origSizeX, origSizeZ);
    const scaleY = uniformScale * cfg.tileHeightScale;
    // Align highest surface peak precisely at `y = 0 + yOffset` so decals (y = 0.05..0.08) always sit above ground
    const topOffsetY = -rawBox.max.y * scaleY + cfg.yOffset;

    const invRootMatrix = terrainTemplate.matrixWorld.clone().invert();
    const normMatrix = new THREE.Matrix4()
      .makeTranslation(0, topOffsetY, 0)
      .multiply(new THREE.Matrix4().makeScale(uniformScale, scaleY, uniformScale))
      .multiply(new THREE.Matrix4().makeTranslation(-rawCenter.x, 0, -rawCenter.z));

    const arenaHalf = GAME_CONFIG.world.arenaHalfSize;
    const totalSpan = (arenaHalf + cfg.outerMargin) * 2;
    const tileSpanX = origSizeX * uniformScale;
    const tileSpanZ = origSizeZ * uniformScale;
    // Slight 0.2% overlap eliminates 1px cracks between adjacent tiles under isometric projection
    const stepX = tileSpanX * 0.998;
    const stepZ = tileSpanZ * 0.998;
    const cols = Math.max(1, Math.ceil(totalSpan / Math.max(stepX, 0.1)));
    const rows = Math.max(1, Math.ceil(totalSpan / Math.max(stepZ, 0.1)));
    const totalInstances = cols * rows;
    const startX = -((cols - 1) * stepX) * 0.5;
    const startZ = -((rows - 1) * stepZ) * 0.5;

    const mapSeed = MAP_TILING_SEEDS[mapId];
    const useColorJitter = cfg.subtleColorJitter > 0;
    this.groundUseColorJitter = useColorJitter;
    this.groundCullStepThreshold = Math.max(4, Math.min(stepX, stepZ) * 0.45);
    this.groundTiles = [];

    const rotYMat = new THREE.Matrix4();
    for (let iz = 0; iz < rows; iz++) {
      const posZ = startZ + iz * stepZ;
      for (let ix = 0; ix < cols; ix++) {
        const posX = startX + ix * stepX;
        const h = hashTile2D(ix, iz, mapSeed);
        const rotY = cfg.allowRandomRotation ? (h & 3) * (Math.PI * 0.5) : 0;

        const tileMat = new THREE.Matrix4().makeTranslation(posX, 0, posZ);
        if (rotY !== 0) {
          rotYMat.makeRotationY(rotY);
          tileMat.multiply(rotYMat);
        }

        let color: THREE.Color | null = null;
        if (useColorJitter) {
          const hColor = hashTile2D(ix + 1013, iz - 2027, mapSeed ^ 0x5bd1e995);
          const norm = (hColor / 0xffffffff) * 2 - 1; // [-1, +1]
          const shade = Math.max(0.8, 1 + norm * cfg.subtleColorJitter);
          color = new THREE.Color().setRGB(shade, shade, shade);
        }

        this.groundTiles.push({
          x: posX,
          z: posZ,
          matrix: tileMat,
          color,
        });
      }
    }

    const clampedAniso = Math.min(8, Math.max(1, maxAnisotropy));
    const brightness = Math.max(0, cfg.surfaceBrightness);
    const surfaceBrightnessColor =
      Math.abs(brightness - 1) > 0.0001
        ? new THREE.Color().setRGB(
            brightness,
            brightness,
            brightness,
            THREE.SRGBColorSpace
          )
        : null;
    const cloneGroundMaterial = (sourceMat: THREE.Material): THREE.Material => {
      const mat = sourceMat.clone();
      this.disposables.push(mat);

      if (
        mat instanceof THREE.MeshStandardMaterial ||
        mat instanceof THREE.MeshPhysicalMaterial
      ) {
        const cloneTex = (
          tex: THREE.Texture | null,
          isAlbedo: boolean
        ): THREE.Texture | null => {
          if (!tex) {
            return null;
          }
          const cloned = tex.clone();
          if (isAlbedo) {
            cloned.colorSpace = THREE.SRGBColorSpace;
          }
          cloned.anisotropy = clampedAniso;
          cloned.needsUpdate = true;
          this.disposables.push(cloned);
          return cloned;
        };

        mat.map = cloneTex(mat.map, true);
        mat.normalMap = cloneTex(mat.normalMap, false);
        mat.roughnessMap = cloneTex(mat.roughnessMap, false);
        mat.metalnessMap = cloneTex(mat.metalnessMap, false);
        mat.aoMap = cloneTex(mat.aoMap, false);
        mat.emissiveMap = cloneTex(mat.emissiveMap, true);
        if (surfaceBrightnessColor) {
          mat.color.multiply(surfaceBrightnessColor);
        }
        mat.needsUpdate = true;
      } else if (
        surfaceBrightnessColor &&
        'color' in mat &&
        mat.color instanceof THREE.Color
      ) {
        mat.color.multiply(surfaceBrightnessColor);
        mat.needsUpdate = true;
      }

      return mat;
    };

    const childRelative = new THREE.Matrix4();
    const bakedMatrix = new THREE.Matrix4();
    const defaultWhite = new THREE.Color(1, 1, 1);

    terrainTemplate.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.geometry || !child.material) {
        return;
      }

      childRelative.multiplyMatrices(invRootMatrix, child.matrixWorld);
      bakedMatrix.multiplyMatrices(normMatrix, childRelative);

      const bakedGeo = child.geometry.clone();
      bakedGeo.applyMatrix4(bakedMatrix);
      bakedGeo.computeBoundingBox();
      bakedGeo.computeBoundingSphere();
      this.disposables.push(bakedGeo);

      const clonedMat = Array.isArray(child.material)
        ? child.material.map(cloneGroundMaterial)
        : cloneGroundMaterial(child.material);

      const instanced = new THREE.InstancedMesh(bakedGeo, clonedMat, totalInstances);
      instanced.receiveShadow = true;
      instanced.castShadow = false;
      instanced.frustumCulled = false;

      if (useColorJitter) {
        // Pre-allocate full `instanceColor` buffer capacity before dynamically adjusting `.count`
        instanced.setColorAt(totalInstances - 1, defaultWhite);
      }

      this.disposables.push(instanced);
      this.root.add(instanced);
      this.groundInstancedMeshes.push(instanced);
    });

    this.groundCullCenterX = Number.NaN;
    this.groundCullCenterZ = Number.NaN;
    this.updateGroundTileWindow(0, 0, true);
  }

  /**
   * Packs the visible subset of precomputed ground tiles around `(centerX, centerZ)` into
   * the `InstancedMesh` buffer to maintain 60 FPS with zero visible pop-in or edge gaps.
   */
  private updateGroundTileWindow(
    centerX: number,
    centerZ: number,
    force: boolean
  ): void {
    const meshCount = this.groundInstancedMeshes.length;
    const tileCount = this.groundTiles.length;
    if (meshCount === 0 || tileCount === 0) {
      return;
    }

    if (!force && Number.isFinite(this.groundCullCenterX)) {
      const dx = centerX - this.groundCullCenterX;
      const dz = centerZ - this.groundCullCenterZ;
      if (dx * dx + dz * dz < this.groundCullStepThreshold * this.groundCullStepThreshold) {
        return;
      }
    }

    this.groundCullCenterX = centerX;
    this.groundCullCenterZ = centerZ;

    // 128m x 128m active tile window around player covers full isometric viewport + ultrawide margin
    const viewHalf = 64;
    let visibleCount = 0;

    for (let i = 0; i < tileCount; i++) {
      const tile = this.groundTiles[i];
      if (
        Math.abs(tile.x - centerX) > viewHalf ||
        Math.abs(tile.z - centerZ) > viewHalf
      ) {
        continue;
      }
      for (let m = 0; m < meshCount; m++) {
        const inst = this.groundInstancedMeshes[m];
        inst.setMatrixAt(visibleCount, tile.matrix);
        if (this.groundUseColorJitter && tile.color) {
          inst.setColorAt(visibleCount, tile.color);
        }
      }
      visibleCount += 1;
    }

    for (let m = 0; m < meshCount; m++) {
      const inst = this.groundInstancedMeshes[m];
      inst.count = visibleCount;
      inst.instanceMatrix.needsUpdate = true;
      if (this.groundUseColorJitter && inst.instanceColor) {
        inst.instanceColor.needsUpdate = true;
      }
    }
  }

  /**
   * Visual-only reaction when Boss destroys a playable obstacle:
   * - Jungle: obstacle's fireflies scatter outward & fade out in ~0.8s.
   * - Moon: crystal dust motes around that rock fade out gently.
   * - Desert: ground sand streaks anchored to that rock hide cleanly.
   */
  public onObstacleDestroyed(obstacleId: number): void {
    this.obstacleDressing?.hideForObstacle(obstacleId);
    const scatterSpeed = GAME_CONFIG.visualPolish.jungle.fireflies.scatterSpeed;
    for (let i = 0; i < this.obstacleMotes.length; i++) {
      const m = this.obstacleMotes[i];
      if (m.obstacleId !== obstacleId || m.scattering || m.dead) {
        continue;
      }
      m.scattering = true;
      m.scatterAge = 0;
      const dx = m.x - m.anchorX;
      const dz = m.z - m.anchorZ;
      const len = Math.hypot(dx, dz) || 1;
      const speedMul =
        this.activeMapId === 'rung-ram'
          ? scatterSpeed * (0.75 + Math.random() * 0.55)
          : 0.75;
      m.svx = (dx / len) * speedMul + (Math.random() - 0.5) * 1.2;
      m.svy = this.activeMapId === 'rung-ram' ? 1.1 + Math.random() * 1.1 : 0.45;
      m.svz = (dz / len) * speedMul + (Math.random() - 0.5) * 1.2;
    }

    for (let i = 0; i < this.rockSandStreaks.length; i++) {
      const s = this.rockSandStreaks[i];
      if (s.obstacleId === obstacleId) {
        s.destroyed = true;
        s.mesh.visible = false;
      }
    }

    for (let i = 0; i < this.lunarVents.length; i++) {
      if (this.lunarVents[i].obstacleId === obstacleId) {
        this.lunarVents[i].destroyed = true;
      }
    }
  }

  private buildMoonEnvironment(
    obstacles: readonly MapObstacleLogic[],
    terrainTemplate: THREE.Group | null,
    maxAnisotropy: number
  ): void {
    // 0. Color-matched Tycho-style lunar impact craters on the Moon surface + pooled meteor impact craters
    this.lunarCratersVfx = new LunarCratersVfx(
      obstacles,
      terrainTemplate,
      maxAnisotropy
    );
    this.root.add(this.lunarCratersVfx.root);

    const cCfg = GAME_CONFIG.visualPolish.moon.crystalDust;

    // Bright white-core icy-cyan crystal glow texture so floating zero-G specks pop against lunar regolith
    const crystalTex = createSoftCircleTexture(
      [
        [0.0, 'rgba(255, 255, 255, 1.0)'],
        [0.28, 'rgba(224, 242, 254, 0.96)'],
        [0.62, 'rgba(56, 189, 248, 0.45)'],
        [1.0, 'rgba(56, 189, 248, 0.0)'],
      ],
      64
    );
    this.disposables.push(crystalTex);

    // 1. Thick zero-gravity icy crystal particles distributed across the whole camera field (`y = 0.8 -> 3.5`)
    this.createAmbientPoints(
      cCfg.ambientFieldCount,
      cCfg.ambientFieldAreaHalf,
      cCfg.ambientHeightMin,
      cCfg.ambientHeightMax,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: cCfg.ambientSize,
        map: crystalTex,
        transparent: true,
        opacity: cCfg.ambientOpacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      })
    );

    // 2. Shared Moon meteor shower geometries (reusing Boss Attack 2 AOE ring/disc style + diagonal blazing meteor)
    this.meteorRingGeo = new THREE.RingGeometry(0.91, 1.0, 48);
    this.meteorRingGeo.rotateX(-Math.PI / 2);
    this.meteorDiscGeo = new THREE.CircleGeometry(1, 48);
    this.meteorDiscGeo.rotateX(-Math.PI / 2);
    this.meteorRockGeo = new THREE.DodecahedronGeometry(0.62, 0);
    this.meteorAuraGeo = new THREE.SphereGeometry(0.88, 16, 12);
    // Trail cones: base at y=0 (meteor head), tip pointing along +Y (realigned along trajectory vector)
    this.meteorTrailOuterGeo = new THREE.ConeGeometry(0.82, 7.6, 16, 1, true);
    this.meteorTrailOuterGeo.translate(0, 3.8, 0);
    this.meteorTrailInnerGeo = new THREE.ConeGeometry(0.42, 5.8, 14, 1, true);
    this.meteorTrailInnerGeo.translate(0, 2.9, 0);
    this.disposables.push(
      this.meteorRingGeo,
      this.meteorDiscGeo,
      this.meteorRockGeo,
      this.meteorAuraGeo,
      this.meteorTrailOuterGeo,
      this.meteorTrailInnerGeo
    );

    // 4. Visual Polish (Moon): 3.5x brighter white-cyan crystal motes hovering around Moon rocks
    this.buildObstacleMotes(obstacles, crystalTex, {
      minPerObstacle: cCfg.minPerObstacle,
      maxPerObstacle: cCfg.maxPerObstacle,
      orbitRadiusMin: cCfg.orbitRadiusMin,
      orbitRadiusMax: cCfg.orbitRadiusMax,
      heightMin: cCfg.heightMin,
      heightMax: cCfg.heightMax,
      orbitSpeedMin: cCfg.driftSpeed * 0.7,
      orbitSpeedMax: cCfg.driftSpeed * 1.3,
      blinkSpeedMin: 1.8,
      blinkSpeedMax: 3.4,
      size: cCfg.size,
      opacityMax: cCfg.opacity,
      scatterDurationSec: cCfg.fadeDurationSec,
      colors: cCfg.colors,
    });

    // 5. Visual Polish (Moon): 4-6 Cold Lunar Gas Vents emitting rising icy-blue mist (`y = 0 -> 3.2`, 1 draw call)
    const lvCfg = GAME_CONFIG.visualPolish.moon.lunarVents;
    const ventCount =
      lvCfg.countMin +
      Math.floor(Math.random() * (lvCfg.countMax - lvCfg.countMin + 1));
    this.lunarVents = [];
    this.lunarVentPlumes = [];
    const step = Math.max(1, Math.floor(obstacles.length / Math.max(1, ventCount)));
    for (let i = 0; i < ventCount; i++) {
      const obs = obstacles.length > 0 ? obstacles[(i * step) % obstacles.length] : null;
      if (obs) {
        const ang = Math.random() * Math.PI * 2;
        this.lunarVents.push({
          obstacleId: obs.id,
          x: obs.x + Math.cos(ang) * (obs.visualRadius + 0.55),
          z: obs.z + Math.sin(ang) * (obs.visualRadius + 0.55),
          destroyed: false,
        });
      } else {
        const span = GAME_CONFIG.world.arenaHalfSize - 12;
        this.lunarVents.push({
          obstacleId: -1,
          x: (Math.random() * 2 - 1) * span,
          z: (Math.random() * 2 - 1) * span,
          destroyed: false,
        });
      }
    }

    const totalPlumes = this.lunarVents.length * lvCfg.plumesPerVent;
    if (totalPlumes > 0) {
      const mistTex = createSoftCircleTexture(
        [
          [0.0, 'rgba(224, 242, 254, 0.92)'],
          [0.42, 'rgba(186, 230, 253, 0.52)'],
          [0.78, 'rgba(125, 211, 252, 0.16)'],
          [1.0, 'rgba(125, 211, 252, 0.0)'],
        ],
        96
      );
      const mistGeo = new THREE.PlaneGeometry(2, 2);
      // Tilt plume planes upward toward the isometric camera so gas streams read clearly from overhead
      mistGeo.rotateX(-Math.PI * 0.28);
      const mistMat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: lvCfg.color,
        transparent: true,
        opacity: lvCfg.opacity,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const instMesh = new THREE.InstancedMesh(mistGeo, mistMat, totalPlumes);
      instMesh.frustumCulled = false;
      instMesh.renderOrder = 6;
      this.disposables.push(mistTex, mistGeo, mistMat, instMesh);
      this.root.add(instMesh);
      this.lunarVentMesh = instMesh;

      const baseLife = lvCfg.maxHeight / Math.max(0.2, lvCfg.riseSpeed);
      for (let v = 0; v < this.lunarVents.length; v++) {
        for (let p = 0; p < lvCfg.plumesPerVent; p++) {
          const life = baseLife * (0.85 + Math.random() * 0.3);
          this.lunarVentPlumes.push({
            ventIndex: v,
            age: (p / lvCfg.plumesPerVent) * life,
            lifetime: life,
            driftX: (Math.random() - 0.5) * 0.45,
            driftZ: (Math.random() - 0.5) * 0.45,
            phase: Math.random() * Math.PI * 2,
          });
        }
      }
    }

    // 6. Visual Polish (Moon): Prominent white-core icy-cyan shooting stars streaking inside the visible camera corners
    const sCfg = GAME_CONFIG.visualPolish.moon.shootingStars;
    const starTex = createShootingStarTexture();
    const starGeo = new THREE.PlaneGeometry(sCfg.length, sCfg.width);
    // Slight tilt toward isometric camera so streak thickness reads crisply in flight
    starGeo.rotateX(-Math.PI * 0.34);
    const starMat = new THREE.MeshBasicMaterial({
      map: starTex,
      color: sCfg.color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const starMesh = new THREE.Mesh(starGeo, starMat);
    starMesh.visible = false;
    starMesh.renderOrder = 7;
    this.disposables.push(starTex, starGeo, starMat);
    this.root.add(starMesh);
    this.shootingStar = {
      mesh: starMesh,
      material: starMat,
      active: false,
      age: 0,
      cooldown: 1.4,
      startX: 0,
      startY: 7,
      startZ: 0,
      dirX: 1,
      dirY: -0.15,
      dirZ: 0,
    };
  }

  /**
   * Builds matte-damp 2.5D recessed Jungle mud pits at exact `MudPatchLogic` coordinates
   * (zero 3D smooth rim, zero glossy white specular, 100% warm earth-brown palette):
   * - Uses `MeshLambertMaterial` (zero specular reflection) with 2 cached `512x512` 4-layer
   *   earthy procedural textures (FBM eroded feathered edge, 2.5D directional inner drop-shadow,
   *   warm sunlit opposing bank, and fine earthy mud grain).
   * - Keeps world-aligned orientation so every mud pit's top-left shadow & bottom-right sunlit
   *   bank match the Jungle lighting consistently, with sparse matte dark-moss outer tufts.
   */
  private buildJungleRecessedMudPits(mudPatches: readonly MudPatchLogic[]): void {
    const cfg = MUD_DEPTH_CONFIG;
    const planeGeo = new THREE.PlaneGeometry(2, 2);
    planeGeo.rotateX(-Math.PI / 2);
    this.disposables.push(planeGeo);

    const grassMatrices: THREE.Matrix4[] = [];
    const grassColors: THREE.Color[] = [];
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const gCfg = cfg.rimGrass;

    const am = AssetManager.getInstance();
    for (let i = 0; i < mudPatches.length; i++) {
      const patch = mudPatches[i];
      const texKey = getMudArchetypeCacheKey(patch.shapeKind);
      const tex = am.getOrCreateProceduralTexture(texKey, () =>
        createCachedMudArchetypeTexture(patch.shapeKind)
      );
      const mat = new THREE.MeshLambertMaterial({
        map: tex,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      });
      this.disposables.push(mat);

      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(patch.x, cfg.mudGroundY + (i % 4) * 0.0008, patch.z);
      mesh.rotation.y = patch.rotationY;
      mesh.scale.set(
        patch.radius * patch.aspectX * 1.24,
        1,
        patch.radius * patch.aspectZ * 1.24
      );
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.renderOrder = cfg.mudRenderOrder;
      this.root.add(mesh);

      // Sparse ultra-matte dark moss grass tufts placed accurately along this rotated shape's outer rim
      if (gCfg.enabled) {
        const count =
          gCfg.countMin +
          (hashTile2D(patch.id, 11, 701) % (gCfg.countMax - gCfg.countMin + 1));
        const rx = patch.radius * patch.aspectX;
        const rz = patch.radius * patch.aspectZ;
        const cosR = Math.cos(patch.rotationY);
        const sinR = Math.sin(patch.rotationY);
        for (let g = 0; g < count; g++) {
          const hA = hashTile2D(patch.id * 19 + g, 3, 701) / 0xffffffff;
          const hB = hashTile2D(patch.id * 19 + g, 7, 701) / 0xffffffff;
          const hC = hashTile2D(patch.id * 19 + g, 13, 701) / 0xffffffff;
          const theta = (g / count) * Math.PI * 2 + (hA - 0.5) * 0.7;
          const radMul = 0.96 + hB * 0.14;
          const lx = Math.cos(theta) * rx * radMul;
          const lz = Math.sin(theta) * rz * radMul;
          const wx = patch.x + lx * cosR + lz * sinR;
          const wz = patch.z - lx * sinR + lz * cosR;
          const sc = gCfg.scaleMin + hC * (gCfg.scaleMax - gCfg.scaleMin);

          dummy.position.set(wx, 0.0, wz);
          dummy.rotation.set(0, hA * Math.PI * 2, 0);
          dummy.scale.set(sc * 1.1, sc, sc * 1.1);
          dummy.updateMatrix();
          grassMatrices.push(dummy.matrix.clone());

          const shade = 0.86 + hB * 0.16;
          tmpCol.setRGB(shade, shade, shade);
          grassColors.push(tmpCol.clone());
        }
      }
    }

    // Instanced ultra-matte dark moss grass tufts (zero specular glare!)
    if (grassMatrices.length > 0) {
      const grassGeo = createLowPolyGrassTuftGeometry(
        gCfg.baseColorHex,
        gCfg.tipColorHex,
        67
      );
      const grassMat = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        vertexColors: true,
        side: THREE.DoubleSide,
      });
      const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassMatrices.length);
      for (let i = 0; i < grassMatrices.length; i++) {
        grassInst.setMatrixAt(i, grassMatrices[i]);
        grassInst.setColorAt(i, grassColors[i]);
      }
      grassInst.instanceMatrix.needsUpdate = true;
      if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
      grassInst.receiveShadow = true;
      grassInst.castShadow = false;
      grassInst.frustumCulled = false;
      this.disposables.push(grassGeo, grassMat, grassInst);
      this.root.add(grassInst);
    }
  }

  private buildJungleEnvironment(
    logic: MapEnvironmentLogic,
    obstacles: readonly MapObstacleLogic[]
  ): void {
    const vfx = GAME_CONFIG.mapEnvironment['rung-ram'].vfx;

    // 1. Matte-damp 2.5D recessed earthy mud pits at exact Logic slowdown coordinates
    if (logic.mudPatches.length > 0) {
      this.buildJungleRecessedMudPits(logic.mudPatches);
    }

    // 2. Vivid white-core neon yellow-green firefly glow texture (`AdditiveBlending`)
    const sporeTex = createSoftCircleTexture(
      [
        [0.0, 'rgba(255, 255, 255, 1.0)'],
        [0.24, 'rgba(255, 255, 240, 0.98)'],
        [0.52, 'rgba(217, 249, 157, 0.82)'],
        [0.82, 'rgba(132, 204, 22, 0.34)'],
        [1.0, 'rgba(132, 204, 22, 0.0)'],
      ],
      64
    );
    this.disposables.push(sporeTex);

    this.createAmbientPoints(
      vfx.fireflyCount,
      vfx.fireflyAreaHalf,
      0.8,
      3.8,
      new THREE.PointsMaterial({
        color: vfx.fireflyColor,
        size: vfx.fireflySize * 2.1,
        map: sporeTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      })
    );

    // 3. Visual Polish (Jungle): 6-10 bright neon fireflies per obstacle (`3x` size, high `y = 1.0..2.8`)
    const fCfg = GAME_CONFIG.visualPolish.jungle.fireflies;
    this.buildObstacleMotes(obstacles, sporeTex, {
      minPerObstacle: fCfg.minPerObstacle,
      maxPerObstacle: fCfg.maxPerObstacle,
      orbitRadiusMin: fCfg.orbitRadiusMin,
      orbitRadiusMax: fCfg.orbitRadiusMax,
      heightMin: fCfg.heightMin,
      heightMax: fCfg.heightMax,
      orbitSpeedMin: fCfg.orbitSpeedMin,
      orbitSpeedMax: fCfg.orbitSpeedMax,
      blinkSpeedMin: fCfg.blinkSpeedMin,
      blinkSpeedMax: fCfg.blinkSpeedMax,
      size: fCfg.size,
      opacityMax: fCfg.opacityMax,
      scatterDurationSec: fCfg.scatterDurationSec,
      colors: fCfg.colors,
    });

    // 5. Visual Polish (Jungle): 18 drifting green & golden-yellow jungle leaves across camera (`y = 1.5..4.0`)
    const lfCfg = GAME_CONFIG.visualPolish.jungle.fallingLeaves;
    const leafGeo = createLeafGeometry(lfCfg.leafLength, lfCfg.leafWidth);
    const leafMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, lfCfg.count);
    leafMesh.frustumCulled = false;
    leafMesh.renderOrder = 6;
    const tmpLeafCol = new THREE.Color();
    this.fallingLeaves = [];
    for (let i = 0; i < lfCfg.count; i++) {
      tmpLeafCol.setHex(lfCfg.colors[i % lfCfg.colors.length]);
      leafMesh.setColorAt(i, tmpLeafCol);
      this.fallingLeaves.push({
        x: (Math.random() * 2 - 1) * lfCfg.areaHalf,
        y:
          lfCfg.heightMin +
          Math.random() * (lfCfg.heightMax - lfCfg.heightMin),
        z: (Math.random() * 2 - 1) * lfCfg.areaHalf,
        rotX: Math.random() * Math.PI * 2,
        rotY: Math.random() * Math.PI * 2,
        rotZ: Math.random() * Math.PI * 2,
        rotVx: (Math.random() - 0.5) * 2.8,
        rotVy: (Math.random() - 0.5) * 2.4,
        rotVz: (Math.random() - 0.5) * 3.2,
        speedMul: 0.72 + Math.random() * 0.58,
        swayPhase: Math.random() * Math.PI * 2,
        scale: 0.8 + Math.random() * 0.5,
      });
    }
    if (leafMesh.instanceColor) {
      leafMesh.instanceColor.needsUpdate = true;
    }
    this.disposables.push(leafGeo, leafMat, leafMesh);
    this.root.add(leafMesh);
    this.fallingLeavesMesh = leafMesh;

    // 6. Visual Polish (Jungle): 2.5x larger mud bubble ripples + popping center bubble dot (`y = 0.074`)
    const bCfg = GAME_CONFIG.visualPolish.jungle.mudBubbles;
    const bubbleRingGeo = new THREE.RingGeometry(0.76, 1.0, 28);
    bubbleRingGeo.rotateX(-Math.PI / 2);
    const bubbleCoreGeo = new THREE.CircleGeometry(1, 16);
    bubbleCoreGeo.rotateX(-Math.PI / 2);
    this.disposables.push(bubbleRingGeo, bubbleCoreGeo);
    this.mudBubblePool = [];
    this.mudBubbleCursor = 0;
    this.mudBubbleTimer = 0.25;
    for (let i = 0; i < bCfg.poolSize; i++) {
      const group = new THREE.Group();
      const ringMat = new THREE.MeshBasicMaterial({
        color: bCfg.color,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const ringMesh = new THREE.Mesh(bubbleRingGeo, ringMat);
      ringMesh.renderOrder = 4;

      const coreMat = new THREE.MeshBasicMaterial({
        color: bCfg.coreColor,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const coreMesh = new THREE.Mesh(bubbleCoreGeo, coreMat);
      coreMesh.position.y = 0.005;
      coreMesh.renderOrder = 4;

      group.add(ringMesh, coreMesh);
      group.visible = false;
      this.disposables.push(ringMat, coreMat);
      this.root.add(group);
      this.mudBubblePool.push({
        group,
        ringMesh,
        ringMat,
        coreMesh,
        coreMat,
        active: false,
        age: 0,
      });
    }

    // 7. Visual Polish (Jungle): Distinct warm dappled canopy light patches (`y = 0.068`, `opacity 0.22-0.30`)
    const dCfg = GAME_CONFIG.visualPolish.jungle.dappledLight;
    const dapTex = createSoftCircleTexture(
      [
        [0.0, 'rgba(254, 240, 138, 1.0)'],
        [0.45, 'rgba(254, 240, 138, 0.56)'],
        [0.8, 'rgba(254, 240, 138, 0.16)'],
        [1.0, 'rgba(254, 240, 138, 0.0)'],
      ],
      128
    );
    const dapGeo = new THREE.PlaneGeometry(2, 2);
    dapGeo.rotateX(-Math.PI / 2);
    this.disposables.push(dapTex, dapGeo);

    const dapCount =
      dCfg.countMin +
      Math.floor(Math.random() * (dCfg.countMax - dCfg.countMin + 1));
    const arenaSpan = GAME_CONFIG.world.arenaHalfSize - 10;
    this.dappledLights = [];
    for (let i = 0; i < dapCount; i++) {
      const op =
        dCfg.opacityMin + Math.random() * (dCfg.opacityMax - dCfg.opacityMin);
      const dapMat = new THREE.MeshBasicMaterial({
        map: dapTex,
        color: dCfg.color,
        transparent: true,
        opacity: op,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const radius =
        dCfg.radiusMin + Math.random() * (dCfg.radiusMax - dCfg.radiusMin);
      const baseX = (Math.random() * 2 - 1) * arenaSpan;
      const baseZ = (Math.random() * 2 - 1) * arenaSpan;
      const mesh = new THREE.Mesh(dapGeo, dapMat);
      mesh.position.set(baseX, dCfg.groundY, baseZ);
      mesh.scale.set(radius, 1, radius * (0.82 + Math.random() * 0.36));
      mesh.rotation.y = Math.random() * Math.PI * 2;
      mesh.renderOrder = 3;
      this.disposables.push(dapMat);
      this.root.add(mesh);
      this.dappledLights.push({
        mesh,
        baseX,
        baseZ,
        phase: Math.random() * Math.PI * 2,
        speedMul: 0.75 + Math.random() * 0.5,
      });
    }

    // 8. Visual Polish (Jungle): 4-6 slanted canopy Light Shafts near large tree/obstacle clusters
    const lsCfg = GAME_CONFIG.visualPolish.jungle.lightShafts;
    const shaftTex = createLightShaftTexture();
    const shaftGeo = new THREE.PlaneGeometry(1, 1);
    shaftGeo.translate(0, 0.5, 0);
    const shaftMat = new THREE.MeshBasicMaterial({
      map: shaftTex,
      color: lsCfg.color,
      transparent: true,
      opacity: lsCfg.opacity,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(shaftTex, shaftGeo, shaftMat);

    const shaftCount =
      lsCfg.countMin +
      Math.floor(Math.random() * (lsCfg.countMax - lsCfg.countMin + 1));
    this.lightShafts = [];
    const obsStep = Math.max(1, Math.floor(obstacles.length / Math.max(1, shaftCount)));
    for (let i = 0; i < shaftCount; i++) {
      const obs = obstacles.length > 0 ? obstacles[(i * obsStep) % obstacles.length] : null;
      const sx = obs ? obs.x + (Math.random() - 0.5) * 3.0 : (Math.random() * 2 - 1) * arenaSpan;
      const sz = obs ? obs.z + (Math.random() - 0.5) * 3.0 : (Math.random() * 2 - 1) * arenaSpan;
      const w = lsCfg.widthMin + Math.random() * (lsCfg.widthMax - lsCfg.widthMin);
      const h = lsCfg.heightMin + Math.random() * (lsCfg.heightMax - lsCfg.heightMin);
      const mesh = new THREE.Mesh(shaftGeo, shaftMat);
      mesh.position.set(sx, 0.08, sz);
      mesh.scale.set(w, h, 1);
      // Face isometric camera direction & lean diagonally like sunlight piercing canopy
      mesh.rotation.y = Math.PI * 0.25;
      const baseRotZ = lsCfg.tiltRad + (Math.random() - 0.5) * 0.1;
      mesh.rotation.z = baseRotZ;
      mesh.renderOrder = 6;
      this.root.add(mesh);
      this.lightShafts.push({
        mesh,
        baseRotZ,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private buildDesertEnvironment(
    scene: THREE.Scene,
    obstacles: readonly MapObstacleLogic[]
  ): void {
    const vfx = GAME_CONFIG.mapEnvironment['sa-mac'].vfx;

    // 1. Subtle warm sandy distance fog (`FogExp2`), thickened during sandstorm peak
    this.desertFog = new THREE.FogExp2(vfx.fogColor, vfx.calmFogDensity);
    scene.fog = this.desertFog;

    // 2. Low-altitude windblown sand grains (`Points`)
    const sandTex = createSoftCircleTexture(
      [
        [0.0, 'rgba(255, 242, 214, 0.95)'],
        [0.5, 'rgba(231, 200, 150, 0.55)'],
        [1.0, 'rgba(231, 200, 150, 0.0)'],
      ],
      64
    );
    this.disposables.push(sandTex);

    this.createAmbientPoints(
      vfx.calmSandCount,
      vfx.sandAreaHalf,
      0.08,
      2.6,
      new THREE.PointsMaterial({
        color: vfx.sandColor,
        size: vfx.sandSizeCalm,
        map: sandTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );

    // 3. Continuous golden-sand wind ribbons (16 active in calm -> 48 = 3x density & 0.86 opacity during Sandstorm)
    const wrCfg = GAME_CONFIG.visualPolish.desert.ambientWindRibbons;
    const ribbonTex = createWindRibbonTexture();
    const ribbonGeo = new THREE.PlaneGeometry(1, 1);
    ribbonGeo.rotateX(-Math.PI / 2);
    this.windRibbonMaterial = new THREE.MeshBasicMaterial({
      color: wrCfg.color,
      map: ribbonTex,
      transparent: true,
      opacity: wrCfg.calmOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(ribbonTex, ribbonGeo, this.windRibbonMaterial);

    this.windRibbons = [];
    const calmRibbonCount = Math.max(
      1,
      Math.round(wrCfg.calmCount * wrCfg.calmDensityScale)
    );
    for (let i = 0; i < wrCfg.stormMaxCount; i++) {
      const mesh = new THREE.Mesh(ribbonGeo, this.windRibbonMaterial);
      const length =
        wrCfg.lengthMin + Math.random() * (wrCfg.lengthMax - wrCfg.lengthMin);
      const speed =
        wrCfg.calmSpeedMin +
        Math.random() * (wrCfg.calmSpeedMax - wrCfg.calmSpeedMin);
      const ribbon: DesertWindRibbon = {
        mesh,
        x: (Math.random() * 2 - 1) * wrCfg.areaHalf,
        y:
          wrCfg.heightMin +
          Math.random() * (wrCfg.heightMax - wrCfg.heightMin),
        z: (Math.random() * 2 - 1) * wrCfg.areaHalf,
        speed,
        length,
        phase: Math.random() * Math.PI * 2,
      };
      mesh.scale.set(
        length * wrCfg.calmSizeScale,
        1,
        wrCfg.widthCalm * wrCfg.calmSizeScale * (0.8 + Math.random() * 0.45)
      );
      mesh.position.set(ribbon.x, ribbon.y, ribbon.z);
      mesh.visible = i < calmRibbonCount;
      mesh.renderOrder = 6;
      this.root.add(mesh);
      this.windRibbons.push(ribbon);
    }

    // 3B. Dedicated bright warm wind-driven sand dust layer (36 crisp particles visible in calm wind -> faster in storm)
    const wdCfg = GAME_CONFIG.visualPolish.desert.calmWindDust;
    const wdPositions = new Float32Array(wdCfg.count * 3);
    const wdSeeds = new Float32Array(wdCfg.count * 3);
    for (let i = 0; i < wdCfg.count; i++) {
      const i3 = i * 3;
      const baseY =
        wdCfg.heightMin + Math.random() * (wdCfg.heightMax - wdCfg.heightMin);
      wdPositions[i3] = (Math.random() * 2 - 1) * wdCfg.areaHalf;
      wdPositions[i3 + 1] = baseY;
      wdPositions[i3 + 2] = (Math.random() * 2 - 1) * wdCfg.areaHalf;
      wdSeeds[i3] = Math.random() * Math.PI * 2;
      wdSeeds[i3 + 1] = 0.78 + Math.random() * 0.48;
      wdSeeds[i3 + 2] = baseY;
    }
    const wdGeo = new THREE.BufferGeometry();
    wdGeo.setAttribute('position', new THREE.BufferAttribute(wdPositions, 3));
    const wdMat = new THREE.PointsMaterial({
      color: wdCfg.color,
      size: wdCfg.sizeCalm,
      map: sandTex,
      transparent: true,
      opacity: wdCfg.opacityCalm,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const wdPoints = new THREE.Points(wdGeo, wdMat);
    wdPoints.frustumCulled = false;
    wdPoints.renderOrder = 7;
    this.root.add(wdPoints);
    this.disposables.push(wdGeo, wdMat);
    this.desertWindDustPoints = wdPoints;
    this.desertWindDustPositions = wdPositions;
    this.desertWindDustSeeds = wdSeeds;
    this.desertWindDustMaterial = wdMat;

    // 4. Visual Polish (Desert): Ground-skimming sand streaks sliding past sandstone rock bases
    const rCfg = GAME_CONFIG.visualPolish.desert.rockSandStreaks;
    this.rockSandMaterial = new THREE.MeshBasicMaterial({
      color: rCfg.color,
      map: ribbonTex,
      transparent: true,
      opacity: rCfg.calmOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(this.rockSandMaterial);
    this.rockSandStreaks = [];

    for (let o = 0; o < obstacles.length; o++) {
      if (this.rockSandStreaks.length >= rCfg.maxTotal) {
        break;
      }
      const obs = obstacles[o];
      const count =
        rCfg.perObstacleMin +
        Math.floor(Math.random() * (rCfg.perObstacleMax - rCfg.perObstacleMin + 1));
      for (let k = 0; k < count && this.rockSandStreaks.length < rCfg.maxTotal; k++) {
        const len =
          rCfg.lengthMin + Math.random() * (rCfg.lengthMax - rCfg.lengthMin);
        const mesh = new THREE.Mesh(ribbonGeo, this.rockSandMaterial);
        mesh.scale.set(len, 1, rCfg.width * (0.8 + Math.random() * 0.45));
        mesh.position.set(obs.x, rCfg.groundY, obs.z);
        mesh.renderOrder = 3;
        this.root.add(mesh);
        const sideSign = k % 2 === 0 ? 1 : -1;
        this.rockSandStreaks.push({
          obstacleId: obs.id,
          mesh,
          anchorX: obs.x,
          anchorZ: obs.z,
          lateralOffset: sideSign * (obs.visualRadius * (0.55 + Math.random() * 0.45)),
          span: obs.visualRadius * 2.5 + len * 0.65,
          progress: Math.random(),
          speedMul: 0.78 + Math.random() * 0.48,
          destroyed: false,
        });
      }
    }

    // 5. Visual Polish (Desert): 1-2 bold 3x-scale 4-tier spinning Dust Devils cruising visibly in view (purely decorative)
    const ddCfg = GAME_CONFIG.visualPolish.desert.dustDevils;
    const ddTex = createDustDevilTexture();
    const ddMat = new THREE.MeshBasicMaterial({
      map: ddTex,
      color: ddCfg.color,
      transparent: true,
      opacity: ddCfg.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const tierGeos: THREE.BufferGeometry[] = [];
    const tierCount = ddCfg.tiers;
    for (let t = 0; t < tierCount; t++) {
      const frac0 = t / tierCount;
      const frac1 = (t + 1) / tierCount;
      const rBot = ddCfg.baseRadius + (ddCfg.topRadius - ddCfg.baseRadius) * frac0 * 0.85;
      const rTop = ddCfg.baseRadius + (ddCfg.topRadius - ddCfg.baseRadius) * frac1;
      const segH = 1.0 / tierCount;
      const g = new THREE.CylinderGeometry(rTop, rBot, segH * 1.18, 20, 1, true);
      g.translate(0, (frac0 + segH * 0.5), 0);
      tierGeos.push(g);
    }
    const baseRingGeo = new THREE.RingGeometry(
      ddCfg.baseRadius * 0.65,
      ddCfg.baseRadius * 1.55,
      24
    );
    baseRingGeo.rotateX(-Math.PI / 2);
    const baseRingMat = new THREE.MeshBasicMaterial({
      color: ddCfg.color,
      transparent: true,
      opacity: ddCfg.opacity * 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.disposables.push(ddTex, ddMat, baseRingGeo, baseRingMat, ...tierGeos);

    const ddCount =
      ddCfg.countMin +
      Math.floor(Math.random() * (ddCfg.countMax - ddCfg.countMin + 1));
    this.dustDevils = [];
    for (let i = 0; i < ddCount; i++) {
      const group = new THREE.Group();
      const totalH =
        ddCfg.heightMin + Math.random() * (ddCfg.heightMax - ddCfg.heightMin);
      const tierMeshes: THREE.Mesh[] = [];
      for (let t = 0; t < tierGeos.length; t++) {
        const tm = new THREE.Mesh(tierGeos[t], ddMat);
        tm.scale.set(1, totalH, 1);
        tm.renderOrder = 6;
        group.add(tm);
        tierMeshes.push(tm);
      }
      const collar = new THREE.Mesh(baseRingGeo, baseRingMat);
      collar.position.y = 0.08;
      collar.renderOrder = 4;
      group.add(collar);

      const orbitRadius =
        ddCfg.orbitDistMin +
        Math.random() * (ddCfg.orbitDistMax - ddCfg.orbitDistMin);
      const angle = (i / ddCount) * Math.PI * 2 + 0.6;
      group.position.set(
        Math.cos(angle) * orbitRadius,
        0.04,
        Math.sin(angle) * orbitRadius
      );
      this.root.add(group);
      this.dustDevils.push({
        group,
        tierMeshes,
        angle,
        orbitRadius,
        angularSpeed: (ddCfg.moveSpeed / orbitRadius) * (i % 2 === 0 ? 1 : -1),
        phase: Math.random() * Math.PI * 2,
      });
    }

    // 6. Visual Polish (Desert): Lightweight Screen-Space Sandstorm Overlay (`pointer-events: none`)
    const overlay = document.createElement('div');
    overlay.className = 'sandstorm-screen-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = `
      <div class="sandstorm-screen-tint"></div>
      <div class="sandstorm-screen-streaks"></div>
    `;
    document.body.appendChild(overlay);
    this.sandstormOverlayEl = overlay;
    this.sandstormTintEl = overlay.querySelector<HTMLDivElement>(
      '.sandstorm-screen-tint'
    );
    this.sandstormStreaksEl = overlay.querySelector<HTMLDivElement>(
      '.sandstorm-screen-streaks'
    );
  }

  private buildObstacleMotes(
    obstacles: readonly MapObstacleLogic[],
    texture: THREE.CanvasTexture,
    cfg: {
      minPerObstacle: number;
      maxPerObstacle: number;
      orbitRadiusMin: number;
      orbitRadiusMax: number;
      heightMin: number;
      heightMax: number;
      orbitSpeedMin: number;
      orbitSpeedMax: number;
      blinkSpeedMin: number;
      blinkSpeedMax: number;
      size: number;
      opacityMax: number;
      scatterDurationSec: number;
      colors: readonly number[];
    }
  ): void {
    this.obstacleMotes = [];
    if (obstacles.length === 0) {
      return;
    }

    const tmpColor = new THREE.Color();
    const colorList: number[] = [];
    const sizeList: number[] = [];

    for (let o = 0; o < obstacles.length; o++) {
      const obs = obstacles[o];
      const count =
        cfg.minPerObstacle +
        Math.floor(Math.random() * (cfg.maxPerObstacle - cfg.minPerObstacle + 1));

      for (let k = 0; k < count; k++) {
        const orbitRadius =
          obs.visualRadius +
          cfg.orbitRadiusMin +
          Math.random() * (cfg.orbitRadiusMax - cfg.orbitRadiusMin);
        const phase = Math.random() * Math.PI * 2;
        const baseY =
          cfg.heightMin + Math.random() * (cfg.heightMax - cfg.heightMin);
        const startX = obs.x + Math.cos(phase) * orbitRadius;
        const startZ = obs.z + Math.sin(phase) * orbitRadius;

        this.obstacleMotes.push({
          obstacleId: obs.id,
          anchorX: obs.x,
          anchorZ: obs.z,
          orbitRadius,
          orbitSpeed:
            (cfg.orbitSpeedMin +
              Math.random() * (cfg.orbitSpeedMax - cfg.orbitSpeedMin)) *
            (Math.random() < 0.5 ? -1 : 1),
          baseY,
          phase,
          blinkSpeed:
            cfg.blinkSpeedMin +
            Math.random() * (cfg.blinkSpeedMax - cfg.blinkSpeedMin),
          blinkPhase: Math.random() * Math.PI * 2,
          maxOpacity: cfg.opacityMax * (0.78 + Math.random() * 0.22),
          x: startX,
          y: baseY,
          z: startZ,
          scattering: false,
          dead: false,
          scatterAge: 0,
          scatterDuration: cfg.scatterDurationSec,
          svx: 0,
          svy: 0,
          svz: 0,
        });

        tmpColor.setHex(cfg.colors[(o + k) % cfg.colors.length]);
        colorList.push(tmpColor.r, tmpColor.g, tmpColor.b);
        sizeList.push(cfg.size * (0.8 + Math.random() * 0.45));
      }
    }

    const total = this.obstacleMotes.length;
    if (total === 0) {
      return;
    }

    this.obstacleMotePositions = new Float32Array(total * 3);
    this.obstacleMoteOpacities = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const m = this.obstacleMotes[i];
      this.obstacleMotePositions[i * 3] = m.x;
      this.obstacleMotePositions[i * 3 + 1] = m.y;
      this.obstacleMotePositions[i * 3 + 2] = m.z;
      this.obstacleMoteOpacities[i] = m.maxOpacity;
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.obstacleMotePositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const opAttr = new THREE.BufferAttribute(this.obstacleMoteOpacities, 1);
    opAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aOpacity', opAttr);
    geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(colorList), 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(sizeList), 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: OBSTACLE_MOTE_VERT,
      fragmentShader: OBSTACLE_MOTE_FRAG,
      uniforms: {
        uMap: { value: texture },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.obstacleMotePoints = new THREE.Points(geo, mat);
    this.obstacleMotePoints.frustumCulled = false;
    this.obstacleMotePoints.renderOrder = 6;
    this.disposables.push(geo, mat);
    this.root.add(this.obstacleMotePoints);
  }

  private updateObstacleMotes(dt: number, verticalBobAmplitude: number): void {
    if (
      !this.obstacleMotePoints ||
      !this.obstacleMotePositions ||
      !this.obstacleMoteOpacities ||
      this.obstacleMotes.length === 0
    ) {
      return;
    }

    for (let i = 0; i < this.obstacleMotes.length; i++) {
      const m = this.obstacleMotes[i];
      const i3 = i * 3;
      if (m.dead) {
        this.obstacleMoteOpacities[i] = 0;
        continue;
      }

      if (m.scattering) {
        m.scatterAge += dt;
        if (m.scatterAge >= m.scatterDuration) {
          m.dead = true;
          this.obstacleMoteOpacities[i] = 0;
          continue;
        }
        m.x += m.svx * dt;
        m.y += m.svy * dt;
        m.z += m.svz * dt;
        m.svx *= 0.96;
        m.svz *= 0.96;
        const fade = 1 - m.scatterAge / m.scatterDuration;
        this.obstacleMotePositions[i3] = m.x;
        this.obstacleMotePositions[i3 + 1] = m.y;
        this.obstacleMotePositions[i3 + 2] = m.z;
        this.obstacleMoteOpacities[i] = m.maxOpacity * fade * fade;
      } else if (this.activeMapId === 'mat-trang') {
        // Zero-gravity steady upward crystal float (distinct from blinking Jungle fireflies)
        const cCfg = GAME_CONFIG.visualPolish.moon.crystalDust;
        const heightSpan = Math.max(0.5, cCfg.heightMax - cCfg.heightMin);
        m.y += cCfg.riseSpeed * (0.75 + Math.abs(m.orbitSpeed) * 0.9) * dt;
        if (m.y > cCfg.heightMax) {
          m.y = cCfg.heightMin;
        }
        const hNorm = (m.y - cCfg.heightMin) / heightSpan;
        const edgeFade =
          hNorm < 0.14
            ? hNorm / 0.14
            : hNorm > 0.84
              ? (1 - hNorm) / 0.16
              : 1.0;

        const swayAngle = m.phase + this.elapsed * m.orbitSpeed * 0.45;
        const swayR = m.orbitRadius + Math.sin(this.elapsed * 0.65 + m.phase) * 0.22;
        m.x = m.anchorX + Math.cos(swayAngle) * swayR;
        m.z = m.anchorZ + Math.sin(swayAngle) * swayR;
        const steadyShimmer = 0.92 + 0.08 * Math.sin(this.elapsed * 1.4 + m.blinkPhase);
        this.obstacleMotePositions[i3] = m.x;
        this.obstacleMotePositions[i3 + 1] = m.y;
        this.obstacleMotePositions[i3 + 2] = m.z;
        this.obstacleMoteOpacities[i] =
          m.maxOpacity * steadyShimmer * Math.max(0, Math.min(1, edgeFade));
      } else {
        const angle = m.phase + this.elapsed * m.orbitSpeed;
        const swayR = m.orbitRadius + Math.sin(this.elapsed * 0.9 + m.phase) * 0.22;
        m.x = m.anchorX + Math.cos(angle) * swayR;
        m.y =
          m.baseY +
          Math.sin(this.elapsed * 1.45 + m.blinkPhase) * verticalBobAmplitude;
        m.z = m.anchorZ + Math.sin(angle) * swayR;
        const blink = 0.14 + 0.86 * (0.5 + 0.5 * Math.sin(this.elapsed * m.blinkSpeed + m.blinkPhase));
        this.obstacleMotePositions[i3] = m.x;
        this.obstacleMotePositions[i3 + 1] = m.y;
        this.obstacleMotePositions[i3 + 2] = m.z;
        this.obstacleMoteOpacities[i] = m.maxOpacity * blink;
      }
    }

    this.obstacleMotePoints.geometry.attributes.position.needsUpdate = true;
    this.obstacleMotePoints.geometry.attributes.aOpacity.needsUpdate = true;
  }

  private createAmbientPoints(
    count: number,
    areaHalf: number,
    minY: number,
    maxY: number,
    material: THREE.PointsMaterial
  ): void {
    this.ambientCount = count;
    this.ambientAreaHalf = areaHalf;
    this.ambientPositions = new Float32Array(count * 3);
    this.ambientSeeds = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      this.ambientPositions[i3] = (Math.random() * 2 - 1) * areaHalf;
      this.ambientPositions[i3 + 1] = minY + Math.random() * (maxY - minY);
      this.ambientPositions[i3 + 2] = (Math.random() * 2 - 1) * areaHalf;

      this.ambientSeeds[i3] = Math.random() * Math.PI * 2;
      this.ambientSeeds[i3 + 1] = 0.65 + Math.random() * 0.7;
      this.ambientSeeds[i3 + 2] = minY + Math.random() * (maxY - minY);
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.ambientPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);

    this.ambientMaterial = material;
    this.ambientPoints = new THREE.Points(geo, material);
    this.ambientPoints.frustumCulled = false;
    this.ambientPoints.renderOrder = 5;
    this.disposables.push(geo, material);
    this.root.add(this.ambientPoints);
  }

  public update(
    dt: number,
    logic: MapEnvironmentLogic,
    player: PlayerLogic
  ): void {
    if (!this.activeMapId || dt <= 0) {
      return;
    }
    this.elapsed += dt;
    this.updateGroundTileWindow(player.x, player.z, false);

    if (this.activeMapId === 'mat-trang') {
      this.updateMoonVfx(dt, logic, player);
    } else if (this.activeMapId === 'rung-ram') {
      this.updateJungleVfx(dt, logic, player);
    } else if (this.activeMapId === 'sa-mac') {
      this.updateDesertVfx(dt, logic, player);
    }
  }

  private updateMoonVfx(
    dt: number,
    logic: MapEnvironmentLogic,
    player: PlayerLogic
  ): void {
    const cCfg = GAME_CONFIG.visualPolish.moon.crystalDust;
    if (this.ambientPoints && this.ambientPositions && this.ambientSeeds) {
      const half = this.ambientAreaHalf;
      const span = half * 2;
      const px = player.x;
      const pz = player.z;
      for (let i = 0; i < this.ambientCount; i++) {
        const i3 = i * 3;
        const phase = this.ambientSeeds[i3];
        const speedMul = this.ambientSeeds[i3 + 1];

        let x =
          this.ambientPositions[i3] +
          Math.sin(this.elapsed * 0.55 + phase) * 0.38 * dt;
        let y =
          this.ambientPositions[i3 + 1] +
          (cCfg.ambientRiseSpeed * speedMul +
            Math.sin(this.elapsed * 1.1 + phase) * 0.14) *
            dt;
        let z =
          this.ambientPositions[i3 + 2] +
          Math.cos(this.elapsed * 0.48 + phase) * 0.32 * dt;

        // Wrap around Player so bright zero-G crystals fill the camera view continuously
        if (x - px > half) x -= span;
        else if (x - px < -half) x += span;
        if (z - pz > half) z -= span;
        else if (z - pz < -half) z += span;
        if (y > cCfg.ambientHeightMax) y = cCfg.ambientHeightMin;

        this.ambientPositions[i3] = x;
        this.ambientPositions[i3 + 1] = y;
        this.ambientPositions[i3 + 2] = z;
      }
      this.ambientPoints.geometry.attributes.position.needsUpdate = true;
    }

    this.syncMoonMeteors(logic.activeMeteors);
    this.updateObstacleMotes(dt, 0.28);
    this.updateMoonLunarVents(dt, player.x, player.z);
    this.updateMoonShootingStar(dt, player.x, player.z);
  }

  private updateMoonLunarVents(dt: number, playerX: number, playerZ: number): void {
    if (!this.lunarVentMesh || this.lunarVentPlumes.length === 0) {
      return;
    }
    const lvCfg = GAME_CONFIG.visualPolish.moon.lunarVents;
    for (let i = 0; i < this.lunarVentPlumes.length; i++) {
      const p = this.lunarVentPlumes[i];
      const vent = this.lunarVents[p.ventIndex];
      if (!vent || vent.destroyed) {
        this.tmpDummy.position.set(0, -10, 0);
        this.tmpDummy.scale.setScalar(0);
        this.tmpDummy.updateMatrix();
        this.lunarVentMesh.setMatrixAt(i, this.tmpDummy.matrix);
        continue;
      }
      const prevAge = p.age;
      p.age = (p.age + dt) % p.lifetime;
      if (p.age < prevAge && this.sfxHooks?.onLunarVent) {
        const dx = vent.x - playerX;
        const dz = vent.z - playerZ;
        if (dx * dx + dz * dz <= 17 * 17) {
          this.sfxHooks.onLunarVent();
        }
      }
      const u = p.age / p.lifetime;
      const y = 0.1 + u * lvCfg.maxHeight;
      const sway = Math.sin(this.elapsed * 2.1 + p.phase + u * 3.0) * 0.25 * u;
      const radius =
        (lvCfg.startRadius + (lvCfg.endRadius - lvCfg.startRadius) * u) *
        Math.sin(u * Math.PI);
      this.tmpDummy.position.set(
        vent.x + p.driftX * u + sway,
        y,
        vent.z + p.driftZ * u - sway * 0.6
      );
      this.tmpDummy.rotation.set(0, Math.PI * 0.25, u * 1.4 + p.phase);
      this.tmpDummy.scale.setScalar(Math.max(0.001, radius));
      this.tmpDummy.updateMatrix();
      this.lunarVentMesh.setMatrixAt(i, this.tmpDummy.matrix);
    }
    this.lunarVentMesh.instanceMatrix.needsUpdate = true;
  }

  private updateMoonShootingStar(dt: number, playerX: number, playerZ: number): void {
    const star = this.shootingStar;
    if (!star) {
      return;
    }
    const cfg = GAME_CONFIG.visualPolish.moon.shootingStars;

    if (!star.active) {
      star.cooldown -= dt;
      if (star.cooldown <= 0) {
        star.active = true;
        star.age = 0;
        this.sfxHooks?.onShootingStar?.();

        // Spawn cleanly inside the 4 visible outer corners/edges of the Player's camera frame
        const rimDist =
          cfg.viewportEdgeOffsetMin +
          Math.random() * (cfg.viewportEdgeOffsetMax - cfg.viewportEdgeOffsetMin);
        const corner = Math.floor(Math.random() * 4);
        const jitter = (Math.random() * 2 - 1) * 3.0;
        if (corner === 0) {
          // Top-left edge streaking diagonally across top-right corner
          star.startX = playerX - rimDist + jitter;
          star.startZ = playerZ - rimDist * 0.85;
          star.dirX = 0.94;
          star.dirZ = 0.32;
        } else if (corner === 1) {
          // Top-right edge streaking down-right
          star.startX = playerX + rimDist * 0.35;
          star.startZ = playerZ - rimDist + jitter;
          star.dirX = 0.42;
          star.dirZ = 0.9;
        } else if (corner === 2) {
          // Bottom-right edge streaking toward bottom-left
          star.startX = playerX + rimDist + jitter;
          star.startZ = playerZ + rimDist * 0.72;
          star.dirX = -0.94;
          star.dirZ = -0.28;
        } else {
          // Left edge streaking diagonally downward-left/forward
          star.startX = playerX - rimDist;
          star.startZ = playerZ - rimDist * 0.3 + jitter;
          star.dirX = 0.32;
          star.dirZ = 0.94;
        }
        star.startY =
          cfg.heightMin + Math.random() * (cfg.heightMax - cfg.heightMin);
        star.dirY = -0.12;
        const dLen = Math.hypot(star.dirX, star.dirY, star.dirZ) || 1;
        star.dirX /= dLen;
        star.dirY /= dLen;
        star.dirZ /= dLen;

        star.mesh.rotation.y = Math.atan2(-star.dirZ, star.dirX);
        star.mesh.position.set(star.startX, star.startY, star.startZ);
        star.mesh.visible = true;
      }
      return;
    }

    star.age += dt;
    if (star.age >= cfg.durationSec) {
      star.active = false;
      star.mesh.visible = false;
      star.material.opacity = 0;
      star.cooldown =
        cfg.intervalMinSec +
        Math.random() * (cfg.intervalMaxSec - cfg.intervalMinSec);
      return;
    }

    const u = star.age / cfg.durationSec;
    const dist = u * cfg.travelDistance;
    star.mesh.position.set(
      star.startX + star.dirX * dist,
      star.startY + star.dirY * dist,
      star.startZ + star.dirZ * dist
    );
    const alpha = Math.sin(u * Math.PI);
    star.material.opacity = cfg.opacity * alpha;
  }

  /**
   * Read-only sync of Moon periodic meteor strikes:
   * - Reuses Boss Attack 2 red expanding AOE circle during telegraph.
   * - Streaks a tumbling glowing meteor with a diagonal fire trail into the center once telegraph finishes.
   */
  private syncMoonMeteors(meteors: readonly MeteorStrikeLogic[]): void {
    if (
      !this.meteorRingGeo ||
      !this.meteorDiscGeo ||
      !this.meteorRockGeo ||
      !this.meteorAuraGeo ||
      !this.meteorTrailOuterGeo ||
      !this.meteorTrailInnerGeo
    ) {
      return;
    }

    const aliveIds = new Set<number>();

    for (let i = 0; i < meteors.length; i++) {
      const m = meteors[i];
      aliveIds.add(m.id);

      let slot = this.meteorSlots.get(m.id);
      if (!slot) {
        const group = new THREE.Group();

        // Boss Attack 2 red expanding AOE telegraph (ring border + translucent base disc + filling inner disc)
        const borderMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.94,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const borderMesh = new THREE.Mesh(this.meteorRingGeo, borderMat);
        borderMesh.scale.setScalar(m.radius);
        borderMesh.position.y = 0.068;
        borderMesh.renderOrder = 4;

        const baseMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const baseMesh = new THREE.Mesh(this.meteorDiscGeo, baseMat);
        baseMesh.scale.setScalar(m.radius);
        baseMesh.position.y = 0.056;
        baseMesh.renderOrder = 3;

        const fillMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.44,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const fillMesh = new THREE.Mesh(this.meteorDiscGeo, fillMat);
        fillMesh.position.y = 0.062;
        fillMesh.scale.setScalar(0.01);
        fillMesh.renderOrder = 4;

        // Blazing diagonal falling meteor head + fire trail (shown during FALLING phase)
        const meteorGroup = new THREE.Group();
        meteorGroup.visible = false;

        const rockMat = new THREE.MeshStandardMaterial({
          color: 0x3b2f2f,
          emissive: 0xea580c,
          emissiveIntensity: 1.45,
          roughness: 0.85,
          metalness: 0.15,
        });
        const rockMesh = new THREE.Mesh(this.meteorRockGeo, rockMat);
        rockMesh.renderOrder = 7;

        const auraMat = new THREE.MeshBasicMaterial({
          color: 0xfb923c,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const auraMesh = new THREE.Mesh(this.meteorAuraGeo, auraMat);
        auraMesh.renderOrder = 8;

        const trailOuterMat = new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const trailOuterMesh = new THREE.Mesh(this.meteorTrailOuterGeo, trailOuterMat);
        trailOuterMesh.renderOrder = 7;

        const trailInnerMat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const trailInnerMesh = new THREE.Mesh(this.meteorTrailInnerGeo, trailInnerMat);
        trailInnerMesh.renderOrder = 8;

        // Orient fire trail cones backward toward diagonal sky origin
        this.tmpDirVec.set(m.startOffsetX, m.startHeight, m.startOffsetZ).normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpUpVec, this.tmpDirVec);
        trailOuterMesh.quaternion.copy(this.tmpQuat);
        trailInnerMesh.quaternion.copy(this.tmpQuat);

        meteorGroup.add(rockMesh, auraMesh, trailOuterMesh, trailInnerMesh);
        group.add(baseMesh, fillMesh, borderMesh, meteorGroup);
        group.position.set(m.x, 0, m.z);
        this.root.add(group);

        slot = {
          group,
          borderMat,
          baseMat,
          fillMesh,
          fillMat,
          meteorGroup,
          rockMesh,
          rockMat,
          auraMat,
          trailOuterMat,
          trailInnerMat,
        };
        this.meteorSlots.set(m.id, slot);
      }

      if (m.phase === 'TELEGRAPH') {
        const progress = Math.max(
          0.01,
          Math.min(1, m.elapsed / Math.max(0.05, m.telegraphDuration))
        );
        slot.fillMesh.scale.setScalar(m.radius * progress);
        slot.fillMat.opacity = 0.28 + 0.36 * progress;
        slot.borderMat.color.setHex(progress > 0.85 ? 0xfca5a5 : 0xef4444);
        slot.meteorGroup.visible = false;
      } else {
        // FALLING: lock red AOE ring at full radius with hot white-red rim while meteor rockets diagonally down
        slot.fillMesh.scale.setScalar(m.radius);
        slot.fillMat.opacity = 0.64;
        slot.borderMat.color.setHex(0xffe4e6);

        const u = Math.max(0, Math.min(1, m.fallProgress));
        const ease = u * (0.65 + 0.35 * u);
        const inv = 1 - ease;
        slot.meteorGroup.visible = true;
        slot.meteorGroup.position.set(
          m.startOffsetX * inv,
          0.25 + m.startHeight * inv,
          m.startOffsetZ * inv
        );
        slot.rockMesh.rotation.set(
          this.elapsed * 9.5 + m.id,
          this.elapsed * 12.2 + m.id * 1.7,
          this.elapsed * 7.4
        );
        const trailFlicker = 0.85 + 0.2 * Math.sin(this.elapsed * 46 + m.id);
        slot.auraMat.opacity = 0.62 + 0.28 * u;
        slot.trailOuterMat.opacity = 0.72 * trailFlicker;
        slot.trailInnerMat.opacity = 0.9 * trailFlicker;
      }
    }

    const toRemove: number[] = [];
    this.meteorSlots.forEach((_slot, id) => {
      if (!aliveIds.has(id)) {
        toRemove.push(id);
      }
    });
    for (let i = 0; i < toRemove.length; i++) {
      this.disposeMeteorSlot(toRemove[i]);
    }
  }

  private disposeMeteorSlot(id: number): void {
    const slot = this.meteorSlots.get(id);
    if (!slot) {
      return;
    }
    this.root.remove(slot.group);
    slot.borderMat.dispose();
    slot.baseMat.dispose();
    slot.fillMat.dispose();
    slot.rockMat.dispose();
    slot.auraMat.dispose();
    slot.trailOuterMat.dispose();
    slot.trailInnerMat.dispose();
    this.meteorSlots.delete(id);
  }

  private updateJungleVfx(
    dt: number,
    logic: MapEnvironmentLogic,
    player: PlayerLogic
  ): void {
    const vfx = GAME_CONFIG.mapEnvironment['rung-ram'].vfx;
    if (this.ambientPoints && this.ambientPositions && this.ambientSeeds) {
      const half = this.ambientAreaHalf;
      const span = half * 2;
      const px = player.x;
      const pz = player.z;
      for (let i = 0; i < this.ambientCount; i++) {
        const i3 = i * 3;
        const phase = this.ambientSeeds[i3];
        const speedMul = this.ambientSeeds[i3 + 1];
        const baseY = this.ambientSeeds[i3 + 2];

        let x =
          this.ambientPositions[i3] +
          Math.sin(this.elapsed * 0.75 * speedMul + phase) * 0.65 * dt;
        const y =
          baseY + Math.sin(this.elapsed * 1.45 * speedMul + phase * 1.7) * 0.42;
        let z =
          this.ambientPositions[i3 + 2] +
          Math.cos(this.elapsed * 0.68 * speedMul + phase) * 0.65 * dt;

        if (x - px > half) x -= span;
        else if (x - px < -half) x += span;
        if (z - pz > half) z -= span;
        else if (z - pz < -half) z += span;

        this.ambientPositions[i3] = x;
        this.ambientPositions[i3 + 1] = Math.max(0.25, y);
        this.ambientPositions[i3 + 2] = z;
      }
      this.ambientPoints.geometry.attributes.position.needsUpdate = true;

      if (this.ambientMaterial) {
        this.ambientMaterial.opacity =
          vfx.fireflyOpacity * (0.82 + 0.18 * Math.sin(this.elapsed * 2.2));
      }
    }

    this.updateObstacleMotes(dt, 0.36);
    this.updateJungleFallingLeaves(dt, player.x, player.z);
    this.updateJungleMudBubbles(dt, logic, player.x, player.z);
    this.updateJungleDappledLight();
    if (this.sfxHooks?.onFireflyShimmer && this.obstacleMotes.length > 0) {
      let nearCount = 0;
      for (let i = 0; i < this.obstacleMotes.length; i++) {
        const m = this.obstacleMotes[i];
        if (m.dead || m.scattering) continue;
        const dx = m.x - player.x;
        const dz = m.z - player.z;
        if (dx * dx + dz * dz <= 6.5 * 6.5) {
          nearCount += 1;
          if (nearCount >= 4) {
            this.sfxHooks.onFireflyShimmer();
            break;
          }
        }
      }
    }
  }

  private updateJungleFallingLeaves(
    dt: number,
    playerX: number,
    playerZ: number
  ): void {
    if (!this.fallingLeavesMesh || this.fallingLeaves.length === 0) {
      return;
    }
    const lfCfg = GAME_CONFIG.visualPolish.jungle.fallingLeaves;
    const half = lfCfg.areaHalf;
    const span = half * 2;
    for (let i = 0; i < this.fallingLeaves.length; i++) {
      const l = this.fallingLeaves[i];
      const sway = Math.sin(this.elapsed * 1.9 + l.swayPhase) * 0.9;
      l.x += (lfCfg.driftSpeedX * l.speedMul + sway * 0.45) * dt;
      l.z += (lfCfg.driftSpeedZ * l.speedMul + Math.cos(this.elapsed * 1.5 + l.swayPhase) * 0.4) * dt;
      l.y -= lfCfg.fallSpeed * l.speedMul * dt;

      if (l.y < lfCfg.heightMin) {
        l.y = lfCfg.heightMax;
      }
      if (l.x - playerX > half) l.x -= span;
      else if (l.x - playerX < -half) l.x += span;
      if (l.z - playerZ > half) l.z -= span;
      else if (l.z - playerZ < -half) l.z += span;

      l.rotX += l.rotVx * dt;
      l.rotY += l.rotVy * dt;
      l.rotZ += l.rotVz * dt;

      this.tmpDummy.position.set(l.x, l.y, l.z);
      this.tmpDummy.rotation.set(l.rotX, l.rotY, l.rotZ);
      this.tmpDummy.scale.setScalar(l.scale);
      this.tmpDummy.updateMatrix();
      this.fallingLeavesMesh.setMatrixAt(i, this.tmpDummy.matrix);
    }
    this.fallingLeavesMesh.instanceMatrix.needsUpdate = true;
  }

  private updateJungleMudBubbles(
    dt: number,
    logic: MapEnvironmentLogic,
    playerX: number,
    playerZ: number
  ): void {
    const bCfg = GAME_CONFIG.visualPolish.jungle.mudBubbles;
    if (logic.mudPatches.length > 0 && this.mudBubblePool.length > 0) {
      this.mudBubbleTimer -= dt;
      if (this.mudBubbleTimer <= 0) {
        this.mudBubbleTimer =
          bCfg.intervalMinSec +
          Math.random() * (bCfg.intervalMaxSec - bCfg.intervalMinSec);
        const burst =
          bCfg.burstMin +
          Math.floor(Math.random() * (bCfg.burstMax - bCfg.burstMin + 1));

        for (let k = 0; k < burst; k++) {
          const patch =
            logic.mudPatches[Math.floor(Math.random() * logic.mudPatches.length)];
          const slot = this.mudBubblePool[this.mudBubbleCursor];
          this.mudBubbleCursor = (this.mudBubbleCursor + 1) % this.mudBubblePool.length;
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * patch.radius * 0.78;
          const bx = patch.x + Math.cos(a) * r;
          const bz = patch.z + Math.sin(a) * r;
          slot.active = true;
          slot.age = 0;
          slot.group.position.set(bx, bCfg.groundY, bz);
          if (this.sfxHooks?.onMudBubble) {
            const dx = bx - playerX;
            const dz = bz - playerZ;
            if (dx * dx + dz * dz <= 15 * 15) {
              this.sfxHooks.onMudBubble();
            }
          }
          slot.ringMesh.scale.setScalar(bCfg.startRadius);
          slot.ringMat.opacity = bCfg.opacity;
          slot.coreMesh.scale.setScalar(0.05);
          slot.coreMat.opacity = bCfg.opacity * 0.9;
          slot.coreMesh.visible = true;
          slot.group.visible = true;
        }
      }
    }

    for (let i = 0; i < this.mudBubblePool.length; i++) {
      const slot = this.mudBubblePool[i];
      if (!slot.active) {
        continue;
      }
      slot.age += dt;
      if (slot.age >= bCfg.durationSec) {
        slot.active = false;
        slot.group.visible = false;
        slot.ringMat.opacity = 0;
        slot.coreMat.opacity = 0;
        continue;
      }
      const u = slot.age / bCfg.durationSec;
      const easeOut = 1 - (1 - u) * (1 - u);
      const radius = bCfg.startRadius + (bCfg.endRadius - bCfg.startRadius) * easeOut;
      slot.ringMesh.scale.setScalar(radius);
      const fade = u < 0.14 ? u / 0.14 : 1 - (u - 0.14) / 0.86;
      slot.ringMat.opacity = bCfg.opacity * Math.max(0, fade);

      // Center mud bubble swells during first 38% then pops right as the ripple ring expands
      if (u < 0.38) {
        const bu = u / 0.38;
        slot.coreMesh.visible = true;
        slot.coreMesh.scale.setScalar(bCfg.bubbleCoreRadius * (0.25 + 0.75 * bu));
        slot.coreMat.opacity = bCfg.opacity * (1 - bu * 0.3);
      } else {
        slot.coreMesh.visible = false;
      }
    }
  }

  private updateJungleDappledLight(): void {
    const dCfg = GAME_CONFIG.visualPolish.jungle.dappledLight;
    for (let i = 0; i < this.dappledLights.length; i++) {
      const d = this.dappledLights[i];
      const t = this.elapsed * dCfg.driftSpeed * d.speedMul + d.phase;
      d.mesh.position.x = d.baseX + Math.sin(t) * dCfg.driftAmplitude;
      d.mesh.position.z = d.baseZ + Math.cos(t * 0.82) * dCfg.driftAmplitude * 0.75;
    }
    for (let i = 0; i < this.lightShafts.length; i++) {
      const s = this.lightShafts[i];
      s.mesh.rotation.z = s.baseRotZ + Math.sin(this.elapsed * 0.45 + s.phase) * 0.04;
    }
  }

  private updateDesertVfx(
    dt: number,
    logic: MapEnvironmentLogic,
    player: PlayerLogic
  ): void {
    const vfx = GAME_CONFIG.mapEnvironment['sa-mac'].vfx;
    const storm = logic.sandstormIntensity;
    const windX = logic.windDirX;
    const windZ = logic.windDirZ;
    const px = player.x;
    const pz = player.z;
    const half = this.ambientAreaHalf;
    const span = half * 2;

    // 1. Dynamic warm sandy fog density
    if (this.desertFog) {
      this.desertFog.density =
        vfx.calmFogDensity + (vfx.stormFogDensity - vfx.calmFogDensity) * storm;
    }

    // 2. Blowing sand grains (calm ground drift -> dense fast sandstorm)
    if (
      this.ambientPoints &&
      this.ambientPositions &&
      this.ambientSeeds &&
      this.ambientMaterial
    ) {
      const sandSpeed =
        vfx.sandSpeedCalm + (vfx.sandSpeedStorm - vfx.sandSpeedCalm) * storm;
      this.ambientMaterial.size =
        vfx.sandSizeCalm + (vfx.sandSizeStorm - vfx.sandSizeCalm) * storm;
      this.ambientMaterial.opacity = 0.28 + 0.56 * storm;

      for (let i = 0; i < this.ambientCount; i++) {
        const i3 = i * 3;
        const phase = this.ambientSeeds[i3];
        const speedMul = this.ambientSeeds[i3 + 1];

        let x = this.ambientPositions[i3] + windX * sandSpeed * speedMul * dt;
        let y =
          this.ambientPositions[i3 + 1] +
          Math.sin(this.elapsed * 3.5 + phase) * (0.2 + 0.75 * storm) * dt;
        let z = this.ambientPositions[i3 + 2] + windZ * sandSpeed * speedMul * dt;

        if (x - px > half) x -= span;
        else if (x - px < -half) x += span;
        if (z - pz > half) z -= span;
        else if (z - pz < -half) z += span;
        if (y < 0.08) y = 0.12;
        else if (y > 1.8 + storm * 2.8) y = 0.18 + Math.random() * 0.6;

        this.ambientPositions[i3] = x;
        this.ambientPositions[i3 + 1] = y;
        this.ambientPositions[i3 + 2] = z;
      }
      this.ambientPoints.geometry.attributes.position.needsUpdate = true;
    }

    // 3. Continuous golden-sand wind ribbons (16 in calm -> 48 = 3x density & 0.86 opacity during Sandstorm)
    if (this.windRibbonMaterial) {
      const wrCfg = GAME_CONFIG.visualPolish.desert.ambientWindRibbons;
      const calmRibbonCount = Math.max(
        1,
        Math.round(wrCfg.calmCount * wrCfg.calmDensityScale)
      );
      const activeRibbons = Math.round(
        calmRibbonCount + (wrCfg.stormMaxCount - calmRibbonCount) * storm
      );
      this.windRibbonMaterial.opacity =
        wrCfg.calmOpacity + (wrCfg.stormOpacity - wrCfg.calmOpacity) * storm;
      const ribbonYaw = Math.atan2(-windZ, windX);
      const ribbonHalf = wrCfg.areaHalf;
      const ribbonSpan = ribbonHalf * 2;
      const speedMult =
        1 +
        ((wrCfg.stormSpeedMax / Math.max(1, wrCfg.calmSpeedMax)) - 1) * storm;
      const lengthScale = wrCfg.calmSizeScale + (1 - wrCfg.calmSizeScale) * storm;
      const calmWidth = wrCfg.widthCalm * wrCfg.calmSizeScale;
      const widthScale = calmWidth + (wrCfg.widthStorm - calmWidth) * storm;

      for (let i = 0; i < this.windRibbons.length; i++) {
        const r = this.windRibbons[i];
        const visible = i < activeRibbons;
        r.mesh.visible = visible;
        if (!visible) {
          continue;
        }
        const travel = r.speed * speedMult * dt;
        r.x += windX * travel;
        r.z += windZ * travel;

        if (r.x - px > ribbonHalf) r.x -= ribbonSpan;
        else if (r.x - px < -ribbonHalf) r.x += ribbonSpan;
        if (r.z - pz > ribbonHalf) r.z -= ribbonSpan;
        else if (r.z - pz < -ribbonHalf) r.z += ribbonSpan;

        r.mesh.position.set(
          r.x,
          r.y + Math.sin(this.elapsed * 4.2 + r.phase) * 0.24,
          r.z
        );
        r.mesh.scale.set(r.length * lengthScale, 1, widthScale);
        r.mesh.rotation.y = ribbonYaw;
      }
    }

    // 3B. Warm bright fast-drifting sand dust moving along wind direction (always clearly visible in calm -> boosts smoothly into storm)
    if (
      this.desertWindDustPoints &&
      this.desertWindDustPositions &&
      this.desertWindDustSeeds &&
      this.desertWindDustMaterial
    ) {
      const wdCfg = GAME_CONFIG.visualPolish.desert.calmWindDust;
      const wdHalf = wdCfg.areaHalf;
      const wdSpan = wdHalf * 2;
      const wdSpeed =
        wdCfg.speedCalm + (wdCfg.speedStorm - wdCfg.speedCalm) * storm;
      this.desertWindDustMaterial.size =
        wdCfg.sizeCalm + (wdCfg.sizeStorm - wdCfg.sizeCalm) * storm;
      this.desertWindDustMaterial.opacity =
        wdCfg.opacityCalm + (wdCfg.opacityStorm - wdCfg.opacityCalm) * storm;

      for (let i = 0; i < wdCfg.count; i++) {
        const i3 = i * 3;
        const phase = this.desertWindDustSeeds[i3];
        const speedMul = this.desertWindDustSeeds[i3 + 1];
        const baseY = this.desertWindDustSeeds[i3 + 2];

        let x = this.desertWindDustPositions[i3] + windX * wdSpeed * speedMul * dt;
        let z = this.desertWindDustPositions[i3 + 2] + windZ * wdSpeed * speedMul * dt;
        const y = baseY + Math.sin(this.elapsed * 3.8 + phase) * (0.2 + 0.22 * storm);

        if (x - px > wdHalf) x -= wdSpan;
        else if (x - px < -wdHalf) x += wdSpan;
        if (z - pz > wdHalf) z -= wdSpan;
        else if (z - pz < -wdHalf) z += wdSpan;

        this.desertWindDustPositions[i3] = x;
        this.desertWindDustPositions[i3 + 1] = Math.max(0.35, y);
        this.desertWindDustPositions[i3 + 2] = z;
      }
      this.desertWindDustPoints.geometry.attributes.position.needsUpdate = true;
    }

    // 4. Visual Polish (Desert): Ground-skimming sand streaks sliding past rock bases (ramps up during 2s WARNING)
    if (this.rockSandMaterial && this.rockSandStreaks.length > 0) {
      const rCfg = GAME_CONFIG.visualPolish.desert.rockSandStreaks;
      const ribbonYaw = Math.atan2(-windZ, windX);
      const perpX = -windZ;
      const perpZ = windX;
      const speed =
        rCfg.calmSpeed + (rCfg.warningPeakSpeed - rCfg.calmSpeed) * storm;
      this.rockSandMaterial.opacity =
        rCfg.calmOpacity + (rCfg.warningPeakOpacity - rCfg.calmOpacity) * storm;

      for (let i = 0; i < this.rockSandStreaks.length; i++) {
        const s = this.rockSandStreaks[i];
        if (s.destroyed) {
          continue;
        }
        s.progress = (s.progress + (speed * s.speedMul * dt) / Math.max(1, s.span)) % 1;
        const along = (s.progress - 0.5) * s.span;
        s.mesh.position.set(
          s.anchorX + windX * along + perpX * s.lateralOffset,
          rCfg.groundY,
          s.anchorZ + windZ * along + perpZ * s.lateralOffset
        );
        s.mesh.rotation.y = ribbonYaw;
      }
    }

    // 5. Visual Polish (Desert): 1-2 bold 3x-scale 4-tier Dust Devils cruising visibly near camera (purely decorative)
    if (this.dustDevils.length > 0) {
      const ddCfg = GAME_CONFIG.visualPolish.desert.dustDevils;
      const speedBoost = 1 + storm * 0.85;
      const arenaClamp = GAME_CONFIG.world.arenaHalfSize - 4;
      for (let i = 0; i < this.dustDevils.length; i++) {
        const d = this.dustDevils[i];
        d.angle += d.angularSpeed * speedBoost * dt;
        const wobbleR = d.orbitRadius + Math.sin(this.elapsed * 0.6 + d.phase) * 2.5;
        const dx = Math.max(-arenaClamp, Math.min(arenaClamp, px + Math.cos(d.angle) * wobbleR));
        const dz = Math.max(-arenaClamp, Math.min(arenaClamp, pz + Math.sin(d.angle) * wobbleR));
        d.group.position.set(dx, 0.05, dz);
        if (this.sfxHooks?.onDustDevil) {
          const ddx = dx - px;
          const ddz = dz - pz;
          if (ddx * ddx + ddz * ddz <= 16.5 * 16.5) {
            this.sfxHooks.onDustDevil();
          }
        }
        for (let t = 0; t < d.tierMeshes.length; t++) {
          const dir = t % 2 === 0 ? 1 : -1;
          d.tierMeshes[t].rotation.y +=
            ddCfg.spinSpeed * (1 + t * 0.25) * dir * speedBoost * dt;
        }
      }
    }

    // 6. Visual Polish (Desert): Screen-Space Sandstorm Overlay driven smoothly by `sandstormIntensity`
    if (this.sandstormOverlayEl && this.sandstormTintEl && this.sandstormStreaksEl) {
      const ovCfg = GAME_CONFIG.visualPolish.desert.screenStormOverlay;
      const visible = storm > 0.02;
      this.sandstormOverlayEl.classList.toggle('is-active', visible);
      this.sandstormTintEl.style.opacity = (storm * ovCfg.maxTintOpacity).toFixed(3);
      this.sandstormStreaksEl.style.opacity = (storm * ovCfg.maxStreakOpacity).toFixed(3);
    }
  }

  /**
   * Completely removes and disposes all map-specific environment visuals, mud decals,
   * ambient dust/fireflies/sandstorm ribbons, and scene fog.
   */
  public disposeMapEnvironment(): void {
    const meteorIds = Array.from(this.meteorSlots.keys());
    for (let i = 0; i < meteorIds.length; i++) {
      this.disposeMeteorSlot(meteorIds[i]);
    }
    this.meteorSlots.clear();
    this.meteorRingGeo = null;
    this.meteorDiscGeo = null;
    this.meteorRockGeo = null;
    this.meteorAuraGeo = null;
    this.meteorTrailOuterGeo = null;
    this.meteorTrailInnerGeo = null;

    if (this.lunarCratersVfx) {
      this.lunarCratersVfx.dispose();
      this.lunarCratersVfx = null;
    }
    if (this.obstacleDressing) {
      this.obstacleDressing.dispose();
      this.obstacleDressing = null;
    }

    if (this.scene) {
      this.scene.remove(this.root);
      if (this.scene.fog === this.desertFog) {
        this.scene.fog = null;
      }
    }
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    for (let i = 0; i < this.disposables.length; i++) {
      safeDisposeResource(this.disposables[i]);
    }
    this.disposables.length = 0;
    this.groundInstancedMeshes = [];
    this.groundTiles = [];
    this.groundUseColorJitter = false;
    this.groundCullCenterX = Number.NaN;
    this.groundCullCenterZ = Number.NaN;

    this.ambientPoints = null;
    this.ambientPositions = null;
    this.ambientSeeds = null;
    this.ambientMaterial = null;
    this.ambientCount = 0;

    this.desertFog = null;
    this.windRibbons = [];
    this.windRibbonMaterial = null;
    this.desertWindDustPoints = null;
    this.desertWindDustPositions = null;
    this.desertWindDustSeeds = null;
    this.desertWindDustMaterial = null;

    this.obstacleMotePoints = null;
    this.obstacleMotePositions = null;
    this.obstacleMoteOpacities = null;
    this.obstacleMotes = [];

    this.mudBubblePool = [];
    this.mudBubbleCursor = 0;
    this.mudBubbleTimer = 0;
    this.dappledLights = [];
    this.lightShafts = [];
    this.fallingLeavesMesh = null;
    this.fallingLeaves = [];

    this.shootingStar = null;
    this.lunarVents = [];
    this.lunarVentPlumes = [];
    this.lunarVentMesh = null;

    this.rockSandStreaks = [];
    this.rockSandMaterial = null;
    this.dustDevils = [];
    if (this.sandstormOverlayEl) {
      this.sandstormOverlayEl.remove();
      this.sandstormOverlayEl = null;
      this.sandstormTintEl = null;
      this.sandstormStreaksEl = null;
    }

    this.activeMapId = null;
    this.scene = null;
  }
}
