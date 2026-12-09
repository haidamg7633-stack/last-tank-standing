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

export type ChargerState = 'APPROACH' | 'WINDUP' | 'CHARGE' | 'RECOVER';

/**
 * Pure gameplay AI & state machine for ChargerEnemy (`quai-03`, unlocks at 250 kills):
 * APPROACH -> WINDUP (3s red telegraph) -> CHARGE (fast dash) -> RECOVER -> repeat.
 * Charge collision width is synced directly to the normalized `quai-03` body width * chargeWidthMultiplier.
 * Zero Three.js dependencies.
 */
export class ChargerEnemyLogic implements BaseEnemyLogic {
  public readonly id: number;
  public readonly kind: EnemyKind = 'charger';
  public x: number;
  public z: number;
  /** Previous XZ position saved before each dash step for swept charge hit detection */
  public prevX: number;
  public prevZ: number;
  public rotationY = 0;
  public hp: number;
  public readonly maxHp: number;
  public readonly radius: number;
  /** Exact scaled chassis width (meters) measured from normalized quai-03 (0.75x Player) */
  public readonly bodyWidth: number;
  /** Effective charge lane & collision width (`bodyWidth * chargeWidthMultiplier`) */
  public readonly chargeWidth: number;
  public readonly chargeHalfWidth: number;
  public readonly contactDamage: number;
  public readonly expValue: number;
  public hitFlashTimer = 0;
  public terrainSlowRatio = 0;
  private slowRatio = 0;
  private slowTimer = 0;
  private readonly mods: EnemyMatchModifiers;

  public state: ChargerState = 'APPROACH';
  public windupRemaining = 0;
  public chargeAngle = 0;
  public readonly chargeDistance: number;

  private chargeDirX = 0;
  private chargeDirZ = 1;
  private chargeRemainingDist = 0;
  private recoverRemaining = 0;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    measuredBodyWidth?: number,
    mods: EnemyMatchModifiers = NEUTRAL_ENEMY_MODIFIERS
  ) {
    const cfg = GAME_CONFIG.chargerEnemy;
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;
    this.prevX = spawnX;
    this.prevZ = spawnZ;
    this.mods = mods;
    this.maxHp = cfg.maxHp;
    this.hp = this.maxHp;
    this.bodyWidth =
      measuredBodyWidth && measuredBodyWidth > 0.2
        ? measuredBodyWidth
        : cfg.hitboxRadius * 2;
    this.chargeWidth = this.bodyWidth * cfg.chargeWidthMultiplier;
    this.chargeHalfWidth = this.chargeWidth * 0.5;
    this.radius = this.chargeHalfWidth;
    this.contactDamage = cfg.contactDamage;
    this.expValue = cfg.expValue;
    this.chargeDistance = cfg.chargeDistance;
  }

  public get isAlive(): boolean {
    return this.hp > 0;
  }

  public get isTelegraphing(): boolean {
    return this.state === 'WINDUP';
  }

  private get effectiveWindupDuration(): number {
    return Math.max(
      0.1,
      GAME_CONFIG.chargerEnemy.windupDuration * this.mods.telegraphDurationMult
    );
  }

  private get effectiveLockDirectionRemainingSec(): number {
    return (
      GAME_CONFIG.chargerEnemy.lockDirectionAtRemainingSec *
      this.mods.telegraphDurationMult
    );
  }

  /**
   * 0.0 at start of windup -> 1.0 right before launching the charge (synced with telegraphDurationMult).
   */
  public get windupProgress(): number {
    if (this.state !== 'WINDUP') {
      return 0;
    }
    const total = this.effectiveWindupDuration;
    return Math.max(0, Math.min(1, 1 - this.windupRemaining / total));
  }

  public get isDirectionLocked(): boolean {
    return (
      this.state === 'WINDUP' &&
      this.windupRemaining <= this.effectiveLockDirectionRemainingSec
    );
  }

  public update(
    dt: number,
    targetX: number,
    targetZ: number,
    separationX: number,
    separationZ: number
  ): EnemyUpdateOutput {
    this.prevX = this.x;
    this.prevZ = this.z;

    if (!this.isAlive) {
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

    const cfg = GAME_CONFIG.chargerEnemy;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const dist = Math.hypot(dx, dz);

    switch (this.state) {
      case 'APPROACH': {
        if (dist > 0.001) {
          const dirX = dx / dist;
          const dirZ = dz / dist;
          this.rotationY = Math.atan2(dirX, dirZ);

          if (dist <= cfg.triggerRange) {
            this.state = 'WINDUP';
            this.windupRemaining = this.effectiveWindupDuration;
            this.chargeDirX = dirX;
            this.chargeDirZ = dirZ;
            this.chargeAngle = this.rotationY;
            break;
          }

          const sepStrength = GAME_CONFIG.enemy.separationStrength;
          const speedMul =
            Math.max(0.2, 1 - this.slowRatio) *
            Math.max(0.2, 1 - this.terrainSlowRatio) *
            this.mods.moveSpeedMult;
          this.x += (dirX * cfg.moveSpeed * speedMul + separationX * sepStrength) * dt;
          this.z += (dirZ * cfg.moveSpeed * speedMul + separationZ * sepStrength) * dt;
        }
        break;
      }

      case 'WINDUP': {
        // Track player until remaining windup hits scaled lockDirectionAtRemainingSec
        if (this.windupRemaining > this.effectiveLockDirectionRemainingSec && dist > 0.001) {
          this.chargeDirX = dx / dist;
          this.chargeDirZ = dz / dist;
          this.chargeAngle = Math.atan2(this.chargeDirX, this.chargeDirZ);
          this.rotationY = this.chargeAngle;
        }

        this.windupRemaining -= dt;
        if (this.windupRemaining <= 0) {
          this.state = 'CHARGE';
          this.chargeRemainingDist = cfg.chargeDistance;
          this.rotationY = this.chargeAngle;
        }
        break;
      }

      case 'CHARGE': {
        const chargeSpeed = cfg.chargeSpeed * this.mods.moveSpeedMult;
        const step = Math.min(this.chargeRemainingDist, chargeSpeed * dt);
        const nextX = this.x + this.chargeDirX * step;
        const nextZ = this.z + this.chargeDirZ * step;
        const clamped = PhysicsSystem.clampToArena(
          nextX,
          nextZ,
          this.chargeHalfWidth,
          GAME_CONFIG.world.arenaHalfSize + 6
        );
        this.x = clamped.x;
        this.z = clamped.z;
        this.chargeRemainingDist -= step;

        if (this.chargeRemainingDist <= 0.01) {
          this.state = 'RECOVER';
          this.recoverRemaining = cfg.recoverDuration * this.mods.attackCooldownMult;
        }
        break;
      }

      case 'RECOVER': {
        if (dist > 0.001) {
          this.rotationY = Math.atan2(dx, dz);
        }
        this.recoverRemaining -= dt;
        if (this.recoverRemaining <= 0) {
          this.state = 'APPROACH';
        }
        break;
      }
    }

    return { projectileShot: null };
  }

  public takeDamage(amount: number): boolean {
    if (!this.isAlive) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = GAME_CONFIG.enemy.hitFlashDuration;
    return this.hp <= 0;
  }

  public instantKill(): boolean {
    if (!this.isAlive) {
      return false;
    }
    this.hp = 0;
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
