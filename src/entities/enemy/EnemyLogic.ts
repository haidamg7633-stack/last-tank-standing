import { GAME_CONFIG } from '../../config/gameConfig';
import { PhysicsSystem, type CircleCollider } from '../../core/PhysicsSystem';
import {
  NEUTRAL_ENEMY_MODIFIERS,
  type EnemyMatchModifiers,
} from '../../logic/MatchModifiers';

export type EnemyKind = 'melee' | 'ranged' | 'charger';

export interface EnemyProjectileSpawnRequest {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
}

export interface EnemyUpdateOutput {
  projectileShot: EnemyProjectileSpawnRequest | null;
}

export interface BaseEnemyLogic extends CircleCollider {
  readonly id: number;
  readonly kind: EnemyKind;
  readonly maxHp: number;
  readonly contactDamage: number;
  readonly expValue: number;
  x: number;
  z: number;
  rotationY: number;
  hp: number;
  hitFlashTimer: number;
  terrainSlowRatio: number;
  readonly isAlive: boolean;
  update(
    dt: number,
    targetX: number,
    targetZ: number,
    separationX: number,
    separationZ: number
  ): EnemyUpdateOutput;
  takeDamage(amount: number): boolean;
  instantKill(): boolean;
  applySlow(ratio: number, duration: number): void;
  applyKnockback(pushX: number, pushZ: number): void;
}

/**
 * Pure gameplay state & AI logic for the Melee Enemy on the XZ ground plane.
 * No Three.js or visual dependencies.
 */
export class EnemyLogic implements BaseEnemyLogic {
  public readonly id: number;
  public readonly kind: EnemyKind = 'melee';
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
  private slowRatio = 0;
  private slowTimer = 0;
  private readonly mods: EnemyMatchModifiers;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    mods: EnemyMatchModifiers = NEUTRAL_ENEMY_MODIFIERS
  ) {
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;
    this.mods = mods;
    this.maxHp = GAME_CONFIG.enemy.maxHp;
    this.hp = this.maxHp;
    this.radius = GAME_CONFIG.enemy.hitboxRadius;
    this.contactDamage = GAME_CONFIG.enemy.contactDamage;
    this.expValue = GAME_CONFIG.exp.orbValue;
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

    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const dist = Math.hypot(dx, dz);

    let dirX = 0;
    let dirZ = 0;
    if (dist > 0.001) {
      dirX = dx / dist;
      dirZ = dz / dist;
      this.rotationY = Math.atan2(dirX, dirZ);
    }

    const cfg = GAME_CONFIG.enemy;
    const speedMul =
      Math.max(0.2, 1 - this.slowRatio) *
      Math.max(0.2, 1 - this.terrainSlowRatio) *
      this.mods.moveSpeedMult;
    this.x += (dirX * cfg.moveSpeed * speedMul + separationX * cfg.separationStrength) * dt;
    this.z += (dirZ * cfg.moveSpeed * speedMul + separationZ * cfg.separationStrength) * dt;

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
