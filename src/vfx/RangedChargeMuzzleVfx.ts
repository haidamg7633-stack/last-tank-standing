import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

const eCfg = GAME_CONFIG.rangedEnemy.electricVfx;

// Shared geometries reused across all RangedEnemy instances (max 4 active)
const sharedCoreGeo = new THREE.SphereGeometry(eCfg.muzzleGlowRadius * 0.44, 10, 8);
const sharedHaloGeo = new THREE.SphereGeometry(eCfg.muzzleGlowRadius, 12, 10);
const sharedParticleGeo = new THREE.OctahedronGeometry(0.068, 0);
const sharedSparkGeo = new THREE.PlaneGeometry(0.036, eCfg.muzzleSparkLength);

interface InwardOrbParticle {
  mesh: THREE.Mesh;
  angle: number;
  elevation: number;
  phase: number;
  speedMul: number;
  swirlDir: number;
}

interface RadialEnergySpark {
  mesh: THREE.Mesh;
  baseAngle: number;
  tiltAngle: number;
  phase: number;
}

/**
 * Upgraded 1.0s Muzzle Charge-Up VFX for `quai-02`:
 * 1. Inward converging purple-white diamond particles (~0.82m radius spiraling swiftly into muzzle tip).
 * 2. Expanding purple-white energy core + sharp short radial energy sparks flashing around the focal point.
 * 3. Clean bright pop-flash burst right on firing, then immediate shut-off.
 */
export class RangedChargeMuzzleVfx {
  public readonly root = new THREE.Group();

  private readonly coreGroup = new THREE.Group();
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly particleMatA: THREE.MeshBasicMaterial;
  private readonly particleMatB: THREE.MeshBasicMaterial;
  private readonly sparkMat: THREE.MeshBasicMaterial;

  private readonly particles: InwardOrbParticle[] = [];
  private readonly sparks: RadialEnergySpark[] = [];

  private elapsed = 0;
  private burstRemaining = 0;

  constructor() {
    const cfg = GAME_CONFIG.rangedEnemy.electricVfx;

    this.coreMat = new THREE.MeshBasicMaterial({
      color: cfg.muzzleCoreColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.haloMat = new THREE.MeshBasicMaterial({
      color: cfg.muzzleGlowColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const coreMesh = new THREE.Mesh(sharedCoreGeo, this.coreMat);
    const haloMesh = new THREE.Mesh(sharedHaloGeo, this.haloMat);
    this.coreGroup.add(haloMesh, coreMesh);
    this.root.add(this.coreGroup);

    // Layer 1: Inward swirling charge particles (#e9d5ff / #a855f7)
    this.particleMatA = new THREE.MeshBasicMaterial({
      color: cfg.inwardParticleColors[0],
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particleMatB = new THREE.MeshBasicMaterial({
      color: cfg.inwardParticleColors[1],
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (let i = 0; i < cfg.inwardParticleCount; i++) {
      const mesh = new THREE.Mesh(
        sharedParticleGeo,
        i % 2 === 0 ? this.particleMatA : this.particleMatB
      );
      this.root.add(mesh);
      this.particles.push({
        mesh,
        angle: (i / cfg.inwardParticleCount) * Math.PI * 2 + Math.random() * 0.4,
        elevation: (Math.random() - 0.5) * 1.15,
        phase: Math.random(),
        speedMul: 0.78 + Math.random() * 0.55,
        swirlDir: i % 2 === 0 ? 1 : -1,
      });
    }

    // Layer 2: Short sharp radial energy sparks flickering around the muzzle core
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: cfg.inwardParticleColors[0],
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < cfg.muzzleSparkCount; i++) {
      const mesh = new THREE.Mesh(sharedSparkGeo, this.sparkMat);
      this.root.add(mesh);
      this.sparks.push({
        mesh,
        baseAngle: (i / cfg.muzzleSparkCount) * Math.PI * 2,
        tiltAngle: (Math.random() - 0.5) * 0.7,
        phase: (i / cfg.muzzleSparkCount) * Math.PI * 2,
      });
    }

    this.root.visible = false;
  }

  public triggerFireBurst(): void {
    this.burstRemaining = GAME_CONFIG.rangedEnemy.electricVfx.fireBurstDuration;
    this.root.visible = true;
  }

  public sync(isCharging: boolean, chargeProgress: number, dt: number): void {
    const cfg = GAME_CONFIG.rangedEnemy.electricVfx;
    this.elapsed += dt;

    // Brief bright flash pop right when the shot fires, then shut off cleanly
    if (!isCharging && this.burstRemaining > 0) {
      this.burstRemaining = Math.max(0, this.burstRemaining - dt);
      const t = this.burstRemaining / Math.max(0.01, cfg.fireBurstDuration);
      const easeOut = t * t;

      this.root.visible = t > 0.01;
      this.coreGroup.visible = true;
      const burstScale = 1.1 + (1 - t) * 1.1;
      this.coreGroup.scale.setScalar(burstScale);
      this.coreMat.opacity = 0.98 * easeOut;
      this.haloMat.opacity = 0.85 * easeOut;

      for (let i = 0; i < this.particles.length; i++) {
        this.particles[i].mesh.visible = false;
      }
      this.sparkMat.opacity = 0.9 * easeOut;
      for (let i = 0; i < this.sparks.length; i++) {
        const sp = this.sparks[i];
        sp.mesh.visible = true;
        const a = sp.baseAngle + this.elapsed * 3;
        const dist = 0.16 + (1 - t) * 0.34;
        sp.mesh.position.set(Math.cos(a) * dist, Math.sin(a) * dist, 0.04);
        sp.mesh.rotation.set(0, 0, a + Math.PI * 0.5);
        sp.mesh.scale.set(1.1, 0.9 + (1 - t) * 0.8, 1);
      }
      return;
    }

    if (!isCharging) {
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    this.coreGroup.visible = true;

    const p = Math.max(0, Math.min(1, chargeProgress));
    const easeP = 1 - Math.pow(1 - p, 1.8);
    const pulse = 0.9 + 0.16 * Math.sin(this.elapsed * 32);

    // 1. Expanding muzzle core + halo
    const coreScale = (0.18 + 1.05 * easeP) * pulse;
    this.coreGroup.scale.setScalar(coreScale);
    this.coreMat.opacity = 0.32 + 0.68 * easeP;
    this.haloMat.opacity = 0.22 + 0.62 * easeP;

    // 2. Inward converging swirl particles (faster pull & brighter near end of 1.0s charge)
    const pullSpeed = 1.15 + 1.85 * easeP;
    this.particleMatA.opacity = 0.38 + 0.6 * easeP;
    this.particleMatB.opacity = 0.34 + 0.58 * easeP;

    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      pt.phase = (pt.phase + dt * pullSpeed * pt.speedMul) % 1;
      const remain = 1 - pt.phase; // 1 at outer rim -> 0 sucked into muzzle core
      const r = cfg.inwardStartRadius * Math.pow(remain, 1.25);
      const swirlAngle = pt.angle + pt.swirlDir * pt.phase * 4.4;

      pt.mesh.visible = true;
      pt.mesh.position.set(
        Math.cos(swirlAngle) * r,
        Math.sin(swirlAngle) * r * 0.82 + Math.sin(pt.elevation) * r * 0.45,
        Math.cos(pt.elevation) * r * 0.55
      );
      pt.mesh.rotation.set(this.elapsed * 5 + i, swirlAngle, 0);
      const s = (0.45 + 0.85 * Math.sin(pt.phase * Math.PI)) * (0.65 + 0.45 * easeP);
      pt.mesh.scale.setScalar(s);
    }

    // 3. Sharp short radial energy sparks crackling around the focal core
    this.sparkMat.opacity = 0.28 + 0.68 * easeP;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      const flicker = Math.sin(this.elapsed * 38 + sp.phase * 2.3);
      sp.mesh.visible = flicker > -0.25;
      if (!sp.mesh.visible) {
        continue;
      }
      const a = sp.baseAngle + this.elapsed * (4.5 + 6 * easeP);
      const dist = 0.14 + 0.24 * easeP * (0.65 + 0.35 * Math.abs(flicker));
      sp.mesh.position.set(
        Math.cos(a) * dist,
        Math.sin(a) * dist,
        Math.sin(a * 1.7 + sp.tiltAngle) * 0.1
      );
      sp.mesh.rotation.set(sp.tiltAngle, 0, a + Math.PI * 0.5);
      sp.mesh.scale.set(
        0.75 + 0.45 * easeP,
        (0.45 + 0.85 * easeP) * (0.6 + 0.4 * Math.abs(flicker)),
        1
      );
    }
  }

  public hideImmediately(): void {
    this.burstRemaining = 0;
    this.root.visible = false;
  }

  public dispose(): void {
    this.coreMat.dispose();
    this.haloMat.dispose();
    this.particleMatA.dispose();
    this.particleMatB.dispose();
    this.sparkMat.dispose();
  }
}
