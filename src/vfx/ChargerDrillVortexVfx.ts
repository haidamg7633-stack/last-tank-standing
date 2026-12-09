import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { ChargerState } from '../entities/enemy/ChargerEnemyLogic';

/**
 * Builds one shared bold conical helical wind ribbon along local -Z
 * (starting tightly at drill tip +Z and flaring backward over the front hull).
 */
function createHelicalWindRibbonGeometry(
  phaseOffsetRad: number,
  turns: number,
  segments: number,
  tipRadius: number,
  baseRadius: number,
  length: number,
  ribbonHalfWidth: number
): THREE.BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 at drill tip (+Z) -> 1 trailing backward (-Z)
    const angle = phaseOffsetRad + t * turns * Math.PI * 2;
    const r = tipRadius + (baseRadius - tipRadius) * Math.pow(t, 0.82);
    const zCenter = 0.42 - t * length;

    const widthEnvelope = Math.sin(t * Math.PI);
    const halfW = ribbonHalfWidth * (0.2 + 0.8 * widthEnvelope);

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = cosA * r;
    const cy = sinA * r;

    const v0 = i * 2;
    const v1 = v0 + 1;

    positions[v0 * 3] = cx * 0.92;
    positions[v0 * 3 + 1] = cy * 0.92;
    positions[v0 * 3 + 2] = zCenter + halfW;

    positions[v1 * 3] = cx * 1.08;
    positions[v1 * 3 + 1] = cy * 1.08;
    positions[v1 * 3 + 2] = zCenter - halfW;

    if (i < segments) {
      const n0 = (i + 1) * 2;
      const n1 = n0 + 1;
      indices.push(v0, v1, n0, v1, n1, n0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

const vortexCfg = GAME_CONFIG.chargerEnemy.drillVortexVfx;
const sharedRibbonGeometries: THREE.BufferGeometry[] = [];
for (let i = 0; i < vortexCfg.ribbonCount; i++) {
  sharedRibbonGeometries.push(
    createHelicalWindRibbonGeometry(
      (i / vortexCfg.ribbonCount) * Math.PI * 2,
      1.45,
      24,
      vortexCfg.tipRadius,
      vortexCfg.baseRadius,
      vortexCfg.windupLength,
      vortexCfg.ribbonHalfWidth
    )
  );
}

// Shared ring geometry (perpendicular to local +Z drill axis) & wind streak strip
const sharedCompressionRingGeo = new THREE.RingGeometry(0.82, 1.0, 28);
const sharedOrbitStreakGeo = new THREE.PlaneGeometry(0.042, 0.56);

interface CompressionRingSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  lifetime: number;
}

interface OrbitStreakSlot {
  mesh: THREE.Mesh;
  baseAngle: number;
  zOffset: number;
  radiusMul: number;
}

const COMPRESSION_RING_POOL_SIZE = 4;

/**
 * High-visibility conical helical wind vortex attached to the front drill of `quai-03` (1.0x Player):
 * 1. 4 bold helical wind ribbons (`#ffffff` / `#bae6fd` / `#38bdf8`) spinning rapidly and growing with wind-up.
 * 2. Sliding air compression rings spawned every ~0.14s at the drill tip, expanding backward along the drill.
 * 3. Orbiting thin white-blue wind streaks whipping around the drill perimeter.
 */
export class ChargerDrillVortexVfx {
  public readonly root = new THREE.Group();

  private readonly spinGroup = new THREE.Group();
  private readonly orbitGroup = new THREE.Group();
  private readonly ribbonMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly ringSlots: CompressionRingSlot[] = [];
  private readonly orbitStreaks: OrbitStreakSlot[] = [];
  private readonly orbitStreakMat: THREE.MeshBasicMaterial;

  private spinAngle = 0;
  private orbitAngle = 0;
  private activeStrength = 0;
  private dashStretch = 0;
  private ringSpawnTimer = 0;
  private ringPoolCursor = 0;

  constructor() {
    const cfg = GAME_CONFIG.chargerEnemy.drillVortexVfx;
    this.root.position.set(0, cfg.offsetY, cfg.offsetZ);

    // Layer 1: 4 bold ice-white/cyan conical helical ribbons
    for (let i = 0; i < sharedRibbonGeometries.length; i++) {
      const color = cfg.ribbonColors[i % cfg.ribbonColors.length];
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.ribbonMaterials.push(mat);
      const mesh = new THREE.Mesh(sharedRibbonGeometries[i], mat);
      this.spinGroup.add(mesh);
    }
    this.root.add(this.spinGroup);

    // Layer 2: Pooled air compression rings perpendicular to the drill Z axis
    for (let i = 0; i < COMPRESSION_RING_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? cfg.compressionRingColor : cfg.compressionRingAccentColor,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sharedCompressionRingGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.ringSlots.push({
        mesh,
        mat,
        active: false,
        age: 0,
        lifetime: cfg.compressionRingLifetimeSec,
      });
    }

    // Layer 3: Thin swirling wind streaks orbiting around the drill cone
    this.orbitStreakMat = new THREE.MeshBasicMaterial({
      color: cfg.orbitStreakColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let i = 0; i < cfg.orbitStreakCount; i++) {
      const mesh = new THREE.Mesh(sharedOrbitStreakGeo, this.orbitStreakMat);
      this.orbitGroup.add(mesh);
      this.orbitStreaks.push({
        mesh,
        baseAngle: (i / cfg.orbitStreakCount) * Math.PI * 2,
        zOffset: 0.25 - (i / cfg.orbitStreakCount) * 0.95,
        radiusMul: 0.72 + (i % 3) * 0.16,
      });
    }
    this.root.add(this.orbitGroup);

    this.root.visible = false;
  }

  public sync(state: ChargerState, windupProgress: number, dt: number): void {
    const cfg = GAME_CONFIG.chargerEnemy.drillVortexVfx;

    let targetStrength = 0;
    let targetStretch = 0;
    let spinSpeed: number = cfg.windupSpinSpeed;
    const isWindup = state === 'WINDUP';
    const isCharge = state === 'CHARGE';

    if (isWindup) {
      targetStrength = 0.42 + 0.58 * Math.min(1, windupProgress * 1.15);
      targetStretch = 0;
      spinSpeed = cfg.windupSpinSpeed * (0.75 + 0.65 * windupProgress);
    } else if (isCharge) {
      targetStrength = 1;
      targetStretch = 1;
      spinSpeed = cfg.dashSpinSpeed;
    }

    const blend = dt > 0 ? 1 - Math.exp(-cfg.fadeOutSpeed * dt) : 1;
    this.activeStrength += (targetStrength - this.activeStrength) * blend;
    this.dashStretch += (targetStretch - this.dashStretch) * blend;

    // Spawn air compression rings periodically while winding up or dashing
    if (isWindup || isCharge) {
      this.ringSpawnTimer -= dt;
      if (this.ringSpawnTimer <= 0) {
        this.ringSpawnTimer = isCharge
          ? cfg.compressionRingDashIntervalSec
          : cfg.compressionRingIntervalSec;
        this.spawnCompressionRing();
      }
    } else {
      this.ringSpawnTimer = 0;
    }

    // Update active sliding compression rings
    let anyRingActive = false;
    for (let i = 0; i < this.ringSlots.length; i++) {
      const slot = this.ringSlots[i];
      if (!slot.active) {
        continue;
      }
      slot.age += dt;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      anyRingActive = true;
      const t = slot.age / slot.lifetime;
      const easeOut = 1 - Math.pow(1 - t, 2);
      const scale =
        cfg.compressionRingStartScale +
        (cfg.compressionRingEndScale - cfg.compressionRingStartScale) * easeOut;
      const zPos =
        cfg.compressionRingStartZ +
        (cfg.compressionRingEndZ - cfg.compressionRingStartZ) * t;

      slot.mesh.visible = true;
      slot.mesh.position.set(0, 0, zPos);
      slot.mesh.scale.setScalar(scale * (0.85 + 0.25 * this.activeStrength));
      slot.mesh.rotation.z = t * 4.5;
      // Sharp fade-in at tip, smooth fade-out as ring expands back over drill
      const alphaEnv = Math.sin(Math.min(1, t * 4) * Math.PI * 0.5) * Math.pow(1 - t, 1.5);
      slot.mat.opacity = 0.84 * alphaEnv * Math.max(0.3, this.activeStrength);
    }

    if (this.activeStrength < 0.015 && !anyRingActive) {
      this.activeStrength = 0;
      this.root.visible = false;
      return;
    }

    this.root.visible = true;

    // 1. Update 4 conical helical wind ribbons (swelling smoothly with wind-up & stretching on dash)
    this.spinAngle = (this.spinAngle + spinSpeed * dt) % (Math.PI * 2);
    this.spinGroup.rotation.z = this.spinAngle;

    const windupSwell = isWindup ? 0.72 + 0.38 * windupProgress : 1;
    const lengthScale =
      (0.74 + 0.26 * this.activeStrength) *
      windupSwell *
      (1 + (cfg.dashLengthMultiplier - 1) * this.dashStretch);
    const radiusScale =
      (0.75 + 0.25 * this.activeStrength) *
      windupSwell *
      (1 + (cfg.dashRadiusMultiplier - 1) * this.dashStretch);

    this.spinGroup.scale.set(radiusScale, radiusScale, lengthScale);

    const baseOpacity =
      cfg.windupOpacity + (cfg.dashOpacity - cfg.windupOpacity) * this.dashStretch;
    const ribbonOpacity = baseOpacity * this.activeStrength;
    for (let i = 0; i < this.ribbonMaterials.length; i++) {
      this.ribbonMaterials[i].opacity =
        i % 2 === 0 ? ribbonOpacity : ribbonOpacity * 0.86;
    }

    // 2. Update thin orbiting wind streaks around the drill perimeter
    this.orbitAngle = (this.orbitAngle - spinSpeed * 0.82 * dt) % (Math.PI * 2);
    this.orbitStreakMat.opacity = 0.62 * this.activeStrength;
    for (let i = 0; i < this.orbitStreaks.length; i++) {
      const st = this.orbitStreaks[i];
      const a = st.baseAngle + this.orbitAngle;
      const r = cfg.baseRadius * st.radiusMul * radiusScale;
      st.mesh.position.set(
        Math.cos(a) * r,
        Math.sin(a) * r,
        st.zOffset * lengthScale
      );
      st.mesh.rotation.set(Math.PI * 0.5, 0, a + 0.28);
    }
  }

  private spawnCompressionRing(): void {
    const cfg = GAME_CONFIG.chargerEnemy.drillVortexVfx;
    const slot = this.ringSlots[this.ringPoolCursor];
    this.ringPoolCursor = (this.ringPoolCursor + 1) % this.ringSlots.length;
    slot.active = true;
    slot.age = 0;
    slot.lifetime = cfg.compressionRingLifetimeSec;
    slot.mesh.visible = true;
  }

  public hideImmediately(): void {
    this.activeStrength = 0;
    this.dashStretch = 0;
    this.ringSpawnTimer = 0;
    for (let i = 0; i < this.ringSlots.length; i++) {
      this.ringSlots[i].active = false;
      this.ringSlots[i].mesh.visible = false;
    }
    this.root.visible = false;
  }

  public dispose(): void {
    for (let i = 0; i < this.ribbonMaterials.length; i++) {
      this.ribbonMaterials[i].dispose();
    }
    this.ribbonMaterials.length = 0;
    for (let i = 0; i < this.ringSlots.length; i++) {
      this.ringSlots[i].mat.dispose();
    }
    this.ringSlots.length = 0;
    this.orbitStreakMat.dispose();
  }
}
