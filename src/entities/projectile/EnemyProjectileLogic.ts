import { GAME_CONFIG } from '../../config/gameConfig';
import type { CircleCollider } from '../../core/PhysicsSystem';

/**
 * Pure gameplay logic for a slow Enemy Projectile on the XZ ground plane.
 * Deals 1 segmented hit to player shield/HP and disappears on impact.
 * Zero Three.js dependencies.
 */
export class EnemyProjectileLogic implements CircleCollider {
  public readonly id: number;
  public x: number;
  public z: number;
  public readonly dirX: number;
  public readonly dirZ: number;
  public readonly rotationY: number;
  public readonly radius: number;
  public readonly damage: number;
  public readonly speedMult: number;
  public remainingLifetime: number;
  public isAlive = true;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    dirX: number,
    dirZ: number,
    speedMult = 1.0
  ) {
    const cfg = GAME_CONFIG.enemyProjectile;
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;

    const len = Math.hypot(dirX, dirZ) || 1;
    this.dirX = dirX / len;
    this.dirZ = dirZ / len;
    this.rotationY = Math.atan2(this.dirX, this.dirZ);

    this.radius = cfg.hitboxRadius;
    this.damage = cfg.damage;
    this.speedMult = Math.max(0.25, speedMult);
    this.remainingLifetime = cfg.maxLifetime;
  }

  public update(dt: number): void {
    if (!this.isAlive) {
      return;
    }

    const speed = GAME_CONFIG.enemyProjectile.speed * this.speedMult;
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
