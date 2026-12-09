import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from './LightningBoltRenderer';

/**
 * Firepower 3 (`atk-03`) Minimalist 1-Second Stationary Charge-Up Electric VFX:
 * Renders sleek, decluttered yellow-orange tapered lightning tendrils (25% thinner,
 * ~50% fewer bolts & cleaner kinks) radiating cleanly outside the hull on the floor
 * so the tank silhouette stays crisp and unobstructed.
 */
export class ShockwaveChargeVfx {
  public readonly root = new THREE.Group();

  private readonly lightningBatch: LightningBoltBatch;
  private readonly scratchPoints: BoltPoint3[] = [];
  private readonly boltSegments: number;

  private refreshTimer = 0;

  constructor() {
    const cfg = GAME_CONFIG.upgrades.firepower3.chargeElectric;
    this.boltSegments = cfg.boltSegments;

    const totalMainBolts = cfg.groundBoltCount + cfg.companionBoltCount;
    const forkSegs =
      cfg.groundBoltCount * cfg.branchesPerBolt * 3 + cfg.companionBoltCount * 3;
    const maxCoreSegs = totalMainBolts * this.boltSegments + forkSegs;

    this.lightningBatch = new LightningBoltBatch({
      maxCoreSegments: maxCoreSegs,
      maxBranchSegments: forkSegs,
      coreColor: cfg.coreColor,
      sheathColor: cfg.sheathColor,
      branchColor: cfg.branchColor,
      coreOpacity: cfg.coreOpacity,
      sheathOpacity: cfg.sheathOpacity,
      branchOpacity: cfg.branchOpacity,
    });
    this.root.add(this.lightningBatch.root);

    for (let i = 0; i <= this.boltSegments; i++) {
      this.scratchPoints.push({ x: 0, y: 0, z: 0 });
    }

    this.root.visible = false;
  }

  public sync(isCharging: boolean, progress: number, dt: number): void {
    this.root.visible = isCharging;
    if (!isCharging) {
      this.refreshTimer = 0;
      this.lightningBatch.beginFrame();
      this.lightningBatch.endFrame();
      return;
    }

    const cfg = GAME_CONFIG.upgrades.firepower3.chargeElectric;
    const p = Math.max(0, Math.min(1, progress));
    this.lightningBatch.setOpacityMultiplier(0.55 + 0.55 * p);

    this.refreshTimer -= dt;
    if (this.refreshTimer > 0) {
      return;
    }
    this.refreshTimer = cfg.refreshInterval * (1.15 - 0.3 * p);

    this.lightningBatch.beginFrame();

    const maxReach =
      cfg.groundMinRadius + (cfg.groundMaxRadius - cfg.groundMinRadius) * p;

    // 1. Primary slim yellow-orange ground lightning tendrils radiating around the hull perimeter
    for (let i = 0; i < cfg.groundBoltCount; i++) {
      const baseAngle =
        (i / Math.max(1, cfg.groundBoltCount)) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.55;
      const startR = 0.85 + Math.random() * 0.25;
      const endR = startR + (maxReach - startR) * (0.58 + Math.random() * 0.42);
      const endAngle = baseAngle + (Math.random() - 0.5) * 0.34;

      const count = fillJaggedLinePoints(
        this.scratchPoints,
        Math.cos(baseAngle) * startR,
        cfg.groundHeightY + 0.06,
        Math.sin(baseAngle) * startR,
        Math.cos(endAngle) * endR,
        cfg.groundHeightY,
        Math.sin(endAngle) * endR,
        this.boltSegments,
        0.3,
        0.03,
        cfg.groundHeightY * 0.7
      );

      this.lightningBatch.addPolylineBolt(
        this.scratchPoints,
        count,
        cfg.groundCoreHalfWidth * (0.85 + 0.3 * p),
        cfg.groundSheathHalfWidth * (0.85 + 0.3 * p),
        cfg.branchesPerBolt,
        0.52 + 0.35 * p,
        0.2,
        cfg.groundHeightY * 0.7
      );
    }

    // 2. Slim secondary companion sparks weaving cleanly between primary rays
    for (let i = 0; i < cfg.companionBoltCount; i++) {
      const baseAngle = Math.random() * Math.PI * 2;
      const startR = 0.9 + Math.random() * 0.25;
      const endR = startR + (maxReach - startR) * (0.42 + Math.random() * 0.48);
      const endAngle = baseAngle + (Math.random() - 0.5) * 0.44;

      const count = fillJaggedLinePoints(
        this.scratchPoints,
        Math.cos(baseAngle) * startR,
        cfg.groundHeightY + 0.04,
        Math.sin(baseAngle) * startR,
        Math.cos(endAngle) * endR,
        cfg.groundHeightY,
        Math.sin(endAngle) * endR,
        this.boltSegments,
        0.32,
        0.03,
        cfg.groundHeightY * 0.7
      );

      this.lightningBatch.addPolylineBolt(
        this.scratchPoints,
        count,
        cfg.groundCoreHalfWidth * 0.48,
        cfg.groundSheathHalfWidth * 0.5,
        0,
        0.35,
        0.16,
        cfg.groundHeightY * 0.7
      );
    }

    this.lightningBatch.endFrame();
  }

  public dispose(): void {
    this.lightningBatch.dispose();
  }
}
