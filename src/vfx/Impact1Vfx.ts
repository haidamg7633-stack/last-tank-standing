import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  spawnStylizedExplosion,
  type StylizedExplosionHandle,
} from './StylizedExplosionVfx';

/**
 * Firepower 3 (`atk-03` Active Skill E) Shockwave explosion VFX,
 * routed directly to the shared pooled `spawnStylizedExplosion(position, scale)` system.
 */
export class Impact1Vfx {
  public readonly root: THREE.Group;
  private readonly handle: StylizedExplosionHandle;

  constructor(
    centerX: number,
    centerZ: number,
    attackRangeRadius: number,
    _options?: { tintColor?: number; opacityScale?: number }
  ) {
    const scale = attackRangeRadius / GAME_CONFIG.stylizedExplosion.baseRadius;
    this.handle = spawnStylizedExplosion({ x: centerX, z: centerZ }, scale);
    this.root = this.handle.root;
  }

  public get isFinished(): boolean {
    return this.handle.isFinished;
  }

  public update(dt: number): void {
    this.handle.update(dt);
  }

  public dispose(): void {
    this.handle.dispose();
  }
}
