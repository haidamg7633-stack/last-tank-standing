import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type {
  BossBurstEvent,
  BossElectricPoolState,
  BossLogic,
} from '../entities/boss/BossLogic';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from './LightningBoltRenderer';
import {
  spawnStylizedExplosion,
  type StylizedExplosionHandle,
} from './StylizedExplosionVfx';
import { StylizedElectricSpriteCluster } from './StylizedElectricVfx';
import {
  buildRocketVisual,
  type BuiltRocketVisual,
} from './MissileRocketBuilder';

// ============================================================================
// Shared High-Segment Rounded Geometries & Procedural Soft Radial Textures
// ============================================================================
const sharedRocketSmokeGeo = new THREE.IcosahedronGeometry(0.42, 1);

const sharedUnitRingGeo = new THREE.RingGeometry(0.91, 1.0, 48);
sharedUnitRingGeo.rotateX(-Math.PI / 2);
const sharedUnitDiscGeo = new THREE.CircleGeometry(1, 48);
sharedUnitDiscGeo.rotateX(-Math.PI / 2);
const sharedUnitPlaneGeo = new THREE.PlaneGeometry(1, 1);
sharedUnitPlaneGeo.rotateX(-Math.PI / 2);

const sharedDropBoltGeo = new THREE.CylinderGeometry(0.2, 0.48, 10, 24, 1, true);
const sharedSmoothSphereGeo = new THREE.SphereGeometry(1, 28, 20);
const sharedLaserCoreGeo = new THREE.CylinderGeometry(0.42, 0.42, 1, 28, 1, true);
sharedLaserCoreGeo.rotateX(Math.PI / 2);
const sharedLaserShellGeo = new THREE.CylinderGeometry(1.0, 1.0, 1, 28, 1, true);
sharedLaserShellGeo.rotateX(Math.PI / 2);
const sharedLaserAuraGeo = new THREE.CylinderGeometry(1.38, 1.38, 1, 28, 1, true);
sharedLaserAuraGeo.rotateX(Math.PI / 2);

function createRadialTexture(
  stops: ReadonlyArray<[number, string]>
): THREE.CanvasTexture {
  const size = 128;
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

const sharedSoftShockRingTex = createRadialTexture([
  [0.0, 'rgba(255, 255, 255, 0.0)'],
  [0.58, 'rgba(255, 255, 255, 0.0)'],
  [0.74, 'rgba(254, 240, 138, 0.55)'],
  [0.86, 'rgba(255, 255, 255, 1.0)'],
  [0.94, 'rgba(249, 115, 22, 0.55)'],
  [1.0, 'rgba(249, 115, 22, 0.0)'],
]);

// Borderless soft radial glow for Attack 2 Ground Electric Pools (zero hard edge/ring)
const sharedElectricPoolTex = createRadialTexture([
  [0.0, 'rgba(255, 255, 255, 0.44)'],
  [0.24, 'rgba(254, 240, 138, 0.38)'],
  [0.54, 'rgba(56, 189, 248, 0.24)'],
  [0.8, 'rgba(250, 204, 21, 0.08)'],
  [1.0, 'rgba(56, 189, 248, 0.0)'],
]);

// ============================================================================
// Pooled Single-Draw-Call Ballistic Gravity Sparks for all 4 Boss Attacks
// ============================================================================
interface BallisticSpark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  lifetime: number;
  lengthMul: number;
}

const MAX_BOSS_SPARKS = 380;

class BossBallisticSparksPool {
  public readonly mesh: THREE.Mesh;
  private readonly particles: BallisticSpark[] = [];
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly headCol = new THREE.Color();
  private readonly tailCol = new THREE.Color();
  private cursor = 0;

  constructor() {
    const eCfg = GAME_CONFIG.boss.explosionVfx;
    this.headCol.setHex(eCfg.sparkHeadColor);
    this.tailCol.setHex(eCfg.sparkTailColor);

    for (let i = 0; i < MAX_BOSS_SPARKS; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        lifetime: 0.35,
        lengthMul: 1,
      });
    }

    // 2 crossed quads per spark (12 vertices) for crisp visibility from isometric angle
    this.positions = new Float32Array(MAX_BOSS_SPARKS * 12 * 3);
    this.colors = new Float32Array(MAX_BOSS_SPARKS * 12 * 3);

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(this.colors, 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('color', colAttr);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  public emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    lengthMul = 1
  ): void {
    const eCfg = GAME_CONFIG.boss.explosionVfx;
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_BOSS_SPARKS;
    p.active = true;
    p.x = x;
    p.y = Math.max(0.06, y);
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.lifetime =
      eCfg.sparkLifetimeMinSec +
      Math.random() * (eCfg.sparkLifetimeMaxSec - eCfg.sparkLifetimeMinSec);
    p.lengthMul = lengthMul;
  }

  public emitRadialBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    speedMin: number,
    speedMax: number,
    upBiasMin: number,
    upBiasMax: number,
    lengthMul = 1
  ): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const vy = upBiasMin + Math.random() * (upBiasMax - upBiasMin);
      this.emit(
        x + (Math.random() - 0.5) * 0.45,
        y + Math.random() * 0.35,
        z + (Math.random() - 0.5) * 0.45,
        Math.cos(a) * spd,
        vy,
        Math.sin(a) * spd,
        lengthMul
      );
    }
  }

  public update(dt: number): void {
    const eCfg = GAME_CONFIG.boss.explosionVfx;
    const g = eCfg.sparkGravity;
    const baseLen = eCfg.sparkLength;
    const halfW = eCfg.sparkHalfWidth;
    let drawVerts = 0;

    for (let i = 0; i < MAX_BOSS_SPARKS; i++) {
      const p = this.particles[i];
      if (!p.active) {
        continue;
      }
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        continue;
      }

      p.vy -= g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.y < 0.06) {
        p.y = 0.06;
        p.vy = Math.abs(p.vy) * 0.25;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }
      p.z += p.vz * dt;

      const life = 1 - p.age / p.lifetime;
      const spd = Math.hypot(p.vx, p.vy, p.vz) || 1;
      const dx = p.vx / spd;
      const dy = p.vy / spd;
      const dz = p.vz / spd;

      const len = baseLen * p.lengthMul * (0.35 + 0.85 * life);
      const tx = p.x - dx * len;
      const ty = Math.max(0.05, p.y - dy * len);
      const tz = p.z - dz * len;

      const horiz = Math.hypot(dx, dz) || 1;
      const wH = halfW * (0.45 + 0.65 * life);
      const wT = wH * 0.14;
      const sx = (-dz / horiz) * wH;
      const sz = (dx / horiz) * wH;
      const sxT = (-dz / horiz) * wT;
      const szT = (dx / horiz) * wT;

      const hFade = Math.min(1, life * 1.25);
      const tFade = life * 0.7;
      const hR = this.headCol.r * hFade;
      const hG = this.headCol.g * hFade;
      const hB = this.headCol.b * hFade;
      const tR = this.tailCol.r * tFade;
      const tG = this.tailCol.g * tFade;
      const tB = this.tailCol.b * tFade;

      drawVerts = this.writeQuad(
        drawVerts,
        p.x - sx,
        p.y,
        p.z - sz,
        p.x + sx,
        p.y,
        p.z + sz,
        tx - sxT,
        ty,
        tz - szT,
        tx + sxT,
        ty,
        tz + szT,
        hR,
        hG,
        hB,
        tR,
        tG,
        tB
      );
      drawVerts = this.writeQuad(
        drawVerts,
        p.x,
        p.y - wH,
        p.z,
        p.x,
        p.y + wH,
        p.z,
        tx,
        Math.max(0.04, ty - wT),
        tz,
        tx,
        ty + wT,
        tz,
        hR,
        hG,
        hB,
        tR,
        tG,
        tB
      );
    }

    this.geometry.setDrawRange(0, drawVerts);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  private writeQuad(
    v: number,
    hLx: number,
    hLy: number,
    hLz: number,
    hRx: number,
    hRy: number,
    hRz: number,
    tLx: number,
    tLy: number,
    tLz: number,
    tRx: number,
    tRy: number,
    tRz: number,
    hR: number,
    hG: number,
    hB: number,
    tR: number,
    tG: number,
    tB: number
  ): number {
    const o = v * 3;
    const pos = this.positions;
    const col = this.colors;

    pos[o] = hLx;
    pos[o + 1] = hLy;
    pos[o + 2] = hLz;
    pos[o + 3] = hRx;
    pos[o + 4] = hRy;
    pos[o + 5] = hRz;
    pos[o + 6] = tLx;
    pos[o + 7] = tLy;
    pos[o + 8] = tLz;

    pos[o + 9] = hRx;
    pos[o + 10] = hRy;
    pos[o + 11] = hRz;
    pos[o + 12] = tRx;
    pos[o + 13] = tRy;
    pos[o + 14] = tRz;
    pos[o + 15] = tLx;
    pos[o + 16] = tLy;
    pos[o + 17] = tLz;

    col[o] = hR;
    col[o + 1] = hG;
    col[o + 2] = hB;
    col[o + 3] = hR;
    col[o + 4] = hG;
    col[o + 5] = hB;
    col[o + 6] = tR;
    col[o + 7] = tG;
    col[o + 8] = tB;

    col[o + 9] = hR;
    col[o + 10] = hG;
    col[o + 11] = hB;
    col[o + 12] = tR;
    col[o + 13] = tG;
    col[o + 14] = tB;
    col[o + 15] = tR;
    col[o + 16] = tG;
    col[o + 17] = tB;

    return v + 6;
  }

  public clear(): void {
    for (let i = 0; i < MAX_BOSS_SPARKS; i++) {
      this.particles[i].active = false;
    }
    this.geometry.setDrawRange(0, 0);
  }

  public dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}

// ============================================================================
// Main Boss Attack VFX Manager
// ============================================================================
interface TransientBossBurst {
  group: THREE.Group;
  age: number;
  duration: number;
  update: (t: number, dt: number) => void;
  dispose: () => void;
}

interface MissileVisualSlot {
  rocket: BuiltRocketVisual;
  trailTimer: number;
}

interface ArtilleryAoeSlot {
  group: THREE.Group;
  borderMat: THREE.MeshBasicMaterial;
  baseMat: THREE.MeshBasicMaterial;
  fillMesh: THREE.Mesh;
  fillMat: THREE.MeshBasicMaterial;
  dropMesh: THREE.Mesh;
  dropMat: THREE.MeshBasicMaterial;
}

interface ElectricPoolVisualSlot {
  group: THREE.Group;
  discMesh: THREE.Mesh;
  discMat: THREE.MeshBasicMaterial;
  goldArcs: StylizedElectricSpriteCluster;
  cyanArcs: StylizedElectricSpriteCluster;
  arcTimer: number;
  sparkTimer: number;
}

/**
 * Upgraded Soft Rounded AAA VFX Renderer for all 4 `boss-01` Attacks + Boss Death:
 * - High-segment rounded geometry + shared radial-gradient soft textures.
 * - Mandatory expanding & rising warm-dark smoke clouds (`NormalBlending`, `depthWrite: false`)
 *   on EVERY Boss explosion (Attack 1, Attack 2, Attack 4, and Boss death).
 * - Pooled ballistic gravity sparks (`#fef08a` -> `#f97316`) across all 4 Boss attacks.
 * - Attack 2 persistent Ground Static Electric Pools (3.0s crackling active -> 1.0s smooth safe fade).
 */
export class BossAttackVfx {
  public readonly root = new THREE.Group();

  private readonly sparksPool = new BossBallisticSparksPool();
  private readonly missileSlots = new Map<number, MissileVisualSlot>();
  private readonly artillerySlots = new Map<number, ArtilleryAoeSlot>();
  private readonly electricPoolSlots = new Map<number, ElectricPoolVisualSlot>();
  private transientBursts: TransientBossBurst[] = [];
  private stylizedExplosions: StylizedExplosionHandle[] = [];

  // Attack 3: Red telegraph strip + Colossal Rounded Gold Laser
  private readonly laserTelegraphGroup = new THREE.Group();
  private readonly laserTeleBgMesh: THREE.Mesh;
  private readonly laserTeleBgMat: THREE.MeshBasicMaterial;
  private readonly laserTeleFillMesh: THREE.Mesh;
  private readonly laserTeleFillMat: THREE.MeshBasicMaterial;
  private readonly laserTeleEdgeL: THREE.Mesh;
  private readonly laserTeleEdgeR: THREE.Mesh;
  private readonly laserTeleEdgeMat: THREE.MeshBasicMaterial;

  private readonly laserBeamGroup = new THREE.Group();
  private readonly laserCoreMesh: THREE.Mesh;
  private readonly laserCoreMat: THREE.MeshBasicMaterial;
  private readonly laserShellMesh: THREE.Mesh;
  private readonly laserShellMat: THREE.MeshBasicMaterial;
  private readonly laserAuraMesh: THREE.Mesh;
  private readonly laserAuraMat: THREE.MeshBasicMaterial;
  private readonly laserMuzzleCap: THREE.Mesh;
  private readonly laserEndCap: THREE.Mesh;
  private readonly laserCapMat: THREE.MeshBasicMaterial;
  private readonly laserRingA: THREE.Mesh;
  private readonly laserRingB: THREE.Mesh;
  private readonly laserRingMat: THREE.MeshBasicMaterial;
  private readonly laserLightning: LightningBoltBatch;
  private readonly laserScratch: BoltPoint3[] = [];
  private laserArcTimer = 0;
  private laserSparkTimer = 0;

  // Attack 4: Full-map Red Carpet-Bomb Strip (width = 3.0x Player)
  private readonly carpetGroup = new THREE.Group();
  private readonly carpetBgMesh: THREE.Mesh;
  private readonly carpetBgMat: THREE.MeshBasicMaterial;
  private readonly carpetFillMesh: THREE.Mesh;
  private readonly carpetFillMat: THREE.MeshBasicMaterial;
  private readonly carpetEdgeL: THREE.Mesh;
  private readonly carpetEdgeR: THREE.Mesh;
  private readonly carpetEdgeMat: THREE.MeshBasicMaterial;

  private elapsed = 0;

  constructor() {
    this.root.add(this.sparksPool.mesh);

    // --- Attack 3 Telegraph ---
    this.laserTeleBgMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserTeleBgMesh = new THREE.Mesh(sharedUnitPlaneGeo, this.laserTeleBgMat);
    this.laserTeleBgMesh.position.y = 0.06;

    this.laserTeleFillMat = new THREE.MeshBasicMaterial({
      color: 0xff2222,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserTeleFillMesh = new THREE.Mesh(sharedUnitPlaneGeo, this.laserTeleFillMat);
    this.laserTeleFillMesh.position.y = 0.068;

    this.laserTeleEdgeMat = new THREE.MeshBasicMaterial({
      color: 0xff6b6b,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserTeleEdgeL = new THREE.Mesh(sharedUnitPlaneGeo, this.laserTeleEdgeMat);
    this.laserTeleEdgeR = new THREE.Mesh(sharedUnitPlaneGeo, this.laserTeleEdgeMat);
    this.laserTeleEdgeL.position.y = 0.072;
    this.laserTeleEdgeR.position.y = 0.072;

    this.laserTelegraphGroup.add(
      this.laserTeleBgMesh,
      this.laserTeleFillMesh,
      this.laserTeleEdgeL,
      this.laserTeleEdgeR
    );
    this.laserTelegraphGroup.visible = false;
    this.root.add(this.laserTelegraphGroup);

    // --- Attack 3 Colossal Rounded Golden Laser Beam ---
    this.laserCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserShellMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserAuraMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserCapMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.laserCoreMesh = new THREE.Mesh(sharedLaserCoreGeo, this.laserCoreMat);
    this.laserShellMesh = new THREE.Mesh(sharedLaserShellGeo, this.laserShellMat);
    this.laserAuraMesh = new THREE.Mesh(sharedLaserAuraGeo, this.laserAuraMat);
    this.laserMuzzleCap = new THREE.Mesh(sharedSmoothSphereGeo, this.laserCapMat);
    this.laserEndCap = new THREE.Mesh(sharedSmoothSphereGeo, this.laserCapMat);

    this.laserRingMat = new THREE.MeshBasicMaterial({
      map: sharedSoftShockRingTex,
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.laserRingA = new THREE.Mesh(sharedUnitDiscGeo, this.laserRingMat);
    this.laserRingA.rotation.x = Math.PI * 0.5;
    this.laserRingB = new THREE.Mesh(sharedUnitDiscGeo, this.laserRingMat);
    this.laserRingB.rotation.x = Math.PI * 0.5;

    this.laserLightning = new LightningBoltBatch({
      maxCoreSegments: 42,
      maxBranchSegments: 20,
      coreColor: 0xffffff,
      sheathColor: 0xfacc15,
      branchColor: 0xfef08a,
      coreOpacity: 0.96,
      sheathOpacity: 0.65,
      branchOpacity: 0.85,
      blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i <= 8; i++) {
      this.laserScratch.push({ x: 0, y: 0, z: 0 });
    }

    this.laserBeamGroup.add(
      this.laserAuraMesh,
      this.laserShellMesh,
      this.laserCoreMesh,
      this.laserMuzzleCap,
      this.laserEndCap,
      this.laserRingA,
      this.laserRingB,
      this.laserLightning.root
    );
    this.laserBeamGroup.visible = false;
    this.root.add(this.laserBeamGroup);

    // --- Attack 4 Full-Map Red Carpet-Bomb Strip ---
    this.carpetBgMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.carpetBgMesh = new THREE.Mesh(sharedUnitPlaneGeo, this.carpetBgMat);
    this.carpetBgMesh.position.y = 0.06;

    this.carpetFillMat = new THREE.MeshBasicMaterial({
      color: 0xff2222,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.carpetFillMesh = new THREE.Mesh(sharedUnitPlaneGeo, this.carpetFillMat);
    this.carpetFillMesh.position.y = 0.068;

    this.carpetEdgeMat = new THREE.MeshBasicMaterial({
      color: 0xff5a5a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.carpetEdgeL = new THREE.Mesh(sharedUnitPlaneGeo, this.carpetEdgeMat);
    this.carpetEdgeR = new THREE.Mesh(sharedUnitPlaneGeo, this.carpetEdgeMat);
    this.carpetEdgeL.position.y = 0.072;
    this.carpetEdgeR.position.y = 0.072;

    this.carpetGroup.add(
      this.carpetBgMesh,
      this.carpetFillMesh,
      this.carpetEdgeL,
      this.carpetEdgeR
    );
    this.carpetGroup.visible = false;
    this.root.add(this.carpetGroup);
  }

  public syncFromLogic(
    logic: BossLogic | null,
    bursts: readonly BossBurstEvent[],
    dt: number
  ): void {
    this.elapsed += dt;

    const muzzleY = logic?.projectileOriginY ?? GAME_CONFIG.boss.muzzleHeight;

    // 1. Spawn any newly emitted burst effects (explosions + smoke + sparks)
    for (let i = 0; i < bursts.length; i++) {
      this.spawnBurst(bursts[i], muzzleY);
    }

    // 2. Advance pooled ballistic gravity sparks
    this.sparksPool.update(dt);

    // 3. Advance active transient explosions & smoke puffs (safe non-mutating copy)
    const survivingBursts: TransientBossBurst[] = [];
    for (let i = 0; i < this.transientBursts.length; i++) {
      const b = this.transientBursts[i];
      b.age += dt;
      if (b.age >= b.duration) {
        this.root.remove(b.group);
        b.dispose();
      } else {
        b.update(b.age / b.duration, dt);
        survivingBursts.push(b);
      }
    }
    this.transientBursts = survivingBursts;

    // 3b. Advance active shared StylizedExplosionVfx instances (Boss attacks 1/2/4 & death)
    const survivingExplosions: StylizedExplosionHandle[] = [];
    for (let i = 0; i < this.stylizedExplosions.length; i++) {
      const fx = this.stylizedExplosions[i];
      fx.update(dt);
      if (fx.isFinished) {
        this.root.remove(fx.root);
        fx.dispose();
      } else {
        survivingExplosions.push(fx);
      }
    }
    this.stylizedExplosions = survivingExplosions;

    if (!logic) {
      this.hideLiveTelegraphs();
      this.syncMissiles([], dt, GAME_CONFIG.boss.muzzleHeight);
      this.syncArtillery([]);
      this.syncElectricPools([], dt);
      return;
    }

    this.syncMissiles(logic.missiles, dt, logic.projectileOriginY);
    this.syncArtillery(logic.artilleryTargets);
    this.syncElectricPools(logic.electricPools, dt);
    this.syncGoldLaser(logic, dt);
    this.syncCarpetBomb(logic);
  }

  private hideLiveTelegraphs(): void {
    this.laserTelegraphGroup.visible = false;
    this.laserBeamGroup.visible = false;
    this.carpetGroup.visible = false;
  }

  private syncMissiles(
    missiles: BossLogic['missiles'],
    dt: number,
    muzzleY: number
  ): void {
    const mCfg = GAME_CONFIG.boss.attack1HomingMissile;
    const aliveIds = new Set<number>();

    for (let i = 0; i < missiles.length; i++) {
      const m = missiles[i];
      if (!m || !m.isAlive) {
        continue;
      }
      aliveIds.add(m.id);

      let slot = this.missileSlots.get(m.id);
      if (!slot) {
        const rocket = buildRocketVisual('boss_gold');
        rocket.group.scale.setScalar(mCfg.visualScale);
        this.root.add(rocket.group);
        slot = { rocket, trailTimer: 0 };
        this.missileSlots.set(m.id, slot);
      }

      const age = Math.max(0, m.maxLifetime - m.lifetimeRemaining);
      const dropT = Math.min(1, age / 0.35);
      const missileY = muzzleY + (mCfg.flightHeight - muzzleY) * dropT;

      slot.rocket.group.position.set(m.x, missileY, m.z);
      slot.rocket.group.rotation.set(0, m.angle, 0);

      // Roaring golden supersonic jet exhaust flicker
      const pulseZ = 0.9 + 0.3 * Math.sin(this.elapsed * 38 + m.id);
      const pulseW = 0.94 + 0.1 * Math.cos(this.elapsed * 28 + m.id);
      slot.rocket.jetGroup.scale.set(pulseW, pulseW, pulseZ);

      if (m.lifetimeRemaining < 1.0) {
        const flash = Math.sin(this.elapsed * 40) > 0;
        slot.rocket.noseMat.emissive.setHex(flash ? 0xffffff : mCfg.jetMidColor);
        slot.rocket.noseMat.emissiveIntensity = flash ? 1.4 : 0.75;
      } else {
        slot.rocket.noseMat.emissive.setHex(mCfg.jetMidColor);
        slot.rocket.noseMat.emissiveIntensity = 0.72;
      }

      // Emit billowing dark charcoal smoke clouds + glittering radiant gold embers along trajectory
      slot.trailTimer -= dt;
      if (slot.trailTimer <= 0) {
        slot.trailTimer = 0.042;
        const sinA = Math.sin(m.angle);
        const cosA = Math.cos(m.angle);
        const tailDist = slot.rocket.nozzleOffsetZ * mCfg.visualScale + 0.55;
        const backX = m.x - sinA * tailDist;
        const backZ = m.z - cosA * tailDist;
        this.spawnBossRocketSmokeCluster(
          backX,
          missileY,
          backZ,
          -sinA,
          -cosA,
          mCfg.visualScale
        );

        // Scatter 4 bright golden spark embers glittering inside the dark smoke wake
        for (let s = 0; s < 4; s++) {
          this.sparksPool.emit(
            backX + (Math.random() - 0.5) * 0.65,
            missileY + (Math.random() - 0.5) * 0.45,
            backZ + (Math.random() - 0.5) * 0.65,
            -sinA * (3.2 + Math.random() * 2.8) + (Math.random() - 0.5) * 2.6,
            0.9 + Math.random() * 2.1,
            -cosA * (3.2 + Math.random() * 2.8) + (Math.random() - 0.5) * 2.6,
            0.85
          );
        }
      }
    }

    const toRemove: number[] = [];
    this.missileSlots.forEach((_slot, id) => {
      if (!aliveIds.has(id)) {
        toRemove.push(id);
      }
    });
    for (let i = 0; i < toRemove.length; i++) {
      const id = toRemove[i];
      const slot = this.missileSlots.get(id);
      if (slot) {
        this.root.remove(slot.rocket.group);
        slot.rocket.dispose();
        this.missileSlots.delete(id);
      }
    }
  }

  private syncArtillery(targets: BossLogic['artilleryTargets']): void {
    const aliveIds = new Set<number>();

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || t.detonated) {
        continue;
      }
      aliveIds.add(t.id);

      let slot = this.artillerySlots.get(t.id);
      if (!slot) {
        const group = new THREE.Group();
        const borderMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.94,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const borderMesh = new THREE.Mesh(sharedUnitRingGeo, borderMat);
        borderMesh.scale.setScalar(t.radius);
        borderMesh.position.y = 0.068;

        const baseMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const baseMesh = new THREE.Mesh(sharedUnitDiscGeo, baseMat);
        baseMesh.scale.setScalar(t.radius);
        baseMesh.position.y = 0.056;

        const fillMat = new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.44,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const fillMesh = new THREE.Mesh(sharedUnitDiscGeo, fillMat);
        fillMesh.position.y = 0.062;
        fillMesh.scale.setScalar(0.01);

        const dropMat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const dropMesh = new THREE.Mesh(sharedDropBoltGeo, dropMat);
        dropMesh.visible = false;

        group.add(baseMesh, fillMesh, borderMesh, dropMesh);
        group.position.set(t.x, 0, t.z);
        this.root.add(group);
        slot = { group, borderMat, baseMat, fillMesh, fillMat, dropMesh, dropMat };
        this.artillerySlots.set(t.id, slot);
      }

      const progress = Math.max(0.01, Math.min(1, t.elapsed / t.fillDuration));
      slot.fillMesh.scale.setScalar(t.radius * progress);
      slot.fillMat.opacity = 0.28 + 0.36 * progress;

      if (progress > 0.78) {
        const dropT = (progress - 0.78) / 0.22;
        slot.dropMesh.visible = true;
        slot.dropMesh.position.y = (1 - dropT) * 14 + 3.5;
        slot.dropMat.opacity = 0.92 * dropT;
        slot.borderMat.color.setHex(0xffe4e6);
      } else {
        slot.dropMesh.visible = false;
        slot.borderMat.color.setHex(0xef4444);
      }
    }

    const toRemove: number[] = [];
    this.artillerySlots.forEach((_slot, id) => {
      if (!aliveIds.has(id)) {
        toRemove.push(id);
      }
    });
    for (let i = 0; i < toRemove.length; i++) {
      const id = toRemove[i];
      const slot = this.artillerySlots.get(id);
      if (slot) {
        this.root.remove(slot.group);
        slot.borderMat.dispose();
        slot.baseMat.dispose();
        slot.fillMat.dispose();
        slot.dropMat.dispose();
        this.artillerySlots.delete(id);
      }
    }
  }

  /**
   * Renders Attack 2 Borderless Ground Static Electric Pools (zero circle stroke/outline):
   * - Active (0..3s): soft feathered radial floor glow + stylized anime electric arc sprites & sparks inside radius.
   * - Safe Fade (3..4s): stops crackling immediately, gently contracts & fades 1->0 with 0 damage.
   */
  private syncElectricPools(
    pools: readonly BossElectricPoolState[],
    dt: number
  ): void {
    const pCfg = GAME_CONFIG.boss.attack2Artillery.electricPool;
    const aliveIds = new Set<number>();

    for (let i = 0; i < pools.length; i++) {
      const pool = pools[i];
      if (!pool) {
        continue;
      }
      aliveIds.add(pool.id);

      let slot = this.electricPoolSlots.get(pool.id);
      if (!slot) {
        const group = new THREE.Group();

        const discMat = new THREE.MeshBasicMaterial({
          map: sharedElectricPoolTex,
          color: 0xffffff,
          transparent: true,
          opacity: pCfg.discOpacity,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const discMesh = new THREE.Mesh(sharedUnitDiscGeo, discMat);
        discMesh.position.y = 0.052;
        discMesh.scale.setScalar(pool.radius);

        const goldCount = Math.max(2, Math.ceil(pCfg.arcCount * 0.6));
        const cyanCount = Math.max(1, pCfg.arcCount - goldCount);
        const goldArcs = new StylizedElectricSpriteCluster({
          count: goldCount,
          glowColor: pCfg.glowColor,
          coreColor: pCfg.coreColor,
          opacity: 0.94,
          blending: THREE.AdditiveBlending,
          renderOrder: 6,
        });
        const cyanArcs = new StylizedElectricSpriteCluster({
          count: cyanCount,
          glowColor: pCfg.accentColor,
          coreColor: pCfg.coreColor,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          renderOrder: 6,
        });

        group.add(discMesh, goldArcs.root, cyanArcs.root);
        group.position.set(pool.x, 0, pool.z);
        this.root.add(group);
        slot = {
          group,
          discMesh,
          discMat,
          goldArcs,
          cyanArcs,
          arcTimer: 0,
          sparkTimer: Math.random() * 0.16,
        };
        this.electricPoolSlots.set(pool.id, slot);
      }

      if (pool.isActiveDamage) {
        const pulse = 0.86 + 0.14 * Math.sin(this.elapsed * 14 + pool.id);
        slot.discMesh.scale.setScalar(pool.radius * (0.97 + 0.03 * pulse));
        slot.discMat.opacity = pCfg.discOpacity * pulse;

        slot.goldArcs.root.visible = true;
        slot.cyanArcs.root.visible = true;
        slot.goldArcs.setOpacityMultiplier(0.9 + 0.1 * pulse);
        slot.cyanArcs.setOpacityMultiplier(0.85 + 0.15 * pulse);

        slot.arcTimer -= dt;
        if (slot.arcTimer <= 0) {
          slot.arcTimer = pCfg.arcRefreshInterval;
          this.refreshPoolStylizedArcs(slot, pool.radius);
        }

        // Small crisp sparks popping inside the active static electric pool
        slot.sparkTimer -= dt;
        if (slot.sparkTimer <= 0) {
          slot.sparkTimer = 0.16 + Math.random() * 0.14;
          const a = Math.random() * Math.PI * 2;
          const r = pool.radius * (0.25 + Math.random() * 0.65);
          this.sparksPool.emit(
            pool.x + Math.cos(a) * r,
            0.14,
            pool.z + Math.sin(a) * r,
            Math.cos(a) * (1.2 + Math.random() * 1.4),
            2.2 + Math.random() * 1.6,
            Math.sin(a) * (1.2 + Math.random() * 1.4),
            0.5
          );
        }
      } else {
        // Phase 2 (3.0s -> 4.0s): Safe fade-out — stop arcs immediately, shrink & fade 1 -> 0
        const alpha = Math.max(0, Math.min(1, pool.fadeAlpha));
        const shrinkScale = pool.radius * (0.86 + 0.14 * alpha);
        slot.goldArcs.root.visible = false;
        slot.cyanArcs.root.visible = false;
        slot.discMesh.scale.setScalar(shrinkScale);
        slot.discMat.opacity = pCfg.discOpacity * alpha;
      }
    }

    const toRemove: number[] = [];
    this.electricPoolSlots.forEach((_slot, id) => {
      if (!aliveIds.has(id)) {
        toRemove.push(id);
      }
    });
    for (let i = 0; i < toRemove.length; i++) {
      const id = toRemove[i];
      const slot = this.electricPoolSlots.get(id);
      if (slot) {
        this.root.remove(slot.group);
        slot.discMat.dispose();
        slot.goldArcs.dispose();
        slot.cyanArcs.dispose();
        this.electricPoolSlots.delete(id);
      }
    }
  }

  private refreshPoolStylizedArcs(slot: ElectricPoolVisualSlot, radius: number): void {
    slot.goldArcs.randomizeFrames();
    slot.cyanArcs.randomizeFrames();

    const layoutCluster = (cluster: StylizedElectricSpriteCluster): void => {
      const count = cluster.slots.length;
      for (let i = 0; i < count; i++) {
        const entry = cluster.slots[i];
        const angle = (i / count) * Math.PI * 2 + Math.random() * 1.6;
        const dist = radius * (0.12 + Math.random() * 0.44);
        const sz = radius * (0.58 + Math.random() * 0.42);
        const flipX = Math.random() < 0.5 ? -1 : 1;
        const flipY = Math.random() < 0.5 ? -1 : 1;
        entry.mesh.position.set(
          Math.cos(angle) * dist,
          0.08 + Math.random() * 0.14,
          Math.sin(angle) * dist
        );
        // Lay flat across the ground with slight energetic tilt so curves read crisply from isometric camera
        entry.mesh.rotation.set(
          -Math.PI * 0.5 + (Math.random() - 0.5) * 0.28,
          (Math.random() - 0.5) * 0.22,
          Math.random() * Math.PI * 2
        );
        entry.mesh.scale.set(sz * flipX, sz * flipY, 1);
      }
    };

    layoutCluster(slot.goldArcs);
    layoutCluster(slot.cyanArcs);
  }

  private syncGoldLaser(logic: BossLogic, dt: number): void {
    const laser = logic.goldLaser;
    if (!laser.active) {
      this.laserTelegraphGroup.visible = false;
      this.laserBeamGroup.visible = false;
      return;
    }

    if (laser.isCharging) {
      this.laserTelegraphGroup.visible = true;
      this.laserBeamGroup.visible = false;

      this.laserTelegraphGroup.position.set(laser.originX, 0, laser.originZ);
      this.laserTelegraphGroup.rotation.set(0, laser.angle, 0);

      const w = laser.width;
      const len = laser.length;
      const p = Math.max(0.02, laser.chargeProgress);

      this.laserTeleBgMesh.scale.set(w, 1, len);
      this.laserTeleBgMesh.position.z = len * 0.5;

      this.laserTeleFillMesh.scale.set(w * 0.9, 1, len * p);
      this.laserTeleFillMesh.position.z = len * p * 0.5;

      const edgeW = 0.18;
      this.laserTeleEdgeL.scale.set(edgeW, 1, len);
      this.laserTeleEdgeL.position.set(-w * 0.5, 0.072, len * 0.5);
      this.laserTeleEdgeR.scale.set(edgeW, 1, len);
      this.laserTeleEdgeR.position.set(w * 0.5, 0.072, len * 0.5);

      if (laser.isLocked) {
        const flash = Math.sin(this.elapsed * 42) > 0;
        this.laserTeleEdgeMat.color.setHex(flash ? 0xffffff : 0xff2222);
        this.laserTeleBgMat.opacity = 0.42;
        this.laserTeleFillMat.opacity = 0.66;
      } else {
        this.laserTeleEdgeMat.color.setHex(0xff6b6b);
        this.laserTeleBgMat.opacity = 0.28;
        this.laserTeleFillMat.opacity = 0.42;
      }
      return;
    }

    if (laser.isFiring) {
      this.laserTelegraphGroup.visible = false;
      this.laserBeamGroup.visible = true;

      const y = logic.laserOriginY;
      this.laserBeamGroup.position.set(laser.originX, y, laser.originZ);
      this.laserBeamGroup.rotation.set(0, laser.angle, 0);

      const len = laser.length;
      const fadeOut =
        laser.fireProgress > 0.78
          ? Math.max(0, 1 - (laser.fireProgress - 0.78) / 0.22)
          : 1;
      // 1:1 visual-to-hitbox width alignment (outermost glow aura matches laser.halfWidth strictly)
      const pulse = 0.96 + 0.04 * Math.sin(this.elapsed * 45);
      const hitboxHalfW = laser.halfWidth * pulse * (0.35 + 0.65 * fadeOut);
      const coreScale = hitboxHalfW; // sharedLaserCoreGeo radius 0.42 -> 0.42 * halfWidth
      const shellScale = hitboxHalfW * 0.78; // sharedLaserShellGeo radius 1.0 -> 0.78 * halfWidth
      const auraScale = hitboxHalfW / 1.38; // sharedLaserAuraGeo radius 1.38 -> exact 1.00 * halfWidth

      this.laserCoreMesh.scale.set(coreScale, coreScale, len);
      this.laserCoreMesh.position.z = len * 0.5;
      this.laserCoreMat.opacity = 0.98 * fadeOut;

      this.laserShellMesh.scale.set(shellScale, shellScale, len);
      this.laserShellMesh.position.z = len * 0.5;
      this.laserShellMat.opacity = 0.72 * fadeOut;

      this.laserAuraMesh.scale.set(auraScale, auraScale, len);
      this.laserAuraMesh.position.z = len * 0.5;
      this.laserAuraMat.opacity = 0.28 * fadeOut;

      // Soft rounded glowing spheres capping origin and far impact end (strictly within 1:1 hitbox width)
      this.laserMuzzleCap.position.set(0, 0, 0);
      this.laserMuzzleCap.scale.setScalar(hitboxHalfW * 0.92);
      this.laserEndCap.position.set(0, 0, len);
      this.laserEndCap.scale.setScalar(hitboxHalfW * 0.85);
      this.laserCapMat.opacity = 0.9 * fadeOut;

      // Soft radial gradient compression rings pulsing out from muzzle
      const rPhaseA = (this.elapsed * 5.0) % 1;
      const rPhaseB = (rPhaseA + 0.5) % 1;
      this.laserRingA.position.z = 0.2 + rPhaseA * 6.0;
      this.laserRingA.scale.setScalar((hitboxHalfW * 0.85 + rPhaseA * hitboxHalfW * 0.65) * fadeOut);
      this.laserRingB.position.z = 0.2 + rPhaseB * 6.0;
      this.laserRingB.scale.setScalar((hitboxHalfW * 0.85 + rPhaseB * hitboxHalfW * 0.65) * fadeOut);
      this.laserRingMat.opacity = 0.86 * fadeOut;

      // Continuous sparks spraying from muzzle + scorching along the laser ground sweep
      this.laserSparkTimer -= dt;
      if (this.laserSparkTimer <= 0 && fadeOut > 0.15) {
        this.laserSparkTimer = 0.04;
        const sinA = Math.sin(laser.angle);
        const cosA = Math.cos(laser.angle);
        const perpX = -cosA;
        const perpZ = sinA;

        // Muzzle spray sparks
        for (let s = 0; s < 3; s++) {
          const side = (Math.random() - 0.5) * 2;
          this.sparksPool.emit(
            laser.originX + perpX * side * 0.5,
            y + (Math.random() - 0.5) * 0.5,
            laser.originZ + perpZ * side * 0.5,
            sinA * (6 + Math.random() * 5) + perpX * side * (4 + Math.random() * 3),
            2 + Math.random() * 3.5,
            cosA * (6 + Math.random() * 5) + perpZ * side * (4 + Math.random() * 3),
            1.0
          );
        }

        // Ground scorch sparks leaping along beam line
        for (let g = 0; g < 3; g++) {
          const dist = 2 + Math.random() * (len - 4);
          const side = Math.random() < 0.5 ? -1 : 1;
          const gx = laser.originX + sinA * dist + perpX * side * (laser.halfWidth * 0.65);
          const gz = laser.originZ + cosA * dist + perpZ * side * (laser.halfWidth * 0.65);
          this.sparksPool.emit(
            gx,
            0.18,
            gz,
            perpX * side * (3 + Math.random() * 3.5) + sinA * 2.5,
            4.5 + Math.random() * 4.0,
            perpZ * side * (3 + Math.random() * 3.5) + cosA * 2.5,
            0.9
          );
        }
      }

      this.laserArcTimer -= dt;
      if (this.laserArcTimer <= 0) {
        this.laserArcTimer = 0.05;
        this.laserLightning.setOpacityMultiplier(fadeOut);
        this.laserLightning.beginFrame();
        for (let b = 0; b < 3; b++) {
          const a = (b / 3) * Math.PI * 2 + this.elapsed * 6;
          const r = hitboxHalfW * 0.78;
          const ptCount = fillJaggedLinePoints(
            this.laserScratch,
            Math.cos(a) * r,
            Math.sin(a) * r,
            0.15,
            Math.cos(a + 1.8) * r,
            Math.sin(a + 1.8) * r,
            len * 0.96,
            8,
            0.38,
            0.38,
            -2
          );
          this.laserLightning.addPolylineBolt(
            this.laserScratch,
            ptCount,
            0.045,
            0.1,
            1,
            0.95,
            0.28,
            -2
          );
        }
        this.laserLightning.endFrame();
      }
    }
  }

  private syncCarpetBomb(logic: BossLogic): void {
    const carpet = logic.carpetBomb;
    if (!carpet.active) {
      this.carpetGroup.visible = false;
      return;
    }

    this.carpetGroup.visible = true;
    this.carpetGroup.position.set(carpet.centerX, 0, carpet.centerZ);
    this.carpetGroup.rotation.set(0, carpet.angle, 0);

    const w = carpet.width;
    const len = carpet.length;
    const edgeW = 0.26;

    this.carpetBgMesh.scale.set(w, 1, len);
    this.carpetEdgeL.scale.set(edgeW, 1, len);
    this.carpetEdgeL.position.set(-w * 0.5, 0.072, 0);
    this.carpetEdgeR.scale.set(edgeW, 1, len);
    this.carpetEdgeR.position.set(w * 0.5, 0.072, 0);

    if (carpet.isCharging) {
      const p = Math.max(0.02, carpet.chargeProgress);
      this.carpetFillMesh.visible = true;
      this.carpetFillMesh.scale.set(w * p, 1, len);
      this.carpetBgMat.opacity = 0.24;
      this.carpetFillMat.opacity = 0.26 + 0.34 * p;
      const flash = p > 0.72 && Math.sin(this.elapsed * 38) > 0;
      this.carpetEdgeMat.color.setHex(flash ? 0xffffff : 0xff4444);
      this.carpetEdgeMat.opacity = 0.92;
    } else if (carpet.isDetonating) {
      const fade = Math.max(0, 1 - carpet.detonationProgress);
      this.carpetFillMesh.visible = true;
      this.carpetFillMesh.scale.set(w, 1, len);
      this.carpetBgMat.opacity = 0.22 * fade;
      this.carpetFillMat.opacity = 0.42 * fade;
      this.carpetEdgeMat.color.setHex(0xfacc15);
      this.carpetEdgeMat.opacity = 0.85 * fade;
    }
  }

  private spawnBossRocketSmokeCluster(
    x: number,
    y: number,
    z: number,
    backDirX: number,
    backDirZ: number,
    rocketScale: number
  ): void {
    const mCfg = GAME_CONFIG.boss.attack1HomingMissile;
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const smokeMatA = new THREE.MeshBasicMaterial({
      color: mCfg.smokeColor,
      transparent: true,
      opacity: 0.66,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const smokeMatB = new THREE.MeshBasicMaterial({
      color: mCfg.smokeAltColor,
      transparent: true,
      opacity: 0.56,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const coreGlowMat = new THREE.MeshBasicMaterial({
      color: mCfg.jetMidColor,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const coreGlow = new THREE.Mesh(sharedRocketSmokeGeo, coreGlowMat);
    coreGlow.renderOrder = 4;
    coreGlow.scale.setScalar(0.55 * rocketScale);
    group.add(coreGlow);

    const puffs: Array<{
      mesh: THREE.Mesh;
      vx: number;
      vy: number;
      vz: number;
      baseScale: number;
    }> = [];
    const puffScaleMul = 0.45 * rocketScale;
    for (let i = 0; i < 3; i++) {
      const mat = i % 2 === 0 ? smokeMatA : smokeMatB;
      const mesh = new THREE.Mesh(sharedRocketSmokeGeo, mat);
      mesh.renderOrder = 2;
      const ang = (i / 3) * Math.PI * 2 + Math.random() * 0.9;
      const spread = 0.25 * rocketScale;
      mesh.position.set(
        Math.cos(ang) * spread,
        (Math.random() - 0.5) * 0.22 * rocketScale,
        Math.sin(ang) * spread
      );
      const baseScale = puffScaleMul * (0.8 + Math.random() * 0.45);
      mesh.scale.setScalar(baseScale);
      group.add(mesh);
      puffs.push({
        mesh,
        vx: backDirX * 1.1 + Math.cos(ang) * (0.7 + Math.random() * 0.6),
        vy: 0.45 + Math.random() * 0.55,
        vz: backDirZ * 1.1 + Math.sin(ang) * (0.7 + Math.random() * 0.6),
        baseScale,
      });
    }

    this.root.add(group);

    this.transientBursts.push({
      group,
      age: 0,
      duration: 0.52,
      update: (t, dt) => {
        if (t < 0.28) {
          const ft = t / 0.28;
          coreGlow.visible = true;
          coreGlowMat.opacity = 0.85 * (1 - ft);
          coreGlow.scale.setScalar(0.55 * rocketScale * (1 - ft * 0.7));
        } else {
          coreGlow.visible = false;
        }

        const fade = Math.pow(1 - t, 1.35);
        smokeMatA.opacity = 0.66 * fade;
        smokeMatB.opacity = 0.56 * fade;
        for (let i = 0; i < puffs.length; i++) {
          const pf = puffs[i];
          pf.mesh.position.x += pf.vx * dt;
          pf.mesh.position.y += pf.vy * dt;
          pf.mesh.position.z += pf.vz * dt;
          pf.mesh.scale.setScalar(pf.baseScale * (1 + t * 1.95));
        }
      },
      dispose: () => {
        smokeMatA.dispose();
        smokeMatB.dispose();
        coreGlowMat.dispose();
      },
    });
  }

  private spawnBurst(ev: BossBurstEvent, muzzleY: number): void {
    if (ev.kind === 'missile_launch') {
      this.spawnSoftShockwave(
        ev.x,
        muzzleY,
        ev.z,
        3.4,
        0xfef08a,
        0.28
      );
      // Backward spray of crisp sparks on missile launch
      const a = ev.angle ?? 0;
      const backX = -Math.sin(a);
      const backZ = -Math.cos(a);
      for (let i = 0; i < 12; i++) {
        const spread = (Math.random() - 0.5) * 1.4;
        const spd = 4.5 + Math.random() * 5.0;
        const sx = backX * Math.cos(spread) - backZ * Math.sin(spread);
        const sz = backX * Math.sin(spread) + backZ * Math.cos(spread);
        this.sparksPool.emit(
          ev.x,
          muzzleY,
          ev.z,
          sx * spd,
          1.5 + Math.random() * 3.5,
          sz * spd,
          1.0
        );
      }
      return;
    }

    const baseRadius = GAME_CONFIG.stylizedExplosion.baseRadius;

    if (
      ev.kind === 'missile_explode' ||
      ev.kind === 'artillery_impact' ||
      ev.kind === 'boss_death_mini'
    ) {
      const fx = spawnStylizedExplosion(
        { x: ev.x, z: ev.z },
        ev.radius / baseRadius,
        this.root
      );
      this.stylizedExplosions.push(fx);
      return;
    }

    if (ev.kind === 'carpet_burst') {
      const scale =
        (ev.radius * GAME_CONFIG.boss.attack4CarpetBomb.impactVfxRadiusScale) /
        baseRadius;
      const fx = spawnStylizedExplosion({ x: ev.x, z: ev.z }, scale, this.root);
      this.stylizedExplosions.push(fx);
      return;
    }

    if (ev.kind === 'boss_death_final') {
      const scale =
        (ev.radius / baseRadius) * GAME_CONFIG.stylizedExplosion.bossFinalScaleBoost;
      const fx = spawnStylizedExplosion({ x: ev.x, z: ev.z }, scale, this.root);
      this.stylizedExplosions.push(fx);
      return;
    }
  }

  private spawnSoftShockwave(
    x: number,
    y: number,
    z: number,
    maxRadius: number,
    colorHex: number,
    duration: number
  ): void {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      map: sharedSoftShockRingTex,
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(sharedUnitDiscGeo, mat);
    group.add(ring);
    group.position.set(x, y, z);
    this.root.add(group);

    this.transientBursts.push({
      group,
      age: 0,
      duration,
      update: (t) => {
        const ease = 1 - Math.pow(1 - t, 2.6);
        ring.scale.setScalar(0.4 + maxRadius * ease);
        mat.opacity = 0.92 * Math.pow(1 - t, 1.7);
      },
      dispose: () => mat.dispose(),
    });
  }

  public clear(): void {
    this.hideLiveTelegraphs();
    this.sparksPool.clear();
    this.syncMissiles([], 0, GAME_CONFIG.boss.muzzleHeight);
    this.syncArtillery([]);
    this.syncElectricPools([], 0);
    for (let i = 0; i < this.transientBursts.length; i++) {
      this.root.remove(this.transientBursts[i].group);
      this.transientBursts[i].dispose();
    }
    this.transientBursts = [];
    for (let i = 0; i < this.stylizedExplosions.length; i++) {
      this.root.remove(this.stylizedExplosions[i].root);
      this.stylizedExplosions[i].dispose();
    }
    this.stylizedExplosions = [];
  }

  public dispose(): void {
    this.clear();
    this.sparksPool.dispose();
    this.laserTeleBgMat.dispose();
    this.laserTeleFillMat.dispose();
    this.laserTeleEdgeMat.dispose();
    this.laserCoreMat.dispose();
    this.laserShellMat.dispose();
    this.laserAuraMat.dispose();
    this.laserCapMat.dispose();
    this.laserRingMat.dispose();
    this.laserLightning.dispose();
    this.carpetBgMat.dispose();
    this.carpetFillMat.dispose();
    this.carpetEdgeMat.dispose();
  }
}
