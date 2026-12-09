import * as THREE from 'three';
import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';

interface DebrisChunk {
  readonly mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rotVx: number;
  rotVy: number;
  rotVz: number;
  baseScale: number;
  bounced: boolean;
}

const sharedDodecaGeo = new THREE.DodecahedronGeometry(1, 0);
const sharedTetraGeo = new THREE.TetrahedronGeometry(1, 0);
const sharedMaterialCache = new Map<number, THREE.MeshStandardMaterial>();

function getSharedDebrisMaterial(colorHex: number): THREE.MeshStandardMaterial {
  let mat = sharedMaterialCache.get(colorHex);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.9,
      metalness: 0.06,
      flatShading: true,
    });
    sharedMaterialCache.set(colorHex, mat);
  }
  return mat;
}

/**
 * Low-poly shattering debris burst spawned alongside `spawnStylizedExplosion`
 * whenever Boss destroys an inner map obstacle:
 * - Launches 4-6 flat-shaded polygon chunks matching the active biome palette.
 * - Low parabolic arc, gentle spin, single ground bounce on `y = 0`, then scales to 0 in `~0.8s`.
 * - Reuses shared geometries & cached materials for zero runtime GPU allocation.
 */
export class ObstacleDebrisVfx {
  public readonly root = new THREE.Group();
  public isFinished = false;

  private readonly chunks: DebrisChunk[] = [];
  private readonly duration: number;
  private elapsed = 0;

  constructor(x: number, z: number, mapId: MapId, obstacleRadius = 1.6) {
    const cfg = GAME_CONFIG.visualPolish.obstacleDebris;
    this.duration = cfg.durationSec;

    const palette =
      cfg.paletteByMap[mapId] ?? cfg.paletteByMap['mat-trang'];
    const count =
      cfg.countMin +
      Math.floor(Math.random() * (cfg.countMax - cfg.countMin + 1));

    const spawnSpread = Math.min(1.4, Math.max(0.35, obstacleRadius * 0.45));

    for (let i = 0; i < count; i++) {
      const geo = i % 2 === 0 ? sharedDodecaGeo : sharedTetraGeo;
      const colorHex = palette[i % palette.length];
      const mat = getSharedDebrisMaterial(colorHex);
      const mesh = new THREE.Mesh(geo, mat);

      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.65;
      const horizSpeed =
        cfg.speedMin + Math.random() * (cfg.speedMax - cfg.speedMin);
      const upSpeed =
        cfg.upSpeedMin + Math.random() * (cfg.upSpeedMax - cfg.upSpeedMin);
      const baseScale =
        cfg.chunkSizeMin +
        Math.random() * (cfg.chunkSizeMax - cfg.chunkSizeMin);

      mesh.position.set(
        x + Math.cos(angle) * spawnSpread * Math.random(),
        0.35 + Math.random() * 0.55,
        z + Math.sin(angle) * spawnSpread * Math.random()
      );
      mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI
      );
      mesh.scale.set(
        baseScale * (0.85 + Math.random() * 0.35),
        baseScale * (0.7 + Math.random() * 0.4),
        baseScale * (0.85 + Math.random() * 0.35)
      );
      mesh.castShadow = false;
      mesh.receiveShadow = false;

      this.root.add(mesh);
      this.chunks.push({
        mesh,
        vx: Math.cos(angle) * horizSpeed,
        vy: upSpeed,
        vz: Math.sin(angle) * horizSpeed,
        rotVx: (Math.random() - 0.5) * 11,
        rotVy: (Math.random() - 0.5) * 11,
        rotVz: (Math.random() - 0.5) * 11,
        baseScale,
        bounced: false,
      });
    }
  }

  public update(dt: number): void {
    if (this.isFinished || dt <= 0) {
      return;
    }

    const cfg = GAME_CONFIG.visualPolish.obstacleDebris;
    this.elapsed += dt;
    if (this.elapsed >= this.duration) {
      this.isFinished = true;
      return;
    }

    const t = this.elapsed / this.duration;
    // Hold full chunk size through arc & bounce, then shrink smoothly to 0 in final 35%
    const shrinkFactor = t > 0.65 ? Math.max(0.001, 1 - (t - 0.65) / 0.35) : 1;

    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      c.vy -= cfg.gravity * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;

      const floorY = c.baseScale * 0.45 * shrinkFactor;
      if (c.mesh.position.y <= floorY) {
        c.mesh.position.y = floorY;
        if (!c.bounced && c.vy < -0.5) {
          c.bounced = true;
          c.vy = -c.vy * cfg.bounceRestitution;
          c.vx *= 0.62;
          c.vz *= 0.62;
          c.rotVx *= 0.5;
          c.rotVy *= 0.5;
          c.rotVz *= 0.5;
        } else {
          c.vy = 0;
          c.vx *= 0.82;
          c.vz *= 0.82;
          c.rotVx *= 0.8;
          c.rotVy *= 0.8;
          c.rotVz *= 0.8;
        }
      }

      c.mesh.rotation.x += c.rotVx * dt;
      c.mesh.rotation.y += c.rotVy * dt;
      c.mesh.rotation.z += c.rotVz * dt;

      if (shrinkFactor < 1) {
        c.mesh.scale.setScalar(c.baseScale * shrinkFactor);
      }
    }
  }

  public dispose(): void {
    // Shared geometries & materials are cached globally; simply detach meshes cleanly
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    this.chunks.length = 0;
  }
}
