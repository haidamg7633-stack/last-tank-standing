import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

interface SparkParticle {
  mesh: THREE.Mesh;
  velX: number;
  velY: number;
  velZ: number;
  baseLength: number;
  baseRadius: number;
  isStreak: boolean;
}

// Shared static geometries (zero per-shot GPU buffer allocation)
const sharedSparkStreakGeo = new THREE.ConeGeometry(1, 1, 4);
sharedSparkStreakGeo.rotateX(Math.PI / 2);

const sharedEmberDotGeo = new THREE.OctahedronGeometry(1, 0);

// Overdrive (Rapid Assault Circuit) sharp 4-pointed star cross + perpendicular muzzle ring
function createDiamondSpikeGeo(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    0, 0.5, 0, -0.5, 0, 0, 0, -0.5, 0,
    0, 0.5, 0, 0, -0.5, 0, 0.5, 0, 0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  return geo;
}

const sharedStarBladeGeo = createDiamondSpikeGeo();
const sharedOverdriveRingGeo = new THREE.RingGeometry(0.68, 1.0, 28);

const FORWARD_AXIS = new THREE.Vector3(0, 0, 1);
const tempDir = new THREE.Vector3();

/**
 * Primary Weapon Muzzle VFX:
 * - Default: Crisp fiery spark streaks + tiny glowing embers spraying from the barrel tip.
 * - Rapid Assault Circuit (`isOverdrive = true`): 2 crossed diamond planes forming a razor-sharp
 *   4-pointed white-yellow star flashing for 0.07s + 1 perpendicular glowing orange muzzle ring
 *   expanding rapidly outward.
 */
export class MuzzleFlashVfx {
  public readonly root = new THREE.Group();

  private readonly sparkCoreMat: THREE.MeshBasicMaterial;
  private readonly sparkOuterMat: THREE.MeshBasicMaterial;
  private readonly emberMat: THREE.MeshBasicMaterial;
  private readonly overdriveRingMat: THREE.MeshBasicMaterial | null = null;
  private readonly overdriveStarGroup: THREE.Group | null = null;
  private readonly overdriveRingMesh: THREE.Mesh | null = null;
  private readonly flashLight: THREE.PointLight;

  private readonly particles: SparkParticle[] = [];

  private readonly isOverdrive: boolean;
  private readonly duration: number;
  private readonly sparkDrag: number;
  private readonly baseLightIntensity: number;
  private elapsed = 0;

  constructor(
    x: number,
    y: number,
    z: number,
    turretAngle: number,
    isOverdrive = false
  ) {
    const cfg = GAME_CONFIG.player.muzzleFlash;
    const rapidCfg = GAME_CONFIG.vfxEvolution.rapidAssault;
    this.isOverdrive = isOverdrive;
    this.duration = isOverdrive ? rapidCfg.muzzleStarDuration : cfg.duration;
    this.sparkDrag = cfg.sparkDrag;
    this.baseLightIntensity = cfg.lightIntensity * (isOverdrive ? 1.65 : 1);

    this.root.position.set(x, y, z);
    this.root.rotation.y = turretAngle;

    this.sparkCoreMat = new THREE.MeshBasicMaterial({
      color: isOverdrive ? 0xffffff : cfg.sparkCoreColor,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sparkOuterMat = new THREE.MeshBasicMaterial({
      color: isOverdrive ? 0xfef08a : cfg.sparkOuterColor,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.emberMat = new THREE.MeshBasicMaterial({
      color: cfg.emberColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    if (isOverdrive) {
      // 1. Two crossed thin planes forming a razor-sharp 4-pointed white-yellow star/cross
      const starGroup = new THREE.Group();
      starGroup.position.z = 0.12;
      starGroup.rotation.z = (Math.random() - 0.5) * 0.25;

      const bladeV = new THREE.Mesh(sharedStarBladeGeo, this.sparkOuterMat);
      bladeV.scale.set(rapidCfg.muzzleStarWidth, rapidCfg.muzzleStarLength, 1);

      const bladeH = new THREE.Mesh(sharedStarBladeGeo, this.sparkOuterMat);
      bladeH.scale.set(rapidCfg.muzzleStarLength, rapidCfg.muzzleStarWidth, 1);

      const coreV = new THREE.Mesh(sharedStarBladeGeo, this.sparkCoreMat);
      coreV.scale.set(
        rapidCfg.muzzleStarWidth * 0.55,
        rapidCfg.muzzleStarLength * 0.72,
        1
      );
      coreV.position.z = 0.01;

      const coreH = new THREE.Mesh(sharedStarBladeGeo, this.sparkCoreMat);
      coreH.scale.set(
        rapidCfg.muzzleStarLength * 0.72,
        rapidCfg.muzzleStarWidth * 0.55,
        1
      );
      coreH.position.z = 0.01;

      // Also tilt an angled X-plane along +Z so the star reads sharply from top-down isometric view
      const bladeZ = new THREE.Mesh(sharedStarBladeGeo, this.sparkCoreMat);
      bladeZ.rotation.x = Math.PI / 2;
      bladeZ.scale.set(
        rapidCfg.muzzleStarWidth * 0.75,
        rapidCfg.muzzleStarLength * 0.85,
        1
      );

      starGroup.add(bladeV, bladeH, coreV, coreH, bladeZ);
      this.overdriveStarGroup = starGroup;
      this.root.add(starGroup);

      // 2. Small glowing orange ring perpendicular to barrel expanding outward rapidly
      this.overdriveRingMat = new THREE.MeshBasicMaterial({
        color: rapidCfg.muzzleRingColor,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(sharedOverdriveRingGeo, this.overdriveRingMat);
      ringMesh.position.z = 0.16;
      ringMesh.scale.setScalar(0.14);
      this.overdriveRingMesh = ringMesh;
      this.root.add(ringMesh);
    } else {
      const scaleJitter = cfg.scale * (0.9 + Math.random() * 0.2);

      // Default Mode: Crisp fiery spark streaks spraying outward from the muzzle tip
      for (let i = 0; i < cfg.sparkCount; i++) {
        const mat = i % 2 === 0 ? this.sparkCoreMat : this.sparkOuterMat;
        const mesh = new THREE.Mesh(sharedSparkStreakGeo, mat);

        const azimuth =
          (i / Math.max(1, cfg.sparkCount)) * Math.PI * 2 +
          (Math.random() - 0.5) * 0.55;
        const coneAngle = (0.14 + Math.random() * 0.86) * cfg.spreadAngle;
        const sinCone = Math.sin(coneAngle);
        const dirX = Math.cos(azimuth) * sinCone;
        const dirY = Math.sin(azimuth) * sinCone * 0.72 + 0.08;
        const dirZ = Math.cos(coneAngle);

        tempDir.set(dirX, dirY, dirZ).normalize();
        const speed =
          (cfg.sparkSpeedMin +
            Math.random() * (cfg.sparkSpeedMax - cfg.sparkSpeedMin)) *
          scaleJitter;
        const baseLength = cfg.sparkLength * scaleJitter * (0.65 + Math.random() * 0.65);
        const baseRadius = cfg.sparkRadius * scaleJitter * (0.8 + Math.random() * 0.4);

        mesh.position.set(
          tempDir.x * 0.06,
          tempDir.y * 0.06,
          0.05 + tempDir.z * 0.06
        );
        mesh.quaternion.setFromUnitVectors(FORWARD_AXIS, tempDir);
        mesh.scale.set(baseRadius, baseRadius, baseLength);
        this.root.add(mesh);

        this.particles.push({
          mesh,
          velX: tempDir.x * speed,
          velY: tempDir.y * speed,
          velZ: tempDir.z * speed,
          baseLength,
          baseRadius,
          isStreak: true,
        });
      }

      // Tiny glowing ember dots fanning around the barrel tip
      for (let i = 0; i < cfg.emberCount; i++) {
        const mesh = new THREE.Mesh(sharedEmberDotGeo, this.emberMat);
        const azimuth = Math.random() * Math.PI * 2;
        const coneAngle = (0.25 + Math.random() * 0.9) * cfg.spreadAngle;
        const sinCone = Math.sin(coneAngle);
        tempDir
          .set(
            Math.cos(azimuth) * sinCone,
            Math.sin(azimuth) * sinCone * 0.75 + 0.14,
            Math.cos(coneAngle)
          )
          .normalize();

        const speed =
          (cfg.sparkSpeedMin * 0.65 +
            Math.random() * (cfg.sparkSpeedMax * 0.65)) *
          scaleJitter;
        const size = cfg.emberSize * scaleJitter * (0.7 + Math.random() * 0.6);

        mesh.position.set(
          tempDir.x * 0.05,
          tempDir.y * 0.05,
          0.04 + tempDir.z * 0.05
        );
        mesh.scale.setScalar(size);
        this.root.add(mesh);

        this.particles.push({
          mesh,
          velX: tempDir.x * speed,
          velY: tempDir.y * speed,
          velZ: tempDir.z * speed,
          baseLength: size,
          baseRadius: size,
          isStreak: false,
        });
      }
    }

    this.flashLight = new THREE.PointLight(
      isOverdrive ? 0xfbbf24 : cfg.lightColor,
      this.baseLightIntensity,
      cfg.lightDistance
    );
    this.flashLight.position.z = 0.2;
    this.root.add(this.flashLight);
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const remaining = 1 - t;

    this.flashLight.intensity = this.baseLightIntensity * remaining * remaining;

    if (this.isOverdrive) {
      const rapidCfg = GAME_CONFIG.vfxEvolution.rapidAssault;
      this.sparkCoreMat.opacity = remaining * 0.98;
      this.sparkOuterMat.opacity = remaining * 0.92;
      if (this.overdriveStarGroup) {
        const punch = 0.85 + Math.sin(t * Math.PI) * 0.45;
        this.overdriveStarGroup.scale.setScalar(punch * Math.max(0.2, remaining + 0.15));
      }
      if (this.overdriveRingMesh && this.overdriveRingMat) {
        const easeOut = 1 - (1 - t) * (1 - t);
        const r = 0.14 + (rapidCfg.muzzleRingMaxRadius - 0.14) * easeOut;
        this.overdriveRingMesh.scale.setScalar(r);
        this.overdriveRingMesh.position.z = 0.16 + easeOut * 0.22;
        this.overdriveRingMat.opacity = remaining * 0.95;
      }
      return;
    }

    this.sparkCoreMat.opacity = Math.max(0, 1 - t * 1.15) * 0.95;
    this.sparkOuterMat.opacity = remaining * 0.88;
    this.emberMat.opacity = remaining * 0.9;

    const dragFactor = Math.pow(this.sparkDrag, dt * 60);
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.mesh.position.x += p.velX * dt;
      p.mesh.position.y += p.velY * dt;
      p.mesh.position.z += p.velZ * dt;

      p.velX *= dragFactor;
      p.velY = p.velY * dragFactor - 4.5 * dt;
      p.velZ *= dragFactor;

      if (p.isStreak) {
        const speed = Math.hypot(p.velX, p.velY, p.velZ);
        if (speed > 0.05) {
          tempDir.set(p.velX / speed, p.velY / speed, p.velZ / speed);
          p.mesh.quaternion.setFromUnitVectors(FORWARD_AXIS, tempDir);
        }
        const lenScale = Math.max(0.08, p.baseLength * (0.3 + 0.7 * remaining));
        const radScale = Math.max(0.008, p.baseRadius * (0.45 + 0.55 * remaining));
        p.mesh.scale.set(radScale, radScale, lenScale);
      } else {
        const dotScale = Math.max(0.008, p.baseRadius * (0.35 + 0.65 * remaining));
        p.mesh.scale.setScalar(dotScale);
      }
    }
  }

  public dispose(): void {
    this.sparkCoreMat.dispose();
    this.sparkOuterMat.dispose();
    this.emberMat.dispose();
    this.overdriveRingMat?.dispose();
  }
}
