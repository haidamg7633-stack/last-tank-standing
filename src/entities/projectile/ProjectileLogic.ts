import { GAME_CONFIG } from '../../config/gameConfig';
import type { CircleCollider } from '../../core/PhysicsSystem';

/**
 * Pure gameplay state & movement logic for a Projectile on the XZ plane.
 * No Three.js or visual dependencies.
 */
export class ProjectileLogic implements CircleCollider {
  public readonly id: number;
  public x: number;
  public z: number;
  public readonly dirX: number;
  public readonly dirZ: number;
  public readonly rotationY: number;
  public readonly radius: number;
  public readonly damage: number;
  public remainingLifetime: number;
  public isAlive = true;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    dirX: number,
    dirZ: number,
    damage?: number
  ) {
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;

    const len = Math.hypot(dirX, dirZ) || 1;
    this.dirX = dirX / len;
    this.dirZ = dirZ / len;
    this.rotationY = Math.atan2(this.dirX, this.dirZ);

    this.radius = GAME_CONFIG.projectile.hitboxRadius;
    this.damage = damage ?? GAME_CONFIG.projectile.damage;
    this.remainingLifetime = GAME_CONFIG.projectile.maxLifetime;
  }

  public update(dt: number): void {
    if (!this.isAlive) {
      return;
    }

    const speed = GAME_CONFIG.projectile.speed;
    this.x += this.dirX * speed * dt;
    this.z += this.dirZ * speed * dt;

    this.remainingLifetime -= dt;
    if (this.remainingLifetime <= 0) {
      this.isAlive = false;
    }
  }

  public markHit(): void {
    this.isAlive = false;
  }
}
