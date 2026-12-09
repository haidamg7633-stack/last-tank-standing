import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

/**
 * Isolated helper for enemy death fade-out:
 * - Clones every mesh material on the dying enemy so shared materials on living
 *   enemies (including future .glb instances) are never affected.
 * - Immediately dims/darkens the corpse and drops opacity to deathInitialOpacity (~0.45)
 *   on the exact frame of death, then smoothly fades from that level down to 0 over 1s.
 * - Disposes all cloned materials cleanly once removed from the scene.
 */
export class EnemyDeathFadeController {
  private clonedMaterials: THREE.Material[] = [];
  private isPrepared = false;

  public beginFade(targetRoot: THREE.Object3D): void {
    if (this.isPrepared) {
      return;
    }
    this.isPrepared = true;

    const initialOpacity = GAME_CONFIG.enemy.deathInitialOpacity;
    const darken = GAME_CONFIG.enemy.deathDarkenMultiplier;

    targetRoot.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) {
        return;
      }

      child.castShadow = false;
      child.receiveShadow = false;

      if (Array.isArray(child.material)) {
        const clones = child.material.map((m) => this.cloneAndDimMaterial(m, initialOpacity, darken));
        child.material = clones;
        this.clonedMaterials.push(...clones);
      } else if (child.material) {
        const clone = this.cloneAndDimMaterial(child.material, initialOpacity, darken);
        child.material = clone;
        this.clonedMaterials.push(clone);
      }
    });
  }

  private cloneAndDimMaterial(
    original: THREE.Material,
    initialOpacity: number,
    darkenMultiplier: number
  ): THREE.Material {
    const clone = original.clone();
    clone.transparent = true;
    clone.depthWrite = false;
    clone.opacity = initialOpacity;

    if (
      clone instanceof THREE.MeshStandardMaterial ||
      clone instanceof THREE.MeshBasicMaterial ||
      clone instanceof THREE.MeshLambertMaterial ||
      clone instanceof THREE.MeshPhongMaterial
    ) {
      clone.color.multiplyScalar(darkenMultiplier);
    }

    if (clone instanceof THREE.MeshStandardMaterial) {
      clone.emissive.multiplyScalar(0.15);
      clone.emissiveIntensity = 0;
    }

    clone.needsUpdate = true;
    return clone;
  }

  /**
   * Updates opacity smoothly from deathInitialOpacity down to 0 as remainingRatio goes 1 -> 0.
   */
  public setRemainingRatio(remainingRatio: number): void {
    const clamped = Math.max(0, Math.min(1, remainingRatio));
    const alpha = GAME_CONFIG.enemy.deathInitialOpacity * clamped;
    for (let i = 0; i < this.clonedMaterials.length; i++) {
      this.clonedMaterials[i].opacity = alpha;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.clonedMaterials.length; i++) {
      this.clonedMaterials[i].dispose();
    }
    this.clonedMaterials = [];
    this.isPrepared = false;
  }
}
