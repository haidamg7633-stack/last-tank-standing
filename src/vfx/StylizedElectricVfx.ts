import * as THREE from 'three';

interface ArcVertex {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

interface MicroArcSpec {
  readonly pts: ReadonlyArray<readonly [number, number]>;
  readonly width: number;
}

interface SparkDotSpec {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

interface StylizedArcVariant {
  readonly mains: ReadonlyArray<ReadonlyArray<ArcVertex>>;
  readonly micros: ReadonlyArray<MicroArcSpec>;
  readonly dots: ReadonlyArray<SparkDotSpec>;
}

/**
 * 6 hand-crafted stylized anime electric arc variants modeled directly after
 * the 2 reference sheets (curved angular elbows, dramatic thick-to-needle width
 * modulation, hairline broken micro-arcs, and twinkling spark dots).
 * Coordinates are normalized in [0..1] inside each 256x256 texture cell.
 */
const ARC_VARIANTS: readonly StylizedArcVariant[] = [
  // Variant 0: Top-left ref hook — sweeping thin upper crest -> bold angular right jaw -> needle tip
  {
    mains: [
      [
        { x: 0.14, y: 0.68, w: 0.5 },
        { x: 0.13, y: 0.44, w: 2.2 },
        { x: 0.24, y: 0.27, w: 4.5 },
        { x: 0.44, y: 0.25, w: 3.0 },
        { x: 0.65, y: 0.15, w: 12.5 },
        { x: 0.80, y: 0.22, w: 15.0 },
        { x: 0.85, y: 0.37, w: 13.5 },
        { x: 0.72, y: 0.44, w: 7.5 },
        { x: 0.66, y: 0.58, w: 11.0 },
        { x: 0.74, y: 0.74, w: 9.5 },
        { x: 0.68, y: 0.90, w: 0.5 },
      ],
    ],
    micros: [
      { pts: [[0.18, 0.72], [0.24, 0.77], [0.33, 0.74]], width: 1.5 },
      { pts: [[0.48, 0.14], [0.54, 0.11], [0.59, 0.14]], width: 1.4 },
      { pts: [[0.82, 0.54], [0.87, 0.62], [0.82, 0.69]], width: 1.5 },
    ],
    dots: [
      { x: 0.32, y: 0.18, r: 2.3 },
      { x: 0.89, y: 0.28, r: 2.8 },
      { x: 0.57, y: 0.79, r: 2.1 },
      { x: 0.20, y: 0.62, r: 1.8 },
      { x: 0.79, y: 0.85, r: 2.0 },
      { x: 0.44, y: 0.36, r: 1.6 },
    ],
  },
  // Variant 1: Top-right ref omega arch — twin sharp shoulders & blazing top crown
  {
    mains: [
      [
        { x: 0.32, y: 0.79, w: 0.6 },
        { x: 0.19, y: 0.63, w: 3.4 },
        { x: 0.20, y: 0.46, w: 7.5 },
        { x: 0.33, y: 0.38, w: 3.2 },
        { x: 0.46, y: 0.17, w: 13.5 },
        { x: 0.58, y: 0.18, w: 11.5 },
        { x: 0.67, y: 0.38, w: 6.0 },
        { x: 0.80, y: 0.48, w: 12.0 },
        { x: 0.87, y: 0.63, w: 14.0 },
        { x: 0.76, y: 0.76, w: 8.0 },
        { x: 0.64, y: 0.77, w: 0.6 },
      ],
    ],
    micros: [
      { pts: [[0.14, 0.36], [0.22, 0.31], [0.27, 0.24]], width: 1.5 },
      { pts: [[0.73, 0.24], [0.80, 0.28], [0.85, 0.36]], width: 1.5 },
      { pts: [[0.43, 0.82], [0.51, 0.86], [0.58, 0.81]], width: 1.4 },
    ],
    dots: [
      { x: 0.36, y: 0.18, r: 2.5 },
      { x: 0.68, y: 0.15, r: 2.2 },
      { x: 0.90, y: 0.50, r: 2.4 },
      { x: 0.15, y: 0.74, r: 2.0 },
      { x: 0.52, y: 0.72, r: 1.9 },
    ],
  },
  // Variant 2: Bottom-left ref dramatic thick C-crescent + sleek opposing right wisp
  {
    mains: [
      [
        { x: 0.46, y: 0.33, w: 0.6 },
        { x: 0.30, y: 0.26, w: 15.5 },
        { x: 0.17, y: 0.38, w: 13.5 },
        { x: 0.16, y: 0.57, w: 8.5 },
        { x: 0.26, y: 0.75, w: 12.5 },
        { x: 0.42, y: 0.84, w: 7.5 },
        { x: 0.35, y: 0.91, w: 0.5 },
      ],
      [
        { x: 0.56, y: 0.66, w: 0.5 },
        { x: 0.68, y: 0.71, w: 7.0 },
        { x: 0.81, y: 0.61, w: 8.5 },
        { x: 0.83, y: 0.42, w: 5.0 },
        { x: 0.77, y: 0.29, w: 0.6 },
      ],
    ],
    micros: [
      { pts: [[0.52, 0.18], [0.59, 0.22], [0.65, 0.19]], width: 1.6 },
      { pts: [[0.47, 0.79], [0.54, 0.84], [0.63, 0.82]], width: 1.4 },
    ],
    dots: [
      { x: 0.63, y: 0.21, r: 3.4 },
      { x: 0.46, y: 0.17, r: 2.1 },
      { x: 0.88, y: 0.52, r: 2.2 },
      { x: 0.12, y: 0.70, r: 2.4 },
      { x: 0.53, y: 0.49, r: 1.8 },
    ],
  },
  // Variant 3: Bottom-right ref tall crowned loop with broad angled left crest
  {
    mains: [
      [
        { x: 0.29, y: 0.71, w: 0.6 },
        { x: 0.21, y: 0.57, w: 11.0 },
        { x: 0.22, y: 0.35, w: 13.5 },
        { x: 0.39, y: 0.16, w: 16.5 },
        { x: 0.56, y: 0.24, w: 9.0 },
        { x: 0.61, y: 0.46, w: 4.5 },
        { x: 0.75, y: 0.59, w: 11.5 },
        { x: 0.83, y: 0.76, w: 7.0 },
        { x: 0.68, y: 0.90, w: 0.5 },
      ],
    ],
    micros: [
      { pts: [[0.56, 0.12], [0.66, 0.17], [0.73, 0.26]], width: 1.5 },
      { pts: [[0.14, 0.45], [0.11, 0.56], [0.15, 0.66]], width: 1.5 },
      { pts: [[0.42, 0.84], [0.50, 0.89], [0.58, 0.87]], width: 1.4 },
    ],
    dots: [
      { x: 0.58, y: 0.82, r: 2.5 },
      { x: 0.26, y: 0.20, r: 2.6 },
      { x: 0.78, y: 0.42, r: 2.2 },
      { x: 0.86, y: 0.66, r: 2.0 },
      { x: 0.35, y: 0.76, r: 1.9 },
    ],
  },
  // Variant 4: Ref-1 style multi-arc crackling cluster with sharp elbows & dense micro-filaments
  {
    mains: [
      [
        { x: 0.40, y: 0.20, w: 0.6 },
        { x: 0.23, y: 0.27, w: 10.5 },
        { x: 0.20, y: 0.41, w: 14.5 },
        { x: 0.15, y: 0.49, w: 11.5 },
        { x: 0.25, y: 0.60, w: 12.5 },
        { x: 0.38, y: 0.67, w: 0.5 },
      ],
      [
        { x: 0.50, y: 0.71, w: 0.6 },
        { x: 0.63, y: 0.65, w: 6.5 },
        { x: 0.76, y: 0.54, w: 13.5 },
        { x: 0.88, y: 0.60, w: 15.0 },
        { x: 0.84, y: 0.74, w: 10.5 },
        { x: 0.68, y: 0.82, w: 0.6 },
      ],
    ],
    micros: [
      { pts: [[0.14, 0.65], [0.22, 0.76], [0.33, 0.83], [0.46, 0.88], [0.55, 0.81]], width: 1.7 },
      { pts: [[0.56, 0.22], [0.64, 0.28], [0.67, 0.39], [0.74, 0.43]], width: 1.5 },
      { pts: [[0.34, 0.74], [0.43, 0.77], [0.48, 0.72]], width: 1.4 },
      { pts: [[0.24, 0.14], [0.29, 0.12], [0.34, 0.15]], width: 1.4 },
    ],
    dots: [
      { x: 0.60, y: 0.14, r: 3.5 },
      { x: 0.74, y: 0.22, r: 2.1 },
      { x: 0.12, y: 0.35, r: 2.3 },
      { x: 0.48, y: 0.46, r: 2.0 },
      { x: 0.86, y: 0.44, r: 2.2 },
      { x: 0.28, y: 0.86, r: 1.9 },
      { x: 0.65, y: 0.89, r: 2.2 },
    ],
  },
  // Variant 5: Sweeping diagonal S-whip with double flare & snapping tail sparks
  {
    mains: [
      [
        { x: 0.14, y: 0.78, w: 0.5 },
        { x: 0.25, y: 0.66, w: 12.5 },
        { x: 0.39, y: 0.69, w: 14.0 },
        { x: 0.49, y: 0.54, w: 3.2 },
        { x: 0.57, y: 0.38, w: 13.5 },
        { x: 0.73, y: 0.33, w: 15.0 },
        { x: 0.86, y: 0.20, w: 0.5 },
      ],
    ],
    micros: [
      { pts: [[0.18, 0.52], [0.27, 0.46], [0.35, 0.48], [0.41, 0.41]], width: 1.5 },
      { pts: [[0.56, 0.65], [0.66, 0.69], [0.75, 0.61], [0.81, 0.53]], width: 1.6 },
      { pts: [[0.38, 0.26], [0.45, 0.21], [0.51, 0.24]], width: 1.4 },
    ],
    dots: [
      { x: 0.24, y: 0.35, r: 2.4 },
      { x: 0.66, y: 0.18, r: 2.9 },
      { x: 0.82, y: 0.42, r: 2.3 },
      { x: 0.34, y: 0.82, r: 2.2 },
      { x: 0.62, y: 0.78, r: 2.0 },
      { x: 0.48, y: 0.64, r: 1.8 },
    ],
  },
];

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

function mixHexCss(hexA: number, hexB: number, t: number): string {
  const rA = (hexA >> 16) & 255;
  const gA = (hexA >> 8) & 255;
  const bA = hexA & 255;
  const rB = (hexB >> 16) & 255;
  const gB = (hexB >> 8) & 255;
  const bB = hexB & 255;
  const r = Math.round(rA + (rB - rA) * t);
  const g = Math.round(gA + (gB - gA) * t);
  const b = Math.round(bA + (bB - bA) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Draws a closed variable-thickness angular anime electric ribbon polygon
 * (sharp thick corners pinching smoothly to razor needle tips).
 */
function buildVariableWidthPath(
  ctx: CanvasRenderingContext2D,
  verts: ReadonlyArray<ArcVertex>,
  size: number,
  widthScale: number
): void {
  const n = verts.length;
  if (n < 2) {
    return;
  }

  const leftX: number[] = new Array(n);
  const leftY: number[] = new Array(n);
  const rightX: number[] = new Array(n);
  const rightY: number[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const p = verts[i];
    const px = p.x * size;
    const py = p.y * size;
    const hw = p.w * 0.5 * widthScale;

    let tx = 0;
    let ty = 0;
    if (i === 0) {
      tx = (verts[1].x - p.x) * size;
      ty = (verts[1].y - p.y) * size;
    } else if (i === n - 1) {
      tx = (p.x - verts[n - 2].x) * size;
      ty = (p.y - verts[n - 2].y) * size;
    } else {
      const dx1 = (p.x - verts[i - 1].x) * size;
      const dy1 = (p.y - verts[i - 1].y) * size;
      const l1 = Math.hypot(dx1, dy1) || 1;
      const dx2 = (verts[i + 1].x - p.x) * size;
      const dy2 = (verts[i + 1].y - p.y) * size;
      const l2 = Math.hypot(dx2, dy2) || 1;
      tx = dx1 / l1 + dx2 / l2;
      ty = dy1 / l1 + dy2 / l2;
      if (Math.hypot(tx, ty) < 0.001) {
        tx = dx1 / l1;
        ty = dy1 / l1;
      }
    }

    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;

    leftX[i] = px + nx * hw;
    leftY[i] = py + ny * hw;
    rightX[i] = px - nx * hw;
    rightY[i] = py - ny * hw;
  }

  ctx.beginPath();
  ctx.moveTo(leftX[0], leftY[0]);
  for (let i = 1; i < n; i++) {
    ctx.lineTo(leftX[i], leftY[i]);
  }
  for (let i = n - 1; i >= 0; i--) {
    ctx.lineTo(rightX[i], rightY[i]);
  }
  ctx.closePath();
}

function renderVariantTexture(
  variant: StylizedArcVariant,
  glowHex: number,
  coreHex: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const glowCss = hexToCss(glowHex);
    const coreCss = hexToCss(coreHex);
    const midCss = mixHexCss(glowHex, coreHex, 0.52);

    // 1. Hairline fragmented micro-arcs around the perimeter (Ref Image 1)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    for (let m = 0; m < variant.micros.length; m++) {
      const micro = variant.micros[m];
      if (micro.pts.length < 2) {
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(micro.pts[0][0] * size, micro.pts[0][1] * size);
      for (let k = 1; k < micro.pts.length; k++) {
        ctx.lineTo(micro.pts[k][0] * size, micro.pts[k][1] * size);
      }
      ctx.shadowColor = glowCss;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = glowCss;
      ctx.lineWidth = micro.width * 2.0;
      ctx.stroke();

      ctx.shadowBlur = 3;
      ctx.strokeStyle = coreCss;
      ctx.lineWidth = micro.width;
      ctx.stroke();
    }

    // 2. Primary variable-width curved-angular anime electric arcs (Ref Image 1 & 2)
    for (let a = 0; a < variant.mains.length; a++) {
      const verts = variant.mains[a];

      // Outer wide soft neon aura (double pass for intense soft shadowBlur halo)
      buildVariableWidthPath(ctx, verts, size, 1.18);
      ctx.shadowColor = glowCss;
      ctx.shadowBlur = 24;
      ctx.fillStyle = glowCss;
      ctx.fill();
      ctx.shadowBlur = 13;
      ctx.fill();

      // Mid luminous transition rim
      buildVariableWidthPath(ctx, verts, size, 0.86);
      ctx.shadowColor = glowCss;
      ctx.shadowBlur = 7;
      ctx.fillStyle = midCss;
      ctx.fill();

      // Crisp pure-white inner core (#ffffff, or dark core for dark-electric enemies)
      buildVariableWidthPath(ctx, verts, size, 0.62);
      ctx.shadowColor = coreCss;
      ctx.shadowBlur = 3;
      ctx.fillStyle = coreCss;
      ctx.fill();
    }

    // 3. Tiny twinkling glowing spark dots scattered around bends (Ref Image 1)
    for (let d = 0; d < variant.dots.length; d++) {
      const dot = variant.dots[d];
      const dx = dot.x * size;
      const dy = dot.y * size;

      ctx.beginPath();
      ctx.arc(dx, dy, dot.r * 1.35, 0, Math.PI * 2);
      ctx.shadowColor = glowCss;
      ctx.shadowBlur = 10;
      ctx.fillStyle = glowCss;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(dx, dy, dot.r * 0.85, 0, Math.PI * 2);
      ctx.shadowColor = coreCss;
      ctx.shadowBlur = 2;
      ctx.fillStyle = coreCss;
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Per-theme texture cache (at most ~7 color themes across the whole game)
const variantTextureCache = new Map<string, readonly THREE.CanvasTexture[]>();

/**
 * Returns the 6 pre-rendered stylized anime electric `CanvasTexture` variants
 * cached for a specific `(glowHex, coreHex)` theme.
 */
export function getStylizedElectricTextures(
  glowHex: number,
  coreHex = 0xffffff
): readonly THREE.CanvasTexture[] {
  const key = `${glowHex & 0xffffff}_${coreHex & 0xffffff}`;
  let list = variantTextureCache.get(key);
  if (!list) {
    list = ARC_VARIANTS.map((v) => renderVariantTexture(v, glowHex, coreHex));
    variantTextureCache.set(key, list);
  }
  return list;
}

// ============================================================================
// Shared Feathered Ribbon & Pinpoint Spark Textures for 3D LightningBoltBatch
// ============================================================================
let cachedRibbonGlowTex: THREE.CanvasTexture | null = null;
let cachedSparkDotTex: THREE.CanvasTexture | null = null;

/**
 * Soft horizontal gradient across ribbon width (0 -> 0.5 -> 1) so 3D electric
 * ribbons radiate a smooth `shadowBlur`-like colored halo with zero hard edges.
 */
export function getSoftElectricRibbonTexture(): THREE.CanvasTexture {
  if (cachedRibbonGlowTex) {
    return cachedRibbonGlowTex;
  }
  const w = 64;
  const h = 8;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.58, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  cachedRibbonGlowTex = tex;
  return tex;
}

/**
 * Crisp tiny radial spark fleck texture for twinkling pinpoint dots around bolts.
 */
export function getElectricSparkDotTexture(): THREE.CanvasTexture {
  if (cachedSparkDotTex) {
    return cachedSparkDotTex;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.32)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  cachedSparkDotTex = tex;
  return tex;
}

export const sharedElectricQuadGeo = new THREE.PlaneGeometry(1, 1);

// ============================================================================
// Reusable Stylized Electric Arc Sprite Cluster (60 FPS Frame-Swapping Quads)
// ============================================================================
export interface StylizedElectricSlot {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  frameIdx: number;
}

export interface StylizedElectricClusterOptions {
  readonly count: number;
  readonly glowColor: number;
  readonly coreColor?: number;
  readonly opacity?: number;
  readonly blending?: THREE.Blending;
  readonly renderOrder?: number;
}

/**
 * Reusable lightweight cluster of frame-swapping anime electric arc quads using
 * the 6 pre-rendered Offscreen Canvas textures (rotated, flipped & swapped every
 * 0.06s–0.09s). Replaces all legacy `THREE.Line` / `THREE.LineSegments` rings,
 * pools, fences, cages, and mini-arcs with crisp stylized electric graphics.
 */
export class StylizedElectricSpriteCluster {
  public readonly root = new THREE.Group();
  public readonly slots: StylizedElectricSlot[] = [];

  private readonly textures: readonly THREE.CanvasTexture[];
  private readonly baseOpacity: number;

  constructor(opts: StylizedElectricClusterOptions) {
    this.textures = getStylizedElectricTextures(
      opts.glowColor,
      opts.coreColor ?? 0xffffff
    );
    this.baseOpacity = opts.opacity ?? 0.95;
    const blending = opts.blending ?? THREE.AdditiveBlending;
    const renderOrder = opts.renderOrder ?? 6;

    for (let i = 0; i < opts.count; i++) {
      const frameIdx = i % this.textures.length;
      const material = new THREE.MeshBasicMaterial({
        map: this.textures[frameIdx],
        color: 0xffffff,
        transparent: true,
        opacity: this.baseOpacity,
        blending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sharedElectricQuadGeo, material);
      mesh.renderOrder = renderOrder;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.slots.push({ mesh, material, frameIdx });
    }
  }

  /** Swaps each quad to a new random variant frame (different from previous) */
  public randomizeFrames(): void {
    const len = this.textures.length;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const nextIdx = (slot.frameIdx + 1 + Math.floor(Math.random() * (len - 1))) % len;
      slot.frameIdx = nextIdx;
      slot.material.map = this.textures[nextIdx];
    }
  }

  public setOpacityMultiplier(mul: number): void {
    const op = Math.max(0, Math.min(1, this.baseOpacity * mul));
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].material.opacity = op;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].material.dispose();
    }
  }
}
