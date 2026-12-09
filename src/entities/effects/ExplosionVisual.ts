import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import {
  spawnStylizedExplosion,
  type StylizedExplosionHandle,
} from '../../vfx/StylizedExplosionVfx';

/**
 * Shared radial explosion visual wrapper delegating directly to `spawnStylizedExplosion`.
 */
export class ExplosionVisual {
  public readonly root: THREE.Group;
  private readonly handle: StylizedExplosionHandle;

  constructor(
    centerX: number,
    centerZ: number,
    maxRadius: number,
    _duration?: number
  ) {
    const scale = maxRadius / GAME_CONFIG.stylizedExplosion.baseRadius;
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
