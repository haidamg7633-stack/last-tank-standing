import { GAME_CONFIG } from '../../config/gameConfig';
import { PhysicsSystem } from '../../core/PhysicsSystem';
import {
  NEUTRAL_ENEMY_MODIFIERS,
  type EnemyMatchModifiers,
} from '../../logic/MatchModifiers';
import type {
  BaseEnemyLogic,
  EnemyKind,
  EnemyUpdateOutput,
} from './EnemyLogic';

/**
 * Pure gameplay AI & state for RangedEnemy (`quai-02`, unlocks at 100 kills, max 4 active).
 * Maintains standoff distance from the player, telegraphs with a 1.0s charge-up while slowing
 * down and tracking the player, then fires a slow 2-shot burst with recoil events for Visuals.
 * Zero Three.js dependencies.
 */
export class RangedEnemyLogic implements BaseEnemyLogic {
  public readonly id: number;
  public readonly kind: EnemyKind = 'ranged';
  public x: number;
  public z: number;
  public rotationY = 0;
  public hp: number;
  public readonly maxHp: number;
  public readonly radius: number;
  public readonly contactDamage: number;
  public readonly expValue: number;
  public hitFlashTimer = 0;
  public terrainSlowRatio = 0;

  /** True during the telegraph charge-up right before releasing shots */
  public isCharging = false;
  /** Normalized charge progress 0.0 -> 1.0 over scaled `chargeDuration` */
  public chargeProgress = 0;
  /** Monotonic counter incremented on every fired shot so Visual triggers recoil cleanly */
  public fireRecoilCounter = 0;

  private slowRatio = 0;
  private slowTimer = 0;
  private readonly mods: EnemyMatchModifiers;

  private fireCooldownTimer: number;
  private chargeTimer = 0;
  private burstShotsRemaining = 0;
  private burstDelayTimer = 0;
  private burstShotIndex = 0;
  private readonly strafeDirection: number;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    mods: EnemyMatchModifiers = NEUTRAL_ENEMY_MODIFIERS
  ) {
    const cfg = GAME_CONFIG.rangedEnemy;
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;
    this.mods = mods;
    this.maxHp = cfg.maxHp;
    this.hp = this.maxHp;
    this.radius = cfg.hitboxRadius;
    this.contactDamage = cfg.contactDamage;
    this.expValue = cfg.expValue;
    this.fireCooldownTimer = cfg.fireCooldown * this.mods.attackCooldownMult * 0.65;
    this.strafeDirection = Math.random() < 0.5 ? 1 : -1;
  }

  public get isAlive(): boolean {
    return this.hp > 0;
  }

  public update(
    dt: number,
    targetX: number,
    targetZ: number,
    separationX: number,
    separationZ: number
  ): EnemyUpdateOutput {
    if (!this.isAlive) {
      this.isCharging = false;
      this.chargeProgress = 0;
      return { projectileShot: null };
    }

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      if (this.slowTimer <= 0) {
        this.slowRatio = 0;
      }
    }

    const cfg = GAME_CONFIG.rangedEnemy;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const dist = Math.hypot(dx, dz);

    let dirX = 0;
    let dirZ = 1;
    if (dist > 0.001) {
      dirX = dx / dist;
      dirZ = dz / dist;
      this.rotationY = Math.atan2(dirX, dirZ);
    }

    // Standoff positioning: approach if too far, retreat if too close, orbit gently in sweet spot
    let moveX = 0;
    let moveZ = 0;
    if (dist > cfg.preferredDistanceMax) {
      moveX = dirX * cfg.moveSpeed;
      moveZ = dirZ * cfg.moveSpeed;
    } else if (dist < cfg.preferredDistanceMin) {
      moveX = -dirX * cfg.moveSpeed * 0.8;
      moveZ = -dirZ * cfg.moveSpeed * 0.8;
    } else {
      const perpX = -dirZ * this.strafeDirection;
      const perpZ = dirX * this.strafeDirection;
      moveX = perpX * cfg.moveSpeed * 0.45;
      moveZ = perpZ * cfg.moveSpeed * 0.45;
    }

    const sepStrength = GAME_CONFIG.enemy.separationStrength;
    const baseSpeedMul =
      Math.max(0.2, 1 - this.slowRatio) *
      Math.max(0.2, 1 - this.terrainSlowRatio) *
      this.mods.moveSpeedMult;
    // Slow down sharply while bracing during the charge-up phase
    const chargeMoveMul = this.isCharging ? cfg.chargeMoveSpeedRatio : 1;
    this.x += (moveX * baseSpeedMul * chargeMoveMul + separationX * sepStrength) * dt;
    this.z += (moveZ * baseSpeedMul * chargeMoveMul + separationZ * sepStrength) * dt;

    // Attack cycle: Cooldown -> Charge-Up (scaled by telegraphDurationMult) -> 2-shot Burst
    const effectiveChargeDuration = Math.max(
      0.05,
      cfg.chargeDuration * this.mods.telegraphDurationMult
    );
    const effectiveFireCooldown = cfg.fireCooldown * this.mods.attackCooldownMult;

    let projectileShot = null;
    if (this.burstShotsRemaining > 0) {
      this.isCharging = false;
      this.chargeProgress = 0;
      this.burstDelayTimer -= dt;
      if (this.burstDelayTimer <= 0) {
        const halfIdx = (cfg.burstCount - 1) / 2;
        const spreadAngle = (this.burstShotIndex - halfIdx) * cfg.burstSpreadRad;
        const shotAngle = this.rotationY + spreadAngle;
        const shotDirX = Math.sin(shotAngle);
        const shotDirZ = Math.cos(shotAngle);

        projectileShot = {
          x: this.x + shotDirX * cfg.muzzleForwardOffset,
          z: this.z + shotDirZ * cfg.muzzleForwardOffset,
          dirX: shotDirX,
          dirZ: shotDirZ,
        };

        // Trigger exactly ONE clean recoil impulse at the start of the firing volley
        if (this.burstShotIndex === 0) {
          this.fireRecoilCounter += 1;
        }
        this.burstShotsRemaining -= 1;
        this.burstShotIndex += 1;
        this.burstDelayTimer = cfg.burstInterval;
      }
    } else if (this.isCharging) {
      this.chargeTimer -= dt;
      this.chargeProgress = Math.max(
        0,
        Math.min(1, 1 - this.chargeTimer / effectiveChargeDuration)
      );
      if (this.chargeTimer <= 0) {
        this.isCharging = false;
        this.chargeProgress = 0;
        this.fireCooldownTimer = effectiveFireCooldown;
        this.burstShotsRemaining = cfg.burstCount;
        this.burstShotIndex = 0;
        this.burstDelayTimer = 0;
      }
    } else {
      this.fireCooldownTimer -= dt;
      if (this.fireCooldownTimer <= 0 && dist <= cfg.preferredDistanceMax + 6) {
        this.isCharging = true;
        this.chargeTimer = effectiveChargeDuration;
        this.chargeProgress = 0;
      }
    }

    return { projectileShot };
  }

  public takeDamage(amount: number): boolean {
    if (!this.isAlive) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = GAME_CONFIG.enemy.hitFlashDuration;
    if (this.hp <= 0) {
      this.isCharging = false;
      this.chargeProgress = 0;
    }
    return this.hp <= 0;
  }

  public instantKill(): boolean {
    if (!this.isAlive) {
      return false;
    }
    this.hp = 0;
    this.isCharging = false;
    this.chargeProgress = 0;
    return true;
  }

  public applySlow(ratio: number, duration: number): void {
    if (!this.isAlive || ratio <= 0 || duration <= 0) {
      return;
    }
    this.slowRatio = Math.max(this.slowRatio, Math.min(0.8, ratio));
    this.slowTimer = Math.max(this.slowTimer, duration);
  }

  public applyKnockback(pushX: number, pushZ: number): void {
    if (!this.isAlive) {
      return;
    }
    const clamped = PhysicsSystem.clampToArena(
      this.x + pushX,
      this.z + pushZ,
      this.radius,
      GAME_CONFIG.world.arenaHalfSize + 4
    );
    this.x = clamped.x;
    this.z = clamped.z;
  }
}
