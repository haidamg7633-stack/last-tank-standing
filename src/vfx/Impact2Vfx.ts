import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  spawnStylizedExplosion,
  type StylizedExplosionHandle,
} from './StylizedExplosionVfx';

/**
 * Firepower 2 (`atk-02`) Missile AoE & Overheat mini-blast explosion VFX,
 * routed directly to the shared pooled `spawnStylizedExplosion(position, scale)` system.
 */
export class Impact2Vfx {
  public readonly root: THREE.Group;
  private readonly handle: StylizedExplosionHandle;

  constructor(centerX: number, centerZ: number, blastRadius: number) {
    const scale = blastRadius / GAME_CONFIG.stylizedExplosion.baseRadius;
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
