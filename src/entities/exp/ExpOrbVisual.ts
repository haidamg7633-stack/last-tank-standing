import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import type { ExpOrbLogic, ExpOrbTier } from './ExpOrbLogic';

const nCfg = GAME_CONFIG.exp.placeholder;
const pCfg = GAME_CONFIG.exp.purpleVisual;

const sharedOrbGeometry = new THREE.OctahedronGeometry(nCfg.radius, 0);
const sharedCoreGeo = new THREE.OctahedronGeometry(nCfg.radius * 0.52, 0);

const sharedNormalOrbMaterial = new THREE.MeshStandardMaterial({
  color: nCfg.color,
  emissive: nCfg.emissiveColor,
  emissiveIntensity: nCfg.emissiveIntensity,
  roughness: 0.16,
  metalness: 0.18,
  transparent: true,
  opacity: 0.92,
});

const sharedNormalCoreMat = new THREE.MeshBasicMaterial({
  color: nCfg.coreColor,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const sharedNormalGlowRingGeo = new THREE.RingGeometry(
  nCfg.glowRadius * 0.52,
  nCfg.glowRadius,
  24
);
sharedNormalGlowRingGeo.rotateX(-Math.PI / 2);

const sharedNormalGlowDiscGeo = new THREE.CircleGeometry(nCfg.glowRadius * 0.95, 24);
sharedNormalGlowDiscGeo.rotateX(-Math.PI / 2);

const sharedNormalGlowMat = new THREE.MeshBasicMaterial({
  color: nCfg.color,
  transparent: true,
  opacity: nCfg.glowOpacity,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  depthWrite: false,
});

const sharedPurpleOrbMaterial = new THREE.MeshStandardMaterial({
  color: pCfg.color,
  emissive: pCfg.emissiveColor,
  emissiveIntensity: pCfg.emissiveIntensity,
  roughness: 0.16,
  metalness: 0.18,
  transparent: true,
  opacity: 0.92,
});

const sharedPurpleCoreMat = new THREE.MeshBasicMaterial({
  color: pCfg.coreColor,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const sharedPurpleGlowRingGeo = new THREE.RingGeometry(
  pCfg.glowRadius * 0.52,
  pCfg.glowRadius,
  24
);
sharedPurpleGlowRingGeo.rotateX(-Math.PI / 2);

const sharedPurpleGlowDiscGeo = new THREE.CircleGeometry(pCfg.glowRadius * 0.95, 24);
sharedPurpleGlowDiscGeo.rotateX(-Math.PI / 2);

const sharedPurpleGlowMat = new THREE.MeshBasicMaterial({
  color: pCfg.color,
  transparent: true,
  opacity: pCfg.glowOpacity,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  depthWrite: false,
});

/**
 * Pure visual representation of an EXP Orb.
 * - Normal orb (`quai-01`): identical crystal + core + ring/disc glow VFX as purple orb,
 *   colored to match the Xung Kích (`spd`) module border (`#22c55e` / `#4ade80`).
 * - Purple orb (`quai-02` / `quai-03`): 1.2x radiant purple crystal (`#a855f7`) with
 *   white-purple core (`#f3e8ff`) and soft additive purple glow halo.
 */
export class ExpOrbVisual {
  public readonly root = new THREE.Group();
  private readonly spinGroup = new THREE.Group();
  private readonly glowGroup: THREE.Group | null = null;
  private readonly phaseOffset: number;
  private elapsed = 0;

  constructor(assetLoader: AssetLoader, tier: ExpOrbTier = 'normal') {
    this.phaseOffset = Math.random() * Math.PI * 2;

    if (tier === 'purple') {
      const crystal = this.createPurpleOrbMesh();
      this.spinGroup.add(crystal);
      this.root.add(this.spinGroup);

      const glow = new THREE.Group();
      const ring = new THREE.Mesh(sharedPurpleGlowRingGeo, sharedPurpleGlowMat);
      const disc = new THREE.Mesh(sharedPurpleGlowDiscGeo, sharedPurpleGlowMat);
      disc.scale.setScalar(0.65);
      glow.add(ring, disc);
      this.glowGroup = glow;
      this.root.add(glow);
    } else {
      const model = assetLoader.createModelSync('expOrb', () =>
        this.createPlaceholderMesh()
      );
      this.spinGroup.add(model);
      this.root.add(this.spinGroup);

      const glow = new THREE.Group();
      const ring = new THREE.Mesh(sharedNormalGlowRingGeo, sharedNormalGlowMat);
      const disc = new THREE.Mesh(sharedNormalGlowDiscGeo, sharedNormalGlowMat);
      disc.scale.setScalar(0.65);
      glow.add(ring, disc);
      this.glowGroup = glow;
      this.root.add(glow);
    }
  }

  public createPlaceholderMesh(): THREE.Object3D {
    const group = new THREE.Group();
    const s = GAME_CONFIG.exp.placeholder.scaleMultiplier;

    const outer = new THREE.Mesh(sharedOrbGeometry, sharedNormalOrbMaterial);
    outer.scale.set(0.88 * s, 1.3 * s, 0.88 * s);
    outer.castShadow = true;
    group.add(outer);

    const core = new THREE.Mesh(sharedCoreGeo, sharedNormalCoreMat);
    core.scale.set(0.85 * s, 1.25 * s, 0.85 * s);
    group.add(core);

    return group;
  }

  private createPurpleOrbMesh(): THREE.Object3D {
    const group = new THREE.Group();
    const s = GAME_CONFIG.exp.purpleVisual.scaleMultiplier;

    const outer = new THREE.Mesh(sharedOrbGeometry, sharedPurpleOrbMaterial);
    outer.scale.set(0.88 * s, 1.3 * s, 0.88 * s);
    outer.castShadow = true;
    group.add(outer);

    const core = new THREE.Mesh(sharedCoreGeo, sharedPurpleCoreMat);
    core.scale.set(0.85 * s, 1.25 * s, 0.85 * s);
    group.add(core);

    return group;
  }

  public syncFromLogic(logic: ExpOrbLogic, dt: number): void {
    this.elapsed += dt;
    const cfg = GAME_CONFIG.exp;
    const bobY =
      cfg.floatHeight +
      Math.sin(this.elapsed * cfg.bobSpeed + this.phaseOffset) * cfg.bobAmplitude;

    this.root.position.set(logic.x, bobY, logic.z);
    this.spinGroup.rotation.y += cfg.spinSpeed * dt;

    if (this.glowGroup) {
      // Keep thin glow hovered right near the floor directly below the crystal
      this.glowGroup.position.y = 0.055 - bobY;
      const pulse = 0.9 + 0.14 * Math.sin(this.elapsed * 5.2 + this.phaseOffset);
      this.glowGroup.scale.setScalar(pulse);
    }
  }

  public dispose(): void {
    // All geometries and materials are shared across orb lifetimes
  }
}
