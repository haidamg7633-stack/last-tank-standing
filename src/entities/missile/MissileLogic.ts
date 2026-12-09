import { GAME_CONFIG } from '../../config/gameConfig';
import { PhysicsSystem, type CircleCollider, type PointXZ } from '../../core/PhysicsSystem';

export interface HomingTarget extends PointXZ {
  readonly id: number;
  readonly isAlive: boolean;
}

/**
 * Pure gameplay logic for Firepower 2 Homing Missiles on the XZ plane.
 * Launches outward in a fan spread, weaves/curves smoothly toward its target,
 * and detonates with AoE damage on impact or expiry. Zero Three.js imports.
 */
export class MissileLogic implements CircleCollider {
  public readonly id: number;
  public x: number;
  public z: number;
  public rotationY: number;
  public readonly radius: number;
  public readonly damage: number;
  public readonly explosionRadius: number;

  public targetId: number | null;
  public remainingLifetime: number;
  public isAlive = true;
  public hasDetonated = false;

  private speed: number;
  public age = 0;
  private readonly weavePhase: number;
  private readonly weaveDirection: number;

  constructor(
    id: number,
    spawnX: number,
    spawnZ: number,
    initialAngle: number,
    targetId: number | null,
    damage: number,
    weaveDirection: number,
    explosionRadiusMult = 1.0
  ) {
    const cfg = GAME_CONFIG.upgrades.firepower2;
    this.id = id;
    this.x = spawnX;
    this.z = spawnZ;
    this.rotationY = initialAngle;
    this.radius = cfg.hitboxRadius;
    this.damage = damage;
    this.explosionRadius = cfg.explosionRadius * Math.max(0.5, explosionRadiusMult);
    this.targetId = targetId;
    this.remainingLifetime = cfg.maxLifetime;
    this.speed = cfg.initialSpeed;
    this.weavePhase = Math.random() * Math.PI * 2;
    this.weaveDirection = weaveDirection >= 0 ? 1 : -1;
  }

  /**
   * Advances curved homing flight. Returns true if the missile expired and should detonate.
   */
  public update(dt: number, targets: readonly HomingTarget[]): boolean {
    if (!this.isAlive) {
      return false;
    }

    const cfg = GAME_CONFIG.upgrades.firepower2;
    this.age += dt;
    this.speed = Math.min(cfg.maxSpeed, this.speed + cfg.acceleration * dt);

    // Resolve current target, or re-acquire nearest alive target if lost
    let currentTarget: HomingTarget | null = null;
    if (this.targetId !== null) {
      for (let i = 0; i < targets.length; i++) {
        if (targets[i].id === this.targetId && targets[i].isAlive) {
          currentTarget = targets[i];
          break;
        }
      }
    }
    if (!currentTarget) {
      currentTarget = PhysicsSystem.findNearestInRange(
        this,
        targets,
        Infinity,
        (t) => t.isAlive
      );
      this.targetId = currentTarget ? currentTarget.id : null;
    }

    // Steer smoothly toward target with sinusoidal curve/weave
    if (currentTarget) {
      const dx = currentTarget.x - this.x;
      const dz = currentTarget.z - this.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.001) {
        const desiredAngle = Math.atan2(dx, dz);
        const angleDelta = PhysicsSystem.shortestAngleDelta(
          this.rotationY,
          desiredAngle
        );

        // Dampen weave near the target so the missile locks cleanly onto impact
        const weaveScale = Math.min(1, dist / cfg.weaveDampenDistance);
        const weaveAngularVelocity =
          Math.sin(this.age * cfg.weaveFrequency + this.weavePhase) *
          cfg.weaveAmplitude *
          this.weaveDirection *
          weaveScale;

        const maxTurn = cfg.turnRate * dt;
        const steerStep = Math.max(-maxTurn, Math.min(maxTurn, angleDelta));
        this.rotationY += steerStep + weaveAngularVelocity * dt;
      }
    } else {
      // Gentle sinusoidal arc if no enemies remain
      const weaveAngularVelocity =
        Math.sin(this.age * cfg.weaveFrequency + this.weavePhase) *
        cfg.weaveAmplitude *
        0.6 *
        this.weaveDirection;
      this.rotationY += weaveAngularVelocity * dt;
    }

    this.x += Math.sin(this.rotationY) * this.speed * dt;
    this.z += Math.cos(this.rotationY) * this.speed * dt;

    this.remainingLifetime -= dt;
    if (this.remainingLifetime <= 0) {
      this.markDetonated();
      return true;
    }

    return false;
  }

  public markDetonated(): void {
    this.isAlive = false;
    this.hasDetonated = true;
  }
}
