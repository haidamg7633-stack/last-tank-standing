import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import { SYNERGY_CONFIG } from '../config/synergyConfig';
import { LaserShieldVfx, type LightningTargetXZ } from './LaserShieldVfx';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from './LightningBoltRenderer';
import { StylizedElectricSpriteCluster } from './StylizedElectricVfx';

export interface ArcSegment3D {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
}

const sharedRingGeo = new THREE.RingGeometry(0.76, 1.0, 48);
sharedRingGeo.rotateX(-Math.PI / 2);

const sharedInnerRingGeo = new THREE.RingGeometry(0.88, 0.96, 48);
sharedInnerRingGeo.rotateX(-Math.PI / 2);

const sharedParticleGeo = new THREE.OctahedronGeometry(0.08, 0);

interface BurstParticle {
  mesh: THREE.Mesh;
  velX: number;
  velY: number;
  velZ: number;
}

/**
 * Reusable additive ring-pulse + optional outward burst particle VFX:
 * Used for Shield Shatter (`def-02`), Dash Electric Blast (`Chiến Xa Xung Phong`),
 * Ghost Gunner snap-charge flash (`Pháo Thủ Bóng Ma`), and subtle heal/CD pulses.
 */
export class RingPulseVfx {
  public readonly root = new THREE.Group();

  private readonly outerRing: THREE.Mesh;
  private readonly innerRing: THREE.Mesh;
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly particles: BurstParticle[] = [];

  private readonly maxRadius: number;
  private readonly duration: number;
  private elapsed = 0;

  constructor(
    x: number,
    y: number,
    z: number,
    maxRadius: number,
    colorHex: number,
    duration = 0.34,
    particleCount = 0
  ) {
    this.maxRadius = maxRadius;
    this.duration = duration;
    this.root.position.set(x, y, z);

    this.outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.outerRing = new THREE.Mesh(sharedRingGeo, this.outerMat);
    this.innerRing = new THREE.Mesh(sharedInnerRingGeo, this.innerMat);
    this.innerRing.position.y = 0.015;
    this.root.add(this.outerRing, this.innerRing);

    for (let i = 0; i < particleCount; i++) {
      const mesh = new THREE.Mesh(
        sharedParticleGeo,
        i % 2 === 0 ? this.outerMat : this.innerMat
      );
      const angle = (i / Math.max(1, particleCount)) * Math.PI * 2 + Math.random() * 0.35;
      const spd = maxRadius * (1.8 + Math.random() * 1.4);
      mesh.position.set(Math.cos(angle) * 0.4, 0.35, Math.sin(angle) * 0.4);
      this.root.add(mesh);
      this.particles.push({
        mesh,
        velX: Math.cos(angle) * spd,
        velY: 1.4 + Math.random() * 2.2,
        velZ: Math.sin(angle) * spd,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const easeOut = 1 - Math.pow(1 - t, 3);
    const rem = 1 - t;

    const r = Math.max(0.25, this.maxRadius * (0.18 + 0.82 * easeOut));
    this.outerRing.scale.setScalar(r);
    this.innerRing.scale.setScalar(r * 0.92);

    this.outerMat.opacity = rem * 0.9;
    this.innerMat.opacity = rem * rem * 0.85;

    const drag = Math.pow(0.88, dt * 60);
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.mesh.position.x += p.velX * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.velY * dt);
      p.mesh.position.z += p.velZ * dt;
      p.velX *= drag;
      p.velY = p.velY * drag - 5.5 * dt;
      p.velZ *= drag;
      p.mesh.scale.setScalar(Math.max(0.1, rem * 1.35));
    }
  }

  public dispose(): void {
    this.outerMat.dispose();
    this.innerMat.dispose();
  }
}

/**
 * Short-lived tapered lightning arc burst reusing `LightningBoltBatch`:
 * Used for Chain Lightning jumps (`def-03` Breakthrough) and Dash Zap arcs (`Chiến Xa Xung Phong`).
 */
export class ElectricArcBurstVfx {
  public readonly root = new THREE.Group();

  private readonly batch: LightningBoltBatch;
  private readonly duration: number;
  private elapsed = 0;

  constructor(
    arcs: readonly ArcSegment3D[],
    sheathColor = 0x38bdf8,
    duration = 0.18,
    coreHalfWidth = 0.036,
    sheathHalfWidth = 0.088
  ) {
    this.duration = duration;
    const segsPerArc = 7;
    const branchesPerArc = 1;
    const maxCore = Math.max(1, arcs.length * (segsPerArc + branchesPerArc * 3));
    const maxBranch = Math.max(1, arcs.length * branchesPerArc * 3);

    this.batch = new LightningBoltBatch({
      maxCoreSegments: maxCore,
      maxBranchSegments: maxBranch,
      coreColor: 0xffffff,
      sheathColor,
      branchColor: 0xbae6fd,
      coreOpacity: 0.96,
      sheathOpacity: 0.52,
      branchOpacity: 0.78,
    });
    this.root.add(this.batch.root);

    const scratch: BoltPoint3[] = [];
    for (let i = 0; i <= segsPerArc; i++) {
      scratch.push({ x: 0, y: 0, z: 0 });
    }

    this.batch.beginFrame();
    for (let i = 0; i < arcs.length; i++) {
      const a = arcs[i];
      const dist = Math.hypot(a.bx - a.ax, a.bz - a.az) || 1;
      const count = fillJaggedLinePoints(
        scratch,
        a.ax,
        a.ay,
        a.az,
        a.bx,
        a.by,
        a.bz,
        segsPerArc,
        Math.min(0.65, dist * 0.15),
        0.28,
        0.08
      );
      this.batch.addPolylineBolt(
        scratch,
        count,
        coreHalfWidth,
        sheathHalfWidth,
        branchesPerArc,
        Math.min(1.1, 0.4 + dist * 0.14),
        0.22,
        0.06
      );
    }
    this.batch.endFrame();
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const rem = Math.max(0, 1 - this.elapsed / this.duration);
    this.batch.setOpacityMultiplier(rem * (0.4 + 0.6 * rem));
  }

  public dispose(): void {
    this.batch.dispose();
  }
}

/**
 * Annihilation Fortress Awakening (`Pháo Đài Hủy Diệt`) 4s 3D Electric Cage:
 * - Glowing `#38bdf8` perimeter floor ring + live zaps to enemies inside (`LaserShieldVfx`)
 * - 7 vertical zig-zag lightning pillars rising from `y = 0` to `y = 1.8m` around the perimeter,
 *   re-jittering randomly every `0.08s` like dancing plasma arcs
 * - Shrinks rapidly into the center when the 4s duration ends.
 */
export class StaticElectricZoneVfx {
  public readonly root = new THREE.Group();
  public readonly centerX: number;
  public readonly centerZ: number;
  public readonly radius: number;
  public readonly dps: number;

  private readonly shieldVfx: LaserShieldVfx;
  private readonly cageArcs: StylizedElectricSpriteCluster;
  private readonly pillarAngles: number[] = [];
  private readonly pillarHeight: number;
  private readonly pillarRefreshInterval: number;
  private pillarTimer = 0;

  private readonly duration: number;
  private readonly shrinkDuration: number;
  private elapsed = 0;
  private tickTimer = 0;

  constructor(
    centerX: number,
    centerZ: number,
    radius: number,
    duration: number,
    dps: number
  ) {
    const cageCfg = GAME_CONFIG.vfxEvolution.shockwave;
    this.centerX = centerX;
    this.centerZ = centerZ;
    this.radius = radius;
    this.duration = duration;
    this.dps = dps;
    this.shrinkDuration = SYNERGY_CONFIG.awakenings.annihilationFortress.zoneShrinkDuration;
    this.pillarHeight = cageCfg.cagePillarHeight;
    this.pillarRefreshInterval = cageCfg.cageRefreshInterval;

    this.root.position.set(centerX, 0, centerZ);
    this.shieldVfx = new LaserShieldVfx(radius);
    this.shieldVfx.setEnabled(true);
    this.root.add(this.shieldVfx.root);

    this.cageArcs = new StylizedElectricSpriteCluster({
      count: cageCfg.cagePillarCount,
      glowColor: cageCfg.cageColor,
      coreColor: 0xffffff,
      opacity: cageCfg.cagePillarOpacity,
      blending: THREE.AdditiveBlending,
      renderOrder: 6,
    });
    for (let p = 0; p < cageCfg.cagePillarCount; p++) {
      this.pillarAngles.push((p / cageCfg.cagePillarCount) * Math.PI * 2);
    }
    this.root.add(this.cageArcs.root);
    this.refreshCagePillars();
  }

  private refreshCagePillars(): void {
    this.cageArcs.randomizeFrames();
    for (let p = 0; p < this.cageArcs.slots.length; p++) {
      const slot = this.cageArcs.slots[p];
      const baseAngle = this.pillarAngles[p] + (Math.random() - 0.5) * 0.22;
      const bx = Math.cos(baseAngle) * this.radius;
      const bz = Math.sin(baseAngle) * this.radius;
      const w = 1.05 + Math.random() * 0.5;
      const h = this.pillarHeight * (0.9 + Math.random() * 0.25);
      const flipX = Math.random() < 0.5 ? -1 : 1;

      slot.mesh.position.set(bx, h * 0.5, bz);
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 0.25,
        -baseAngle + Math.PI * 0.5,
        (Math.random() - 0.5) * 0.35
      );
      slot.mesh.scale.set(w * flipX, h, 1);
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public step(
    dt: number,
    targetsInZone: readonly LightningTargetXZ[]
  ): boolean {
    this.elapsed += dt;
    this.shieldVfx.sync(this.centerX, this.centerZ, targetsInZone, dt);

    this.pillarTimer -= dt;
    if (this.pillarTimer <= 0) {
      this.pillarTimer = this.pillarRefreshInterval;
      this.refreshCagePillars();
    }

    const remaining = Math.max(0, this.duration - this.elapsed);
    if (remaining < this.shrinkDuration && this.shrinkDuration > 0) {
      const s = Math.max(0.01, remaining / this.shrinkDuration);
      this.root.scale.setScalar(s);
      this.cageArcs.setOpacityMultiplier(s);
    }

    if (this.elapsed >= this.duration) {
      return false;
    }

    this.tickTimer -= dt;
    if (this.tickTimer <= 0) {
      this.tickTimer += SYNERGY_CONFIG.awakenings.annihilationFortress.zoneTickInterval;
      return true;
    }
    return false;
  }

  public dispose(): void {
    this.shieldVfx.dispose();
    this.cageArcs.dispose();
  }
}
