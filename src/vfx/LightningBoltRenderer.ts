import * as THREE from 'three';
import {
  getElectricSparkDotTexture,
  getSoftElectricRibbonTexture,
} from './StylizedElectricVfx';

export interface BoltPoint3 {
  x: number;
  y: number;
  z: number;
}

export interface LightningBatchOptions {
  maxCoreSegments: number;
  maxBranchSegments: number;
  coreColor: number;
  sheathColor: number;
  branchColor: number;
  coreOpacity?: number;
  sheathOpacity?: number;
  branchOpacity?: number;
  blending?: THREE.Blending;
}

/**
 * Shared Stylized Anime Electric Ribbon & Spark Renderer (zero `THREE.LineSegments`):
 * - Used across `quai-01/02/03`, `def-03`, `atk-03`, `spd-03`, `BossVisual`, `BossAttackVfx`,
 *   and `ElectricArcBurstVfx`.
 * - Renders curved-angular electric arcs with dramatic variable thickness (thick flaring
 *   elbows pinching down into razor-sharp needle tips at both ends), pure bright core
 *   wrapped in a soft feathered colored glow halo, fragmented hairline micro-arcs, and
 *   tiny twinkling glowing spark dots — all in 3 batched draw calls at 60 FPS.
 */
export class LightningBoltBatch {
  public readonly root = new THREE.Group();

  private readonly maxCoreSegments: number;
  private readonly maxSparkDots: number;

  private readonly sheathGeo: THREE.BufferGeometry;
  private readonly coreGeo: THREE.BufferGeometry;
  private readonly sparkGeo: THREE.BufferGeometry;

  private readonly sheathPos: Float32Array;
  private readonly corePos: Float32Array;
  private readonly sparkPos: Float32Array;

  private readonly sheathMat: THREE.MeshBasicMaterial;
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly sparkMat: THREE.MeshBasicMaterial;

  private baseSheathOpacity: number;
  private baseCoreOpacity: number;
  private baseSparkOpacity: number;

  private coreSegCursor = 0;
  private sparkCursor = 0;

  // Reusable scratch buffers (zero per-frame allocations)
  private readonly widthScratch: number[] = new Array(32).fill(1);
  private readonly forkScratch: BoltPoint3[] = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
  ];

  constructor(opts: LightningBatchOptions) {
    // Allow generous headroom for main variable-width arcs + fragmented hairline micro-ribbons
    this.maxCoreSegments = Math.max(16, Math.ceil(opts.maxCoreSegments * 1.45));
    this.maxSparkDots = Math.max(24, Math.ceil((opts.maxBranchSegments + opts.maxCoreSegments * 0.4)));
    this.baseSheathOpacity = Math.min(1, (opts.sheathOpacity ?? 0.64) * 1.25);
    this.baseCoreOpacity = opts.coreOpacity ?? 0.98;
    this.baseSparkOpacity = opts.branchOpacity ?? 0.9;

    // 2 crossed quads per segment = 4 triangles = 12 vertices
    const segVertCount = this.maxCoreSegments * 12;
    this.sheathPos = new Float32Array(segVertCount * 3);
    this.corePos = new Float32Array(segVertCount * 3);

    // Pre-populated UVs across ribbon width (u: 0 -> 1) so soft feathered glow texture wraps cleanly
    const ribbonUvs = new Float32Array(segVertCount * 2);
    for (let s = 0; s < this.maxCoreSegments * 2; s++) {
      const o = s * 12;
      ribbonUvs[o] = 0;
      ribbonUvs[o + 1] = 0;
      ribbonUvs[o + 2] = 1;
      ribbonUvs[o + 3] = 0;
      ribbonUvs[o + 4] = 0;
      ribbonUvs[o + 5] = 1;

      ribbonUvs[o + 6] = 1;
      ribbonUvs[o + 7] = 0;
      ribbonUvs[o + 8] = 1;
      ribbonUvs[o + 9] = 1;
      ribbonUvs[o + 10] = 0;
      ribbonUvs[o + 11] = 1;
    }

    const uvAttr = new THREE.BufferAttribute(ribbonUvs, 2);

    this.sheathGeo = new THREE.BufferGeometry();
    const sheathAttr = new THREE.BufferAttribute(this.sheathPos, 3);
    sheathAttr.setUsage(THREE.DynamicDrawUsage);
    this.sheathGeo.setAttribute('position', sheathAttr);
    this.sheathGeo.setAttribute('uv', uvAttr);
    this.sheathGeo.setDrawRange(0, 0);

    this.coreGeo = new THREE.BufferGeometry();
    const coreAttr = new THREE.BufferAttribute(this.corePos, 3);
    coreAttr.setUsage(THREE.DynamicDrawUsage);
    this.coreGeo.setAttribute('position', coreAttr);
    this.coreGeo.setAttribute('uv', uvAttr);
    this.coreGeo.setDrawRange(0, 0);

    // Batched twinkling pinpoint spark dots (2 crossed quads per dot = 12 vertices)
    const sparkVertCount = this.maxSparkDots * 12;
    this.sparkPos = new Float32Array(sparkVertCount * 3);
    const sparkUvs = new Float32Array(sparkVertCount * 2);
    for (let d = 0; d < this.maxSparkDots * 2; d++) {
      const o = d * 12;
      sparkUvs[o] = 0;
      sparkUvs[o + 1] = 0;
      sparkUvs[o + 2] = 1;
      sparkUvs[o + 3] = 0;
      sparkUvs[o + 4] = 0;
      sparkUvs[o + 5] = 1;

      sparkUvs[o + 6] = 1;
      sparkUvs[o + 7] = 0;
      sparkUvs[o + 8] = 1;
      sparkUvs[o + 9] = 1;
      sparkUvs[o + 10] = 0;
      sparkUvs[o + 11] = 1;
    }

    this.sparkGeo = new THREE.BufferGeometry();
    const sparkAttr = new THREE.BufferAttribute(this.sparkPos, 3);
    sparkAttr.setUsage(THREE.DynamicDrawUsage);
    this.sparkGeo.setAttribute('position', sparkAttr);
    this.sparkGeo.setAttribute('uv', new THREE.BufferAttribute(sparkUvs, 2));
    this.sparkGeo.setDrawRange(0, 0);

    const blending = opts.blending ?? THREE.AdditiveBlending;

    this.sheathMat = new THREE.MeshBasicMaterial({
      map: getSoftElectricRibbonTexture(),
      color: opts.sheathColor,
      transparent: true,
      opacity: this.baseSheathOpacity,
      blending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.coreMat = new THREE.MeshBasicMaterial({
      color: opts.coreColor,
      transparent: true,
      opacity: this.baseCoreOpacity,
      blending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sparkMat = new THREE.MeshBasicMaterial({
      map: getElectricSparkDotTexture(),
      color: blending === THREE.NormalBlending ? opts.branchColor : 0xffffff,
      transparent: true,
      opacity: this.baseSparkOpacity,
      blending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const sheathMesh = new THREE.Mesh(this.sheathGeo, this.sheathMat);
    const coreMesh = new THREE.Mesh(this.coreGeo, this.coreMat);
    const sparkMesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);

    sheathMesh.renderOrder = 2;
    coreMesh.renderOrder = 3;
    sparkMesh.renderOrder = 4;

    sheathMesh.frustumCulled = false;
    coreMesh.frustumCulled = false;
    sparkMesh.frustumCulled = false;

    this.root.add(sheathMesh, coreMesh, sparkMesh);
  }

  public beginFrame(): void {
    this.coreSegCursor = 0;
    this.sparkCursor = 0;
  }

  public endFrame(): void {
    this.sheathGeo.setDrawRange(0, this.coreSegCursor * 12);
    this.coreGeo.setDrawRange(0, this.coreSegCursor * 12);
    this.sparkGeo.setDrawRange(0, this.sparkCursor * 12);

    this.sheathGeo.attributes.position.needsUpdate = true;
    this.coreGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.position.needsUpdate = true;
  }

  public setOpacityMultiplier(mul: number): void {
    const clamped = Math.max(0, Math.min(1.5, mul));
    this.sheathMat.opacity = Math.min(1, this.baseSheathOpacity * clamped);
    this.coreMat.opacity = Math.min(1, this.baseCoreOpacity * clamped);
    this.sparkMat.opacity = Math.min(1, this.baseSparkOpacity * clamped);
  }

  /**
   * Appends one stylized anime variable-width curved electric arc:
   * - Needle-sharp tips at both ends (`0.04x`), flaring bold (`1.6x–2.35x`) at angular
   *   elbows and pinching slender (`0.25x–0.42x`) in between.
   * - Wide soft feathered colored halo (`sheath`) framing a crisp pure-white core.
   * - Hairline fragmented micro-arcs + tiny twinkling spark flecks around the bends.
   */
  public addPolylineBolt(
    points: readonly BoltPoint3[],
    pointCount: number,
    coreHalfWidth: number,
    sheathHalfWidth: number,
    branchCount: number,
    branchLength: number,
    branchJitter: number,
    minGroundY = 0.03
  ): void {
    if (pointCount < 2) {
      return;
    }

    const segCount = pointCount - 1;
    // Build dramatic variable-width profile (needle tips -> bold flared elbows -> tight pinches)
    const flarePhase = Math.random() * Math.PI * 2;
    const flareFreq = 1.6 + Math.random() * 1.1;
    const peakIndex = 1 + Math.floor(Math.random() * Math.max(1, segCount - 1));

    for (let i = 0; i <= segCount; i++) {
      if (i === 0 || i === segCount) {
        this.widthScratch[i] = 0.04;
      } else {
        const t = i / segCount;
        const endEnv = Math.sin(t * Math.PI);
        const wave = 0.5 + 0.5 * Math.sin(t * Math.PI * flareFreq + flarePhase);
        // Strong stylized flare at elbow vertices, pinching sharply on adjacent vertices
        let mul = 0.28 + 1.55 * Math.pow(wave, 1.35) * endEnv;
        if (i === peakIndex) {
          mul = Math.max(mul, 1.75 + Math.random() * 0.55);
        }
        this.widthScratch[i] = mul;
      }
    }

    // Wide feathered halo factor so soft glow visibly wraps around the crisp white core
    const softSheathHalfW = Math.max(sheathHalfWidth * 1.65, coreHalfWidth * 2.9);

    for (let i = 0; i < segCount; i++) {
      if (this.coreSegCursor >= this.maxCoreSegments) {
        break;
      }

      const a = points[i];
      const b = points[i + 1];
      const wA = this.widthScratch[i];
      const wB = this.widthScratch[i + 1];

      this.writeCrossedSegment(
        this.sheathPos,
        this.coreSegCursor,
        a,
        b,
        softSheathHalfW * wA,
        softSheathHalfW * wB
      );
      this.writeCrossedSegment(
        this.corePos,
        this.coreSegCursor,
        a,
        b,
        coreHalfWidth * wA,
        coreHalfWidth * wB
      );
      this.coreSegCursor += 1;
    }

    // Scatter 2–3 tiny twinkling spark dots near the elbows of this arc (Ref Image 1)
    const dotCount = Math.min(3, Math.max(1, branchCount + 1));
    const dotRadius = Math.max(0.032, coreHalfWidth * 2.1);
    const dotSpread = Math.max(0.18, branchJitter * 1.35);
    for (let d = 0; d < dotCount; d++) {
      if (this.sparkCursor >= this.maxSparkDots) {
        break;
      }
      const pIdx = 1 + Math.floor(Math.random() * Math.max(1, pointCount - 2));
      const anchor = points[Math.min(pointCount - 1, pIdx)];
      const sx = anchor.x + (Math.random() - 0.5) * 2 * dotSpread;
      const sy = Math.max(
        minGroundY + 0.04,
        anchor.y + (Math.random() - 0.4) * dotSpread * 0.9
      );
      const sz = anchor.z + (Math.random() - 0.5) * 2 * dotSpread;
      this.writeSparkDot(
        sx,
        sy,
        sz,
        dotRadius * (0.65 + Math.random() * 0.8)
      );
    }

    // Emit hairline fragmented micro-arc ribbons dancing off/beside the bends (zero THREE.Line!)
    const usableInterior = Math.max(1, pointCount - 2);
    for (let br = 0; br < branchCount; br++) {
      const anchorIdx =
        1 +
        Math.min(
          usableInterior - 1,
          Math.floor(((br + 0.35 + Math.random() * 0.3) / Math.max(1, branchCount)) * usableInterior)
        );
      const anchor = points[anchorIdx];
      const nextPt = points[Math.min(pointCount - 1, anchorIdx + 1)];

      const tx = nextPt.x - anchor.x;
      const ty = nextPt.y - anchor.y;
      const tz = nextPt.z - anchor.z;
      const horizLen = Math.hypot(tx, tz) || 1;
      const baseAngle = Math.atan2(tz, tx);
      const sideSign = br % 2 === 0 ? 1 : -1;
      const forkAngle = baseAngle + sideSign * (0.55 + Math.random() * 0.85);

      const dirX = Math.cos(forkAngle);
      const dirZ = Math.sin(forkAngle);
      const dirY = (ty / horizLen) * 0.3 + (Math.random() - 0.45) * 0.35;
      const perpX = -dirZ;
      const perpZ = dirX;

      const subSegs = 2;
      const len = branchLength * (0.55 + Math.random() * 0.65);

      // Slightly detached hairline micro-arc offset for that broken floating electric fragment feel
      const detachGap = Math.random() < 0.45 ? branchJitter * (0.35 + Math.random() * 0.45) : 0;
      const startX = anchor.x + dirX * detachGap;
      const startY = Math.max(minGroundY, anchor.y + (Math.random() - 0.5) * detachGap * 0.6);
      const startZ = anchor.z + dirZ * detachGap;

      this.forkScratch[0].x = startX;
      this.forkScratch[0].y = startY;
      this.forkScratch[0].z = startZ;

      for (let s = 1; s <= subSegs; s++) {
        const f = s / subSegs;
        const kink = (Math.random() - 0.5) * 2 * branchJitter * (0.45 + 0.55 * f);
        this.forkScratch[s].x = startX + dirX * len * f + perpX * kink;
        this.forkScratch[s].y = Math.max(
          minGroundY,
          startY + dirY * len * f + (Math.random() - 0.5) * branchJitter * 0.45
        );
        this.forkScratch[s].z = startZ + dirZ * len * f + perpZ * kink;
      }

      const hairCoreW = Math.max(0.008, coreHalfWidth * 0.34);
      const hairSheathW = Math.max(0.022, softSheathHalfW * 0.38);
      for (let s = 0; s < subSegs; s++) {
        if (this.coreSegCursor >= this.maxCoreSegments) {
          break;
        }
        const ftA = s === 0 ? 0.15 : 0.95;
        const ftB = s === subSegs - 1 ? 0.05 : 0.95;
        this.writeCrossedSegment(
          this.sheathPos,
          this.coreSegCursor,
          this.forkScratch[s],
          this.forkScratch[s + 1],
          hairSheathW * ftA,
          hairSheathW * ftB
        );
        this.writeCrossedSegment(
          this.corePos,
          this.coreSegCursor,
          this.forkScratch[s],
          this.forkScratch[s + 1],
          hairCoreW * ftA,
          hairCoreW * ftB
        );
        this.coreSegCursor += 1;
      }
    }
  }

  private writeSparkDot(x: number, y: number, z: number, r: number): void {
    const o = this.sparkCursor * 36;
    const arr = this.sparkPos;

    // Horizontal quad (crisp from top-down isometric view)
    arr[o] = x - r;
    arr[o + 1] = y;
    arr[o + 2] = z - r;
    arr[o + 3] = x + r;
    arr[o + 4] = y;
    arr[o + 5] = z - r;
    arr[o + 6] = x - r;
    arr[o + 7] = y;
    arr[o + 8] = z + r;

    arr[o + 9] = x + r;
    arr[o + 10] = y;
    arr[o + 11] = z - r;
    arr[o + 12] = x + r;
    arr[o + 13] = y;
    arr[o + 14] = z + r;
    arr[o + 15] = x - r;
    arr[o + 16] = y;
    arr[o + 17] = z + r;

    // Vertical diagonal quad facing isometric camera direction (1, 0, -1)
    const d = r * 0.7071;
    arr[o + 18] = x - d;
    arr[o + 19] = y - r;
    arr[o + 20] = z + d;
    arr[o + 21] = x + d;
    arr[o + 22] = y - r;
    arr[o + 23] = z - d;
    arr[o + 24] = x - d;
    arr[o + 25] = y + r;
    arr[o + 26] = z + d;

    arr[o + 27] = x + d;
    arr[o + 28] = y - r;
    arr[o + 29] = z - d;
    arr[o + 30] = x + d;
    arr[o + 31] = y + r;
    arr[o + 32] = z - d;
    arr[o + 33] = x - d;
    arr[o + 34] = y + r;
    arr[o + 35] = z + d;

    this.sparkCursor += 1;
  }

  private writeCrossedSegment(
    arr: Float32Array,
    segIdx: number,
    a: BoltPoint3,
    b: BoltPoint3,
    wA: number,
    wB: number
  ): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const horizLen = Math.hypot(dx, dz);

    let sx1 = 1;
    let sy1 = 0;
    let sz1 = 0;
    if (horizLen > 0.0001) {
      sx1 = -dz / horizLen;
      sz1 = dx / horizLen;
    }

    const totalLen = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / totalLen;
    const ny = dy / totalLen;
    const nz = dz / totalLen;

    let sx2 = ny * sz1 - nz * sy1;
    let sy2 = nz * sx1 - nx * sz1;
    let sz2 = nx * sy1 - ny * sx1;
    const s2Len = Math.hypot(sx2, sy2, sz2) || 1;
    sx2 /= s2Len;
    sy2 /= s2Len;
    sz2 /= s2Len;

    let o = segIdx * 36;
    o = this.writeQuad(arr, o, a, b, sx1, sy1, sz1, wA, wB);
    this.writeQuad(arr, o, a, b, sx2, sy2, sz2, wA, wB);
  }

  private writeQuad(
    arr: Float32Array,
    o: number,
    a: BoltPoint3,
    b: BoltPoint3,
    sx: number,
    sy: number,
    sz: number,
    wA: number,
    wB: number
  ): number {
    const aLx = a.x - sx * wA;
    const aLy = a.y - sy * wA;
    const aLz = a.z - sz * wA;
    const aRx = a.x + sx * wA;
    const aRy = a.y + sy * wA;
    const aRz = a.z + sz * wA;

    const bLx = b.x - sx * wB;
    const bLy = b.y - sy * wB;
    const bLz = b.z - sz * wB;
    const bRx = b.x + sx * wB;
    const bRy = b.y + sy * wB;
    const bRz = b.z + sz * wB;

    arr[o] = aLx;
    arr[o + 1] = aLy;
    arr[o + 2] = aLz;
    arr[o + 3] = aRx;
    arr[o + 4] = aRy;
    arr[o + 5] = aRz;
    arr[o + 6] = bLx;
    arr[o + 7] = bLy;
    arr[o + 8] = bLz;

    arr[o + 9] = aRx;
    arr[o + 10] = aRy;
    arr[o + 11] = aRz;
    arr[o + 12] = bRx;
    arr[o + 13] = bRy;
    arr[o + 14] = bRz;
    arr[o + 15] = bLx;
    arr[o + 16] = bLy;
    arr[o + 17] = bLz;

    return o + 18;
  }

  public setColors(
    coreHex: number,
    sheathHex: number,
    branchHex: number
  ): void {
    this.coreMat.color.setHex(coreHex);
    this.sheathMat.color.setHex(sheathHex);
    if (this.sparkMat.blending === THREE.NormalBlending) {
      this.sparkMat.color.setHex(branchHex);
    } else {
      this.sparkMat.color.setHex(0xffffff);
    }
  }

  public setBlending(blending: THREE.Blending): void {
    if (
      this.sheathMat.blending === blending &&
      this.coreMat.blending === blending &&
      this.sparkMat.blending === blending
    ) {
      return;
    }
    this.sheathMat.blending = blending;
    this.coreMat.blending = blending;
    this.sparkMat.blending = blending;
    this.sheathMat.needsUpdate = true;
    this.coreMat.needsUpdate = true;
    this.sparkMat.needsUpdate = true;
  }

  public setBaseOpacities(
    coreOpacity: number,
    sheathOpacity: number,
    branchOpacity: number
  ): void {
    this.baseCoreOpacity = coreOpacity;
    this.baseSheathOpacity = Math.min(1, sheathOpacity * 1.25);
    this.baseSparkOpacity = branchOpacity;
  }

  public dispose(): void {
    this.sheathGeo.dispose();
    this.coreGeo.dispose();
    this.sparkGeo.dispose();
    this.sheathMat.dispose();
    this.coreMat.dispose();
    this.sparkMat.dispose();
  }
}

/**
 * Populates a sweeping curved-angular anime electric arc polyline between two 3D points:
 * combines an organic curved bow (`Math.sin(t * PI)`) with crisp angular elbow kinks
 * matching the stylized curved electric hooks in the reference sheets.
 */
export function fillJaggedLinePoints(
  out: BoltPoint3[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  segments: number,
  lateralJitter: number,
  verticalJitter: number,
  minY = 0.03
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz) || 1;
  const perpX = -dz / dist;
  const perpZ = dx / dist;

  // Sweep the arc into a crisp anime C/S curve before adding sharp elbow kinks
  const bowSign = Math.random() < 0.5 ? 1 : -1;
  const bowAmp = lateralJitter * (0.65 + Math.random() * 0.75) * bowSign;
  const archAmp = verticalJitter * (0.35 + Math.random() * 0.65);

  for (let s = 0; s <= segments; s++) {
    const t = s / segments;
    const env = Math.sin(t * Math.PI);
    const kink =
      s === 0 || s === segments ? 0 : (Math.random() - 0.5) * 1.9 * lateralJitter * env;
    const lat = bowAmp * env + kink;
    const vert =
      s === 0 || s === segments
        ? 0
        : archAmp * env + (Math.random() - 0.5) * 1.7 * verticalJitter * env;

    out[s].x = ax + dx * t + perpX * lat;
    out[s].y = Math.max(minY, ay + (by - ay) * t + vert);
    out[s].z = az + dz * t + perpZ * lat;
  }

  return segments + 1;
}
