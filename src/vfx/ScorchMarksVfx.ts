import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

interface ScorchSlot {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  baseOpacity: number;
}

function createScorchTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const half = size * 0.5;

    // Soft radial charcoal blast mark (`#09090b` core fading cleanly into soft feathered soot)
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(9, 9, 11, 0.96)');
    grad.addColorStop(0.28, 'rgba(12, 12, 15, 0.86)');
    grad.addColorStop(0.56, 'rgba(24, 22, 24, 0.52)');
    grad.addColorStop(0.8, 'rgba(28, 25, 23, 0.18)');
    grad.addColorStop(1.0, 'rgba(9, 9, 11, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle uneven radial soot lobes so craters look organic rather than sterile circles
    const rays = 10;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + (i % 2) * 0.22;
      const dist = size * (0.16 + (i % 3) * 0.05);
      const r = size * (0.15 + (i % 2) * 0.05);
      const lx = half + Math.cos(a) * dist;
      const ly = half + Math.sin(a) * dist;
      const lobeGrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
      lobeGrad.addColorStop(0.0, 'rgba(9, 9, 11, 0.42)');
      lobeGrad.addColorStop(0.65, 'rgba(18, 16, 18, 0.16)');
      lobeGrad.addColorStop(1.0, 'rgba(9, 9, 11, 0.0)');
      ctx.fillStyle = lobeGrad;
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared Object Pool of ground explosion scorch marks (`maxDecals = 14`):
 * - Uses 1 shared `PlaneGeometry` + 1 shared radial-gradient `CanvasTexture` (`NormalBlending`, `depthWrite: false`).
 * - Triggered by Moon Meteors, Boss Attacks 2 & 4, and Player `atk-02` Missiles.
 * - Each mark lasts `5.5s` (smooth fade over final `1.5s`) before returning cleanly to the pool.
 */
export class ScorchMarksVfx {
  public readonly root = new THREE.Group();

  private readonly geometry: THREE.PlaneGeometry;
  private readonly texture: THREE.CanvasTexture;
  private readonly slots: ScorchSlot[] = [];
  private cursor = 0;

  constructor() {
    const cfg = GAME_CONFIG.visualPolish.scorchMarks;

    this.geometry = new THREE.PlaneGeometry(2, 2);
    this.geometry.rotateX(-Math.PI / 2);
    this.texture = createScorchTexture();

    for (let i = 0; i < cfg.maxDecals; i++) {
      const material = new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);

      this.slots.push({
        mesh,
        material,
        active: false,
        age: 0,
        baseOpacity: cfg.baseOpacity,
      });
    }
  }

  public spawn(x: number, z: number, blastRadius: number): void {
    const cfg = GAME_CONFIG.visualPolish.scorchMarks;
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;

    const r = Math.max(0.8, blastRadius * cfg.radiusMultiplier);
    slot.active = true;
    slot.age = 0;
    slot.baseOpacity = cfg.baseOpacity;

    // Slight vertical micro-stagger by cursor index avoids Z-fighting between overlapping scorches
    slot.mesh.position.set(x, cfg.groundY + (this.cursor % 4) * 0.001, z);
    slot.mesh.rotation.y = Math.random() * Math.PI * 2;
    slot.mesh.scale.set(r, 1, r * (0.9 + Math.random() * 0.2));
    slot.material.opacity = slot.baseOpacity;
    slot.mesh.visible = true;
  }

  public update(dt: number): void {
    if (dt <= 0) {
      return;
    }
    const cfg = GAME_CONFIG.visualPolish.scorchMarks;
    const lifetime = cfg.lifetimeSec;
    const fadeStart = Math.max(0, lifetime - cfg.fadeOutDurationSec);
    const fadeDur = Math.max(0.05, cfg.fadeOutDurationSec);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.active) {
        continue;
      }
      slot.age += dt;
      if (slot.age >= lifetime) {
        slot.active = false;
        slot.mesh.visible = false;
        slot.material.opacity = 0;
        continue;
      }
      if (slot.age > fadeStart) {
        const u = 1 - (slot.age - fadeStart) / fadeDur;
        slot.material.opacity = slot.baseOpacity * Math.max(0, u * u);
      }
    }
  }

  public clear(): void {
    this.cursor = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      slot.active = false;
      slot.age = 0;
      slot.mesh.visible = false;
      slot.material.opacity = 0;
    }
  }

  public dispose(): void {
    this.clear();
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].material.dispose();
    }
    this.geometry.dispose();
    this.texture.dispose();
  }
}
