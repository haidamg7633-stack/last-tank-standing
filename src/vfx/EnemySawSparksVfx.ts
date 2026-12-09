import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { BaseEnemyLogic } from '../entities/enemy/EnemyLogic';

interface SawSparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  lifetime: number;
  headR: number;
  headG: number;
  headB: number;
  tailR: number;
  tailG: number;
  tailB: number;
}

const MAX_SAW_SPARKS = 540;
const MAX_GLOW_CORES = GAME_CONFIG.enemy.maxActiveEnemies * 2;

function createRadialSparkGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 240, 1.0)');
    grad.addColorStop(0.28, 'rgba(254, 240, 138, 0.92)');
    grad.addColorStop(0.6, 'rgba(249, 115, 22, 0.45)');
    grad.addColorStop(1.0, 'rgba(249, 115, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled high-visibility friction sparks + flickering saw-contact glow cores for `quai-01`.
 * - Renders 5–7 bold crossed-ribbon sparks per enemy (white-yellow `#fef9c3`/`#fde047` hot head
 *   fading to fiery orange `#f97316` tail, `AdditiveBlending`) in 1 single draw call.
 * - Renders flickering friction `glow core` hotspots right at both front saw edges in 1 batched
 *   `InstancedMesh` draw call (total 2 draw calls for the entire horde!).
 */
export class EnemySawSparksVfx {
  public readonly root = new THREE.Group();

  private readonly particles: SawSparkParticle[] = [];
  private readonly spawnCursorByEnemy = new Map<number, number>();

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;

  private readonly glowGeo: THREE.PlaneGeometry;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly glowInstances: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  private readonly headColorA = new THREE.Color();
  private readonly headColorB = new THREE.Color();
  private readonly tailColor = new THREE.Color();

  private poolCursor = 0;
  private elapsed = 0;

  constructor() {
    const cfg = GAME_CONFIG.enemy.sawSparksVfx;
    this.headColorA.setHex(cfg.headColor);
    this.headColorB.setHex(cfg.midColor);
    this.tailColor.setHex(cfg.tailColor);

    for (let i = 0; i < MAX_SAW_SPARKS; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        lifetime: 0.18,
        headR: 1,
        headG: 0.98,
        headB: 0.76,
        tailR: 0.98,
        tailG: 0.45,
        tailB: 0.09,
      });
    }

    // 2 crossed quads per spark (12 vertices = 36 floats) so streaks read thick from top-down camera
    this.positions = new Float32Array(MAX_SAW_SPARKS * 12 * 3);
    this.colors = new Float32Array(MAX_SAW_SPARKS * 12 * 3);

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(this.colors, 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('color', colAttr);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const sparkMesh = new THREE.Mesh(this.geometry, this.material);
    sparkMesh.frustumCulled = false;
    this.root.add(sparkMesh);

    // Batched flickering friction glow cores right at front saw blade contact points
    this.glowGeo = new THREE.PlaneGeometry(cfg.glowRadius * 2, cfg.glowRadius * 2);
    this.glowGeo.rotateX(-Math.PI / 2);
    this.glowTex = createRadialSparkGlowTexture();
    this.glowMat = new THREE.MeshBasicMaterial({
      map: this.glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.glowInstances = new THREE.InstancedMesh(
      this.glowGeo,
      this.glowMat,
      MAX_GLOW_CORES
    );
    this.glowInstances.count = 0;
    this.glowInstances.frustumCulled = false;
    this.root.add(this.glowInstances);
  }

  public update(enemies: readonly BaseEnemyLogic[], dt: number): void {
    this.elapsed += dt;
    const cfg = GAME_CONFIG.enemy.sawSparksVfx;
    const avgLife = (cfg.lifetimeMin + cfg.lifetimeMax) * 0.5;
    const spawnInterval = avgLife / Math.max(1, cfg.sparksPerEnemy);

    // 1. Emit dense alternating sparks & place flickering glow cores at both front saws
    let glowCount = 0;
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (!enemy.isAlive || enemy.kind !== 'melee') {
        continue;
      }

      let timer =
        (this.spawnCursorByEnemy.get(enemy.id) ?? Math.random() * spawnInterval) - dt;
      // Spawn up to 2 sparks per frame if needed on low dt spikes to keep 5–7 live streaks
      let burstGuard = 0;
      while (timer <= 0 && burstGuard < 2) {
        timer += spawnInterval * (0.7 + Math.random() * 0.6);
        this.spawnSparkForEnemy(enemy);
        burstGuard += 1;
      }
      this.spawnCursorByEnemy.set(enemy.id, timer);

      // Update left & right flickering saw friction glow cores
      if (glowCount + 2 <= MAX_GLOW_CORES) {
        const sinY = Math.sin(enemy.rotationY);
        const cosY = Math.cos(enemy.rotationY);

        for (let side = -1; side <= 1; side += 2) {
          const phase =
            this.elapsed * cfg.glowFlickerFreq + enemy.id * 1.7 + side * 2.1;
          const flicker = 0.52 + 0.48 * Math.abs(Math.sin(phase));
          const gx = enemy.x + cosY * (side * cfg.emitterOffsetX) + sinY * cfg.emitterOffsetZ;
          const gz = enemy.z - sinY * (side * cfg.emitterOffsetX) + cosY * cfg.emitterOffsetZ;

          this.dummy.position.set(gx, cfg.emitterOffsetY + 0.03, gz);
          this.dummy.rotation.set(0, phase * 0.4, 0);
          this.dummy.scale.setScalar(0.65 + 0.65 * flicker);
          this.dummy.updateMatrix();
          this.glowInstances.setMatrixAt(glowCount, this.dummy.matrix);
          glowCount += 1;
        }
      }
    }

    this.glowInstances.count = glowCount;
    this.glowInstances.instanceMatrix.needsUpdate = true;

    // Prune timers for dead enemies periodically
    if (this.spawnCursorByEnemy.size > enemies.length + 16) {
      const aliveIds = new Set<number>();
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].isAlive && enemies[i].kind === 'melee') {
          aliveIds.add(enemies[i].id);
        }
      }
      this.spawnCursorByEnemy.forEach((_val, id) => {
        if (!aliveIds.has(id)) {
          this.spawnCursorByEnemy.delete(id);
        }
      });
    }

    // 2. Integrate active sparks & write crossed gradient quads (hot yellow-white head -> bright orange tail)
    let drawVerts = 0;
    const halfW = cfg.sparkHalfWidth;
    const baseLen = cfg.sparkLength;
    const gravity = cfg.gravity;

    for (let i = 0; i < MAX_SAW_SPARKS; i++) {
      const p = this.particles[i];
      if (!p.active) {
        continue;
      }

      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        continue;
      }

      p.vy -= gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.08, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const lifeRatio = 1 - p.age / p.lifetime;
      const speed = Math.hypot(p.vx, p.vy, p.vz) || 1;
      const dx = p.vx / speed;
      const dy = p.vy / speed;
      const dz = p.vz / speed;

      const len = baseLen * (0.5 + 0.65 * lifeRatio);
      const tx = p.x - dx * len;
      const ty = Math.max(0.06, p.y - dy * len);
      const tz = p.z - dz * len;

      // Crossed quad #1: horizontal XZ perpendicular (bold from top-down camera)
      const horiz = Math.hypot(dx, dz) || 1;
      const wHead = halfW * (0.55 + 0.55 * lifeRatio);
      const wTail = wHead * 0.18;
      const sx1 = (-dz / horiz) * wHead;
      const sz1 = (dx / horiz) * wHead;
      const sx1T = (-dz / horiz) * wTail;
      const sz1T = (dx / horiz) * wTail;

      // Crossed quad #2: vertical perpendicular so angled side streaks never thin out
      const sy2 = wHead * 0.9;
      const sy2T = wTail * 0.9;

      const headFade = Math.min(1, lifeRatio * 1.25);
      const tailFade = lifeRatio * 0.72;

      drawVerts = this.writeSparkQuad(
        drawVerts,
        p.x - sx1,
        p.y,
        p.z - sz1,
        p.x + sx1,
        p.y,
        p.z + sz1,
        tx - sx1T,
        ty,
        tz - sz1T,
        tx + sx1T,
        ty,
        tz + sz1T,
        p.headR * headFade,
        p.headG * headFade,
        p.headB * headFade,
        p.tailR * tailFade,
        p.tailG * tailFade,
        p.tailB * tailFade
      );

      drawVerts = this.writeSparkQuad(
        drawVerts,
        p.x,
        p.y - sy2,
        p.z,
        p.x,
        p.y + sy2,
        p.z,
        tx,
        Math.max(0.05, ty - sy2T),
        tz,
        tx,
        ty + sy2T,
        tz,
        p.headR * headFade,
        p.headG * headFade,
        p.headB * headFade,
        p.tailR * tailFade,
        p.tailG * tailFade,
        p.tailB * tailFade
      );
    }

    this.geometry.setDrawRange(0, drawVerts);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  private writeSparkQuad(
    vertCursor: number,
    hLx: number,
    hLy: number,
    hLz: number,
    hRx: number,
    hRy: number,
    hRz: number,
    tLx: number,
    tLy: number,
    tLz: number,
    tRx: number,
    tRy: number,
    tRz: number,
    hR: number,
    hG: number,
    hB: number,
    tR: number,
    tG: number,
    tB: number
  ): number {
    const o = vertCursor * 3;
    const pos = this.positions;
    const col = this.colors;

    // Triangle 1: headL, headR, tailL
    pos[o] = hLx;
    pos[o + 1] = hLy;
    pos[o + 2] = hLz;
    pos[o + 3] = hRx;
    pos[o + 4] = hRy;
    pos[o + 5] = hRz;
    pos[o + 6] = tLx;
    pos[o + 7] = tLy;
    pos[o + 8] = tLz;

    // Triangle 2: headR, tailR, tailL
    pos[o + 9] = hRx;
    pos[o + 10] = hRy;
    pos[o + 11] = hRz;
    pos[o + 12] = tRx;
    pos[o + 13] = tRy;
    pos[o + 14] = tRz;
    pos[o + 15] = tLx;
    pos[o + 16] = tLy;
    pos[o + 17] = tLz;

    // Vertex color gradient: blazing white-yellow head -> vibrant orange tail
    col[o] = hR;
    col[o + 1] = hG;
    col[o + 2] = hB;
    col[o + 3] = hR;
    col[o + 4] = hG;
    col[o + 5] = hB;
    col[o + 6] = tR;
    col[o + 7] = tG;
    col[o + 8] = tB;

    col[o + 9] = hR;
    col[o + 10] = hG;
    col[o + 11] = hB;
    col[o + 12] = tR;
    col[o + 13] = tG;
    col[o + 14] = tB;
    col[o + 15] = tR;
    col[o + 16] = tG;
    col[o + 17] = tB;

    return vertCursor + 6;
  }

  private spawnSparkForEnemy(enemy: BaseEnemyLogic): void {
    const cfg = GAME_CONFIG.enemy.sawSparksVfx;
    const p = this.particles[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % MAX_SAW_SPARKS;

    const side = Math.random() < 0.5 ? -1 : 1;
    const sinY = Math.sin(enemy.rotationY);
    const cosY = Math.cos(enemy.rotationY);

    const localX = side * cfg.emitterOffsetX + (Math.random() - 0.5) * 0.14;
    const localZ = cfg.emitterOffsetZ + (Math.random() - 0.5) * 0.1;

    p.x = enemy.x + cosY * localX + sinY * localZ;
    p.y = cfg.emitterOffsetY + Math.random() * 0.08;
    p.z = enemy.z - sinY * localX + cosY * localZ;

    // Spray visibly upward, outward to the saw's side, and slightly backward
    const speed = cfg.speedMin + Math.random() * (cfg.speedMax - cfg.speedMin);
    const sideComp =
      side * (cfg.sideSpreadMin + Math.random() * (cfg.sideSpreadMax - cfg.sideSpreadMin));
    const backComp = -(cfg.backwardSpeed * (0.65 + Math.random() * 0.65));
    const upComp = cfg.upwardSpeed * (0.7 + Math.random() * 0.65);

    const invNorm = 1 / (Math.hypot(sideComp, backComp, upComp) || 1);
    const vxLocal = sideComp * invNorm * speed;
    const vzLocal = backComp * invNorm * speed;

    p.vx = cosY * vxLocal + sinY * vzLocal;
    p.vy = upComp * invNorm * speed;
    p.vz = -sinY * vxLocal + cosY * vzLocal;

    p.age = 0;
    p.lifetime =
      cfg.lifetimeMin + Math.random() * (cfg.lifetimeMax - cfg.lifetimeMin);
    p.active = true;

    const head = Math.random() < 0.55 ? this.headColorA : this.headColorB;
    p.headR = head.r;
    p.headG = head.g;
    p.headB = head.b;
    p.tailR = this.tailColor.r;
    p.tailG = this.tailColor.g;
    p.tailB = this.tailColor.b;
  }

  public clear(): void {
    this.spawnCursorByEnemy.clear();
    for (let i = 0; i < MAX_SAW_SPARKS; i++) {
      this.particles[i].active = false;
    }
    this.geometry.setDrawRange(0, 0);
    this.glowInstances.count = 0;
    this.glowInstances.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
    this.glowGeo.dispose();
    this.glowTex.dispose();
    this.glowMat.dispose();
  }
}
