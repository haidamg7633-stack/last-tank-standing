import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';

/**
 * Pure visual effect for Firepower 1 Heavy Piercing Laser beam.
 * Features a thick glowing outer halo, red plasma cylinder, and bright yellow core.
 */
export class LaserBeamVisual {
  public readonly root = new THREE.Group();
  private readonly haloMaterial: THREE.MeshBasicMaterial;
  private readonly outerMaterial: THREE.MeshBasicMaterial;
  private readonly coreMaterial: THREE.MeshBasicMaterial;
  private readonly haloMesh: THREE.Mesh;
  private readonly outerMesh: THREE.Mesh;
  private readonly coreMesh: THREE.Mesh;
  private readonly helixGroup: THREE.Group | null = null;
  private readonly helixMat: THREE.MeshBasicMaterial | null = null;
  private readonly helixGeos: THREE.BufferGeometry[] = [];
  private readonly duration: number;
  private elapsed = 0;

  constructor(
    startX: number,
    startZ: number,
    dirX: number,
    dirZ: number,
    length: number,
    beamHalfWidthOverride?: number,
    isGhostEnhanced = false,
    hasOverheat = false
  ) {
    const cfg = GAME_CONFIG.upgrades.firepower1;
    const evoCfg = GAME_CONFIG.vfxEvolution.laser;
    this.duration = cfg.visualDuration;

    const created = this.createPlaceholderMesh(length);
    this.haloMesh = created.haloMesh;
    this.outerMesh = created.outerMesh;
    this.coreMesh = created.coreMesh;
    this.haloMaterial = created.haloMaterial;
    this.outerMaterial = created.outerMaterial;
    this.coreMaterial = created.coreMaterial;
    if (isGhostEnhanced) {
      this.haloMaterial.color.setHex(evoCfg.ghostHaloColor);
      this.outerMaterial.color.setHex(evoCfg.ghostOuterColor);
      this.coreMaterial.color.setHex(evoCfg.ghostCoreColor);
    } else if (hasOverheat) {
      this.haloMaterial.color.setHex(evoCfg.overheatShellColor);
      this.outerMaterial.color.setHex(evoCfg.overheatShellColor);
      this.coreMaterial.color.setHex(evoCfg.overheatCoreColor);
    }
    if (hasOverheat) {
      const helixGroup = new THREE.Group();
      const helixMat = new THREE.MeshBasicMaterial({
        color: isGhostEnhanced ? evoCfg.ghostOuterColor : evoCfg.overheatHelixColor,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const r = GAME_CONFIG.upgrades.firepower1.visual.radius * 1.15;
      const startZ = 0.1;
      const coilLen = Math.max(1, length - startZ);
      for (let strand = 0; strand < 2; strand++) {
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= 36; s++) {
          const t = s / 36;
          const ramp = Math.min(1, t / 0.06);
          const a = t * Math.PI * 2 * evoCfg.overheatHelixTurns + strand * Math.PI;
          pts.push(
            new THREE.Vector3(
              Math.cos(a) * r * ramp,
              Math.sin(a) * r * ramp,
              startZ + t * coilLen
            )
          );
        }
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 0.05, 6, false);
        this.helixGeos.push(geo);
        const helixMesh = new THREE.Mesh(geo, helixMat);
        helixMesh.renderOrder = 8;
        helixGroup.add(helixMesh);
      }
      this.helixGroup = helixGroup;
      this.helixMat = helixMat;
      created.group.add(helixGroup);
    }
    if (beamHalfWidthOverride && cfg.beamHalfWidth > 0) {
      const ratio = beamHalfWidthOverride / cfg.beamHalfWidth;
      created.group.scale.set(ratio, ratio, 1);
    }
    this.root.add(created.group);

    this.root.position.set(startX, cfg.laserMuzzleOffset.heightOffset, startZ);
    this.root.rotation.y = Math.atan2(dirX, dirZ);
  }

  /**
   * Greybox placeholder mesh: thick glowing red/yellow beam along +Z from origin.
   */
  public createPlaceholderMesh(length: number): {
    group: THREE.Group;
    haloMesh: THREE.Mesh;
    outerMesh: THREE.Mesh;
    coreMesh: THREE.Mesh;
    haloMaterial: THREE.MeshBasicMaterial;
    outerMaterial: THREE.MeshBasicMaterial;
    coreMaterial: THREE.MeshBasicMaterial;
  } {
    const vis = GAME_CONFIG.upgrades.firepower1.visual;
    const group = new THREE.Group();

    const haloGeo = new THREE.CylinderGeometry(
      vis.radius * 1.45,
      vis.radius * 1.45,
      length,
      12
    );
    const haloMaterial = new THREE.MeshBasicMaterial({
      color: vis.color,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMaterial);
    haloMesh.rotation.x = Math.PI / 2;
    haloMesh.position.z = length / 2;
    haloMesh.renderOrder = 6;
    group.add(haloMesh);

    const outerGeo = new THREE.CylinderGeometry(vis.radius, vis.radius, length, 12);
    const outerMaterial = new THREE.MeshBasicMaterial({
      color: vis.color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMaterial);
    outerMesh.rotation.x = Math.PI / 2;
    outerMesh.position.z = length / 2;
    outerMesh.renderOrder = 7;
    group.add(outerMesh);

    const coreGeo = new THREE.CylinderGeometry(
      vis.radius * 0.52,
      vis.radius * 0.52,
      length,
      10
    );
    const coreMaterial = new THREE.MeshBasicMaterial({
      color: vis.emissiveColor,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMaterial);
    coreMesh.rotation.x = Math.PI / 2;
    coreMesh.position.z = length / 2;
    coreMesh.renderOrder = 8;
    group.add(coreMesh);

    return {
      group,
      haloMesh,
      outerMesh,
      coreMesh,
      haloMaterial,
      outerMaterial,
      coreMaterial,
    };
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const progress = Math.min(1, this.elapsed / this.duration);
    const remaining = 1 - progress;

    this.haloMaterial.opacity = 0.32 * remaining;
    this.outerMaterial.opacity = 0.9 * remaining;
    this.coreMaterial.opacity = remaining;

    const thicknessScale = Math.max(0.18, remaining);
    this.haloMesh.scale.set(thicknessScale, 1, thicknessScale);
    this.outerMesh.scale.set(thicknessScale, 1, thicknessScale);
    this.coreMesh.scale.set(thicknessScale, 1, thicknessScale);
    if (this.helixGroup && this.helixMat) {
      this.helixGroup.rotation.z +=
        dt * GAME_CONFIG.vfxEvolution.laser.overheatHelixSpinSpeed;
      this.helixMat.opacity = remaining * 0.9;
    }
  }

  public dispose(): void {
    this.haloMesh.geometry.dispose();
    this.outerMesh.geometry.dispose();
    this.coreMesh.geometry.dispose();
    this.haloMaterial.dispose();
    this.outerMaterial.dispose();
    this.coreMaterial.dispose();
    for (const g of this.helixGeos) {
      g.dispose();
    }
    this.helixMat?.dispose();
  }
}
