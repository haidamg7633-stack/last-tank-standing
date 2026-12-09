import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import type { BaseEnemyLogic } from './EnemyLogic';
import { ChargerEnemyLogic } from './ChargerEnemyLogic';
import { EnemyDeathFadeController } from '../../vfx/EnemyDeathFadeHelper';
import { EnemyHitFlashController } from '../../vfx/EnemyHitFlashHelper';
import { ChargerDrillVortexVfx } from '../../vfx/ChargerDrillVortexVfx';

const cfg = GAME_CONFIG.chargerEnemy;
// Unit-width ground lane geometry scaled dynamically to exact normalized quai-03 width
const sharedUnitTelegraphGeo = new THREE.PlaneGeometry(1, cfg.chargeDistance);

/**
 * Pure visual representation of ChargerEnemy (`quai-03.glb`, normalized to 0.75x Player):
 * - Zero primitive placeholder geometry.
 * - Grounded `atk-03`-style rotational vibration strictly during `WINDUP` (visual mesh only).
 * - High-speed helical wind vortex wrapped around the front drill during `WINDUP` & `CHARGE`.
 * - Red ground telegraph lane scaled precisely to `quai-03`'s measured width * chargeWidthMultiplier.
 */
export class ChargerEnemyVisual {
  public readonly root = new THREE.Group();
  private readonly yawGroup = new THREE.Group();
  private readonly shakeGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly telegraphGroup = new THREE.Group();
  private readonly telegraphBgMesh: THREE.Mesh;
  private readonly telegraphBgMat: THREE.MeshBasicMaterial;
  private readonly telegraphFillMesh: THREE.Mesh;
  private readonly telegraphFillMat: THREE.MeshBasicMaterial;

  private readonly drillVortex = new ChargerDrillVortexVfx();
  private readonly hitFlash = new EnemyHitFlashController();
  private readonly deathFade = new EnemyDeathFadeController();

  private elapsed = 0;

  constructor(assetLoader: AssetLoader, chargeWidth?: number) {
    const tCfg = cfg.telegraph;
    const metrics = assetLoader.getNormalizedMetrics('chargerEnemy');
    const resolvedWidth =
      chargeWidth ??
      (metrics
        ? metrics.width * cfg.chargeWidthMultiplier
        : cfg.hitboxRadius * 2 * cfg.chargeWidthMultiplier);

    const model = assetLoader.createNormalizedModelSync('chargerEnemy');
    this.modelSlot.add(model);
    this.hitFlash.bindModel(this.modelSlot);

    this.shakeGroup.add(this.modelSlot);
    this.shakeGroup.add(this.drillVortex.root);
    this.yawGroup.add(this.shakeGroup);
    this.root.add(this.yawGroup);

    // Red ground telegraph lane along +Z matched strictly to scaled quai-03 chassis width
    this.telegraphBgMat = new THREE.MeshBasicMaterial({
      color: tCfg.color,
      transparent: true,
      opacity: tCfg.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.telegraphBgMesh = new THREE.Mesh(sharedUnitTelegraphGeo, this.telegraphBgMat);
    this.telegraphBgMesh.rotation.x = -Math.PI / 2;
    this.telegraphBgMesh.scale.set(resolvedWidth, 1, 1);
    this.telegraphBgMesh.position.set(0, 0.035, cfg.chargeDistance / 2);
    this.telegraphGroup.add(this.telegraphBgMesh);

    this.telegraphFillMat = new THREE.MeshBasicMaterial({
      color: tCfg.lockedColor,
      transparent: true,
      opacity: tCfg.fillOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.telegraphFillMesh = new THREE.Mesh(
      sharedUnitTelegraphGeo,
      this.telegraphFillMat
    );
    this.telegraphFillMesh.rotation.x = -Math.PI / 2;
    this.telegraphFillMesh.scale.set(resolvedWidth * tCfg.innerWidthRatio, 0.02, 1);
    this.telegraphFillMesh.position.set(0, 0.045, 0);
    this.telegraphGroup.add(this.telegraphFillMesh);

    this.telegraphGroup.visible = false;
    this.root.add(this.telegraphGroup);
  }

  public syncFromLogic(logic: BaseEnemyLogic, dt = 0): void {
    this.elapsed += dt;
    this.root.position.set(logic.x, 0, logic.z);
    this.yawGroup.rotation.y = logic.rotationY;
    this.hitFlash.setFlashing(logic.hitFlashTimer > 0);

    if (!(logic instanceof ChargerEnemyLogic)) {
      return;
    }

    const tCfg = cfg.telegraph;
    const laneWidth = logic.chargeWidth;
    this.telegraphBgMesh.scale.x = laneWidth;

    if (logic.isTelegraphing) {
      this.telegraphGroup.visible = true;
      this.telegraphGroup.rotation.y = logic.chargeAngle;

      const progress = Math.max(0.02, logic.windupProgress);
      this.telegraphFillMesh.scale.set(laneWidth * tCfg.innerWidthRatio, progress, 1);
      this.telegraphFillMesh.position.z = (cfg.chargeDistance * progress) / 2;

      if (logic.isDirectionLocked) {
        this.telegraphBgMat.color.setHex(tCfg.lockedColor);
        this.telegraphBgMat.opacity = tCfg.lockedOpacity;
        this.telegraphFillMat.opacity = tCfg.fillLockedOpacity;
      } else {
        this.telegraphBgMat.color.setHex(tCfg.color);
        this.telegraphBgMat.opacity = tCfg.opacity;
        this.telegraphFillMat.opacity = tCfg.fillOpacity;
      }

      // Grounded rotational vibration matching Firepower 3 (`atk-03`) wind-up shake style
      const shakeCfg = cfg.windupShake;
      const intensity = 0.45 + 0.85 * progress;
      const phase = this.elapsed * shakeCfg.frequency;
      this.shakeGroup.position.set(
        Math.sin(phase * 1.13) * shakeCfg.positionAmplitude * intensity,
        0,
        Math.cos(phase * 1.31) * shakeCfg.positionAmplitude * intensity
      );
      this.shakeGroup.rotation.set(
        0,
        Math.sin(phase) * shakeCfg.yawAmplitude * intensity,
        0
      );
    } else {
      this.telegraphGroup.visible = false;
      this.shakeGroup.position.set(0, 0, 0);
      this.shakeGroup.rotation.set(0, 0, 0);
    }

    // Sync front drill helical wind vortex across WINDUP -> CHARGE -> fade out
    this.drillVortex.sync(logic.state, logic.windupProgress, dt);
  }

  public beginDeathFade(): void {
    this.telegraphGroup.visible = false;
    this.drillVortex.hideImmediately();
    this.shakeGroup.position.set(0, 0, 0);
    this.shakeGroup.rotation.set(0, 0, 0);
    this.hitFlash.restore();
    this.deathFade.beginFade(this.modelSlot);
  }

  public setFadeOpacity(remainingRatio: number): void {
    this.deathFade.setRemainingRatio(remainingRatio);
  }

  public dispose(): void {
    this.hitFlash.restore();
    this.deathFade.dispose();
    this.drillVortex.dispose();
    this.telegraphBgMat.dispose();
    this.telegraphFillMat.dispose();
  }
}
