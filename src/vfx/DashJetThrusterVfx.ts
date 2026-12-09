import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

interface JetNozzlePlume {
  group: THREE.Group;
  outerCone: THREE.Mesh;
  midCone: THREE.Mesh;
  coreCone: THREE.Mesh;
  ring1: THREE.Mesh;
  ring2: THREE.Mesh;
}

interface JetSpark {
  mesh: THREE.Mesh;
  velX: number;
  velY: number;
  velZ: number;
  age: number;
  lifetime: number;
  side: number;
}

// Shared unit geometries pointing backward along -Z (rocket exhaust behind `p-duoi`)
const sharedJetConeGeo = new THREE.ConeGeometry(1, 1, 10, 1, true);
sharedJetConeGeo.rotateX(-Math.PI / 2);
sharedJetConeGeo.translate(0, 0, -0.5);

const sharedRingGeo = new THREE.TorusGeometry(0.16, 0.025, 6, 16);
const sharedSparkGeo = new THREE.ConeGeometry(0.042, 0.36, 4);
sharedSparkGeo.rotateX(-Math.PI / 2);

/**
 * Assault 2 & 3 (`spd-02`, `spd-03`) Dash Rocket-Jet Thruster VFX:
 * Emits dual blue rocket-exhaust plumes from the rear nozzles of `p-duoi`
 * while dashing, sustains at full size for `sustainDuration` (1s) after Dash ends,
 * then shrinks smoothly over `shrinkDuration` (1s) until completely gone.
 */
export class DashJetThrusterVfx {
  public readonly root = new THREE.Group();
  private readonly anchorGroup = new THREE.Group();
  private readonly sparksGroup = new THREE.Group();

  private readonly plumes: JetNozzlePlume[] = [];
  private readonly sparks: JetSpark[] = [];

  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly midMat: THREE.MeshBasicMaterial;
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly sparkMat: THREE.MeshBasicMaterial;

  private readonly sustainDuration: number;
  private readonly shrinkDuration: number;
  private dashEnded = false;
  private elapsed = 0;
  private postDashElapsed = 0;

  private tankX = 0;
  private tankZ = 0;
  private bodyAngle = 0;

  constructor(hullX: number, hullZ: number, bodyAngle: number) {
    const cfg = GAME_CONFIG.upgrades.assault2.dashJet;
    this.sustainDuration = cfg.sustainDuration;
    this.shrinkDuration = cfg.shrinkDuration;
    this.tankX = hullX;
    this.tankZ = hullZ;
    this.bodyAngle = bodyAngle;

    this.outerMat = new THREE.MeshBasicMaterial({
      color: cfg.outerColor,
      transparent: true,
      opacity: cfg.outerOpacity,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.midMat = new THREE.MeshBasicMaterial({
      color: cfg.midColor,
      transparent: true,
      opacity: cfg.outerOpacity * 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.coreMat = new THREE.MeshBasicMaterial({
      color: cfg.coreColor,
      transparent: true,
      opacity: cfg.coreOpacity,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sparkMat = new THREE.MeshBasicMaterial({
      color: cfg.sparkColor,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Dual rear rocket nozzles aligned to `spd-02-duoi` exhausts
    const sides: readonly number[] = [-1, 1];
    for (const side of sides) {
      const nozzleGroup = new THREE.Group();
      nozzleGroup.position.set(
        side * cfg.nozzleHalfSpacing,
        cfg.nozzleHeight,
        -cfg.rearOffset
      );

      const outerCone = new THREE.Mesh(sharedJetConeGeo, this.outerMat);
      outerCone.scale.set(cfg.outerRadius, cfg.outerRadius, cfg.jetLength);
      nozzleGroup.add(outerCone);

      const midCone = new THREE.Mesh(sharedJetConeGeo, this.midMat);
      midCone.scale.set(
        cfg.outerRadius * 0.68,
        cfg.outerRadius * 0.68,
        cfg.jetLength * 0.78
      );
      nozzleGroup.add(midCone);

      const coreCone = new THREE.Mesh(sharedJetConeGeo, this.coreMat);
      coreCone.scale.set(cfg.coreRadius, cfg.coreRadius, cfg.jetLength * 0.52);
      nozzleGroup.add(coreCone);

      const ring1 = new THREE.Mesh(sharedRingGeo, this.midMat);
      ring1.position.z = -cfg.jetLength * 0.18;
      ring1.scale.setScalar(cfg.ringScale);
      nozzleGroup.add(ring1);

      const ring2 = new THREE.Mesh(sharedRingGeo, this.coreMat);
      ring2.position.z = -cfg.jetLength * 0.42;
      ring2.scale.setScalar(cfg.ringScale * 0.72);
      nozzleGroup.add(ring2);

      this.anchorGroup.add(nozzleGroup);
      this.plumes.push({
        group: nozzleGroup,
        outerCone,
        midCone,
        coreCone,
        ring1,
        ring2,
      });
    }

    this.root.add(this.anchorGroup);
    this.root.add(this.sparksGroup);

    this.syncAnchorTransform();

    // World-space blue rocket exhaust sparks shooting backward
    for (let i = 0; i < cfg.sparkCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const mesh = new THREE.Mesh(sharedSparkGeo, this.sparkMat);
      this.sparksGroup.add(mesh);

      const spark: JetSpark = {
        mesh,
        velX: 0,
        velY: 0,
        velZ: 0,
        age: (i / cfg.sparkCount) * 0.14,
        lifetime: 0.16 + Math.random() * 0.12,
        side,
      };
      this.respawnSpark(spark);
      this.sparks.push(spark);
    }
  }

  private syncAnchorTransform(): void {
    this.anchorGroup.position.set(this.tankX, 0, this.tankZ);
    this.anchorGroup.rotation.y = this.bodyAngle;
  }

  private respawnSpark(spark: JetSpark): void {
    const cfg = GAME_CONFIG.upgrades.assault2.dashJet;
    const backX = -Math.sin(this.bodyAngle);
    const backZ = -Math.cos(this.bodyAngle);
    const rightX = Math.cos(this.bodyAngle);
    const rightZ = -Math.sin(this.bodyAngle);

    const spreadSide = (Math.random() - 0.5) * 0.28;
    const spawnX =
      this.tankX +
      backX * (cfg.rearOffset + Math.random() * 0.35) +
      rightX * (spark.side * cfg.nozzleHalfSpacing + spreadSide);
    const spawnZ =
      this.tankZ +
      backZ * (cfg.rearOffset + Math.random() * 0.35) +
      rightZ * (spark.side * cfg.nozzleHalfSpacing + spreadSide);

    spark.mesh.position.set(
      spawnX,
      cfg.nozzleHeight + (Math.random() - 0.5) * 0.18,
      spawnZ
    );
    spark.mesh.rotation.set(0, this.bodyAngle, 0);
    spark.mesh.visible = true;

    const speed =
      cfg.sparkSpeedMin + Math.random() * (cfg.sparkSpeedMax - cfg.sparkSpeedMin);
    const lateral = (Math.random() - 0.5) * 1.9;
    spark.velX = backX * speed + rightX * lateral;
    spark.velY = (Math.random() - 0.4) * 1.2;
    spark.velZ = backZ * speed + rightZ * lateral;
    spark.age = 0;
  }

  public updateTransform(hullX: number, hullZ: number, bodyAngle: number): void {
    this.tankX = hullX;
    this.tankZ = hullZ;
    this.bodyAngle = bodyAngle;
    this.syncAnchorTransform();
  }

  public finishDash(): void {
    this.dashEnded = true;
  }

  /**
   * Immediately skips the post-dash sustain window so a new Dash or skill cancel
   * retires the old jet cleanly.
   */
  public forceExpire(): void {
    this.dashEnded = true;
    this.postDashElapsed = this.sustainDuration + this.shrinkDuration;
  }

  public get isFinished(): boolean {
    return (
      this.dashEnded &&
      this.postDashElapsed >= this.sustainDuration + this.shrinkDuration
    );
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const cfg = GAME_CONFIG.upgrades.assault2.dashJet;

    let sizeFactor = 1;
    let alphaFactor = 1;
    let shouldEmitSparks = true;

    if (this.dashEnded) {
      this.postDashElapsed += dt;
      if (this.postDashElapsed <= this.sustainDuration) {
        // Phase 1 after Dash: sustain full jet plume for `sustainDuration` (1s)
        sizeFactor = 1;
        alphaFactor = 1;
        shouldEmitSparks = true;
      } else {
        // Phase 2 after Dash: gradually shrink & fade out over `shrinkDuration` (1s)
        const shrinkT =
          this.shrinkDuration > 0
            ? Math.min(
                1,
                (this.postDashElapsed - this.sustainDuration) / this.shrinkDuration
              )
            : 1;
        const rem = Math.max(0, 1 - shrinkT);
        sizeFactor = rem;
        alphaFactor = rem * (0.4 + 0.6 * rem);
        shouldEmitSparks = rem > 0.25;
      }
    } else {
      // Snappy ignition ramp in first 0.03s
      sizeFactor = Math.min(1, 0.55 + (this.elapsed / 0.03) * 0.45);
      alphaFactor = 1;
    }

    const visiblePlume = sizeFactor > 0.015;
    this.anchorGroup.visible = visiblePlume;

    if (visiblePlume) {
      const flutterA = 0.88 + Math.sin(this.elapsed * 95) * 0.14;
      const flutterB = 0.9 + Math.cos(this.elapsed * 125) * 0.14;
      const pulseShift = (this.elapsed * 16) % 1;

      for (let i = 0; i < this.plumes.length; i++) {
        const plume = this.plumes[i];
        const f = i === 0 ? flutterA : flutterB;
        const lenScale = Math.max(0.01, sizeFactor * f);
        const radScale = Math.max(0.01, sizeFactor);

        plume.outerCone.scale.set(
          cfg.outerRadius * radScale,
          cfg.outerRadius * radScale,
          cfg.jetLength * lenScale
        );
        plume.midCone.scale.set(
          cfg.outerRadius * 0.68 * radScale,
          cfg.outerRadius * 0.68 * radScale,
          cfg.jetLength * 0.78 * lenScale
        );
        plume.coreCone.scale.set(
          cfg.coreRadius * radScale,
          cfg.coreRadius * radScale,
          cfg.jetLength * 0.52 * lenScale
        );

        plume.ring1.position.z =
          -cfg.jetLength * (0.12 + pulseShift * 0.36) * lenScale;
        plume.ring1.scale.setScalar(
          cfg.ringScale * (0.88 - pulseShift * 0.35) * radScale
        );

        const p2 = (pulseShift + 0.5) % 1;
        plume.ring2.position.z = -cfg.jetLength * (0.14 + p2 * 0.42) * lenScale;
        plume.ring2.scale.setScalar(cfg.ringScale * (0.76 - p2 * 0.35) * radScale);
      }
    }

    this.outerMat.opacity = cfg.outerOpacity * alphaFactor;
    this.midMat.opacity = cfg.outerOpacity * 0.95 * alphaFactor;
    this.coreMat.opacity = cfg.coreOpacity * alphaFactor;
    this.sparkMat.opacity = 0.92 * alphaFactor;

    // Advance trailing exhaust sparks
    const drag = Math.pow(0.86, dt * 60);
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.lifetime) {
        if (shouldEmitSparks) {
          this.respawnSpark(s);
        } else {
          s.mesh.visible = false;
        }
        continue;
      }

      s.mesh.position.x += s.velX * dt;
      s.mesh.position.y += s.velY * dt;
      s.mesh.position.z += s.velZ * dt;
      s.velX *= drag;
      s.velZ *= drag;

      const lifeRem = 1 - s.age / s.lifetime;
      const sparkScale = Math.max(0.05, sizeFactor);
      s.mesh.scale.set(
        (0.5 + 0.5 * lifeRem) * sparkScale,
        (0.5 + 0.5 * lifeRem) * sparkScale,
        (0.4 + 0.8 * lifeRem) * sparkScale
      );
    }
  }

  public dispose(): void {
    this.outerMat.dispose();
    this.midMat.dispose();
    this.coreMat.dispose();
    this.sparkMat.dispose();
  }
}
