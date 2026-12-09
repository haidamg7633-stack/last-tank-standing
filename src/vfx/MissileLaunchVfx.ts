import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

interface LaunchSpark {
  mesh: THREE.Mesh;
  velX: number;
  velY: number;
  velZ: number;
}

interface LaunchSmokePuff {
  mesh: THREE.Mesh;
  velX: number;
  velY: number;
  velZ: number;
  baseScale: number;
}

const sharedCoreGeo = new THREE.SphereGeometry(0.28, 12, 10);
const sharedBlastConeGeo = new THREE.ConeGeometry(0.36, 0.9, 8);
sharedBlastConeGeo.rotateX(Math.PI / 2);
sharedBlastConeGeo.translate(0, 0, 0.42);
const sharedRingGeo = new THREE.RingGeometry(0.24, 0.44, 20);
const sharedSmokeGeo = new THREE.IcosahedronGeometry(0.22, 1);
const sharedSparkGeo = new THREE.ConeGeometry(0.036, 0.34, 4);
sharedSparkGeo.rotateX(Math.PI / 2);

const FORWARD_AXIS = new THREE.Vector3(0, 0, 1);
const tempDir = new THREE.Vector3();

/**
 * Firepower 2 (`atk-02`) Top-Barrel Missile Pod Launch Burst VFX:
 * Plays a compact explosive ignition flash, expanding blast ring, subtle smoke puffs,
 * and forward sparks right at the top-barrel launcher pods when firing a missile volley.
 */
export class MissileLaunchVfx {
  public readonly root = new THREE.Group();

  private readonly coreMesh: THREE.Mesh;
  private readonly blastCone: THREE.Mesh;
  private readonly blastRing: THREE.Mesh;

  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly blastMat: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly smokeMat: THREE.MeshLambertMaterial;

  private readonly sparks: LaunchSpark[] = [];
  private readonly smokes: LaunchSmokePuff[] = [];

  private readonly duration: number;
  private readonly baseScale: number;
  private elapsed = 0;

  constructor(x: number, y: number, z: number, turretAngle: number) {
    const cfg = GAME_CONFIG.upgrades.firepower2.launchVfx;
    this.duration = cfg.duration;
    this.baseScale = cfg.scale;

    this.root.position.set(x, y, z);
    this.root.rotation.y = turretAngle;

    this.coreMat = new THREE.MeshBasicMaterial({
      color: cfg.coreColor,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.blastMat = new THREE.MeshBasicMaterial({
      color: cfg.blastColor,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.ringMat = new THREE.MeshBasicMaterial({
      color: cfg.ringColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.smokeMat = new THREE.MeshLambertMaterial({
      color: cfg.smokeColor,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    // 1. Bright core ignition orb & forward blast cone
    this.coreMesh = new THREE.Mesh(sharedCoreGeo, this.coreMat);
    this.coreMesh.scale.setScalar(this.baseScale * 0.6);
    this.root.add(this.coreMesh);

    this.blastCone = new THREE.Mesh(sharedBlastConeGeo, this.blastMat);
    this.blastCone.scale.setScalar(this.baseScale * 0.65);
    this.root.add(this.blastCone);

    // 2. Expanding blast pressure ring
    this.blastRing = new THREE.Mesh(sharedRingGeo, this.ringMat);
    this.blastRing.position.z = 0.1;
    this.blastRing.scale.setScalar(this.baseScale * 0.45);
    this.root.add(this.blastRing);

    // 3. Subtle launch exhaust smoke puffs billowing slightly back & up from the pods
    for (let i = 0; i < 3; i++) {
      const puff = new THREE.Mesh(sharedSmokeGeo, this.smokeMat);
      const side = (i - 1) * 0.22;
      puff.position.set(side, 0.04, -0.08);
      const baseScale = this.baseScale * (0.75 + Math.random() * 0.35);
      puff.scale.setScalar(baseScale);
      this.root.add(puff);
      this.smokes.push({
        mesh: puff,
        velX: side * 2.2 + (Math.random() - 0.5) * 0.6,
        velY: 1.1 + Math.random() * 0.8,
        velZ: -1.4 - Math.random() * 0.9,
        baseScale,
      });
    }

    // 4. Crisp launch sparks spraying outward from the missile pods
    for (let i = 0; i < cfg.sparkCount; i++) {
      const mesh = new THREE.Mesh(
        sharedSparkGeo,
        i % 2 === 0 ? this.ringMat : this.blastMat
      );
      const azimuth = (i / Math.max(1, cfg.sparkCount)) * Math.PI * 2 + Math.random() * 0.4;
      const spread = 0.32 + Math.random() * 0.58;
      tempDir
        .set(
          Math.cos(azimuth) * Math.sin(spread),
          Math.sin(azimuth) * Math.sin(spread) * 0.75 + 0.18,
          Math.cos(spread)
        )
        .normalize();

      const speed = 4.2 + Math.random() * 5.2;
      mesh.position.set(tempDir.x * 0.12, tempDir.y * 0.12, 0.08 + tempDir.z * 0.12);
      mesh.quaternion.setFromUnitVectors(FORWARD_AXIS, tempDir);
      mesh.scale.setScalar(this.baseScale);
      this.root.add(mesh);

      this.sparks.push({
        mesh,
        velX: tempDir.x * speed,
        velY: tempDir.y * speed,
        velZ: tempDir.z * speed,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const rem = 1 - t;

    // Fast explosive pop in first 25%, then crisp collapse
    const burst =
      t < 0.25 ? 0.6 + (t / 0.25) * 0.85 : Math.max(0.1, 1.45 * (1 - (t - 0.25) / 0.75));
    this.coreMesh.scale.setScalar(this.baseScale * burst);
    this.blastCone.scale.set(
      this.baseScale * burst * 0.85,
      this.baseScale * burst * 0.85,
      this.baseScale * (0.5 + 0.85 * rem)
    );
    this.blastRing.scale.setScalar(this.baseScale * (0.45 + Math.pow(t, 0.55) * 1.85));

    this.coreMat.opacity = Math.max(0, 1 - t * 1.4);
    this.blastMat.opacity = rem * 0.92;
    this.ringMat.opacity = rem * rem * 0.9;
    this.smokeMat.opacity = 0.52 * rem * rem;

    const drag = Math.pow(0.86, dt * 60);
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.mesh.position.x += s.velX * dt;
      s.mesh.position.y += s.velY * dt;
      s.mesh.position.z += s.velZ * dt;
      s.velX *= drag;
      s.velY = s.velY * drag - 3.8 * dt;
      s.velZ *= drag;
      s.mesh.scale.set(
        this.baseScale * (0.4 + 0.6 * rem),
        this.baseScale * (0.4 + 0.6 * rem),
        this.baseScale * (0.35 + 0.75 * rem)
      );
    }

    const smokeGrow = 1 + t * 1.45;
    for (let i = 0; i < this.smokes.length; i++) {
      const p = this.smokes[i];
      p.mesh.position.x += p.velX * dt;
      p.mesh.position.y += p.velY * dt;
      p.mesh.position.z += p.velZ * dt;
      p.velX *= 0.93;
      p.velZ *= 0.93;
      p.mesh.scale.setScalar(p.baseScale * smokeGrow);
    }
  }

  public dispose(): void {
    this.coreMat.dispose();
    this.blastMat.dispose();
    this.ringMat.dispose();
    this.smokeMat.dispose();
  }
}
