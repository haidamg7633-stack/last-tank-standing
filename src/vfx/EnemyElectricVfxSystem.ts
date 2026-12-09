import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { BaseEnemyLogic } from '../entities/enemy/EnemyLogic';
import { RangedEnemyLogic } from '../entities/enemy/RangedEnemyLogic';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from './LightningBoltRenderer';

const MAX_BOLT_SEGMENTS = 5;

/**
 * High-performance batched static-electricity VFX for all 3 enemy archetypes
 * (inspired by Assault 3 `spd-03` armor static):
 * - `quai-01` (melee): bright orange arcs (`#f97316` / `#fb923c`, AdditiveBlending).
 * - `quai-02` (ranged): vibrant purple arcs (`#a855f7` / `#c084fc`, AdditiveBlending),
 *   intensifying with extra arcs during its 1.0s charge-up before firing.
 * - `quai-03` (charger): deep blue-black core (`#0f172a`) framed by a crisp deep-blue rim
 *   (`#1d4ed8` / `#3b82f6`) using `NormalBlending` so dark energy reads sharply over the floor.
 *
 * Renders the entire horde (up to 80 enemies) in only 9 total draw calls with zero per-enemy
 * geometry/material allocations.
 */
export class EnemyElectricVfxSystem {
  public readonly root = new THREE.Group();

  private readonly meleeBatch: LightningBoltBatch;
  private readonly rangedBatch: LightningBoltBatch;
  private readonly chargerBatch: LightningBoltBatch;

  private readonly scratchPoints: BoltPoint3[] = [];
  private meleeTimer = 0;
  private rangedTimer = 0;
  private chargerTimer = 0;

  constructor() {
    const mCfg = GAME_CONFIG.enemy.electricVfx;
    const rCfg = GAME_CONFIG.rangedEnemy.electricVfx;
    const cCfg = GAME_CONFIG.chargerEnemy.electricVfx;

    const maxMelee = GAME_CONFIG.enemy.maxActiveEnemies;
    const maxRanged = GAME_CONFIG.rangedEnemy.maxActive + 2;
    const maxCharger = GAME_CONFIG.chargerEnemy.maxActive + 2;

    this.meleeBatch = new LightningBoltBatch({
      maxCoreSegments: maxMelee * mCfg.boltCount * (mCfg.segments + 3),
      maxBranchSegments: maxMelee * mCfg.boltCount * 3,
      coreColor: mCfg.coreColor,
      sheathColor: mCfg.sheathColor,
      branchColor: mCfg.branchColor,
      coreOpacity: mCfg.coreOpacity,
      sheathOpacity: mCfg.sheathOpacity,
      branchOpacity: mCfg.branchOpacity,
      blending: THREE.AdditiveBlending,
    });
    this.meleeBatch.setOpacityMultiplier(mCfg.opacityMultiplier);

    this.rangedBatch = new LightningBoltBatch({
      maxCoreSegments:
        maxRanged * (rCfg.boltCount + rCfg.chargeBonusBolts) * (rCfg.segments + 3),
      maxBranchSegments:
        maxRanged * (rCfg.boltCount + rCfg.chargeBonusBolts) * 3,
      coreColor: rCfg.coreColor,
      sheathColor: rCfg.sheathColor,
      branchColor: rCfg.branchColor,
      coreOpacity: rCfg.coreOpacity,
      sheathOpacity: rCfg.sheathOpacity,
      branchOpacity: rCfg.branchOpacity,
      blending: THREE.AdditiveBlending,
    });
    this.rangedBatch.setOpacityMultiplier(rCfg.opacityMultiplier);

    this.chargerBatch = new LightningBoltBatch({
      maxCoreSegments: maxCharger * cCfg.boltCount * (cCfg.segments + 3),
      maxBranchSegments: maxCharger * cCfg.boltCount * 3,
      coreColor: cCfg.coreColor,
      sheathColor: cCfg.sheathColor,
      branchColor: cCfg.branchColor,
      coreOpacity: cCfg.coreOpacity,
      sheathOpacity: cCfg.sheathOpacity,
      branchOpacity: cCfg.branchOpacity,
      blending: THREE.NormalBlending,
    });
    this.chargerBatch.setOpacityMultiplier(cCfg.opacityMultiplier);

    this.root.add(
      this.meleeBatch.root,
      this.rangedBatch.root,
      this.chargerBatch.root
    );

    for (let i = 0; i <= MAX_BOLT_SEGMENTS; i++) {
      this.scratchPoints.push({ x: 0, y: 0, z: 0 });
    }
  }

  public update(enemies: readonly BaseEnemyLogic[], dt: number): void {
    const mCfg = GAME_CONFIG.enemy.electricVfx;
    const rCfg = GAME_CONFIG.rangedEnemy.electricVfx;
    const cCfg = GAME_CONFIG.chargerEnemy.electricVfx;

    this.meleeTimer -= dt;
    this.rangedTimer -= dt;
    this.chargerTimer -= dt;

    const refreshMelee = this.meleeTimer <= 0;
    const refreshRanged = this.rangedTimer <= 0;
    const refreshCharger = this.chargerTimer <= 0;

    if (!refreshMelee && !refreshRanged && !refreshCharger) {
      return;
    }

    if (refreshMelee) {
      this.meleeTimer = mCfg.refreshInterval;
      this.meleeBatch.beginFrame();
    }
    if (refreshRanged) {
      this.rangedTimer = rCfg.refreshInterval;
      this.rangedBatch.beginFrame();
    }
    if (refreshCharger) {
      this.chargerTimer = cCfg.refreshInterval;
      this.chargerBatch.beginFrame();
    }

    let anyRangedCharging = false;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy.isAlive) {
        continue;
      }

      if (enemy.kind === 'melee' && refreshMelee) {
        this.emitBodyArcs(
          this.meleeBatch,
          enemy.x,
          enemy.z,
          mCfg.boltCount,
          mCfg.segments,
          mCfg.radiusMin,
          mCfg.radiusMax,
          mCfg.heightMin,
          mCfg.heightMax,
          mCfg.coreHalfWidth,
          mCfg.sheathHalfWidth,
          1
        );
      } else if (enemy.kind === 'ranged' && refreshRanged) {
        const isCharging =
          enemy instanceof RangedEnemyLogic && enemy.isCharging;
        if (isCharging) {
          anyRangedCharging = true;
        }
        const boltCount = isCharging
          ? rCfg.boltCount + rCfg.chargeBonusBolts
          : rCfg.boltCount;
        this.emitBodyArcs(
          this.rangedBatch,
          enemy.x,
          enemy.z,
          boltCount,
          rCfg.segments,
          rCfg.radiusMin,
          rCfg.radiusMax,
          rCfg.heightMin,
          rCfg.heightMax,
          rCfg.coreHalfWidth * (isCharging ? 1.18 : 1),
          rCfg.sheathHalfWidth * (isCharging ? 1.22 : 1),
          1
        );
      } else if (enemy.kind === 'charger' && refreshCharger) {
        this.emitBodyArcs(
          this.chargerBatch,
          enemy.x,
          enemy.z,
          cCfg.boltCount,
          cCfg.segments,
          cCfg.radiusMin,
          cCfg.radiusMax,
          cCfg.heightMin,
          cCfg.heightMax,
          cCfg.coreHalfWidth,
          cCfg.sheathHalfWidth,
          1
        );
      }
    }

    if (refreshMelee) {
      this.meleeBatch.endFrame();
    }
    if (refreshRanged) {
      this.rangedBatch.setOpacityMultiplier(
        anyRangedCharging ? rCfg.chargeOpacityMultiplier : rCfg.opacityMultiplier
      );
      this.rangedBatch.endFrame();
    }
    if (refreshCharger) {
      this.chargerBatch.endFrame();
    }
  }

  private emitBodyArcs(
    batch: LightningBoltBatch,
    cx: number,
    cz: number,
    boltCount: number,
    segments: number,
    radiusMin: number,
    radiusMax: number,
    heightMin: number,
    heightMax: number,
    coreHalfWidth: number,
    sheathHalfWidth: number,
    branchesPerBolt: number
  ): void {
    const segs = Math.min(MAX_BOLT_SEGMENTS, Math.max(2, segments));
    for (let b = 0; b < boltCount; b++) {
      const a0 = Math.random() * Math.PI * 2;
      const a1 = a0 + (Math.random() > 0.5 ? 1 : -1) * (0.7 + Math.random() * 1.15);
      const r0 = radiusMin + Math.random() * (radiusMax - radiusMin);
      const r1 = radiusMin + Math.random() * (radiusMax - radiusMin);
      const y0 = heightMin + Math.random() * (heightMax - heightMin);
      const y1 = heightMin + Math.random() * (heightMax - heightMin);

      const count = fillJaggedLinePoints(
        this.scratchPoints,
        cx + Math.cos(a0) * r0,
        y0,
        cz + Math.sin(a0) * r0,
        cx + Math.cos(a1) * r1,
        y1,
        cz + Math.sin(a1) * r1,
        segs,
        0.16,
        0.13,
        0.08
      );

      batch.addPolylineBolt(
        this.scratchPoints,
        count,
        coreHalfWidth,
        sheathHalfWidth,
        branchesPerBolt,
        0.28,
        0.11,
        0.06
      );
    }
  }

  public clear(): void {
    this.meleeTimer = 0;
    this.rangedTimer = 0;
    this.chargerTimer = 0;
    this.meleeBatch.beginFrame();
    this.meleeBatch.endFrame();
    this.rangedBatch.beginFrame();
    this.rangedBatch.endFrame();
    this.chargerBatch.beginFrame();
    this.chargerBatch.endFrame();
  }

  public dispose(): void {
    this.meleeBatch.dispose();
    this.rangedBatch.dispose();
    this.chargerBatch.dispose();
  }
}
