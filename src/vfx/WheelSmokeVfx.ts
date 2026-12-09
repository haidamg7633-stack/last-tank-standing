import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

interface SmokePuffParticle {
  mesh: THREE.Mesh;
  velX: number;
  velY: number;
  velZ: number;
  spinX: number;
  spinY: number;
  baseRadius: number;
}

// Single shared soft low-poly puff geometry across all smoke emissions (zero GPU buffer leak)
const sharedPuffGeo = new THREE.IcosahedronGeometry(1, 1);

/**
 * Assault 2 (`spd-02`) Driving Smoke / Dust Trail VFX:
 * Emits translucent light-gray/dust smoke puffs symmetrically from both rear
 * tank tracks (computed from `p-duoi`'s `bodyAngle`). Each puff swells gently,
 * rises slightly, drifts backward, and fades smoothly to opacity 0.
 */
export class WheelSmokeVfx {
  public readonly root = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly puffs: SmokePuffParticle[] = [];
  private readonly duration: number;
  private readonly initialOpacity: number;
  private readonly expandScale: number;
  private elapsed = 0;

  constructor(tankX: number, tankZ: number, bodyAngle: number) {
    const cfg = GAME_CONFIG.upgrades.assault2;
    this.duration = cfg.smokeDuration;
    this.initialOpacity = cfg.smokeOpacity;
    this.expandScale = cfg.smokeExpandScale;

    this.material = new THREE.MeshLambertMaterial({
      color: cfg.smokeColor,
      transparent: true,
      opacity: this.initialOpacity,
      depthWrite: false,
    });

    // Backward & right basis vectors from hull (`p-duoi`) heading
    const backX = -Math.sin(bodyAngle);
    const backZ = -Math.cos(bodyAngle);
    const rightX = Math.cos(bodyAngle);
    const rightZ = -Math.sin(bodyAngle);

    // Emit symmetrical smoke clusters behind left (-1) and right (+1) rear tracks
    const sides: readonly number[] = [-1, 1];
    for (const side of sides) {
      const originX =
        tankX + backX * cfg.smokeRearOffset + rightX * (side * cfg.smokeTrackHalfWidth);
      const originZ =
        tankZ + backZ * cfg.smokeRearOffset + rightZ * (side * cfg.smokeTrackHalfWidth);

      // Primary + tiny secondary lobe per track for organic billowing dust silhouette
      for (let lobe = 0; lobe < 2; lobe++) {
        const mesh = new THREE.Mesh(sharedPuffGeo, this.material);
        const jitterX = (Math.random() - 0.5) * 0.22;
        const jitterZ = (Math.random() - 0.5) * 0.22;
        const baseRadius =
          cfg.smokeInitialRadius * (lobe === 0 ? 0.92 + Math.random() * 0.25 : 0.68 + Math.random() * 0.2);

        mesh.position.set(
          originX + jitterX,
          cfg.smokeStartHeight + lobe * 0.06,
          originZ + jitterZ
        );
        mesh.rotation.set(
          Math.random() * Math.PI,
          Math.random() * Math.PI,
          Math.random() * Math.PI
        );
        mesh.scale.setScalar(baseRadius);
        this.root.add(mesh);

        const driftMul = cfg.smokeDriftSpeed * (0.7 + Math.random() * 0.6);
        const sideKick = side * (0.18 + Math.random() * 0.28);
        this.puffs.push({
          mesh,
          velX: backX * driftMul + rightX * sideKick + (Math.random() - 0.5) * 0.25,
          velY: cfg.smokeRiseSpeed * (0.75 + Math.random() * 0.5),
          velZ: backZ * driftMul + rightZ * sideKick + (Math.random() - 0.5) * 0.25,
          spinX: (Math.random() - 0.5) * 2.2,
          spinY: (Math.random() - 0.5) * 2.4,
          baseRadius,
        });
      }
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const easeOut = 1 - (1 - t) * (1 - t);
    const scaleFactor = 1 + (this.expandScale - 1) * easeOut;

    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      p.mesh.position.x += p.velX * dt;
      p.mesh.position.y += p.velY * dt;
      p.mesh.position.z += p.velZ * dt;
      p.mesh.rotation.x += p.spinX * dt;
      p.mesh.rotation.y += p.spinY * dt;
      p.mesh.scale.setScalar(p.baseRadius * scaleFactor);

      // Gentle air drag so dust puffs slow down as they rise and disperse
      p.velX *= 0.94;
      p.velZ *= 0.94;
    }

    // Quick soft fade-in, smooth fade-out to 0
    const fadeIn = Math.min(1, t / 0.14);
    const fadeOut = 1 - t;
    this.material.opacity = this.initialOpacity * fadeIn * fadeOut * fadeOut;
  }

  public dispose(): void {
    this.material.dispose();
  }
}
