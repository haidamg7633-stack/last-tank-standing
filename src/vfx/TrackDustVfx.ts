import * as THREE from 'three';
import type { MapId } from '../config/assetsManifest';
import {
  MAP_ID_TO_TRACK_DUST_BIOME,
  TRACK_DUST_CONFIG,
  TRACK_RIM_DUST_CONFIG,
  type TrackDustBiomeConfig,
  type TrackDustBiomeKey,
  type TrackRimDustBiomeConfig,
} from '../config/gameConfig';
import { AssetManager, markCachedTexture } from '../core/AssetManager';

export interface TrackDustUpdateInput {
  /** 4 world-space rear/flank emitter positions from PlayerVisual Box3: [side-1 mid, side-1 rear, side+1 mid, side+1 rear] */
  readonly emitters: Float32Array;
  /** 4 tight outer track-rim rail world endpoints from PlayerVisual Box3: [side-1 rear, side-1 front, side+1 rear, side+1 front] */
  readonly rimRails: Float32Array;
  readonly x: number;
  readonly z: number;
  readonly bodyAngle: number;
  readonly isAlive: boolean;
  readonly isDashing: boolean;
  readonly isBoosted: boolean;
  readonly inMud: boolean;
  readonly sandstormIntensity: number;
  readonly windDirX: number;
  readonly windDirZ: number;
}

interface ParsedBiomePalettes {
  readonly plume: readonly THREE.Color[];
  readonly grit: readonly THREE.Color[];
  readonly mudPlume: readonly THREE.Color[];
  readonly mudGrit: readonly THREE.Color[];
  readonly rim: readonly THREE.Color[];
  readonly rimMud: readonly THREE.Color[];
}

const BILLBOARD_VERT = /* glsl */ `
  attribute vec3 aOffset;
  attribute vec4 aParams; // x: size, y: rotationRad, z: opacity, w: tileIndex (0..3)
  attribute vec3 aColor;

  uniform float uDepthBiasFactor;

  varying vec2 vUv;
  varying float vOpacity;
  varying vec3 vColor;

  void main() {
    float size = aParams.x;
    float opacity = aParams.z;

    if (opacity <= 0.003 || size <= 0.001) {
      vOpacity = 0.0;
      vColor = aColor;
      vUv = vec2(0.0);
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float angle = aParams.y;
    float c = cos(angle);
    float s = sin(angle);
    vec2 rotated = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    ) * size;

    // Camera-facing billboard in view space (no gl_PointSize cap)
    vec4 mvCenter = modelViewMatrix * vec4(aOffset, 1.0);
    // Gentle camera-toward depth pull prevents hard y=0 floor clipping
    mvCenter.z += size * uDepthBiasFactor;
    mvCenter.xy += rotated;
    gl_Position = projectionMatrix * mvCenter;

    // Select 1 of 4 quadrants in the 2x2 procedural atlas with safe inset to prevent bleed
    float tile = floor(aParams.w + 0.5);
    float col = mod(tile, 2.0);
    float row = floor(tile * 0.5);
    vec2 insetUv = mix(vec2(0.025), vec2(0.975), uv);
    vUv = (vec2(col, row) + insetUv) * 0.5;

    vOpacity = opacity;
    vColor = aColor;
  }
`;

const BILLBOARD_FRAG = /* glsl */ `
  uniform sampler2D uMap;

  varying vec2 vUv;
  varying float vOpacity;
  varying vec3 vColor;

  void main() {
    if (vOpacity <= 0.003) discard;
    vec4 tex = texture2D(uMap, vUv);
    float alpha = tex.a * vOpacity;
    if (alpha <= 0.004) discard;

    gl_FragColor = vec4(tex.rgb * vColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG & Smoothstep for Crisp Stylized Low-Poly Canvases
// ---------------------------------------------------------------------------

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Module-Level Cached Procedural Canvas Textures (Initialized Once)
// ---------------------------------------------------------------------------

let cachedDustPlumeTexture: THREE.CanvasTexture | null = null;
let cachedGritAtlasTexture: THREE.CanvasTexture | null = null;
let dustAtlasRefCount = 0;
let gritAtlasRefCount = 0;

interface CloudLobe {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

/**
 * Generates a cached 256×256 2×2 atlas containing 4 crisp-soft stylized low-poly dust puffs.
 * Each cell sculpts an analytical SDF union of 6–8 off-center overlapping circles forming
 * distinct bumpy cloud silhouettes with a very tight crisp-soft edge (zero muddy airbrush blur)
 * and clean subtle 3D top-lit / bottom-shaded volume.
 */
function buildStylizedDustAtlasTexture(): THREE.CanvasTexture {
  const atlasSize = 256;
  const cellSize = 128;
  const canvas = document.createElement('canvas');
  canvas.width = atlasSize;
  canvas.height = atlasSize;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(atlasSize, atlasSize);
    const data = img.data;

    // 4 hand-balanced asymmetric 6–8 lobe stylized cloud silhouettes (coordinates in 128×128 cell)
    const puffPresets: readonly (readonly CloudLobe[])[] = [
      // Variant 0: 7-lobe classic billowing clump
      [
        { cx: 64, cy: 66, r: 27 },
        { cx: 43, cy: 62, r: 22 },
        { cx: 85, cy: 61, r: 21 },
        { cx: 54, cy: 45, r: 20 },
        { cx: 74, cy: 48, r: 19 },
        { cx: 52, cy: 81, r: 17 },
        { cx: 77, cy: 79, r: 16 },
      ],
      // Variant 1: 6-lobe compact bumpy puff
      [
        { cx: 63, cy: 65, r: 26 },
        { cx: 44, cy: 70, r: 20 },
        { cx: 84, cy: 67, r: 22 },
        { cx: 56, cy: 46, r: 21 },
        { cx: 76, cy: 50, r: 18 },
        { cx: 65, cy: 83, r: 16 },
      ],
      // Variant 2: 8-lobe ruffled low-poly cloud
      [
        { cx: 64, cy: 64, r: 25 },
        { cx: 42, cy: 59, r: 19 },
        { cx: 86, cy: 58, r: 20 },
        { cx: 53, cy: 44, r: 18 },
        { cx: 74, cy: 44, r: 17 },
        { cx: 48, cy: 78, r: 18 },
        { cx: 79, cy: 77, r: 17 },
        { cx: 64, cy: 84, r: 15 },
      ],
      // Variant 3: 7-lobe asymmetric drifted tuft
      [
        { cx: 62, cy: 66, r: 26 },
        { cx: 41, cy: 68, r: 19 },
        { cx: 83, cy: 62, r: 21 },
        { cx: 50, cy: 49, r: 20 },
        { cx: 71, cy: 46, r: 21 },
        { cx: 60, cy: 82, r: 17 },
        { cx: 88, cy: 73, r: 14 },
      ],
    ];

    for (let tile = 0; tile < 4; tile++) {
      const col = tile % 2;
      const row = Math.floor(tile / 2);
      const lobes = puffPresets[tile];
      const baseX = col * cellSize;
      const baseY = row * cellSize;
      const seed = 3109 + tile * 1997;

      for (let ly = 0; ly < cellSize; ly++) {
        for (let lx = 0; lx < cellSize; lx++) {
          // Smooth minimum (polynomial smin) across lobes creates cohesive scalloped cloud silhouette
          let d = 1e9;
          let nearestCx = 64;
          let nearestCy = 64;
          let nearestR = 24;
          const k = 7.5; // smooth union blend radius (px)

          for (let i = 0; i < lobes.length; i++) {
            const lobe = lobes[i];
            const dl = Math.hypot(lx - lobe.cx, ly - lobe.cy) - lobe.r;
            if (dl < d) {
              nearestCx = lobe.cx;
              nearestCy = lobe.cy;
              nearestR = lobe.r;
            }
            // Smooth min between current d and dl
            const h = Math.max(k - Math.abs(d - dl), 0) / k;
            d = Math.min(d, dl) - h * h * k * 0.25;
          }

          // Crisp-soft stylized edge: solid interior, tight 5.5px feather (no blurry airbrush halo!)
          const alpha = 1.0 - smoothstepJS(-4.2, 1.4, d);
          if (alpha <= 0.004) {
            continue;
          }

          // Stylized volumetric self-shading: clean sunlit crown, gently shaded underside + subtle lobe rim
          const nyGlobal = (ly - 64) / 44; // -1 top .. +1 bottom
          const nyLobe = (ly - nearestCy) / Math.max(1, nearestR);
          const nxLobe = (lx - nearestCx) / Math.max(1, nearestR);

          const topLight = 1.0 - smoothstepJS(-0.4, 0.95, nyGlobal) * 0.16;
          const lobeLight = 1.0 - Math.max(0, nyLobe * 0.55 + nxLobe * 0.2) * 0.1;
          const innerRim = 0.95 + smoothstepJS(-14, -2, d) * 0.05;
          const fineGrain = 0.97 + (hash2D(lx, ly, seed) - 0.5) * 0.05;

          const lum = Math.max(
            0,
            Math.min(255, Math.round(252 * topLight * lobeLight * innerRim * fineGrain))
          );

          const gx = baseX + lx;
          const gy = baseY + ly;
          const idx = (gy * atlasSize + gx) * 4;
          data[idx] = lum;
          data[idx + 1] = lum;
          data[idx + 2] = lum;
          data[idx + 3] = Math.round(alpha * 255);
        }
      }
    }

    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a cached 128×128 2×2 atlas containing 4 irregular jagged polygon dirt/sand/grit shards.
 */
function buildGritShardsAtlasTexture(): THREE.CanvasTexture {
  const atlasSize = 128;
  const cellSize = 64;
  const canvas = document.createElement('canvas');
  canvas.width = atlasSize;
  canvas.height = atlasSize;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, atlasSize, atlasSize);
    const cellSeeds = [913, 2741, 5119, 7907];

    for (let tile = 0; tile < 4; tile++) {
      const col = tile % 2;
      const row = Math.floor(tile / 2);
      const rng = createSeededRng(cellSeeds[tile]);
      const ox = col * cellSize + cellSize * 0.5;
      const oy = row * cellSize + cellSize * 0.5;

      const vertices = 6 + (tile % 4);
      const aspectX = 0.72 + rng() * 0.48;
      const aspectY = 0.68 + rng() * 0.44;
      const rot = rng() * Math.PI * 2;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);

      ctx.save();
      ctx.beginPath();
      for (let v = 0; v < vertices; v++) {
        const baseA = (v / vertices) * Math.PI * 2 + (rng() - 0.5) * 0.38;
        const rad = (13 + rng() * 11) * (v % 3 === 1 ? 0.78 : 1.0);
        const lx = Math.cos(baseA) * rad * aspectX;
        const ly = Math.sin(baseA) * rad * aspectY;
        const px = ox + lx * cosR - ly * sinR;
        const py = oy + lx * sinR + ly * cosR;
        if (v === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.closePath();

      const grad = ctx.createLinearGradient(ox - 18, oy - 18, ox + 18, oy + 18);
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      grad.addColorStop(0.55, 'rgba(218, 218, 218, 0.98)');
      grad.addColorStop(1.0, 'rgba(148, 148, 148, 0.96)');
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.moveTo(ox - 14, oy - 12);
      ctx.lineTo(ox + 10, oy - 16);
      ctx.lineTo(ox + 2, oy + 4);
      ctx.closePath();
      ctx.fill();

      for (let s = 0; s < 12; s++) {
        const sx = ox + (rng() - 0.5) * 34;
        const sy = oy + (rng() - 0.5) * 34;
        const sr = 1 + rng() * 1.8;
        ctx.fillStyle =
          rng() > 0.5 ? 'rgba(255, 255, 255, 0.2)' : 'rgba(65, 65, 65, 0.25)';
        ctx.fillRect(sx, sy, sr, sr);
      }
      ctx.restore();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function buildCachedDustPlumeAtlasTexture(): THREE.CanvasTexture {
  return AssetManager.getInstance().getOrCreateProceduralTexture(
    'dust:plume-atlas',
    () => buildStylizedDustAtlasTexture()
  );
}

export function buildCachedGritShardsAtlasTexture(): THREE.CanvasTexture {
  return AssetManager.getInstance().getOrCreateProceduralTexture(
    'dust:grit-atlas',
    () => buildGritShardsAtlasTexture()
  );
}

export function acquireSharedOrganicDustTexture(): THREE.CanvasTexture {
  if (!cachedDustPlumeTexture) {
    cachedDustPlumeTexture = markCachedTexture(buildCachedDustPlumeAtlasTexture());
  }
  dustAtlasRefCount += 1;
  return cachedDustPlumeTexture;
}

export function releaseSharedOrganicDustTexture(): void {
  dustAtlasRefCount = Math.max(0, dustAtlasRefCount - 1);
  // Shared procedural atlas lives in global AssetManager cache (`isCachedAsset = true`) — never disposed mid-session
}

function acquireCachedTextures(): {
  dustAtlas: THREE.CanvasTexture;
  gritAtlas: THREE.CanvasTexture;
} {
  const dustAtlas = acquireSharedOrganicDustTexture();
  if (!cachedGritAtlasTexture) {
    cachedGritAtlasTexture = markCachedTexture(buildCachedGritShardsAtlasTexture());
  }
  gritAtlasRefCount += 1;
  return {
    dustAtlas,
    gritAtlas: cachedGritAtlasTexture,
  };
}

function releaseCachedTextures(): void {
  releaseSharedOrganicDustTexture();
  gritAtlasRefCount = Math.max(0, gritAtlasRefCount - 1);
}

function parseColorList(hexStrings: readonly string[]): THREE.Color[] {
  return hexStrings.map((hex) => new THREE.Color(hex));
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) {
    diff -= Math.PI * 2;
  } else if (diff < -Math.PI) {
    diff += Math.PI * 2;
  }
  return diff;
}

/**
 * Stylized Low-Poly World-Space Track Dust System (`TrackDustVfx` + `TrackRimMicroDust`):
 * - Uses 2 cached procedural Canvas textures (`256×256` 2×2 crisp-soft stylized SDF cloud puffs
 *   + `128×128` 2×2 jagged polygon grit shards). ZERO static skirt meshes or muddy airbrush blobs.
 * - 3 GPU-instanced camera-facing billboard Object Pools (3 draw calls total, zero per-frame
 *   allocations) maintaining solid 60 FPS:
 *   1. `TrackRimMicroDust` (World-Space, 112 slots): spawns at jittered intervals & random positions
 *      strictly along the lower outer rim of left/right treads (`+0.04..0.08m`, `y = 0.04..0.16`),
 *      popping/swelling then shrinking away in `0.18–0.32s` so the rim dust constantly shifts shape.
 *   2. Trailing Rear Dust Plumes (168 slots): airy billowing stylized puffs trailing behind the treads.
 *   3. Kicked-Up Parabolic Grit (96 slots): crisp tiny dirt/sand/regolith shards arcing off the wheels.
 */
export class TrackDustVfx {
  public readonly root = new THREE.Group();

  private readonly dustTexture: THREE.CanvasTexture;
  private readonly gritTexture: THREE.CanvasTexture;
  private isDisposed = false;

  // Biome preset & pre-parsed linear Color palettes (zero per-frame allocations)
  private activeBiomeKey: TrackDustBiomeKey = 'jungle';
  private activeBiomeCfg: TrackDustBiomeConfig = TRACK_DUST_CONFIG.jungle;
  private activeRimCfg: TrackRimDustBiomeConfig = TRACK_RIM_DUST_CONFIG.jungle;
  private readonly palettesByBiome: Record<TrackDustBiomeKey, ParsedBiomePalettes>;

  // ---- Layer 1: Trailing Volumetric Dust Plumes Pool ----
  private readonly plumeCap: number;
  private readonly plumeGeo: THREE.PlaneGeometry;
  private readonly plumeMat: THREE.ShaderMaterial;
  private readonly plumeMesh: THREE.InstancedMesh;
  private readonly plumeOffsets: Float32Array;
  private readonly plumeParams: Float32Array;
  private readonly plumeColors: Float32Array;
  private readonly plumeOffsetAttr: THREE.InstancedBufferAttribute;
  private readonly plumeParamsAttr: THREE.InstancedBufferAttribute;
  private readonly plumeColorAttr: THREE.InstancedBufferAttribute;

  private readonly pActive: Uint8Array;
  private readonly pAge: Float32Array;
  private readonly pLife: Float32Array;
  private readonly pX: Float32Array;
  private readonly pY: Float32Array;
  private readonly pZ: Float32Array;
  private readonly pVx: Float32Array;
  private readonly pVy: Float32Array;
  private readonly pVz: Float32Array;
  private readonly pBaseSize: Float32Array;
  private readonly pScaleStart: Float32Array;
  private readonly pScaleEnd: Float32Array;
  private readonly pRot: Float32Array;
  private readonly pRotSpeed: Float32Array;
  private readonly pPeakOpacity: Float32Array;
  private readonly pDrag: Float32Array;
  private readonly pGravity: Float32Array;
  private readonly pWindScale: Float32Array;
  private readonly pTile: Float32Array;
  private plumeCursor = 0;
  private activePlumeCount = 0;
  private plumeEmitAccum = 0;

  // ---- Layer 1B: TrackRimMicroDust Pool (World-Space, hugging bottom wheel rim) ----
  private readonly rimCap: number;
  private readonly rimGeo: THREE.PlaneGeometry;
  private readonly rimMat: THREE.ShaderMaterial;
  private readonly rimMesh: THREE.InstancedMesh;
  private readonly rimOffsets: Float32Array;
  private readonly rimParams: Float32Array;
  private readonly rimColors: Float32Array;
  private readonly rimOffsetAttr: THREE.InstancedBufferAttribute;
  private readonly rimParamsAttr: THREE.InstancedBufferAttribute;
  private readonly rimColorAttr: THREE.InstancedBufferAttribute;

  private readonly rActive: Uint8Array;
  private readonly rAge: Float32Array;
  private readonly rLife: Float32Array;
  private readonly rX: Float32Array;
  private readonly rY: Float32Array;
  private readonly rZ: Float32Array;
  private readonly rVx: Float32Array;
  private readonly rVy: Float32Array;
  private readonly rVz: Float32Array;
  private readonly rBaseSize: Float32Array;
  private readonly rRot: Float32Array;
  private readonly rRotSpeed: Float32Array;
  private readonly rPeakOpacity: Float32Array;
  private readonly rTile: Float32Array;
  private rimCursor = 0;
  private activeRimCount = 0;
  private rimTimerNeg = 0;
  private rimTimerPos = 0;

  // ---- Layer 2: Kicked-Up Parabolic Grit Pool ----
  private readonly gritCap: number;
  private readonly gritGeo: THREE.PlaneGeometry;
  private readonly gritMat: THREE.ShaderMaterial;
  private readonly gritMesh: THREE.InstancedMesh;
  private readonly gritOffsets: Float32Array;
  private readonly gritParams: Float32Array;
  private readonly gritColors: Float32Array;
  private readonly gritOffsetAttr: THREE.InstancedBufferAttribute;
  private readonly gritParamsAttr: THREE.InstancedBufferAttribute;
  private readonly gritColorAttr: THREE.InstancedBufferAttribute;

  private readonly gActive: Uint8Array;
  private readonly gAge: Float32Array;
  private readonly gLife: Float32Array;
  private readonly gX: Float32Array;
  private readonly gY: Float32Array;
  private readonly gZ: Float32Array;
  private readonly gVx: Float32Array;
  private readonly gVy: Float32Array;
  private readonly gVz: Float32Array;
  private readonly gSize: Float32Array;
  private readonly gRot: Float32Array;
  private readonly gRotSpeed: Float32Array;
  private readonly gPeakOpacity: Float32Array;
  private readonly gGravity: Float32Array;
  private readonly gTile: Float32Array;
  private gritCursor = 0;
  private activeGritCount = 0;
  private gritEmitAccum = 0;

  // Read-only kinematics derived from Player pose deltas (zero mutation of PlayerLogic)
  private hasPrevPose = false;
  private prevX = 0;
  private prevZ = 0;
  private prevBodyAngle = 0;
  private prevSpeed = 0;
  private smoothedSpeed = 0;
  private smoothedAngVel = 0;
  private mudCarryTimer = 0;

  // Scratch scalars for zero-allocation emitter selection
  private pickedEmitterIdx = 0;
  private pickedSideSign = 1;
  private pickedIsRear = false;

  constructor() {
    const poolCfg = TRACK_DUST_CONFIG.pool;
    const rimCfg = TRACK_RIM_DUST_CONFIG;
    this.plumeCap = poolCfg.plumeCapacity;
    this.rimCap = rimCfg.poolCapacity;
    this.gritCap = poolCfg.gritCapacity;

    const textures = acquireCachedTextures();
    this.dustTexture = textures.dustAtlas;
    this.gritTexture = textures.gritAtlas;

    this.palettesByBiome = {
      jungle: {
        plume: parseColorList(TRACK_DUST_CONFIG.jungle.plumeColors),
        grit: parseColorList(TRACK_DUST_CONFIG.jungle.gritColors),
        mudPlume: parseColorList(
          TRACK_DUST_CONFIG.jungle.mudPlumeColors ?? TRACK_DUST_CONFIG.jungle.plumeColors
        ),
        mudGrit: parseColorList(
          TRACK_DUST_CONFIG.jungle.mudGritColors ?? TRACK_DUST_CONFIG.jungle.gritColors
        ),
        rim: parseColorList(TRACK_RIM_DUST_CONFIG.jungle.colors),
        rimMud: parseColorList(
          TRACK_RIM_DUST_CONFIG.jungle.mudColors ?? TRACK_RIM_DUST_CONFIG.jungle.colors
        ),
      },
      desert: {
        plume: parseColorList(TRACK_DUST_CONFIG.desert.plumeColors),
        grit: parseColorList(TRACK_DUST_CONFIG.desert.gritColors),
        mudPlume: parseColorList(TRACK_DUST_CONFIG.desert.plumeColors),
        mudGrit: parseColorList(TRACK_DUST_CONFIG.desert.gritColors),
        rim: parseColorList(TRACK_RIM_DUST_CONFIG.desert.colors),
        rimMud: parseColorList(TRACK_RIM_DUST_CONFIG.desert.colors),
      },
      moon: {
        plume: parseColorList(TRACK_DUST_CONFIG.moon.plumeColors),
        grit: parseColorList(TRACK_DUST_CONFIG.moon.gritColors),
        mudPlume: parseColorList(TRACK_DUST_CONFIG.moon.plumeColors),
        mudGrit: parseColorList(TRACK_DUST_CONFIG.moon.gritColors),
        rim: parseColorList(TRACK_RIM_DUST_CONFIG.moon.colors),
        rimMud: parseColorList(TRACK_RIM_DUST_CONFIG.moon.colors),
      },
    };

    // ---- Build Layer 1 (Trailing Stylized Dust Plumes) Instanced Billboard Mesh ----
    this.plumeGeo = new THREE.PlaneGeometry(1, 1);
    this.plumeOffsets = new Float32Array(this.plumeCap * 3);
    this.plumeParams = new Float32Array(this.plumeCap * 4);
    this.plumeColors = new Float32Array(this.plumeCap * 3);

    this.plumeOffsetAttr = new THREE.InstancedBufferAttribute(this.plumeOffsets, 3);
    this.plumeOffsetAttr.setUsage(THREE.DynamicDrawUsage);
    this.plumeParamsAttr = new THREE.InstancedBufferAttribute(this.plumeParams, 4);
    this.plumeParamsAttr.setUsage(THREE.DynamicDrawUsage);
    this.plumeColorAttr = new THREE.InstancedBufferAttribute(this.plumeColors, 3);
    this.plumeColorAttr.setUsage(THREE.DynamicDrawUsage);

    this.plumeGeo.setAttribute('aOffset', this.plumeOffsetAttr);
    this.plumeGeo.setAttribute('aParams', this.plumeParamsAttr);
    this.plumeGeo.setAttribute('aColor', this.plumeColorAttr);

    this.plumeMat = new THREE.ShaderMaterial({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: BILLBOARD_FRAG,
      uniforms: {
        uMap: { value: this.dustTexture },
        uDepthBiasFactor: { value: poolCfg.plumeDepthBiasFactor },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });

    this.plumeMesh = new THREE.InstancedMesh(this.plumeGeo, this.plumeMat, this.plumeCap);
    this.plumeMesh.frustumCulled = false;
    this.plumeMesh.renderOrder = poolCfg.plumeRenderOrder;
    this.root.add(this.plumeMesh);

    this.pActive = new Uint8Array(this.plumeCap);
    this.pAge = new Float32Array(this.plumeCap);
    this.pLife = new Float32Array(this.plumeCap);
    this.pX = new Float32Array(this.plumeCap);
    this.pY = new Float32Array(this.plumeCap);
    this.pZ = new Float32Array(this.plumeCap);
    this.pVx = new Float32Array(this.plumeCap);
    this.pVy = new Float32Array(this.plumeCap);
    this.pVz = new Float32Array(this.plumeCap);
    this.pBaseSize = new Float32Array(this.plumeCap);
    this.pScaleStart = new Float32Array(this.plumeCap);
    this.pScaleEnd = new Float32Array(this.plumeCap);
    this.pRot = new Float32Array(this.plumeCap);
    this.pRotSpeed = new Float32Array(this.plumeCap);
    this.pPeakOpacity = new Float32Array(this.plumeCap);
    this.pDrag = new Float32Array(this.plumeCap);
    this.pGravity = new Float32Array(this.plumeCap);
    this.pWindScale = new Float32Array(this.plumeCap);
    this.pTile = new Float32Array(this.plumeCap);

    // ---- Build Layer 1B (TrackRimMicroDust — World-Space tight rim micro-puffs) ----
    this.rimGeo = new THREE.PlaneGeometry(1, 1);
    this.rimOffsets = new Float32Array(this.rimCap * 3);
    this.rimParams = new Float32Array(this.rimCap * 4);
    this.rimColors = new Float32Array(this.rimCap * 3);

    this.rimOffsetAttr = new THREE.InstancedBufferAttribute(this.rimOffsets, 3);
    this.rimOffsetAttr.setUsage(THREE.DynamicDrawUsage);
    this.rimParamsAttr = new THREE.InstancedBufferAttribute(this.rimParams, 4);
    this.rimParamsAttr.setUsage(THREE.DynamicDrawUsage);
    this.rimColorAttr = new THREE.InstancedBufferAttribute(this.rimColors, 3);
    this.rimColorAttr.setUsage(THREE.DynamicDrawUsage);

    this.rimGeo.setAttribute('aOffset', this.rimOffsetAttr);
    this.rimGeo.setAttribute('aParams', this.rimParamsAttr);
    this.rimGeo.setAttribute('aColor', this.rimColorAttr);

    this.rimMat = new THREE.ShaderMaterial({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: BILLBOARD_FRAG,
      uniforms: {
        uMap: { value: this.dustTexture },
        uDepthBiasFactor: { value: rimCfg.depthBiasFactor },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });

    this.rimMesh = new THREE.InstancedMesh(this.rimGeo, this.rimMat, this.rimCap);
    this.rimMesh.frustumCulled = false;
    this.rimMesh.renderOrder = rimCfg.renderOrder;
    this.root.add(this.rimMesh);

    this.rActive = new Uint8Array(this.rimCap);
    this.rAge = new Float32Array(this.rimCap);
    this.rLife = new Float32Array(this.rimCap);
    this.rX = new Float32Array(this.rimCap);
    this.rY = new Float32Array(this.rimCap);
    this.rZ = new Float32Array(this.rimCap);
    this.rVx = new Float32Array(this.rimCap);
    this.rVy = new Float32Array(this.rimCap);
    this.rVz = new Float32Array(this.rimCap);
    this.rBaseSize = new Float32Array(this.rimCap);
    this.rRot = new Float32Array(this.rimCap);
    this.rRotSpeed = new Float32Array(this.rimCap);
    this.rPeakOpacity = new Float32Array(this.rimCap);
    this.rTile = new Float32Array(this.rimCap);

    // ---- Build Layer 2 (Kicked-Up Grit) Instanced Billboard Mesh ----
    this.gritGeo = new THREE.PlaneGeometry(1, 1);
    this.gritOffsets = new Float32Array(this.gritCap * 3);
    this.gritParams = new Float32Array(this.gritCap * 4);
    this.gritColors = new Float32Array(this.gritCap * 3);

    this.gritOffsetAttr = new THREE.InstancedBufferAttribute(this.gritOffsets, 3);
    this.gritOffsetAttr.setUsage(THREE.DynamicDrawUsage);
    this.gritParamsAttr = new THREE.InstancedBufferAttribute(this.gritParams, 4);
    this.gritParamsAttr.setUsage(THREE.DynamicDrawUsage);
    this.gritColorAttr = new THREE.InstancedBufferAttribute(this.gritColors, 3);
    this.gritColorAttr.setUsage(THREE.DynamicDrawUsage);

    this.gritGeo.setAttribute('aOffset', this.gritOffsetAttr);
    this.gritGeo.setAttribute('aParams', this.gritParamsAttr);
    this.gritGeo.setAttribute('aColor', this.gritColorAttr);

    this.gritMat = new THREE.ShaderMaterial({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: BILLBOARD_FRAG,
      uniforms: {
        uMap: { value: this.gritTexture },
        uDepthBiasFactor: { value: poolCfg.gritDepthBiasFactor },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });

    this.gritMesh = new THREE.InstancedMesh(this.gritGeo, this.gritMat, this.gritCap);
    this.gritMesh.frustumCulled = false;
    this.gritMesh.renderOrder = poolCfg.gritRenderOrder;
    this.root.add(this.gritMesh);

    this.gActive = new Uint8Array(this.gritCap);
    this.gAge = new Float32Array(this.gritCap);
    this.gLife = new Float32Array(this.gritCap);
    this.gX = new Float32Array(this.gritCap);
    this.gY = new Float32Array(this.gritCap);
    this.gZ = new Float32Array(this.gritCap);
    this.gVx = new Float32Array(this.gritCap);
    this.gVy = new Float32Array(this.gritCap);
    this.gVz = new Float32Array(this.gritCap);
    this.gSize = new Float32Array(this.gritCap);
    this.gRot = new Float32Array(this.gritCap);
    this.gRotSpeed = new Float32Array(this.gritCap);
    this.gPeakOpacity = new Float32Array(this.gritCap);
    this.gGravity = new Float32Array(this.gritCap);
    this.gTile = new Float32Array(this.gritCap);

    // Initialize identity instance matrices once (billboard shader uses aOffset/aParams directly)
    const identity = new THREE.Matrix4();
    for (let i = 0; i < this.plumeCap; i++) {
      this.plumeMesh.setMatrixAt(i, identity);
    }
    for (let i = 0; i < this.rimCap; i++) {
      this.rimMesh.setMatrixAt(i, identity);
    }
    for (let i = 0; i < this.gritCap; i++) {
      this.gritMesh.setMatrixAt(i, identity);
    }
    this.plumeMesh.instanceMatrix.needsUpdate = true;
    this.rimMesh.instanceMatrix.needsUpdate = true;
    this.gritMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Switches active dust palette & physical preset immediately when changing maps.
   */
  public setMapTheme(mapId: MapId | TrackDustBiomeKey): void {
    const biome: TrackDustBiomeKey =
      mapId === 'jungle' || mapId === 'desert' || mapId === 'moon'
        ? mapId
        : MAP_ID_TO_TRACK_DUST_BIOME[mapId];
    this.activeBiomeKey = biome;
    this.activeBiomeCfg = TRACK_DUST_CONFIG[biome];
    this.activeRimCfg = TRACK_RIM_DUST_CONFIG[biome];
  }

  /**
   * Clears all airborne particles & resets kinematic state (called on Restart, Map Switch, Main Menu).
   */
  public reset(): void {
    this.hasPrevPose = false;
    this.prevSpeed = 0;
    this.smoothedSpeed = 0;
    this.smoothedAngVel = 0;
    this.mudCarryTimer = 0;
    this.plumeEmitAccum = 0;
    this.gritEmitAccum = 0;
    this.rimTimerNeg = 0;
    this.rimTimerPos = 0;
    this.plumeCursor = 0;
    this.rimCursor = 0;
    this.gritCursor = 0;
    this.activePlumeCount = 0;
    this.activeRimCount = 0;
    this.activeGritCount = 0;

    this.pActive.fill(0);
    this.plumeParams.fill(0);
    this.plumeParamsAttr.needsUpdate = true;

    this.rActive.fill(0);
    this.rimParams.fill(0);
    this.rimParamsAttr.needsUpdate = true;

    this.gActive.fill(0);
    this.gritParams.fill(0);
    this.gritParamsAttr.needsUpdate = true;
  }

  public clear(): void {
    this.reset();
  }

  /**
   * Advances all 3 pooled World-Space billboard layers and emits new dust/rim-puffs/grit while moving.
   */
  public update(dt: number, input: TrackDustUpdateInput): void {
    if (this.isDisposed || dt <= 0) {
      return;
    }

    const clampedDt = Math.min(dt, 0.05);
    const driveCfg = TRACK_DUST_CONFIG.driving;
    const cfg = this.activeBiomeCfg;

    // 1. Track Jungle mud wetness grace timer (stays muddy briefly while rolling out of mud)
    if (this.activeBiomeKey === 'jungle' && input.inMud) {
      this.mudCarryTimer = 0.45;
    } else if (this.mudCarryTimer > 0) {
      this.mudCarryTimer = Math.max(0, this.mudCarryTimer - clampedDt);
    }
    const isMuddy = this.activeBiomeKey === 'jungle' && (input.inMud || this.mudCarryTimer > 0);

    // 2. Measure actual tank world speed, acceleration & signed angular velocity
    let instantSpeed = 0;
    let instantAngVel = 0;
    let accel = 0;

    if (!this.hasPrevPose) {
      this.prevX = input.x;
      this.prevZ = input.z;
      this.prevBodyAngle = input.bodyAngle;
      this.hasPrevPose = true;
    } else {
      const dx = input.x - this.prevX;
      const dz = input.z - this.prevZ;
      const dist = Math.hypot(dx, dz);

      if (dist > 5.0) {
        this.prevX = input.x;
        this.prevZ = input.z;
        this.prevBodyAngle = input.bodyAngle;
        this.prevSpeed = 0;
        this.smoothedSpeed = 0;
        this.smoothedAngVel = 0;
      } else {
        instantSpeed = dist / clampedDt;
        const dAngle = shortestAngleDelta(this.prevBodyAngle, input.bodyAngle);
        instantAngVel = dAngle / clampedDt;
        accel = (instantSpeed - this.prevSpeed) / clampedDt;

        this.prevX = input.x;
        this.prevZ = input.z;
        this.prevBodyAngle = input.bodyAngle;
        this.prevSpeed = instantSpeed;
      }
    }

    const smoothAlpha = 1 - Math.exp(-18 * clampedDt);
    this.smoothedSpeed =
      instantSpeed < driveCfg.stopSpeedThreshold
        ? instantSpeed
        : this.smoothedSpeed + (instantSpeed - this.smoothedSpeed) * smoothAlpha;
    this.smoothedAngVel += (instantAngVel - this.smoothedAngVel) * smoothAlpha;

    // 3. Emit only when Player tank is alive and actually moving (speed > 0.15)
    const canEmit = input.isAlive && instantSpeed > driveCfg.stopSpeedThreshold;
    let spawnedPlume = false;
    let spawnedRim = false;
    let spawnedGrit = false;

    if (canEmit) {
      const speedNorm = Math.min(2.4, Math.max(0.32, this.smoothedSpeed / driveCfg.referenceSpeed));
      const absAngVel = Math.abs(this.smoothedAngVel);
      const turnNorm =
        absAngVel > driveCfg.turnAngularThreshold
          ? Math.min(
              1,
              (absAngVel - driveCfg.turnAngularThreshold) /
                Math.max(0.1, driveCfg.turnMaxAngularRef - driveCfg.turnAngularThreshold)
            )
          : 0;
      const outerSide = this.smoothedAngVel >= 0 ? -1 : 1;

      const accelBoost =
        accel > driveCfg.accelThreshold
          ? Math.min(1, (accel - driveCfg.accelThreshold) / 14) * driveCfg.accelRateBonus
          : 0;
      const boostMult = input.isBoosted ? driveCfg.postDashRateMult : 1.0;
      const dashPlumeMult = input.isDashing ? driveCfg.dashPlumeRateMult : 1.0;
      const dashGritMult = input.isDashing ? driveCfg.dashGritRateMult : 1.0;
      const stormRateMult = 1 + cfg.stormRateBoost * input.sandstormIntensity;
      const turnRateMult = 1 + turnNorm * driveCfg.turnMaxRateBonus;

      const backX = -Math.sin(input.bodyAngle);
      const backZ = -Math.cos(input.bodyAngle);
      const sideX = Math.cos(input.bodyAngle);
      const sideZ = -Math.sin(input.bodyAngle);

      // 3A. Trailing rear dust plumes
      const plumeRate =
        cfg.plumeRatePerSec *
        speedNorm *
        dashPlumeMult *
        boostMult *
        turnRateMult *
        stormRateMult *
        (1 + accelBoost);

      this.plumeEmitAccum = Math.min(this.plumeEmitAccum + plumeRate * clampedDt, 12);
      while (this.plumeEmitAccum >= 1) {
        this.plumeEmitAccum -= 1;
        this.spawnPlume(
          input.emitters,
          backX,
          backZ,
          sideX,
          sideZ,
          this.smoothedSpeed,
          turnNorm,
          outerSide,
          input.isDashing,
          isMuddy,
          input.sandstormIntensity
        );
        spawnedPlume = true;
      }

      // 3B. TrackRimMicroDust — jittered non-uniform World-Space micro-puffs hugging bottom wheel rim
      const rimSpawn = TRACK_RIM_DUST_CONFIG.spawn;
      const rimStepScale =
        speedNorm * (input.isDashing ? 1.55 : 1.0) * (1 + turnNorm * 0.35);

      this.rimTimerNeg -= clampedDt * rimStepScale;
      if (this.rimTimerNeg <= 0) {
        const jitterMul =
          rimSpawn.jitterMinMult +
          Math.random() * (rimSpawn.jitterMaxMult - rimSpawn.jitterMinMult);
        this.rimTimerNeg = rimSpawn.baseIntervalSec * jitterMul;
        const count = Math.random() < rimSpawn.doubleClusterChance ? 2 : 1;
        for (let c = 0; c < count; c++) {
          this.spawnRimMicroDust(
            input.rimRails,
            -1,
            backX,
            backZ,
            sideX,
            sideZ,
            this.smoothedSpeed,
            isMuddy,
            input.sandstormIntensity
          );
          spawnedRim = true;
        }
      }

      this.rimTimerPos -= clampedDt * rimStepScale;
      if (this.rimTimerPos <= 0) {
        const jitterMul =
          rimSpawn.jitterMinMult +
          Math.random() * (rimSpawn.jitterMaxMult - rimSpawn.jitterMinMult);
        this.rimTimerPos = rimSpawn.baseIntervalSec * jitterMul;
        const count = Math.random() < rimSpawn.doubleClusterChance ? 2 : 1;
        for (let c = 0; c < count; c++) {
          this.spawnRimMicroDust(
            input.rimRails,
            1,
            backX,
            backZ,
            sideX,
            sideZ,
            this.smoothedSpeed,
            isMuddy,
            input.sandstormIntensity
          );
          spawnedRim = true;
        }
      }

      // 3C. Kicked-up crisp grit shards along lower rim & rear sprockets
      const mudGritMult = isMuddy ? cfg.mudGritRateMult : 1.0;
      const gritRate =
        cfg.gritRatePerSec *
        speedNorm *
        dashGritMult *
        boostMult *
        turnRateMult *
        mudGritMult *
        (1 + accelBoost * 1.2);

      this.gritEmitAccum = Math.min(this.gritEmitAccum + gritRate * clampedDt, 10);
      while (this.gritEmitAccum >= 1) {
        this.gritEmitAccum -= 1;
        this.spawnGrit(
          input.emitters,
          input.rimRails,
          backX,
          backZ,
          sideX,
          sideZ,
          this.smoothedSpeed,
          turnNorm,
          outerSide,
          input.isDashing,
          isMuddy
        );
        spawnedGrit = true;
      }
    } else {
      this.plumeEmitAccum = 0;
      this.gritEmitAccum = 0;
      this.rimTimerNeg = 0;
      this.rimTimerPos = 0;
    }

    // 4. Advance all 3 World-Space pooled layers
    const windSpeed =
      cfg.windDriftBaseSpeed + cfg.windDriftStormSpeed * input.sandstormIntensity;
    const windVx = input.windDirX * windSpeed;
    const windVz = input.windDirZ * windSpeed;

    this.stepPlumes(clampedDt, windVx, windVz, spawnedPlume);
    this.stepRimMicroDust(clampedDt, windVx * 0.25, windVz * 0.25, spawnedRim);
    this.stepGrit(clampedDt, windVx * 0.35, windVz * 0.35, spawnedGrit);
  }

  private pickEmitter(turnNorm: number, outerSide: number): void {
    const emitCfg = TRACK_DUST_CONFIG.emitters;
    const driveCfg = TRACK_DUST_CONFIG.driving;

    let sideSign: number;
    if (turnNorm > 0.05) {
      const outerProb = 0.5 + (driveCfg.turnOuterSideShare - 0.5) * turnNorm;
      sideSign = Math.random() < outerProb ? outerSide : -outerSide;
    } else {
      sideSign = Math.random() < 0.5 ? -1 : 1;
    }

    const isRear = Math.random() >= emitCfg.midFlankWeight;
    const base = sideSign < 0 ? 0 : 2;
    this.pickedEmitterIdx = base + (isRear ? 1 : 0);
    this.pickedSideSign = sideSign;
    this.pickedIsRear = isRear;
  }

  private spawnRimMicroDust(
    rimRails: Float32Array,
    sideSign: number,
    backX: number,
    backZ: number,
    sideX: number,
    sideZ: number,
    speed: number,
    isMuddy: boolean,
    sandstormIntensity: number
  ): void {
    const rimCfg = TRACK_RIM_DUST_CONFIG;
    const biomeCfg = this.activeRimCfg;
    const spawnCfg = rimCfg.spawn;

    const idx = this.rimCursor;
    this.rimCursor = (this.rimCursor + 1) % this.rimCap;
    if (this.rActive[idx] === 0) {
      this.rActive[idx] = 1;
      this.activeRimCount += 1;
    }

    // Interpolate a random longitudinal point strictly along the measured Box3 track rim
    const railBase = sideSign < 0 ? 0 : 6;
    const rearX = rimRails[railBase];
    const rearZ = rimRails[railBase + 2];
    const frontX = rimRails[railBase + 3];
    const frontZ = rimRails[railBase + 5];
    const u = Math.random();

    const latJitter = (Math.random() - 0.5) * 2 * rimCfg.lateralJitter;
    const spawnX = rearX + (frontX - rearX) * u + sideX * latJitter;
    const spawnY =
      rimCfg.heightOffset.min +
      Math.random() * (rimCfg.heightOffset.max - rimCfg.heightOffset.min);
    const spawnZ = rearZ + (frontZ - rearZ) * u + sideZ * latJitter;

    // Gentle backward roll drift + negligible lateral spread (never flares out into wide side bars)
    const backVel = speed * spawnCfg.backSpeedFactor * (0.65 + Math.random() * 0.7);
    const outVel = sideSign * Math.random() * spawnCfg.outwardSpeedMax;
    const upVel =
      spawnCfg.upSpeedMin +
      Math.random() * (spawnCfg.upSpeedMax - spawnCfg.upSpeedMin);

    const sizeMult =
      rimCfg.scale.minMult +
      Math.random() * (rimCfg.scale.maxMult - rimCfg.scale.minMult);
    const baseSize = rimCfg.scale.base * sizeMult * biomeCfg.scale;

    const palettes = this.palettesByBiome[this.activeBiomeKey];
    const palette = isMuddy ? palettes.rimMud : palettes.rim;
    const col = palette[Math.floor(Math.random() * palette.length)];

    const peakOpacity = Math.min(
      0.55,
      (biomeCfg.opacity + biomeCfg.stormOpacityBoost * sandstormIntensity) *
        rimCfg.opacity *
        (0.84 + Math.random() * 0.28)
    );

    this.rAge[idx] = 0;
    this.rLife[idx] =
      rimCfg.lifetime.min +
      Math.random() * (rimCfg.lifetime.max - rimCfg.lifetime.min);
    this.rX[idx] = spawnX;
    this.rY[idx] = spawnY;
    this.rZ[idx] = spawnZ;
    this.rVx[idx] = backX * backVel + sideX * outVel;
    this.rVy[idx] = upVel;
    this.rVz[idx] = backZ * backVel + sideZ * outVel;
    this.rBaseSize[idx] = baseSize;
    this.rRot[idx] = Math.random() * Math.PI * 2;
    this.rRotSpeed[idx] = (sideSign < 0 ? 1 : -1) * (2.2 + Math.random() * 3.4);
    this.rPeakOpacity[idx] = peakOpacity;
    this.rTile[idx] = Math.floor(Math.random() * 4);

    const i3 = idx * 3;
    const i4 = idx * 4;
    this.rimOffsets[i3] = spawnX;
    this.rimOffsets[i3 + 1] = spawnY;
    this.rimOffsets[i3 + 2] = spawnZ;
    this.rimParams[i4] = baseSize * rimCfg.scale.startRatio;
    this.rimParams[i4 + 1] = this.rRot[idx];
    this.rimParams[i4 + 2] = 0.01;
    this.rimParams[i4 + 3] = this.rTile[idx];
    this.rimColors[i3] = col.r;
    this.rimColors[i3 + 1] = col.g;
    this.rimColors[i3 + 2] = col.b;
  }

  private spawnPlume(
    emitters: Float32Array,
    backX: number,
    backZ: number,
    sideX: number,
    sideZ: number,
    speed: number,
    turnNorm: number,
    outerSide: number,
    isDashing: boolean,
    isMuddy: boolean,
    sandstormIntensity: number
  ): void {
    const cfg = this.activeBiomeCfg;
    const emitCfg = TRACK_DUST_CONFIG.emitters;
    const driveCfg = TRACK_DUST_CONFIG.driving;

    const idx = this.plumeCursor;
    this.plumeCursor = (this.plumeCursor + 1) % this.plumeCap;
    if (this.pActive[idx] === 0) {
      this.pActive[idx] = 1;
      this.activePlumeCount += 1;
    }

    this.pickEmitter(turnNorm, outerSide);
    const emitIdx = this.pickedEmitterIdx;
    const sideSign = this.pickedSideSign;
    const isRear = this.pickedIsRear;
    const e3 = emitIdx * 3;
    const jitter = emitCfg.jitterXZ * 0.85;

    const spawnX = emitters[e3] + (Math.random() - 0.5) * jitter * 2;
    const spawnY =
      emitCfg.emitHeightMin +
      Math.random() * (emitCfg.emitHeightMax - emitCfg.emitHeightMin) * 0.85;
    const spawnZ = emitters[e3 + 2] + (Math.random() - 0.5) * jitter * 2;

    const dashVelMul = isDashing ? driveCfg.dashVelocityMult : 1.0;
    const backSpeed =
      speed * cfg.plumeBackSpeedFactor * (0.72 + Math.random() * 0.56) * dashVelMul * (isRear ? 1.15 : 0.78);
    const outwardSpeed =
      (cfg.plumeOutwardSpeedMin +
        Math.random() * (cfg.plumeOutwardSpeedMax - cfg.plumeOutwardSpeedMin)) *
      (isRear ? 0.85 : 0.72);
    const turnFling =
      turnNorm > 0.05 && sideSign === outerSide
        ? turnNorm * driveCfg.turnCentrifugalFlingSpeed * 0.72 * (0.7 + Math.random() * 0.6)
        : 0;
    const totalSide = sideSign * (outwardSpeed + turnFling);

    const vx = backX * backSpeed + sideX * totalSide + (Math.random() - 0.5) * 0.28;
    const vy =
      (cfg.plumeLiftMin + Math.random() * (cfg.plumeLiftMax - cfg.plumeLiftMin)) *
      (isDashing ? 1.12 : 1.0);
    const vz = backZ * backSpeed + sideZ * totalSide + (Math.random() - 0.5) * 0.28;

    const baseSize =
      (cfg.plumeBaseSizeMin +
        Math.random() * (cfg.plumeBaseSizeMax - cfg.plumeBaseSizeMin)) *
      (isDashing ? driveCfg.dashSizeMult : 1.0) *
      (isMuddy ? cfg.mudPlumeScaleMult : 1.0) *
      (isRear ? 1.05 : 0.85);

    const rotSpeedMag =
      cfg.plumeRotSpeedMin +
      Math.random() * (cfg.plumeRotSpeedMax - cfg.plumeRotSpeedMin);
    const rotDir = sideSign < 0 ? 1 : -1;

    const palettes = this.palettesByBiome[this.activeBiomeKey];
    const palette = isMuddy ? palettes.mudPlume : palettes.plume;
    const col = palette[Math.floor(Math.random() * palette.length)];

    const mudOpacityMul = isMuddy ? cfg.mudPlumeOpacityMult : 1.0;
    const stormOpacityMul = 1 + cfg.stormOpacityBoost * sandstormIntensity;
    const peakOpacity = Math.min(
      0.55,
      cfg.plumeOpacity * mudOpacityMul * stormOpacityMul * (0.86 + Math.random() * 0.24)
    );

    this.pAge[idx] = 0;
    this.pLife[idx] =
      cfg.plumeLifetimeMin +
      Math.random() * (cfg.plumeLifetimeMax - cfg.plumeLifetimeMin);
    this.pX[idx] = spawnX;
    this.pY[idx] = spawnY;
    this.pZ[idx] = spawnZ;
    this.pVx[idx] = vx;
    this.pVy[idx] = vy;
    this.pVz[idx] = vz;
    this.pBaseSize[idx] = baseSize;
    this.pScaleStart[idx] = cfg.plumeScaleStart;
    this.pScaleEnd[idx] = cfg.plumeScaleEnd;
    this.pRot[idx] = Math.random() * Math.PI * 2;
    this.pRotSpeed[idx] = rotSpeedMag * rotDir;
    this.pPeakOpacity[idx] = peakOpacity;
    this.pDrag[idx] = cfg.plumeDrag;
    this.pGravity[idx] = cfg.plumeGravity;
    this.pWindScale[idx] = 0.72 + Math.random() * 0.56;
    this.pTile[idx] = Math.floor(Math.random() * 4);

    const i3 = idx * 3;
    const i4 = idx * 4;
    this.plumeOffsets[i3] = spawnX;
    this.plumeOffsets[i3 + 1] = spawnY;
    this.plumeOffsets[i3 + 2] = spawnZ;
    this.plumeParams[i4] = baseSize * cfg.plumeScaleStart;
    this.plumeParams[i4 + 1] = this.pRot[idx];
    this.plumeParams[i4 + 2] = 0.01;
    this.plumeParams[i4 + 3] = this.pTile[idx];
    this.plumeColors[i3] = col.r;
    this.plumeColors[i3 + 1] = col.g;
    this.plumeColors[i3 + 2] = col.b;
  }

  private spawnGrit(
    emitters: Float32Array,
    rimRails: Float32Array,
    backX: number,
    backZ: number,
    sideX: number,
    sideZ: number,
    speed: number,
    turnNorm: number,
    outerSide: number,
    isDashing: boolean,
    isMuddy: boolean
  ): void {
    const cfg = this.activeBiomeCfg;
    const emitCfg = TRACK_DUST_CONFIG.emitters;
    const driveCfg = TRACK_DUST_CONFIG.driving;

    const idx = this.gritCursor;
    this.gritCursor = (this.gritCursor + 1) % this.gritCap;
    if (this.gActive[idx] === 0) {
      this.gActive[idx] = 1;
      this.activeGritCount += 1;
    }

    this.pickEmitter(turnNorm, outerSide);
    const emitIdx = this.pickedEmitterIdx;
    const sideSign = this.pickedSideSign;
    const isRear = this.pickedIsRear;

    let spawnX: number;
    let spawnZ: number;
    if (Math.random() < 0.45) {
      // Spawn tiny crisp grit flecks directly along the bottom track rim for tactile ground bite
      const railBase = sideSign < 0 ? 0 : 6;
      const u = Math.random();
      spawnX = rimRails[railBase] + (rimRails[railBase + 3] - rimRails[railBase]) * u;
      spawnZ = rimRails[railBase + 2] + (rimRails[railBase + 5] - rimRails[railBase + 2]) * u;
    } else {
      const e3 = emitIdx * 3;
      const jitter = emitCfg.jitterXZ * 0.75;
      spawnX = emitters[e3] + (Math.random() - 0.5) * jitter * 2;
      spawnZ = emitters[e3 + 2] + (Math.random() - 0.5) * jitter * 2;
    }
    const spawnY = 0.04 + Math.random() * 0.1;

    const dashVelMul = isDashing ? driveCfg.dashVelocityMult : 1.0;
    const backSpeed =
      speed * cfg.gritBackSpeedFactor * (0.68 + Math.random() * 0.68) * dashVelMul * (isRear ? 1.15 : 0.85);
    const outwardSpeed =
      cfg.gritOutwardSpeedMin +
      Math.random() * (cfg.gritOutwardSpeedMax - cfg.gritOutwardSpeedMin);
    const turnFling =
      turnNorm > 0.05 && sideSign === outerSide
        ? turnNorm * driveCfg.turnCentrifugalFlingSpeed * 0.95 * (0.75 + Math.random() * 0.5)
        : 0;
    const totalSide = sideSign * (outwardSpeed + turnFling);

    const vx = backX * backSpeed + sideX * totalSide + (Math.random() - 0.5) * 0.45;
    const vy =
      (cfg.gritUpSpeedMin + Math.random() * (cfg.gritUpSpeedMax - cfg.gritUpSpeedMin)) *
      (isDashing ? 1.15 : 1.0) *
      (isMuddy ? 1.12 : 1.0);
    const vz = backZ * backSpeed + sideZ * totalSide + (Math.random() - 0.5) * 0.45;

    const size =
      (cfg.gritSizeMin + Math.random() * (cfg.gritSizeMax - cfg.gritSizeMin)) *
      (isMuddy ? 1.15 : 1.0);

    const palettes = this.palettesByBiome[this.activeBiomeKey];
    const palette = isMuddy ? palettes.mudGrit : palettes.grit;
    const col = palette[Math.floor(Math.random() * palette.length)];

    this.gAge[idx] = 0;
    this.gLife[idx] =
      cfg.gritLifetimeMin +
      Math.random() * (cfg.gritLifetimeMax - cfg.gritLifetimeMin);
    this.gX[idx] = spawnX;
    this.gY[idx] = spawnY;
    this.gZ[idx] = spawnZ;
    this.gVx[idx] = vx;
    this.gVy[idx] = vy;
    this.gVz[idx] = vz;
    this.gSize[idx] = size;
    this.gRot[idx] = Math.random() * Math.PI * 2;
    this.gRotSpeed[idx] = (Math.random() > 0.5 ? 1 : -1) * (5.5 + Math.random() * 8.5);
    this.gPeakOpacity[idx] = cfg.gritOpacity * (0.85 + Math.random() * 0.15);
    this.gGravity[idx] = cfg.gritGravity;
    this.gTile[idx] = Math.floor(Math.random() * 4);

    const i3 = idx * 3;
    const i4 = idx * 4;
    this.gritOffsets[i3] = spawnX;
    this.gritOffsets[i3 + 1] = spawnY;
    this.gritOffsets[i3 + 2] = spawnZ;
    this.gritParams[i4] = size;
    this.gritParams[i4 + 1] = this.gRot[idx];
    this.gritParams[i4 + 2] = this.gPeakOpacity[idx];
    this.gritParams[i4 + 3] = this.gTile[idx];
    this.gritColors[i3] = col.r;
    this.gritColors[i3 + 1] = col.g;
    this.gritColors[i3 + 2] = col.b;
  }

  private stepRimMicroDust(
    dt: number,
    windVx: number,
    windVz: number,
    spawnedThisFrame: boolean
  ): void {
    if (this.activeRimCount <= 0 && !spawnedThisFrame) {
      return;
    }

    const scaleCfg = TRACK_RIM_DUST_CONFIG.scale;
    const dragFactor = Math.exp(-5.2 * dt);
    const maxY = TRACK_RIM_DUST_CONFIG.heightOffset.max + 0.04;
    let dirty = spawnedThisFrame;

    for (let i = 0; i < this.rimCap; i++) {
      if (this.rActive[i] === 0) {
        continue;
      }
      dirty = true;
      const age = this.rAge[i] + dt;
      this.rAge[i] = age;
      const life = this.rLife[i];
      const i4 = i * 4;

      if (age >= life) {
        this.rActive[i] = 0;
        this.activeRimCount -= 1;
        this.rimParams[i4] = 0;
        this.rimParams[i4 + 2] = 0;
        continue;
      }

      const t = age / life;
      const vx = this.rVx[i] * dragFactor;
      const vz = this.rVz[i] * dragFactor;
      const vy = this.rVy[i] * dragFactor;

      const x = this.rX[i] + (vx + windVx) * dt;
      const y = Math.min(maxY, Math.max(0.035, this.rY[i] + vy * dt));
      const z = this.rZ[i] + (vz + windVz) * dt;

      this.rX[i] = x;
      this.rY[i] = y;
      this.rZ[i] = z;
      this.rVx[i] = vx;
      this.rVy[i] = vy;
      this.rVz[i] = vz;

      const rot = this.rRot[i] + this.rRotSpeed[i] * dt;
      this.rRot[i] = rot;

      // Fast pop-swell (0..28% life) then crisp shrink-and-vanish (28%..100%)
      let scaleRatio: number;
      let alphaCurve: number;
      if (t < 0.28) {
        const u = t / 0.28;
        const ease = u * (2 - u);
        scaleRatio =
          scaleCfg.startRatio + (scaleCfg.peakRatio - scaleCfg.startRatio) * ease;
        alphaCurve = ease;
      } else {
        const u = (t - 0.28) / 0.72;
        const rem = 1 - u;
        scaleRatio =
          scaleCfg.endRatio + (scaleCfg.peakRatio - scaleCfg.endRatio) * (rem * rem);
        alphaCurve = rem * rem;
      }

      const i3 = i * 3;
      this.rimOffsets[i3] = x;
      this.rimOffsets[i3 + 1] = y;
      this.rimOffsets[i3 + 2] = z;
      this.rimParams[i4] = this.rBaseSize[i] * scaleRatio;
      this.rimParams[i4 + 1] = rot;
      this.rimParams[i4 + 2] = this.rPeakOpacity[i] * alphaCurve;
      this.rimParams[i4 + 3] = this.rTile[i];
    }

    if (dirty) {
      this.rimOffsetAttr.needsUpdate = true;
      this.rimParamsAttr.needsUpdate = true;
      if (spawnedThisFrame) {
        this.rimColorAttr.needsUpdate = true;
      }
    }
  }

  private stepPlumes(
    dt: number,
    windVx: number,
    windVz: number,
    spawnedThisFrame: boolean
  ): void {
    if (this.activePlumeCount <= 0 && !spawnedThisFrame) {
      return;
    }

    const fadeInFrac = TRACK_DUST_CONFIG.driving.plumeFadeInFraction;
    const invFadeIn = 1 / Math.max(0.01, fadeInFrac);
    const invFadeOut = 1 / Math.max(0.01, 1 - fadeInFrac);
    let dirty = spawnedThisFrame;

    for (let i = 0; i < this.plumeCap; i++) {
      if (this.pActive[i] === 0) {
        continue;
      }
      dirty = true;
      const age = this.pAge[i] + dt;
      this.pAge[i] = age;
      const life = this.pLife[i];
      const i4 = i * 4;

      if (age >= life) {
        this.pActive[i] = 0;
        this.activePlumeCount -= 1;
        this.plumeParams[i4] = 0;
        this.plumeParams[i4 + 2] = 0;
        continue;
      }

      const t = age / life;
      const dragFactor = Math.exp(-this.pDrag[i] * dt);
      const vx = this.pVx[i] * dragFactor;
      const vz = this.pVz[i] * dragFactor;
      let vy = (this.pVy[i] - this.pGravity[i] * dt) * Math.exp(-1.5 * dt);

      const ws = this.pWindScale[i];
      const x = this.pX[i] + (vx + windVx * ws) * dt;
      const y = Math.max(0.05, this.pY[i] + vy * dt);
      const z = this.pZ[i] + (vz + windVz * ws) * dt;

      if (y <= 0.051 && vy < 0) {
        vy = 0;
      }

      this.pX[i] = x;
      this.pY[i] = y;
      this.pZ[i] = z;
      this.pVx[i] = vx;
      this.pVy[i] = vy;
      this.pVz[i] = vz;

      const rot = this.pRot[i] + this.pRotSpeed[i] * dt * (1 - t * 0.45);
      this.pRot[i] = rot;

      const growEase = 1 - (1 - t) * (1 - t);
      const size =
        this.pBaseSize[i] *
        (this.pScaleStart[i] + (this.pScaleEnd[i] - this.pScaleStart[i]) * growEase);

      let alphaCurve: number;
      if (t < fadeInFrac) {
        const u = t * invFadeIn;
        alphaCurve = u * (2 - u);
      } else {
        const u = (t - fadeInFrac) * invFadeOut;
        const rem = 1 - u;
        alphaCurve = rem * rem;
      }

      const i3 = i * 3;
      this.plumeOffsets[i3] = x;
      this.plumeOffsets[i3 + 1] = y;
      this.plumeOffsets[i3 + 2] = z;
      this.plumeParams[i4] = size;
      this.plumeParams[i4 + 1] = rot;
      this.plumeParams[i4 + 2] = this.pPeakOpacity[i] * alphaCurve;
      this.plumeParams[i4 + 3] = this.pTile[i];
    }

    if (dirty) {
      this.plumeOffsetAttr.needsUpdate = true;
      this.plumeParamsAttr.needsUpdate = true;
      if (spawnedThisFrame) {
        this.plumeColorAttr.needsUpdate = true;
      }
    }
  }

  private stepGrit(
    dt: number,
    windVx: number,
    windVz: number,
    spawnedThisFrame: boolean
  ): void {
    if (this.activeGritCount <= 0 && !spawnedThisFrame) {
      return;
    }

    let dirty = spawnedThisFrame;
    const airDrag = Math.exp(-0.85 * dt);

    for (let i = 0; i < this.gritCap; i++) {
      if (this.gActive[i] === 0) {
        continue;
      }
      dirty = true;
      const age = this.gAge[i] + dt;
      this.gAge[i] = age;
      const life = this.gLife[i];
      const i4 = i * 4;

      const vx = this.gVx[i] * airDrag;
      const vz = this.gVz[i] * airDrag;
      const vy = this.gVy[i] - this.gGravity[i] * dt;

      const x = this.gX[i] + (vx + windVx) * dt;
      const y = this.gY[i] + vy * dt;
      const z = this.gZ[i] + (vz + windVz) * dt;

      if (age >= life || (y <= 0 && vy < 0)) {
        this.gActive[i] = 0;
        this.activeGritCount -= 1;
        this.gritParams[i4] = 0;
        this.gritParams[i4 + 2] = 0;
        continue;
      }

      this.gX[i] = x;
      this.gY[i] = y;
      this.gZ[i] = z;
      this.gVx[i] = vx;
      this.gVy[i] = vy;
      this.gVz[i] = vz;

      const rot = this.gRot[i] + this.gRotSpeed[i] * dt;
      this.gRot[i] = rot;

      const t = age / life;
      const fadeTail = t > 0.72 ? (1 - (t - 0.72) / 0.28) : 1;
      const groundFade = y < 0.09 && vy < 0 ? Math.max(0, y / 0.09) : 1;
      const opacity = this.gPeakOpacity[i] * fadeTail * groundFade;

      const i3 = i * 3;
      this.gritOffsets[i3] = x;
      this.gritOffsets[i3 + 1] = y;
      this.gritOffsets[i3 + 2] = z;
      this.gritParams[i4] = this.gSize[i] * (1 - t * 0.22);
      this.gritParams[i4 + 1] = rot;
      this.gritParams[i4 + 2] = opacity;
      this.gritParams[i4 + 3] = this.gTile[i];
    }

    if (dirty) {
      this.gritOffsetAttr.needsUpdate = true;
      this.gritParamsAttr.needsUpdate = true;
      if (spawnedThisFrame) {
        this.gritColorAttr.needsUpdate = true;
      }
    }
  }

  /**
   * Releases all geometries, shader materials, instanced meshes, and cached procedural textures.
   */
  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.reset();
    this.root.remove(this.plumeMesh);
    this.root.remove(this.rimMesh);
    this.root.remove(this.gritMesh);
    this.plumeMesh.dispose();
    this.rimMesh.dispose();
    this.gritMesh.dispose();
    this.plumeGeo.dispose();
    this.rimGeo.dispose();
    this.gritGeo.dispose();
    this.plumeMat.dispose();
    this.rimMat.dispose();
    this.gritMat.dispose();
    releaseCachedTextures();
  }
}
