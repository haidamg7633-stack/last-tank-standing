import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { BaseEnemyLogic } from '../entities/enemy/EnemyLogic';
import { ChargerEnemyLogic } from '../entities/enemy/ChargerEnemyLogic';

function createMiniSwirlArcGeometry(
  phaseOffset: number,
  radius: number,
  arcAngle: number,
  zSpan: number,
  halfWidth: number
): THREE.BufferGeometry {
  const segs = 10;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = phaseOffset + t * arcAngle;
    const r = radius * (0.9 + 0.16 * t);
    const z = (0.5 - t) * zSpan;
    const hw = halfWidth * (0.18 + 0.82 * Math.sin(t * Math.PI));

    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    const v0 = i * 2;
    const v1 = v0 + 1;

    positions[v0 * 3] = cx * 0.94;
    positions[v0 * 3 + 1] = cy * 0.94;
    positions[v0 * 3 + 2] = z + hw;

    positions[v1 * 3] = cx * 1.06;
    positions[v1 * 3 + 1] = cy * 1.06;
    positions[v1 * 3 + 2] = z - hw;

    if (i < segs) {
      const n0 = (i + 1) * 2;
      const n1 = n0 + 1;
      indices.push(v0, v1, n0, v1, n1, n0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

const sharedTrailRingGeo = new THREE.RingGeometry(0.76, 0.96, 24);
const sharedSwirlArcA = createMiniSwirlArcGeometry(0, 0.88, Math.PI * 0.82, 0.52, 0.085);
const sharedSwirlArcB = createMiniSwirlArcGeometry(Math.PI, 0.88, Math.PI * 0.82, 0.52, 0.085);

interface VortexTrailSegment {
  group: THREE.Group;
  spinInner: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  arcMat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  lifetime: number;
  spinAngle: number;
  spinDir: number;
}

const MAX_TRAIL_SEGMENTS = 48;

/**
 * Pooled world-space Short Vortex Dash Trail for `quai-03` during `CHARGE`:
 * - Spawns compact tilted translucent vortex rings + paired mini helical air ribbons right
 *   behind the charger's tail every ~0.032s.
 * - Lives only ~0.25s (~1.5–2x body length trailing behind the charger) while spinning around
 *   the dash axis, gently expanding outward, and dissipating rapidly to 0 opacity.
 * - Immediately stops spawning when `CHARGE` ends; cleans up cleanly on Restart / Menu / Dispose.
 */
export class ChargerDashVortexTrailVfx {
  public readonly root = new THREE.Group();

  private readonly pool: VortexTrailSegment[] = [];
  private readonly spawnTimerByEnemy = new Map<number, number>();
  private poolCursor = 0;

  constructor() {
    const cfg = GAME_CONFIG.chargerEnemy.dashTrailVfx;

    for (let i = 0; i < MAX_TRAIL_SEGMENTS; i++) {
      const group = new THREE.Group();
      const spinInner = new THREE.Group();

      const ringMat = new THREE.MeshBasicMaterial({
        color: cfg.primaryColor,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const arcMat = new THREE.MeshBasicMaterial({
        color: cfg.secondaryColor,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const ringMesh = new THREE.Mesh(sharedTrailRingGeo, ringMat);
      // Slight oblique tilt on the ring so the swirling wake feels dynamic from top-down camera
      ringMesh.rotation.x = 0.22;
      ringMesh.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.18;

      const arcA = new THREE.Mesh(sharedSwirlArcA, arcMat);
      const arcB = new THREE.Mesh(sharedSwirlArcB, arcMat);

      spinInner.add(ringMesh, arcA, arcB);
      group.add(spinInner);
      group.visible = false;
      this.root.add(group);

      this.pool.push({
        group,
        spinInner,
        ringMat,
        arcMat,
        active: false,
        age: 0,
        lifetime: cfg.lifetimeSec,
        spinAngle: 0,
        spinDir: 1,
      });
    }
  }

  public update(enemies: readonly BaseEnemyLogic[], dt: number): void {
    const cfg = GAME_CONFIG.chargerEnemy.dashTrailVfx;

    // 1. Spawn compact trailing vortex segments behind every actively dashing Charger
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (
        !enemy.isAlive ||
        !(enemy instanceof ChargerEnemyLogic) ||
        enemy.state !== 'CHARGE'
      ) {
        this.spawnTimerByEnemy.delete(enemy.id);
        continue;
      }

      let timer = (this.spawnTimerByEnemy.get(enemy.id) ?? 0) - dt;
      if (timer <= 0) {
        timer = cfg.spawnIntervalSec;
        this.spawnSegmentBehindCharger(enemy);
      }
      this.spawnTimerByEnemy.set(enemy.id, timer);
    }

    // 2. Advance spin, outward expansion, and fast fade-out on all active trail segments
    for (let i = 0; i < this.pool.length; i++) {
      const seg = this.pool[i];
      if (!seg.active) {
        continue;
      }

      seg.age += dt;
      if (seg.age >= seg.lifetime) {
        seg.active = false;
        seg.group.visible = false;
        continue;
      }

      const t = seg.age / seg.lifetime;
      const easeOut = 1 - Math.pow(1 - t, 2);
      const scale = cfg.startScale + (cfg.endScale - cfg.startScale) * easeOut;

      seg.spinAngle += seg.spinDir * cfg.spinSpeed * dt;
      seg.spinInner.rotation.z = seg.spinAngle;
      seg.group.scale.set(scale, scale, 0.9 + 0.35 * easeOut);

      const alpha = cfg.initialOpacity * Math.pow(1 - t, 1.8);
      seg.ringMat.opacity = alpha * 0.78;
      seg.arcMat.opacity = alpha;
    }
  }

  private spawnSegmentBehindCharger(charger: ChargerEnemyLogic): void {
    const cfg = GAME_CONFIG.chargerEnemy.dashTrailVfx;
    const seg = this.pool[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % this.pool.length;

    const sinY = Math.sin(charger.chargeAngle);
    const cosY = Math.cos(charger.chargeAngle);

    seg.group.position.set(
      charger.x - sinY * cfg.rearOffsetZ,
      cfg.heightY,
      charger.z - cosY * cfg.rearOffsetZ
    );
    seg.group.rotation.set(0, charger.chargeAngle, 0);
    seg.group.scale.setScalar(cfg.startScale);

    seg.spinAngle = Math.random() * Math.PI * 2;
    seg.spinDir = this.poolCursor % 2 === 0 ? 1 : -1;
    seg.spinInner.rotation.z = seg.spinAngle;

    seg.age = 0;
    seg.lifetime = cfg.lifetimeSec;
    seg.active = true;
    seg.ringMat.opacity = cfg.initialOpacity * 0.78;
    seg.arcMat.opacity = cfg.initialOpacity;
    seg.group.visible = true;
  }

  public clear(): void {
    this.spawnTimerByEnemy.clear();
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].active = false;
      this.pool[i].group.visible = false;
    }
  }

  public dispose(): void {
    this.clear();
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].ringMat.dispose();
      this.pool[i].arcMat.dispose();
    }
  }
}
