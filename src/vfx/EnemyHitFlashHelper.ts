import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

const sharedHitFlashMaterial = new THREE.MeshBasicMaterial({
  color: GAME_CONFIG.enemy.hitFlashColor,
});

interface MeshMaterialBackup {
  readonly mesh: THREE.Mesh;
  readonly original: THREE.Material | THREE.Material[];
}

/**
 * Lightweight per-enemy hit-flash controller for cloned .glb models:
 * - Zero material allocations while alive (shares template materials at rest).
 * - Only swaps meshes to a single shared white flash material during hitFlashTimer > 0
 *   so hitting one enemy never flashes the rest of the horde.
 * - Restores original materials cleanly before death fade or disposal.
 */
export class EnemyHitFlashController {
  private readonly meshBackups: MeshMaterialBackup[] = [];
  private isFlashing = false;

  public bindModel(modelRoot: THREE.Object3D): void {
    this.meshBackups.length = 0;
    modelRoot.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        this.meshBackups.push({
          mesh: child,
          original: child.material,
        });
      }
    });
  }

  public setFlashing(flashing: boolean): void {
    if (this.isFlashing === flashing) {
      return;
    }
    this.isFlashing = flashing;

    for (let i = 0; i < this.meshBackups.length; i++) {
      const entry = this.meshBackups[i];
      entry.mesh.material = flashing ? sharedHitFlashMaterial : entry.original;
    }
  }

  public restore(): void {
    this.setFlashing(false);
  }
}
