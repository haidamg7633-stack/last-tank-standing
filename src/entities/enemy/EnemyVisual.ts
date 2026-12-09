import * as THREE from 'three';
import type { AssetLoader } from '../../utils/AssetLoader';
import type { BaseEnemyLogic } from './EnemyLogic';
import { EnemyDeathFadeController } from '../../vfx/EnemyDeathFadeHelper';
import { EnemyHitFlashController } from '../../vfx/EnemyHitFlashHelper';

/**
 * Pure visual representation of Melee Enemy (`quai-01.glb`, normalized to 0.5x Player).
 * Strictly reads state from EnemyLogic; pivot is grounded at bottom-center (y = 0) facing +Z.
 * Zero primitive placeholder geometry.
 */
export class EnemyVisual {
  public readonly root = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly hitFlash = new EnemyHitFlashController();
  private readonly deathFade = new EnemyDeathFadeController();

  constructor(assetLoader: AssetLoader) {
    const model = assetLoader.createNormalizedModelSync('enemy');
    this.modelSlot.add(model);
    this.root.add(this.modelSlot);
    this.hitFlash.bindModel(this.modelSlot);
  }

  public syncFromLogic(logic: BaseEnemyLogic, _dt = 0): void {
    this.root.position.set(logic.x, 0, logic.z);
    this.root.rotation.y = logic.rotationY;
    this.hitFlash.setFlashing(logic.hitFlashTimer > 0);
  }

  public beginDeathFade(): void {
    this.hitFlash.restore();
    this.deathFade.beginFade(this.modelSlot);
  }

  public setFadeOpacity(remainingRatio: number): void {
    this.deathFade.setRemainingRatio(remainingRatio);
  }

  public dispose(): void {
    this.hitFlash.restore();
    this.deathFade.dispose();
  }
}
