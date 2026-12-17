import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import { StylizedElectricSpriteCluster } from './StylizedElectricVfx';

// Shared static geometries (zero per-spawn buffer allocations)
const sharedStreakGeo = new THREE.PlaneGeometry(0.055, 0.72);
sharedStreakGeo.rotateX(-Math.PI / 2);

const sharedSmokeSphereGeo = new THREE.IcosahedronGeometry(0.16, 1);
const sharedFireDotGeo = new THREE.OctahedronGeometry(0.09, 0);

const sharedFlatRingGeo = new THREE.RingGeometry(0.68, 1.0, 48);
sharedFlatRingGeo.rotateX(-Math.PI / 2);

const sharedThickRingGeo = new THREE.RingGeometry(0.62, 1.0, 64);
sharedThickRingGeo.rotateX(-Math.PI / 2);

const sharedEmberDiamondGeo = new THREE.PlaneGeometry(0.18, 0.18);

const sharedWireDomeGeo = new THREE.IcosahedronGeometry(
  GAME_CONFIG.vfxEvolution.shield.hitDomeRadius,
  1
);

const sharedTriangleShardGeo = new THREE.CircleGeometry(
  GAME_CONFIG.vfxEvolution.shield.shatterShardRadius,
  3
);

const sharedOpenCylinderGeo = new THREE.CylinderGeometry(
  GAME_CONFIG.vfxEvolution.immortalityAndHeal.healCylinderRadius,
  GAME_CONFIG.vfxEvolution.immortalityAndHeal.healCylinderRadius,
  0.55,
  32,
  1,
  true
);

const sharedTurretRingGeo = new THREE.RingGeometry(0.75, 1.0, 28);
sharedTurretRingGeo.rotateX(-Math.PI / 2);

/**
 * 1. Laser Overheat Enemy Hit Feedback:
 * 3-4 slim straight yellow-orange sparks flying backward/outward & shrinking in 0.18s.
 */
export class LaserHitSparksVfx {
  public readonly root = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly sparks: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
  }> = [];
  private readonly duration: number;
  private elapsed = 0;

  constructor(x: number, z: number, beamDirX: number, beamDirZ: number) {
    const cfg = GAME_CONFIG.vfxEvolution.laser;
    this.duration = cfg.hitSparkDuration;
    this.root.position.set(x, 0.72, z);

    this.mat = new THREE.MeshBasicMaterial({
      color: cfg.hitSparkColor,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const baseBackAngle = Math.atan2(-beamDirX, -beamDirZ);
    for (let i = 0; i < cfg.hitSparkCount; i++) {
      const spread = (Math.random() - 0.5) * 1.9;
      const angle = baseBackAngle + spread;
      const spd = 6.5 + Math.random() * 5.0;
      const mesh = new THREE.Mesh(sharedStreakGeo, this.mat);
      mesh.rotation.y = angle;
      mesh.renderOrder = 7;
      this.root.add(mesh);
      this.sparks.push({
        mesh,
        vx: Math.sin(angle) * spd,
        vy: 1.5 + Math.random() * 2.4,
        vz: Math.cos(angle) * spd,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const rem = Math.max(0, 1 - this.elapsed / this.duration);
    this.mat.opacity = rem;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.scale.set(1, 1, Math.max(0.1, rem * 1.3));
    }
  }

  public dispose(): void {
    this.mat.dispose();
  }
}

/**
 * 2. Breakthrough Missile (`Loạt Đạn Bão Tố`) turret flank smoke puffs on launch.
 */
export class MissileSidePuffsVfx {
  public readonly root = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly puffs: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
  }> = [];
  private readonly duration: number;
  private elapsed = 0;

  constructor(
    turretX: number,
    turretY: number,
    turretZ: number,
    turretAngle: number
  ) {
    const cfg = GAME_CONFIG.vfxEvolution.missile;
    this.duration = cfg.sidePuffDuration;
    this.root.position.set(turretX, turretY, turretZ);
    this.root.rotation.y = turretAngle;

    this.mat = new THREE.MeshBasicMaterial({
      color: 0xffedd5,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < cfg.sidePuffCount; i++) {
        const mesh = new THREE.Mesh(sharedSmokeSphereGeo, this.mat);
        mesh.position.set(
          side * cfg.sidePuffOffsetX,
          (Math.random() - 0.5) * 0.14,
          (Math.random() - 0.5) * 0.25
        );
        mesh.scale.setScalar(0.55 + Math.random() * 0.4);
        this.root.add(mesh);
        this.puffs.push({
          mesh,
          vx: side * (2.6 + Math.random() * 2.0),
          vy: 0.6 + Math.random() * 1.1,
          vz: -1.4 - Math.random() * 1.6,
        });
      }
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const rem = 1 - t;
    this.mat.opacity = rem * 0.72;
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(0.65 + t * 1.45);
    }
  }

  public dispose(): void {
    this.mat.dispose();
  }
}

/**
 * 3. Rocket Missile Flight Trail Segment (Ref Image 2):
 * Billowing dark charcoal-grey smoke puffs (`NormalBlending`) wrapping a sharp fiery
 * core flash + 3 glowing ember sparks drifting & swirling inside the smoke wake.
 */
export class MissileTrailPuffVfx {
  public readonly root = new THREE.Group();
  private readonly fireMesh: THREE.Mesh;
  private readonly fireMat: THREE.MeshBasicMaterial;
  private readonly smokeMatA: THREE.MeshBasicMaterial;
  private readonly smokeMatB: THREE.MeshBasicMaterial;
  private readonly smokes: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    baseScale: number;
  }> = [];
  private readonly emberMat: THREE.MeshBasicMaterial;
  private readonly embers: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    baseScale: number;
  }> = [];
  private readonly fireDuration: number;
  private readonly smokeDuration: number;
  private elapsed = 0;

  constructor(x: number, y: number, z: number, fireColorHex: number) {
    const cfg = GAME_CONFIG.vfxEvolution.missile;
    this.fireDuration = cfg.fireDotLifetime;
    this.smokeDuration = Math.max(0.42, cfg.smokeLifetime);
    this.root.position.set(x, y, z);

    // 1. Hot fiery jet core flash right behind the thruster nozzle
    this.fireMat = new THREE.MeshBasicMaterial({
      color: fireColorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.fireMesh = new THREE.Mesh(sharedFireDotGeo, this.fireMat);
    this.fireMesh.renderOrder = 4;
    this.fireMesh.scale.setScalar(0.95);
    this.root.add(this.fireMesh);

    // 2. Billowing dark charcoal-grey smoke clouds (NormalBlending for dramatic fire contrast)
    this.smokeMatA = new THREE.MeshBasicMaterial({
      color: 0x25272e,
      transparent: true,
      opacity: 0.62,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    this.smokeMatB = new THREE.MeshBasicMaterial({
      color: 0x3b3e48,
      transparent: true,
      opacity: 0.54,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });

    for (let i = 0; i < 2; i++) {
      const mat = i === 0 ? this.smokeMatA : this.smokeMatB;
      const mesh = new THREE.Mesh(sharedSmokeSphereGeo, mat);
      mesh.renderOrder = 2;
      const ang = Math.random() * Math.PI * 2;
      const spread = 0.08 + Math.random() * 0.14;
      mesh.position.set(
        Math.cos(ang) * spread,
        (Math.random() - 0.5) * 0.1,
        Math.sin(ang) * spread
      );
      const baseScale = 0.52 + Math.random() * 0.22;
      mesh.scale.setScalar(baseScale);
      this.root.add(mesh);
      this.smokes.push({
        mesh,
        vx: Math.cos(ang) * (0.45 + Math.random() * 0.45),
        vy: 0.35 + Math.random() * 0.4,
        vz: Math.sin(ang) * (0.45 + Math.random() * 0.45),
        baseScale,
      });
    }

    // 3. Tiny glowing ember sparks floating & swirling inside the dark smoke wake
    this.emberMat = new THREE.MeshBasicMaterial({
      color: fireColorHex === cfg.emeraldColor ? cfg.emeraldColor : 0xfef08a,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let e = 0; e < 3; e++) {
      const mesh = new THREE.Mesh(sharedFireDotGeo, this.emberMat);
      mesh.renderOrder = 5;
      const ang = Math.random() * Math.PI * 2;
      const r = 0.12 + Math.random() * 0.24;
      mesh.position.set(
        Math.cos(ang) * r,
        (Math.random() - 0.5) * 0.18,
        Math.sin(ang) * r
      );
      const baseScale = 0.24 + Math.random() * 0.16;
      mesh.scale.setScalar(baseScale);
      this.root.add(mesh);
      this.embers.push({
        mesh,
        vx: Math.cos(ang) * (0.9 + Math.random() * 1.1),
        vy: 0.4 + Math.random() * 0.95,
        vz: Math.sin(ang) * (0.9 + Math.random() * 1.1),
        baseScale,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.smokeDuration;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    if (this.elapsed < this.fireDuration) {
      const ft = this.elapsed / this.fireDuration;
      this.fireMat.opacity = (1 - ft) * 0.92;
      this.fireMesh.scale.setScalar(Math.max(0.1, 0.95 - ft * 0.78));
    } else {
      this.fireMesh.visible = false;
    }

    const st = Math.min(1, this.elapsed / this.smokeDuration);
    const smokeFade = Math.pow(1 - st, 1.35);
    this.smokeMatA.opacity = 0.62 * smokeFade;
    this.smokeMatB.opacity = 0.54 * smokeFade;

    for (let i = 0; i < this.smokes.length; i++) {
      const sm = this.smokes[i];
      sm.mesh.position.x += sm.vx * dt;
      sm.mesh.position.y += sm.vy * dt;
      sm.mesh.position.z += sm.vz * dt;
      sm.mesh.scale.setScalar(sm.baseScale * (1 + st * 2.15));
    }

    const et = Math.min(1, this.elapsed / (this.smokeDuration * 0.72));
    this.emberMat.opacity = Math.max(0, (1 - et) * 0.96);
    for (let e = 0; e < this.embers.length; e++) {
      const em = this.embers[e];
      em.mesh.visible = et < 0.98;
      em.mesh.position.x += em.vx * dt;
      em.mesh.position.y += em.vy * dt;
      em.mesh.position.z += em.vz * dt;
      em.mesh.scale.setScalar(em.baseScale * Math.max(0.1, 1 - et * 0.8));
    }
  }

  public dispose(): void {
    this.fireMat.dispose();
    this.smokeMatA.dispose();
    this.smokeMatB.dispose();
    this.emberMat.dispose();
  }
}

/**
 * 4. Flat Ground Blast Ring (`y = 0.08`) for Evolved Missile Detonations (Breakthrough orange / Storm emerald).
 */
export class FlatFireRingVfx {
  public readonly root = new THREE.Group();
  private readonly outerMat: THREE.MeshBasicMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly outerMesh: THREE.Mesh;
  private readonly innerMesh: THREE.Mesh;
  private readonly maxRadius: number;
  private readonly duration: number;
  private elapsed = 0;

  constructor(
    x: number,
    z: number,
    maxRadius: number,
    colorHex: number,
    duration = GAME_CONFIG.vfxEvolution.missile.flatRingDuration
  ) {
    this.maxRadius = maxRadius;
    this.duration = duration;
    this.root.position.set(x, GAME_CONFIG.vfxEvolution.missile.flatRingHeightY, z);

    this.outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.outerMesh = new THREE.Mesh(sharedFlatRingGeo, this.outerMat);
    this.innerMesh = new THREE.Mesh(sharedFlatRingGeo, this.innerMat);
    this.innerMesh.position.y = 0.01;
    this.root.add(this.outerMesh, this.innerMesh);
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const easeOut = 1 - Math.pow(1 - t, 3);
    const rem = 1 - t;

    const r = 0.25 + (this.maxRadius - 0.25) * easeOut;
    this.outerMesh.scale.setScalar(r);
    this.innerMesh.scale.setScalar(r * 0.92);
    this.outerMat.opacity = rem * 0.95;
    this.innerMat.opacity = rem * rem * 0.85;
  }

  public dispose(): void {
    this.outerMat.dispose();
    this.innerMat.dispose();
  }
}

/**
 * 5. ATK-03 Breakthrough (`Dư Chấn Kép`) Wave 2 (+0.6s):
 * Crisp thick-rimmed flat ground shockwave ring (#fef08a -> #f97316 in 0.45s)
 * + 18 rising spinning glowing diamond embers drifting upward off the ground over 0.8s.
 */
export class AftershockWaveVfx {
  public readonly root = new THREE.Group();
  private readonly ringMesh: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly coreRingMesh: THREE.Mesh;
  private readonly coreRingMat: THREE.MeshBasicMaterial;
  private readonly emberMat: THREE.MeshBasicMaterial;
  private readonly embers: Array<{
    mesh: THREE.Mesh;
    angle: number;
    radius: number;
    spinSpeed: number;
    riseSpeed: number;
    rotSpeed: number;
  }> = [];

  private readonly maxRadius: number;
  private readonly ringDuration: number;
  private readonly emberDuration: number;
  private readonly colorStart: THREE.Color;
  private readonly colorEnd: THREE.Color;
  private elapsed = 0;

  constructor(x: number, z: number, maxRadius: number) {
    const cfg = GAME_CONFIG.vfxEvolution.shockwave;
    this.maxRadius = maxRadius;
    this.ringDuration = cfg.aftershockRingDuration;
    this.emberDuration = cfg.emberDuration;
    this.colorStart = new THREE.Color(cfg.aftershockInnerColor);
    this.colorEnd = new THREE.Color(cfg.aftershockOuterColor);
    this.root.position.set(x, 0.08, z);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: cfg.aftershockInnerColor,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(sharedThickRingGeo, this.ringMat);
    this.root.add(this.ringMesh);

    this.coreRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.coreRingMesh = new THREE.Mesh(sharedFlatRingGeo, this.coreRingMat);
    this.coreRingMesh.position.y = 0.015;
    this.root.add(this.coreRingMesh);

    this.emberMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < cfg.emberCount; i++) {
      const mesh = new THREE.Mesh(sharedEmberDiamondGeo, this.emberMat);
      const angle = (i / cfg.emberCount) * Math.PI * 2 + Math.random() * 0.4;
      const radius = maxRadius * (0.18 + Math.random() * 0.78);
      mesh.position.set(Math.cos(angle) * radius, 0.1, Math.sin(angle) * radius);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.PI / 4);
      const s = 0.75 + Math.random() * 0.85;
      mesh.scale.setScalar(s);
      this.root.add(mesh);
      this.embers.push({
        mesh,
        angle,
        radius,
        spinSpeed: (i % 2 === 0 ? 1 : -1) * (1.2 + Math.random() * 1.4),
        riseSpeed: 2.2 + Math.random() * 2.4,
        rotSpeed: 4 + Math.random() * 5,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.emberDuration;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    if (this.elapsed < this.ringDuration) {
      const rt = this.elapsed / this.ringDuration;
      const easeOut = 1 - Math.pow(1 - rt, 2.6);
      const r = 0.5 + (this.maxRadius - 0.5) * easeOut;
      this.ringMesh.scale.setScalar(r);
      this.coreRingMesh.scale.setScalar(r * 0.96);
      this.ringMat.color.copy(this.colorStart).lerp(this.colorEnd, rt);
      this.ringMat.opacity = (1 - rt) * 0.96;
      this.coreRingMat.opacity = Math.pow(1 - rt, 2) * 0.9;
    } else {
      this.ringMesh.visible = false;
      this.coreRingMesh.visible = false;
    }

    const et = Math.min(1, this.elapsed / this.emberDuration);
    const eRem = 1 - et;
    this.emberMat.opacity = eRem * 0.95;
    this.emberMat.color.copy(this.colorStart).lerp(this.colorEnd, et);

    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i];
      e.angle += e.spinSpeed * dt;
      e.mesh.position.x = Math.cos(e.angle) * e.radius;
      e.mesh.position.z = Math.sin(e.angle) * e.radius;
      e.mesh.position.y += e.riseSpeed * dt;
      e.mesh.rotation.x += e.rotSpeed * dt;
      e.mesh.rotation.y += e.rotSpeed * 0.8 * dt;
      e.mesh.scale.setScalar(Math.max(0.12, eRem * 1.2));
    }
  }

  public dispose(): void {
    this.ringMat.dispose();
    this.coreRingMat.dispose();
    this.emberMat.dispose();
  }
}

/**
 * 6. DEF-02 Virtual Shield Hit Feedback:
 * Wireframe Icosahedron polygonal energy dome flashing around the tank for 0.2s
 * whenever a hit is absorbed while Virtual Shield remains > 0.
 */
export class ShieldHitDomeVfx {
  public readonly root = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly duration: number;
  private readonly maxOpacity: number;
  private elapsed = 0;

  constructor(x: number, z: number) {
    const cfg = GAME_CONFIG.vfxEvolution.shield;
    this.duration = cfg.hitDomeDuration;
    this.maxOpacity = cfg.hitDomeMaxOpacity;
    this.root.position.set(x, 0.72, z);

    this.mat = new THREE.MeshBasicMaterial({
      color: cfg.hitDomeColor,
      wireframe: true,
      transparent: true,
      opacity: this.maxOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(sharedWireDomeGeo, this.mat);
    this.root.add(this.mesh);
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    this.mat.opacity = (1 - t) * this.maxOpacity;
    this.mesh.scale.setScalar(1 + t * 0.14);
    this.mesh.rotation.y += dt * 2.2;
  }

  public dispose(): void {
    this.mat.dispose();
  }
}

/**
 * 7. DEF-02 Breakthrough (`Xung Phá Vỡ`) Shield Shatter:
 * 12 flat glowing triangular shards bursting radially outward & tumbling in 3D over 0.5s
 * + 1 crisp thin white-blue ground shockwave ring.
 */
export class ShieldShatterShardsVfx {
  public readonly root = new THREE.Group();
  private readonly shardMatA: THREE.MeshBasicMaterial;
  private readonly shardMatB: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly ringMesh: THREE.Mesh;
  private readonly shards: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
  }> = [];

  private readonly duration: number;
  private readonly pushRadius: number;
  private elapsed = 0;

  constructor(x: number, z: number, pushRadius: number) {
    const cfg = GAME_CONFIG.vfxEvolution.shield;
    this.duration = cfg.shatterDuration;
    this.pushRadius = pushRadius;
    this.root.position.set(x, 0.08, z);

    this.shardMatA = new THREE.MeshBasicMaterial({
      color: cfg.shatterColor,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.shardMatB = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMat = new THREE.MeshBasicMaterial({
      color: cfg.shatterRingColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.ringMesh = new THREE.Mesh(sharedFlatRingGeo, this.ringMat);
    this.root.add(this.ringMesh);

    for (let i = 0; i < cfg.shatterShardCount; i++) {
      const mat = i % 3 === 0 ? this.shardMatB : this.shardMatA;
      const mesh = new THREE.Mesh(sharedTriangleShardGeo, mat);
      const angle = (i / cfg.shatterShardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = 6.5 + Math.random() * 5.2;
      mesh.position.set(
        Math.cos(angle) * 0.75,
        0.5 + Math.random() * 0.6,
        Math.sin(angle) * 0.75
      );
      mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI
      );
      this.root.add(mesh);
      this.shards.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 2.2 + Math.random() * 3.0,
        vz: Math.sin(angle) * spd,
        rx: (Math.random() - 0.5) * 16,
        ry: (Math.random() - 0.5) * 16,
        rz: (Math.random() - 0.5) * 16,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const rem = 1 - t;

    const ringT = Math.min(1, this.elapsed / (this.duration * 0.65));
    const easeOut = 1 - Math.pow(1 - ringT, 3);
    this.ringMesh.scale.setScalar(0.5 + (this.pushRadius - 0.5) * easeOut);
    this.ringMat.opacity = Math.max(0, 1 - ringT) * 0.9;

    this.shardMatA.opacity = rem * 0.96;
    this.shardMatB.opacity = rem * 0.94;

    const drag = Math.pow(0.92, dt * 60);
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y = Math.max(0.06, s.mesh.position.y + s.vy * dt);
      s.mesh.position.z += s.vz * dt;
      s.vx *= drag;
      s.vy = s.vy * drag - 7.5 * dt;
      s.vz *= drag;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      s.mesh.scale.setScalar(Math.max(0.08, rem * 1.15));
    }
  }

  public dispose(): void {
    this.shardMatA.dispose();
    this.shardMatB.dispose();
    this.ringMat.dispose();
  }
}

/**
 * 8. DEF-03 Breakthrough (`Sét Lan Truyền`) Enemy Slow Indicator:
 * 2 brief cyan stylized anime electric arc sprites crackling around a slowed enemy.
 */
export class EnemySlowSparksVfx {
  public readonly root = new THREE.Group();
  private readonly cluster: StylizedElectricSpriteCluster;
  private readonly duration: number;
  private elapsed = 0;
  private frameTimer = 0.07;

  constructor(x: number, z: number) {
    const cfg = GAME_CONFIG.vfxEvolution.electricAura;
    this.duration = cfg.slowArcDuration;
    this.root.position.set(x, 0.55, z);

    this.cluster = new StylizedElectricSpriteCluster({
      count: 2,
      glowColor: 0x38bdf8,
      coreColor: 0xffffff,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      renderOrder: 6,
    });
    this.root.add(this.cluster.root);
    this.randomizeSprites();
  }

  private randomizeSprites(): void {
    this.cluster.randomizeFrames();
    for (let i = 0; i < this.cluster.slots.length; i++) {
      const slot = this.cluster.slots[i];
      const angle = i * Math.PI + Math.random() * 1.4;
      const r = 0.42 + Math.random() * 0.25;
      const sz = 0.85 + Math.random() * 0.35;
      const flipX = Math.random() < 0.5 ? -1 : 1;
      slot.mesh.position.set(Math.cos(angle) * r, (Math.random() - 0.5) * 0.3, Math.sin(angle) * r);
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 0.7,
        -angle + Math.PI * 0.5,
        Math.random() * Math.PI * 2
      );
      slot.mesh.scale.set(sz * flipX, sz, 1);
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    this.frameTimer -= dt;
    if (this.frameTimer <= 0) {
      this.frameTimer = 0.07;
      this.randomizeSprites();
    }
    this.cluster.setOpacityMultiplier(Math.max(0, 1 - this.elapsed / this.duration));
  }

  public dispose(): void {
    this.cluster.dispose();
  }
}

/**
 * 9. SPD-02 Breakthrough (`Cú Húc Phản Lực`) Ram Contact Sparks:
 * 5-6 white-yellow sparks deflecting back off both sides of the V-wedge.
 */
export class DashRamSparksVfx {
  public readonly root = new THREE.Group();
  private readonly matA: THREE.MeshBasicMaterial;
  private readonly matB: THREE.MeshBasicMaterial;
  private readonly sparks: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
  }> = [];
  private readonly duration: number;
  private elapsed = 0;

  constructor(x: number, z: number, dashYaw: number) {
    const cfg = GAME_CONFIG.vfxEvolution.dash;
    this.duration = cfg.ramSparkDuration;
    this.root.position.set(x, 0.55, z);

    this.matA = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.matB = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < cfg.ramSparkCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const angle = dashYaw + Math.PI + side * (0.55 + Math.random() * 0.75);
      const spd = 7.5 + Math.random() * 4.5;
      const mesh = new THREE.Mesh(
        sharedStreakGeo,
        i % 2 === 0 ? this.matA : this.matB
      );
      mesh.rotation.y = angle;
      this.root.add(mesh);
      this.sparks.push({
        mesh,
        vx: Math.sin(angle) * spd,
        vy: 1.4 + Math.random() * 2.2,
        vz: Math.cos(angle) * spd,
      });
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const rem = Math.max(0, 1 - this.elapsed / this.duration);
    this.matA.opacity = rem;
    this.matB.opacity = rem;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.scale.set(1, 1, Math.max(0.1, rem * 1.25));
    }
  }

  public dispose(): void {
    this.matA.dispose();
    this.matB.dispose();
  }
}

/**
 * 10. Vanguard Charger Awakening (`Chiến Xa Xung Phong`) Dash-End Electric Slam:
 * Blue electric ring expanding from 0.5m -> 4.5m in 0.25s + short jagged rim lightning flares.
 */
export class VanguardDashEndBlastVfx {
  public readonly root = new THREE.Group();
  private readonly ringMesh: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly rimArcs: StylizedElectricSpriteCluster;
  private readonly duration: number;
  private readonly startR: number;
  private readonly endR: number;
  private elapsed = 0;
  private arcTimer = 0.065;

  constructor(x: number, z: number) {
    const cfg = GAME_CONFIG.vfxEvolution.dash;
    this.duration = cfg.vanguardEndBlastDuration;
    this.startR = cfg.vanguardEndBlastStartRadius;
    this.endR = cfg.vanguardEndBlastEndRadius;
    this.root.position.set(x, 0.08, z);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: cfg.vanguardColor,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(sharedThickRingGeo, this.ringMat);
    this.ringMesh.scale.setScalar(this.startR);
    this.root.add(this.ringMesh);

    this.rimArcs = new StylizedElectricSpriteCluster({
      count: cfg.vanguardEndArcCount,
      glowColor: cfg.vanguardColor,
      coreColor: 0xffffff,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      renderOrder: 6,
    });
    this.root.add(this.rimArcs.root);
    this.layoutRimArcs(this.startR);
  }

  private layoutRimArcs(radius: number): void {
    this.rimArcs.randomizeFrames();
    const count = this.rimArcs.slots.length;
    for (let i = 0; i < count; i++) {
      const slot = this.rimArcs.slots[i];
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.45;
      const sz = 0.95 + radius * 0.22;
      const flipX = Math.random() < 0.5 ? -1 : 1;
      slot.mesh.position.set(Math.cos(a) * radius, 0.35 + Math.random() * 0.25, Math.sin(a) * radius);
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 0.5,
        -a + Math.PI * 0.5,
        Math.random() * Math.PI * 2
      );
      slot.mesh.scale.set(sz * flipX, sz, 1);
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const easeOut = 1 - Math.pow(1 - t, 2.5);
    const r = this.startR + (this.endR - this.startR) * easeOut;
    this.ringMesh.scale.setScalar(r);
    this.ringMat.opacity = (1 - t) * 0.96;
    this.rimArcs.setOpacityMultiplier(1 - t);

    this.arcTimer -= dt;
    if (this.arcTimer <= 0) {
      this.arcTimer = 0.065;
      this.layoutRimArcs(r);
    }
  }

  public dispose(): void {
    this.ringMat.dispose();
    this.rimArcs.dispose();
  }
}

/**
 * 11. SPD-03 Breakthrough (`Hấp Thụ Năng Lượng`) EXP Siphon Tether + Turret Cooldown Shrink Flash:
 * Ultra-thin emerald light line from EXP orb to tank center (0.15s) + small ring contracting onto `p-tren`.
 */
export class ExpSiphonTetherVfx {
  public readonly root = new THREE.Group();
  private readonly lineGeo: THREE.BufferGeometry;
  private readonly lineMat: THREE.LineBasicMaterial;
  private readonly turretRing: THREE.Mesh;
  private readonly turretRingMat: THREE.MeshBasicMaterial;
  private readonly tetherDuration: number;
  private readonly pulseDuration: number;
  private elapsed = 0;

  constructor(orbX: number, orbZ: number, tankX: number, tankZ: number) {
    const cfg = GAME_CONFIG.vfxEvolution.immortalityAndHeal;
    this.tetherDuration = cfg.expTetherDuration;
    this.pulseDuration = cfg.turretPulseDuration;

    const pts = new Float32Array([
      orbX,
      0.45,
      orbZ,
      (orbX + tankX) * 0.5,
      0.85,
      (orbZ + tankZ) * 0.5,
      tankX,
      1.15,
      tankZ,
    ]);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.lineMat = new THREE.LineBasicMaterial({
      color: cfg.vortexColor,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.root.add(new THREE.Line(this.lineGeo, this.lineMat));

    this.turretRingMat = new THREE.MeshBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.turretRing = new THREE.Mesh(sharedTurretRingGeo, this.turretRingMat);
    this.turretRing.position.set(tankX, 1.32, tankZ);
    this.turretRing.scale.setScalar(1.45);
    this.root.add(this.turretRing);
  }

  public get isFinished(): boolean {
    return this.elapsed >= Math.max(this.tetherDuration, this.pulseDuration);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const lt = Math.min(1, this.elapsed / this.tetherDuration);
    this.lineMat.opacity = (1 - lt) * 0.95;

    const pt = Math.min(1, this.elapsed / this.pulseDuration);
    const shrink = Math.max(0.12, 1.45 * (1 - pt * 0.85));
    this.turretRing.scale.setScalar(shrink);
    this.turretRingMat.opacity = (1 - pt) * 0.95;
  }

  public dispose(): void {
    this.lineGeo.dispose();
    this.lineMat.dispose();
    this.turretRingMat.dispose();
  }
}

/**
 * 12. Rising Open-Ended Healing / Shield Restore Cylinder (`def-01` 40 kills & `Bóng Ma Bất Hoại`):
 * Translucent glowing cylinder band sliding upward from y = 0 to y = 2.2m over 0.5s.
 */
export class RisingHealCylinderVfx {
  public readonly root = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly duration: number;
  private readonly targetHeight: number;
  private elapsed = 0;

  constructor(x: number, z: number, colorHex: number) {
    const cfg = GAME_CONFIG.vfxEvolution.immortalityAndHeal;
    this.duration = cfg.healCylinderDuration;
    this.targetHeight = cfg.healCylinderHeight;
    this.root.position.set(x, 0, z);

    this.mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(sharedOpenCylinderGeo, this.mat);
    this.mesh.position.y = 0.25;
    this.root.add(this.mesh);
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const easeOut = 1 - Math.pow(1 - t, 2);
    this.mesh.position.y = 0.2 + easeOut * this.targetHeight;
    this.mesh.rotation.y += dt * 3.5;
    this.mat.opacity = (1 - t) * 0.78;
  }

  public dispose(): void {
    this.mat.dispose();
  }
}
