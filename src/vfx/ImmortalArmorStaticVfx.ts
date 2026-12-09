import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from './LightningBoltRenderer';

const STATIC_BOLT_SEGMENTS = 6;

/**
 * Assault 3 (`spd-03`) Immortality Armor Static VFX:
 * Active exclusively during the 3-second immortality window after dashing.
 * Reuses the tapered `LightningBoltBatch` at 50% intensity/density to crackle
 * lightly around the tank's armor shell without cluttering the silhouette.
 */
export class ImmortalArmorStaticVfx {
  public readonly root = new THREE.Group();

  private readonly lightningBatch: LightningBoltBatch;
  private readonly scratchPoints: BoltPoint3[] = [];
  private refreshTimer = 0;

  constructor() {
    const cfg = GAME_CONFIG.upgrades.assault3.immortalStatic;
    const forkSegs = cfg.boltCount * cfg.branchesPerBolt * 3;
    const maxCoreSegs = cfg.boltCount * STATIC_BOLT_SEGMENTS + forkSegs;

    this.lightningBatch = new LightningBoltBatch({
      maxCoreSegments: maxCoreSegs,
      maxBranchSegments: forkSegs,
      coreColor: cfg.coreColor,
      sheathColor: cfg.sheathColor,
      branchColor: cfg.branchColor,
      coreOpacity: 0.92,
      sheathOpacity: 0.56,
      branchOpacity: 0.8,
    });
    this.lightningBatch.setOpacityMultiplier(cfg.opacityMultiplier);
    this.root.add(this.lightningBatch.root);

    for (let i = 0; i <= STATIC_BOLT_SEGMENTS; i++) {
      this.scratchPoints.push({ x: 0, y: 0, z: 0 });
    }

    this.root.visible = false;
  }

  public sync(isImmortal: boolean, dt: number): void {
    this.root.visible = isImmortal;
    if (!isImmortal) {
      this.refreshTimer = 0;
      this.lightningBatch.beginFrame();
      this.lightningBatch.endFrame();
      return;
    }

    const cfg = GAME_CONFIG.upgrades.assault3.immortalStatic;
    this.refreshTimer -= dt;
    if (this.refreshTimer > 0) {
      return;
    }
    this.refreshTimer = cfg.refreshInterval;

    this.lightningBatch.setOpacityMultiplier(cfg.opacityMultiplier);
    this.lightningBatch.beginFrame();

    for (let i = 0; i < cfg.boltCount; i++) {
      const a0 = Math.random() * Math.PI * 2;
      const a1 = a0 + (Math.random() > 0.5 ? 1 : -1) * (0.75 + Math.random() * 1.15);
      const r0 =
        cfg.hullRadiusMin + Math.random() * (cfg.hullRadiusMax - cfg.hullRadiusMin);
      const r1 =
        cfg.hullRadiusMin + Math.random() * (cfg.hullRadiusMax - cfg.hullRadiusMin);
      const y0 = cfg.heightMin + Math.random() * (cfg.heightMax - cfg.heightMin);
      const y1 = cfg.heightMin + Math.random() * (cfg.heightMax - cfg.heightMin);

      const count = fillJaggedLinePoints(
        this.scratchPoints,
        Math.cos(a0) * r0,
        y0,
        Math.sin(a0) * r0,
        Math.cos(a1) * r1,
        y1,
        Math.sin(a1) * r1,
        STATIC_BOLT_SEGMENTS,
        0.26,
        0.2,
        0.15
      );

      this.lightningBatch.addPolylineBolt(
        this.scratchPoints,
        count,
        cfg.coreHalfWidth,
        cfg.sheathHalfWidth,
        cfg.branchesPerBolt,
        0.48,
        0.18,
        0.12
      );
    }

    this.lightningBatch.endFrame();
  }

  public dispose(): void {
    this.lightningBatch.dispose();
  }
}
