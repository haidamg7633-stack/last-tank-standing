import { GAME_CONFIG } from '../../config/gameConfig';
import { PhysicsSystem, type CircleCollider } from '../../core/PhysicsSystem';

export type ExpOrbTier = 'normal' | 'purple';

/**
 * Pure gameplay state & magnet behavior for an EXP Orb on the XZ ground plane.
 * Supports normal green orbs (quai-01) and 2x Purple EXP orbs (quai-02 / quai-03).
 * No Three.js or visual dependencies.
 */
export class ExpOrbLogic implements CircleCollider {
  public readonly id: number;
  public x: number;
  public z: number;
  public readonly value: number;
  public readonly tier: ExpOrbTier;
  public readonly radius: number;
  public isMagnetized = false;
  public isCollected = false;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    value?: number,
    tier: ExpOrbTier = 'normal'
  ) {
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;
    this.tier = tier;
    this.value =
      value ??
      (tier === 'purple'
        ? GAME_CONFIG.exp.orbValue * GAME_CONFIG.exp.purpleOrbValueMultiplier
        : GAME_CONFIG.exp.orbValue);
    this.radius = GAME_CONFIG.exp.hitboxRadius;
  }

  /**
   * Checks dynamic pickup radius and pulls the orb smoothly toward the player once magnetized.
   * Returns true on the exact frame the orb is collected.
   */
  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    pickupRadius: number = GAME_CONFIG.exp.pickupRadius
  ): boolean {
    if (this.isCollected) {
      return false;
    }

    const cfg = GAME_CONFIG.exp;
    const distSq = PhysicsSystem.distanceSqXZ(this.x, this.z, playerX, playerZ);

    if (!this.isMagnetized && distSq <= pickupRadius * pickupRadius) {
      this.isMagnetized = true;
    }

    if (this.isMagnetized) {
      const dist = Math.sqrt(distSq);
      if (dist <= cfg.collectRadius) {
        this.isCollected = true;
        return true;
      }

      const step = cfg.magnetSpeed * dt;
      if (step >= dist - cfg.collectRadius) {
        this.x = playerX;
        this.z = playerZ;
        this.isCollected = true;
        return true;
      }

      const invDist = 1 / dist;
      this.x += (playerX - this.x) * invDist * step;
      this.z += (playerZ - this.z) * invDist * step;
    }

    return false;
  }
}
