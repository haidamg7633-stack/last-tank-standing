export interface PointXZ {
  x: number;
  z: number;
}

export interface CircleCollider extends PointXZ {
  radius: number;
}

/**
 * Pure mathematical 2D collision & spatial helper operating exclusively on
 * the XZ ground plane. Zero Three.js or mesh dependencies.
 */
export class PhysicsSystem {
  public static distanceSqXZ(ax: number, az: number, bx: number, bz: number): number {
    const dx = bx - ax;
    const dz = bz - az;
    return dx * dx + dz * dz;
  }

  public static distanceXZ(ax: number, az: number, bx: number, bz: number): number {
    return Math.hypot(bx - ax, bz - az);
  }

  /**
   * Checks circle-vs-circle overlap on the XZ plane.
   */
  public static circlesOverlap(a: CircleCollider, b: CircleCollider): boolean {
    const radiusSum = a.radius + b.radius;
    return this.distanceSqXZ(a.x, a.z, b.x, b.z) <= radiusSum * radiusSum;
  }

  /**
   * Checks whether a circle intersects a capsule/thick line segment on the XZ plane
   * (used for piercing laser hit detection).
   */
  public static circleIntersectsSegmentXZ(
    circle: CircleCollider,
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
    segmentHalfWidth: number
  ): boolean {
    const abX = endX - startX;
    const abZ = endZ - startZ;
    const abLenSq = abX * abX + abZ * abZ;

    let t = 0;
    if (abLenSq > 0.000001) {
      t = ((circle.x - startX) * abX + (circle.z - startZ) * abZ) / abLenSq;
      t = Math.max(0, Math.min(1, t));
    }

    const closestX = startX + abX * t;
    const closestZ = startZ + abZ * t;
    const hitRadius = circle.radius + segmentHalfWidth;

    return this.distanceSqXZ(circle.x, circle.z, closestX, closestZ) <= hitRadius * hitRadius;
  }

  /**
   * Finds the nearest active target within maxRange on the XZ plane.
   */
  public static findNearestInRange<T extends PointXZ>(
    origin: PointXZ,
    targets: readonly T[],
    maxRange: number,
    predicate?: (target: T) => boolean
  ): T | null {
    const maxRangeSq = maxRange * maxRange;
    let nearest: T | null = null;
    let nearestDistSq = maxRangeSq;

    for (let i = 0; i < targets.length; i++) {
      const candidate = targets[i];
      if (predicate && !predicate(candidate)) {
        continue;
      }
      const distSq = this.distanceSqXZ(origin.x, origin.z, candidate.x, candidate.z);
      if (distSq <= nearestDistSq) {
        nearestDistSq = distSq;
        nearest = candidate;
      }
    }

    return nearest;
  }

  /**
   * Finds up to `k` nearest matching targets sorted from closest to farthest.
   */
  public static findKNearest<T extends PointXZ>(
    origin: PointXZ,
    targets: readonly T[],
    k: number,
    predicate?: (target: T) => boolean
  ): T[] {
    if (k <= 0) {
      return [];
    }

    const scored: Array<{ target: T; distSq: number }> = [];
    for (let i = 0; i < targets.length; i++) {
      const candidate = targets[i];
      if (predicate && !predicate(candidate)) {
        continue;
      }
      scored.push({
        target: candidate,
        distSq: this.distanceSqXZ(origin.x, origin.z, candidate.x, candidate.z),
      });
    }

    scored.sort((a, b) => a.distSq - b.distSq);
    const limit = Math.min(k, scored.length);
    const result: T[] = new Array(limit);
    for (let i = 0; i < limit; i++) {
      result[i] = scored[i].target;
    }
    return result;
  }

  /**
   * Computes a soft push-away vector for entity `subject` relative to nearby
   * peers so enemies spread naturally instead of stacking on identical coordinates.
   */
  public static computeSeparationXZ<T extends PointXZ>(
    subject: T,
    peers: readonly T[],
    separationRadius: number
  ): PointXZ {
    const radiusSq = separationRadius * separationRadius;
    let pushX = 0;
    let pushZ = 0;

    for (let i = 0; i < peers.length; i++) {
      const other = peers[i];
      if (other === subject) {
        continue;
      }

      const dx = subject.x - other.x;
      const dz = subject.z - other.z;
      const distSq = dx * dx + dz * dz;

      if (distSq > 0.00001 && distSq < radiusSq) {
        const dist = Math.sqrt(distSq);
        const weight = (separationRadius - dist) / separationRadius;
        pushX += (dx / dist) * weight;
        pushZ += (dz / dist) * weight;
      }
    }

    return { x: pushX, z: pushZ };
  }

  /**
   * Resolves a dynamic circular entity against an array of static circular map obstacles
   * on the XZ plane, sliding smoothly along obstacle edges without clipping inside.
   * Returns `true` if any obstacle collision was resolved.
   */
  public static resolveStaticCircleObstacles(
    body: PointXZ,
    bodyRadius: number,
    obstacles: readonly CircleCollider[],
    passes = 2,
    arenaHalfSize?: number
  ): boolean {
    if (obstacles.length === 0) {
      return false;
    }

    let collided = false;
    for (let pass = 0; pass < passes; pass++) {
      let passHit = false;
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        const dx = body.x - obs.x;
        const dz = body.z - obs.z;
        const minDist = bodyRadius + obs.radius;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDist * minDist) {
          collided = true;
          passHit = true;
          if (distSq > 0.000001) {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            body.x += (dx / dist) * push;
            body.z += (dz / dist) * push;
          } else {
            body.x += minDist;
          }
        }
      }

      if (arenaHalfSize !== undefined) {
        const clamped = this.clampToArena(body.x, body.z, bodyRadius, arenaHalfSize);
        body.x = clamped.x;
        body.z = clamped.z;
      }

      if (!passHit) {
        break;
      }
    }

    return collided;
  }

  /**
   * Sub-stepped swept collision resolution from `(prevX, prevZ)` to `(body.x, body.z)`
   * so high-speed motion or Dash bursts can never tunnel into or clip through static obstacles.
   */
  public static resolveSweptStaticCircleObstacles(
    body: PointXZ,
    prevX: number,
    prevZ: number,
    bodyRadius: number,
    obstacles: readonly CircleCollider[],
    maxStepDist = 0.45,
    passes = 4,
    arenaHalfSize?: number
  ): boolean {
    if (obstacles.length === 0) {
      return false;
    }

    const totalDx = body.x - prevX;
    const totalDz = body.z - prevZ;
    const dist = Math.hypot(totalDx, totalDz);
    const steps = Math.max(1, Math.ceil(dist / Math.max(0.1, maxStepDist)));

    if (steps === 1) {
      return this.resolveStaticCircleObstacles(
        body,
        bodyRadius,
        obstacles,
        passes,
        arenaHalfSize
      );
    }

    const stepDx = totalDx / steps;
    const stepDz = totalDz / steps;
    body.x = prevX;
    body.z = prevZ;

    let anyHit = false;
    for (let s = 0; s < steps; s++) {
      body.x += stepDx;
      body.z += stepDz;
      if (
        this.resolveStaticCircleObstacles(
          body,
          bodyRadius,
          obstacles,
          passes,
          arenaHalfSize
        )
      ) {
        anyHit = true;
      }
    }

    return anyHit;
  }

  /**
   * Returns the first static circular obstacle overlapped by a projectile/circle on XZ, or null.
   */
  public static findCollidingCircle<T extends CircleCollider>(
    x: number,
    z: number,
    radius: number,
    obstacles: readonly T[]
  ): T | null {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const sum = radius + obs.radius;
      const dx = x - obs.x;
      const dz = z - obs.z;
      if (dx * dx + dz * dz <= sum * sum) {
        return obs;
      }
    }
    return null;
  }

  /**
   * Collects every circular obstacle overlapped by `(x, z, radius)` into `out`.
   */
  public static collectOverlappingCircles<T extends CircleCollider>(
    x: number,
    z: number,
    radius: number,
    obstacles: readonly T[],
    out: T[]
  ): void {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const sum = radius + obs.radius;
      const dx = x - obs.x;
      const dz = z - obs.z;
      if (dx * dx + dz * dz <= sum * sum) {
        out.push(obs);
      }
    }
  }

  /**
   * Collects every circular obstacle intersected by a thick XZ line segment into `out`.
   */
  public static collectSegmentIntersectingCircles<T extends CircleCollider>(
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
    segmentHalfWidth: number,
    obstacles: readonly T[],
    out: T[]
  ): void {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (
        this.circleIntersectsSegmentXZ(
          obs,
          startX,
          startZ,
          endX,
          endZ,
          segmentHalfWidth
        )
      ) {
        out.push(obs);
      }
    }
  }

  /**
   * Clamps a circular body inside a square arena centered at (0, 0).
   */
  public static clampToArena(
    x: number,
    z: number,
    radius: number,
    arenaHalfSize: number
  ): PointXZ {
    const limit = Math.max(0, arenaHalfSize - radius);
    return {
      x: Math.max(-limit, Math.min(limit, x)),
      z: Math.max(-limit, Math.min(limit, z)),
    };
  }

  /**
   * Normalizes any angle in radians cleanly into [-PI, PI].
   */
  public static normalizeAngle(angle: number): number {
    let wrapped = (angle + Math.PI) % (Math.PI * 2);
    if (wrapped < 0) {
      wrapped += Math.PI * 2;
    }
    return wrapped - Math.PI;
  }

  /**
   * Shortest signed angular delta in radians from `current` to `target` in [-PI, PI].
   */
  public static shortestAngleDelta(current: number, target: number): number {
    let delta = (target - current) % (Math.PI * 2);
    if (delta > Math.PI) {
      delta -= Math.PI * 2;
    } else if (delta < -Math.PI) {
      delta += Math.PI * 2;
    }
    return delta;
  }
}
