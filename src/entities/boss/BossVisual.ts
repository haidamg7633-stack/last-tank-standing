import * as THREE from 'three';
import { GAME_CONFIG, type BossVariantConfig } from '../../config/gameConfig';
import { PhysicsSystem } from '../../core/PhysicsSystem';
import type { AssetLoader } from '../../utils/AssetLoader';
import { EnemyHitFlashController } from '../../vfx/EnemyHitFlashHelper';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from '../../vfx/LightningBoltRenderer';
import { StylizedElectricSpriteCluster } from '../../vfx/StylizedElectricVfx';
import type { BossLogic } from './BossLogic';

const AURA_BOLT_SEGMENTS = 5;

const sharedChargeCoreGeo = new THREE.SphereGeometry(
  GAME_CONFIG.boss.chargeUpVfx.coreMaxRadius * 0.45,
  28,
  20
);
const sharedChargeHaloGeo = new THREE.SphereGeometry(
  GAME_CONFIG.boss.chargeUpVfx.coreMaxRadius,
  28,
  20
);
const sharedChargeRingGeo = new THREE.RingGeometry(0.86, 1.0, 48);
const sharedChargeStreakGeo = new THREE.PlaneGeometry(0.07, 0.92);
const sharedSparkDotGeo = new THREE.OctahedronGeometry(0.09, 0);

interface BossChargeStreak {
  mesh: THREE.Mesh;
  angle: number;
  elev: number;
  phase: number;
  swirlDir: number;
}

interface BossAuraSpark {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  height: number;
  phase: number;
  speed: number;
}

/**
 * Pure visual representation of `boss-01.glb` (normalized strictly to 4.0x Player):
 * - Grounded at `y = 0`, facing `+Z`.
 * - Clean high-intensity Golden Static Aura (`#facc15` / `#fef08a` / `#ffffff`):
 *   1) 7–11 sharp jagged golden lightning arcs hugging the armor frame.
 *   2) Thin pulsing golden magnetic ring hugging the floor around Boss's base.
 *   3) 14 crisp fast-fading golden sparks popping around the chassis (never obscuring the 3D Boss).
 * - Unified High-Intensity Charge-Up VFX before every Boss attack:
 *   expanding white-gold core + 12 sharp inward-suction streaks + 2 concentric contracting rings.
 */
export class BossVisual {
  public readonly root = new THREE.Group();
  private readonly variant: BossVariantConfig;
  private readonly rumbleGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly turretVfxPivot = new THREE.Group();
  private turretNode: THREE.Object3D | null = null;
  private turretBaseYaw = 0;

  private readonly hitFlash = new EnemyHitFlashController();
  private readonly goldLightning: LightningBoltBatch;
  private readonly goldArcSprites: StylizedElectricSpriteCluster;
  private readonly redArcSprites: StylizedElectricSpriteCluster;
  private readonly scratchPoints: BoltPoint3[] = [];

  // Phase 2 Overload overhead flashing red label (`TRẠNG THÁI QUÁ TẢI`, 2.0s)
  private overloadLabelSprite: THREE.Sprite | null = null;
  private overloadLabelMat: THREE.SpriteMaterial | null = null;
  private overloadLabelTex: THREE.CanvasTexture | null = null;
  private isPhase2Visual = false;

  private readonly floorRingGeo: THREE.RingGeometry;
  private readonly floorRingMat: THREE.MeshBasicMaterial;
  private readonly floorRingMesh: THREE.Mesh;

  private readonly sparkMat: THREE.MeshBasicMaterial;
  private readonly sparks: BossAuraSpark[] = [];

  // Unified Charge-Up VFX mounted at Boss weapon/turret focal point
  private readonly chargeGroup = new THREE.Group();
  private readonly chargeCoreGroup = new THREE.Group();
  private readonly chargeCoreMat: THREE.MeshBasicMaterial;
  private readonly chargeHaloMat: THREE.MeshBasicMaterial;
  private readonly chargeRingMatA: THREE.MeshBasicMaterial;
  private readonly chargeRingMatB: THREE.MeshBasicMaterial;
  private readonly chargeRingA: THREE.Mesh;
  private readonly chargeRingB: THREE.Mesh;
  private readonly chargeStreakMat: THREE.MeshBasicMaterial;
  private readonly chargeStreaks: BossChargeStreak[] = [];

  private elapsed = 0;
  private auraRefreshTimer = 0;

  constructor(
    assetLoader: AssetLoader,
    bossRadius: number,
    variant: BossVariantConfig = GAME_CONFIG.boss.variantsByMap['sa-mac']
  ) {
    const cfg = GAME_CONFIG.boss;
    const auraCfg = cfg.goldAuraVfx;
    const theme = variant.aura;
    const chCfg = cfg.chargeUpVfx;
    const phase1Blending =
      theme.blending === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending;

    this.variant = variant;

    const model = assetLoader.createNormalizedModelSync(variant.assetKey);
    this.modelSlot.add(model);
    this.bindBossParts(model);
    this.hitFlash.bindModel(this.modelSlot);

    this.rumbleGroup.add(this.modelSlot);
    this.turretVfxPivot.position.set(0, 0, variant.turretPivotOffsetZ);
    this.rumbleGroup.add(this.turretVfxPivot);
    this.root.add(this.rumbleGroup);

    // 1. Biome-themed Static Lightning Batch (Phase 1 biome theme -> Phase 2 crimson overload)
    const maxBolts = auraCfg.chargeBoltCount;
    this.goldLightning = new LightningBoltBatch({
      maxCoreSegments: maxBolts * (AURA_BOLT_SEGMENTS + 4),
      maxBranchSegments: maxBolts * 4,
      coreColor: theme.coreColor,
      sheathColor: theme.sheathColor,
      branchColor: theme.branchColor,
      coreOpacity: theme.coreOpacity,
      sheathOpacity: theme.sheathOpacity,
      branchOpacity: theme.branchOpacity,
      blending: phase1Blending,
    });
    this.root.add(this.goldLightning.root);

    // 1b. Stylized curved anime electric sprite accents around 3.0x Boss hull (biome Phase 1 & crimson Phase 2)
    this.goldArcSprites = new StylizedElectricSpriteCluster({
      count: 3,
      glowColor: theme.sheathColor,
      coreColor: theme.coreColor,
      opacity: theme.spriteOpacity,
      blending: phase1Blending,
      renderOrder: 6,
    });
    this.root.add(this.goldArcSprites.root);

    const p2Red = cfg.phase2.redAura;
    this.redArcSprites = new StylizedElectricSpriteCluster({
      count: 3,
      glowColor: p2Red.sheathColor,
      coreColor: p2Red.coreColor,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      renderOrder: 6,
    });
    this.redArcSprites.root.visible = false;
    this.root.add(this.redArcSprites.root);

    for (let i = 0; i <= AURA_BOLT_SEGMENTS; i++) {
      this.scratchPoints.push({ x: 0, y: 0, z: 0 });
    }

    // 2. Magnetic Floor Ring around Boss base (normal blending for dark lunar Boss so black ring stays bold)
    const ringInner = bossRadius * auraCfg.floorRingInnerRatio;
    const ringOuter = bossRadius * auraCfg.floorRingOuterRatio;
    this.floorRingGeo = new THREE.RingGeometry(ringInner, ringOuter, 56);
    this.floorRingGeo.rotateX(-Math.PI / 2);
    this.floorRingMat = new THREE.MeshBasicMaterial({
      color: theme.floorRingColor,
      transparent: true,
      opacity: theme.floorRingBaseOpacity,
      blending: phase1Blending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.floorRingMesh = new THREE.Mesh(this.floorRingGeo, this.floorRingMat);
    this.floorRingMesh.position.y = 0.055;
    this.root.add(this.floorRingMesh);

    // 3. Crisp small static sparks popping around the chassis
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: theme.branchColor,
      transparent: true,
      opacity: theme.sparkBaseOpacity,
      blending: phase1Blending,
      depthWrite: false,
    });
    for (let i = 0; i < auraCfg.sparkCount; i++) {
      const mesh = new THREE.Mesh(sharedSparkDotGeo, this.sparkMat);
      this.root.add(mesh);
      this.sparks.push({
        mesh,
        angle: (i / auraCfg.sparkCount) * Math.PI * 2,
        radius:
          auraCfg.radiusMin +
          Math.random() * (auraCfg.radiusMax - auraCfg.radiusMin),
        height:
          auraCfg.heightMin +
          Math.random() * (auraCfg.heightMax - auraCfg.heightMin),
        phase: Math.random(),
        speed: 1.4 + Math.random() * 1.4,
      });
    }

    // 4. Unified High-Intensity Boss Charge-Up VFX (mounted at muzzle focal point)
    this.chargeCoreMat = new THREE.MeshBasicMaterial({
      color: chCfg.coreColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.chargeHaloMat = new THREE.MeshBasicMaterial({
      color: chCfg.glowColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(sharedChargeCoreGeo, this.chargeCoreMat);
    const haloMesh = new THREE.Mesh(sharedChargeHaloGeo, this.chargeHaloMat);
    this.chargeCoreGroup.add(haloMesh, coreMesh);
    this.chargeGroup.add(this.chargeCoreGroup);

    this.chargeRingMatA = new THREE.MeshBasicMaterial({
      color: chCfg.ringColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeRingMatB = new THREE.MeshBasicMaterial({
      color: chCfg.coreColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeRingA = new THREE.Mesh(sharedChargeRingGeo, this.chargeRingMatA);
    this.chargeRingB = new THREE.Mesh(sharedChargeRingGeo, this.chargeRingMatB);
    this.chargeRingB.rotation.x = Math.PI * 0.5;
    this.chargeGroup.add(this.chargeRingA, this.chargeRingB);

    this.chargeStreakMat = new THREE.MeshBasicMaterial({
      color: chCfg.streakColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let i = 0; i < chCfg.inwardStreakCount; i++) {
      const mesh = new THREE.Mesh(sharedChargeStreakGeo, this.chargeStreakMat);
      this.chargeGroup.add(mesh);
      this.chargeStreaks.push({
        mesh,
        angle: (i / chCfg.inwardStreakCount) * Math.PI * 2,
        elev: (Math.random() - 0.5) * 1.1,
        phase: Math.random(),
        swirlDir: i % 2 === 0 ? 1 : -1,
      });
    }

    this.chargeGroup.position.set(
      variant.laserOriginOffset.x,
      variant.laserOriginOffset.y,
      variant.laserOriginOffset.z
    );
    this.chargeGroup.visible = false;
    this.turretVfxPivot.add(this.chargeGroup);
  }

  private findNamedPart(
    root: THREE.Object3D,
    suffix: 'duoi' | 'tren'
  ): THREE.Object3D | null {
    const pattern = suffix === 'duoi' ? /^p[-_.\s]?duoi$/i : /^p[-_.\s]?tren$/i;
    let match: THREE.Object3D | null = null;
    root.traverse((obj) => {
      if (!match && obj.name && pattern.test(obj.name.trim())) {
        match = obj;
      }
    });
    return match;
  }

  /**
   * Locates `p-tren` (turret) and `p-duoi` (hull) inside the loaded Boss `.glb`.
   * Verifies vertical bounding-box centerY so even if a model swaps the two names
   * (e.g. `boss-02.glb`), the upper cannon assembly is ALWAYS driven as `turretNode`.
   */
  private bindBossParts(modelRoot: THREE.Object3D): void {
    const partTren = this.findNamedPart(modelRoot, 'tren');
    const partDuoi = this.findNamedPart(modelRoot, 'duoi');

    if (partTren && partDuoi) {
      modelRoot.updateMatrixWorld(true);
      const boxTren = new THREE.Box3().setFromObject(partTren);
      const boxDuoi = new THREE.Box3().setFromObject(partDuoi);
      const trenCenterY = (boxTren.min.y + boxTren.max.y) * 0.5;
      const duoiCenterY = (boxDuoi.min.y + boxDuoi.max.y) * 0.5;

      this.turretNode = duoiCenterY > trenCenterY ? partDuoi : partTren;
      this.turretBaseYaw = this.turretNode.rotation.y;
    } else if (partTren) {
      this.turretNode = partTren;
      this.turretBaseYaw = this.turretNode.rotation.y;
    }
  }

  public syncFromLogic(logic: BossLogic, dt: number): void {
    this.elapsed += dt;
    this.root.position.set(logic.x, 0, logic.z);
    // Hull (`p-duoi`) drives centered chassis heading (1.0s delayed); turret (`p-tren`) rotates independently
    this.rumbleGroup.rotation.y = logic.hullAngle;
    const relativeTurretYaw = PhysicsSystem.shortestAngleDelta(
      logic.hullAngle,
      logic.turretAngle
    );
    if (this.turretNode) {
      this.turretNode.rotation.y = this.turretBaseYaw + relativeTurretYaw;
    }
    this.turretVfxPivot.rotation.y = relativeTurretYaw;

    // Hide Boss 3D model immediately at the main final detonation or once completely dead
    if (logic.hideModel || logic.phase === 'DEAD') {
      this.hitFlash.restore();
      this.chargeGroup.visible = false;
      if (this.overloadLabelSprite) {
        this.overloadLabelSprite.visible = false;
      }
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    // Switch Boss static aura between Phase 1 gold and Phase 2 crimson-red (#ef4444 / #ff2a2a)
    if (logic.isPhase2 !== this.isPhase2Visual) {
      this.applyAuraTheme(logic.isPhase2);
    }

    // Sync Phase 2 Overhead Flashing Label (`TRẠNG THÁI QUÁ TẢI`, 2.0s)
    this.syncOverloadBanner(logic.overloadBannerRemaining);

    this.hitFlash.setFlashing(logic.hitFlashTimer > 0 && !logic.isDying);

    const cfg = GAME_CONFIG.boss;

    // Heavy entrance step rumble or subtle dying tremor
    if (logic.phase === 'ENTERING') {
      const stepOsc = Math.abs(
        Math.sin(logic.entranceStepClock * cfg.entranceStepRumbleFreq)
      );
      this.rumbleGroup.position.set(
        0,
        stepOsc * cfg.entranceStepRumbleAmp,
        0
      );
      this.rumbleGroup.rotation.z =
        Math.sin(logic.entranceStepClock * cfg.entranceStepRumbleFreq * 0.5) * 0.018;
    } else if (logic.phase === 'DYING') {
      this.rumbleGroup.position.set(
        (Math.random() - 0.5) * 0.28,
        0,
        (Math.random() - 0.5) * 0.28
      );
      this.rumbleGroup.rotation.z = (Math.random() - 0.5) * 0.04;
    } else {
      this.rumbleGroup.position.set(0, 0, 0);
      this.rumbleGroup.rotation.z = 0;
    }

    // 1. Sync Biome Static Aura (Phase 1 biome theme -> Phase 2 crimson overload; intensifies while charging)
    const aCfg = cfg.goldAuraVfx;
    const theme = this.variant.aura;
    const isCharging = logic.isChargingAttack;
    const chargeBoost = isCharging ? 1 + logic.chargeProgress * 0.8 : 1;

    const ringBaseOpacity = this.isPhase2Visual
      ? aCfg.floorRingBaseOpacity
      : theme.floorRingBaseOpacity;
    const ringMaxOpacity = this.isPhase2Visual
      ? aCfg.floorRingMaxOpacity
      : theme.floorRingMaxOpacity;
    const sparkBaseOpacity = this.isPhase2Visual
      ? aCfg.sparkBaseOpacity
      : theme.sparkBaseOpacity;
    const sparkMaxOpacity = this.isPhase2Visual
      ? aCfg.sparkMaxOpacity
      : theme.sparkMaxOpacity;

    const ringPulse = 0.85 + 0.15 * Math.sin(this.elapsed * (isCharging ? 14 : 6));
    this.floorRingMat.opacity = Math.min(
      ringMaxOpacity,
      ringBaseOpacity * ringPulse * chargeBoost
    );
    this.floorRingMesh.scale.setScalar(1 + 0.03 * Math.sin(this.elapsed * 7));

    this.auraRefreshTimer -= dt;
    if (this.auraRefreshTimer <= 0) {
      this.auraRefreshTimer = aCfg.refreshInterval;
      this.rebuildGoldAuraArcs(isCharging, chargeBoost);
    }

    // 2. Sync Crisp Static Sparks popping lightly off the chassis
    this.sparkMat.opacity = Math.min(
      sparkMaxOpacity,
      sparkBaseOpacity * chargeBoost
    );
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      sp.phase = (sp.phase + dt * sp.speed * chargeBoost) % 1;
      const pop = Math.sin(sp.phase * Math.PI);
      const r = sp.radius + sp.phase * 0.72;
      const a = sp.angle + this.elapsed * 0.35;
      sp.mesh.position.set(
        Math.cos(a) * r,
        sp.height + sp.phase * 0.52,
        Math.sin(a) * r
      );
      sp.mesh.scale.setScalar(0.35 + 1.05 * pop);
      sp.mesh.rotation.set(this.elapsed * 5 + i, a, 0);
    }

    // 3. Sync Unified High-Intensity Charge-Up VFX
    this.syncChargeUpVfx(isCharging, logic.chargeProgress, dt);
  }

  private rebuildGoldAuraArcs(isCharging: boolean, chargeBoost: number): void {
    const aCfg = GAME_CONFIG.boss.goldAuraVfx;
    const isDarkNormalAura =
      !this.isPhase2Visual && this.variant.aura.blending === 'normal';
    const count = isCharging ? aCfg.chargeBoltCount : aCfg.boltCount;
    const baseOpacityMul = isDarkNormalAura
      ? Math.max(aCfg.lightningOpacityMultiplier, 0.92)
      : aCfg.lightningOpacityMultiplier;
    const maxOpacityMul = isDarkNormalAura
      ? Math.max(aCfg.lightningMaxOpacityMultiplier, 1.0)
      : aCfg.lightningMaxOpacityMultiplier;
    this.goldLightning.setOpacityMultiplier(
      Math.min(maxOpacityMul, baseOpacityMul * chargeBoost)
    );
    this.goldLightning.beginFrame();

    const widthBoost = isDarkNormalAura ? 1.24 : 1;

    for (let i = 0; i < count; i++) {
      const a0 = Math.random() * Math.PI * 2;
      const a1 = a0 + (Math.random() > 0.5 ? 1 : -1) * (0.65 + Math.random() * 1.15);
      const r0 = aCfg.radiusMin + Math.random() * (aCfg.radiusMax - aCfg.radiusMin);
      const r1 = aCfg.radiusMin + Math.random() * (aCfg.radiusMax - aCfg.radiusMin);
      const y0 = aCfg.heightMin + Math.random() * (aCfg.heightMax - aCfg.heightMin);
      const y1 = aCfg.heightMin + Math.random() * (aCfg.heightMax - aCfg.heightMin);

      const ptCount = fillJaggedLinePoints(
        this.scratchPoints,
        Math.cos(a0) * r0,
        y0,
        Math.sin(a0) * r0,
        Math.cos(a1) * r1,
        y1,
        Math.sin(a1) * r1,
        AURA_BOLT_SEGMENTS,
        0.46,
        0.34,
        0.16
      );

      this.goldLightning.addPolylineBolt(
        this.scratchPoints,
        ptCount,
        aCfg.coreHalfWidth * widthBoost * (isCharging ? 1.2 : 1),
        aCfg.sheathHalfWidth * widthBoost * (isCharging ? 1.25 : 1),
        1,
        0.75,
        0.28,
        0.12
      );
    }

    this.goldLightning.endFrame();

    // Update stylized curved anime arc sprite accents hugging 3.0x Boss hull
    const activeSprites = this.isPhase2Visual
      ? this.redArcSprites
      : this.goldArcSprites;
    activeSprites.randomizeFrames();
    activeSprites.setOpacityMultiplier(
      Math.min(1.2, (isDarkNormalAura ? 0.96 : 0.72) * chargeBoost)
    );
    for (let i = 0; i < activeSprites.slots.length; i++) {
      const slot = activeSprites.slots[i];
      const ang = (i / activeSprites.slots.length) * Math.PI * 2 + Math.random() * 1.4;
      const rad = aCfg.radiusMin + Math.random() * (aCfg.radiusMax - aCfg.radiusMin) * 0.85;
      const h = aCfg.heightMin + Math.random() * (aCfg.heightMax - aCfg.heightMin) * 0.85;
      const sz = (1.65 + Math.random() * 0.95) * (isCharging ? 1.15 : 1);
      const flipX = Math.random() < 0.5 ? -1 : 1;
      slot.mesh.position.set(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 0.85,
        -ang + Math.PI * 0.5,
        Math.random() * Math.PI * 2
      );
      slot.mesh.scale.set(sz * flipX, sz, 1);
    }
  }

  private applyAuraTheme(isPhase2: boolean): void {
    this.isPhase2Visual = isPhase2;
    const auraCfg = GAME_CONFIG.boss.goldAuraVfx;
    const theme = this.variant.aura;
    const redCfg = GAME_CONFIG.boss.phase2.redAura;

    if (isPhase2) {
      this.goldLightning.setBlending(THREE.AdditiveBlending);
      this.goldLightning.setBaseOpacities(
        auraCfg.coreOpacity,
        auraCfg.sheathOpacity,
        auraCfg.branchOpacity
      );
      this.goldLightning.setColors(
        redCfg.coreColor,
        redCfg.sheathColor,
        redCfg.branchColor
      );
      this.floorRingMat.blending = THREE.AdditiveBlending;
      this.floorRingMat.color.setHex(redCfg.floorRingColor);
      this.floorRingMat.needsUpdate = true;
      this.sparkMat.blending = THREE.AdditiveBlending;
      this.sparkMat.color.setHex(redCfg.branchColor);
      this.sparkMat.needsUpdate = true;
      this.goldArcSprites.root.visible = false;
      this.redArcSprites.root.visible = true;
    } else {
      const phase1Blending =
        theme.blending === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending;
      this.goldLightning.setBlending(phase1Blending);
      this.goldLightning.setBaseOpacities(
        theme.coreOpacity,
        theme.sheathOpacity,
        theme.branchOpacity
      );
      this.goldLightning.setColors(
        theme.coreColor,
        theme.sheathColor,
        theme.branchColor
      );
      this.floorRingMat.blending = phase1Blending;
      this.floorRingMat.color.setHex(theme.floorRingColor);
      this.floorRingMat.needsUpdate = true;
      this.sparkMat.blending = phase1Blending;
      this.sparkMat.color.setHex(theme.branchColor);
      this.sparkMat.needsUpdate = true;
      this.goldArcSprites.root.visible = true;
      this.redArcSprites.root.visible = false;
    }
  }

  private ensureOverloadBannerSprite(): void {
    if (this.overloadLabelSprite) {
      return;
    }
    const p2Cfg = GAME_CONFIG.boss.phase2;
    const w = 1024;
    const h = 200;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, h);
      ctx.font = '900 108px "Big Shoulders Stencil", "Be Vietnam Pro", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Dark outline for razor-sharp legibility against bright fire/gold VFX
      ctx.lineJoin = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = 'rgba(20, 4, 6, 0.92)';
      ctx.strokeText(p2Cfg.bannerText, w * 0.5, h * 0.52);

      // Blazing crimson-red glow + #ef4444 fill
      ctx.shadowColor = '#ff2a2a';
      ctx.shadowBlur = 24;
      ctx.fillStyle = p2Cfg.bannerColorHex;
      ctx.fillText(p2Cfg.bannerText, w * 0.5, h * 0.52);

      // Crisp second pass for intense red luminance
      ctx.shadowBlur = 8;
      ctx.fillText(p2Cfg.bannerText, w * 0.5, h * 0.52);
    }

    this.overloadLabelTex = new THREE.CanvasTexture(canvas);
    this.overloadLabelTex.colorSpace = THREE.SRGBColorSpace;
    this.overloadLabelTex.needsUpdate = true;

    this.overloadLabelMat = new THREE.SpriteMaterial({
      map: this.overloadLabelTex,
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
    });

    this.overloadLabelSprite = new THREE.Sprite(this.overloadLabelMat);
    this.overloadLabelSprite.position.set(0, p2Cfg.bannerHeightOffset, 0);
    this.overloadLabelSprite.scale.set(7.8, 1.52, 1);
    this.overloadLabelSprite.renderOrder = 25;
    this.overloadLabelSprite.visible = false;
    this.root.add(this.overloadLabelSprite);
  }

  private syncOverloadBanner(remainingSec: number): void {
    if (remainingSec <= 0) {
      if (this.overloadLabelSprite) {
        this.overloadLabelSprite.visible = false;
      }
      return;
    }

    this.ensureOverloadBannerSprite();
    if (!this.overloadLabelSprite || !this.overloadLabelMat) {
      return;
    }

    const p2Cfg = GAME_CONFIG.boss.phase2;
    const elapsedInBanner = Math.max(0, p2Cfg.bannerDurationSec - remainingSec);
    const popIn = Math.min(1, elapsedInBanner / 0.14);
    const fadeOut = remainingSec < 0.22 ? remainingSec / 0.22 : 1;
    const flash = 0.5 + 0.5 * Math.sin(elapsedInBanner * p2Cfg.bannerFlashHz * Math.PI * 2);

    this.overloadLabelSprite.visible = true;
    const s = 0.78 + 0.26 * (1 - Math.pow(1 - popIn, 2.5)) + 0.05 * flash;
    this.overloadLabelSprite.scale.set(7.8 * s, 1.52 * s, 1);
    this.overloadLabelSprite.position.y = p2Cfg.bannerHeightOffset + 0.14 * Math.sin(elapsedInBanner * 8);
    this.overloadLabelMat.opacity = (0.34 + 0.66 * flash) * fadeOut;
    this.overloadLabelMat.color.setHex(flash > 0.65 ? 0xffffff : 0xff6b6b);
  }

  private syncChargeUpVfx(
    isCharging: boolean,
    progress: number,
    dt: number
  ): void {
    this.chargeGroup.visible = isCharging;
    if (!isCharging) {
      return;
    }

    const chCfg = GAME_CONFIG.boss.chargeUpVfx;
    const p = Math.max(0, Math.min(1, progress));
    const easeP = 1 - Math.pow(1 - p, 1.8);
    const pulse = 0.9 + 0.16 * Math.sin(this.elapsed * 30);

    // Expanding bright white-gold energy core
    this.chargeCoreGroup.scale.setScalar((0.25 + 1.05 * easeP) * pulse);
    this.chargeCoreMat.opacity = 0.45 + 0.55 * easeP;
    this.chargeHaloMat.opacity = 0.25 + 0.65 * easeP;

    // 2 Concentric Contracting Golden Rings
    const ringPhaseA = (this.elapsed * (1.8 + 1.4 * easeP)) % 1;
    const ringPhaseB = (ringPhaseA + 0.5) % 1;
    this.chargeRingA.scale.setScalar(2.6 * (1 - ringPhaseA) + 0.28);
    this.chargeRingMatA.opacity = Math.sin(ringPhaseA * Math.PI) * (0.4 + 0.55 * easeP);
    this.chargeRingA.rotation.z = this.elapsed * 2.5;

    this.chargeRingB.scale.setScalar(2.6 * (1 - ringPhaseB) + 0.28);
    this.chargeRingMatB.opacity = Math.sin(ringPhaseB * Math.PI) * (0.35 + 0.55 * easeP);
    this.chargeRingB.rotation.y = -this.elapsed * 3.1;

    // 12 Sharp Inward-Suction Energy Streaks spiraling rapidly into the core
    const pullSpeed = 1.3 + 2.2 * easeP;
    this.chargeStreakMat.opacity = 0.38 + 0.62 * easeP;
    for (let i = 0; i < this.chargeStreaks.length; i++) {
      const st = this.chargeStreaks[i];
      st.phase = (st.phase + dt * pullSpeed) % 1;
      const remain = 1 - st.phase;
      const r = chCfg.inwardStartRadius * Math.pow(remain, 1.25);
      const a = st.angle + st.swirlDir * st.phase * 3.4;

      const x = Math.cos(a) * r;
      const y = Math.sin(st.elev) * r * 0.72;
      const z = Math.sin(a) * r * 0.85;
      st.mesh.position.set(x, y, z);
      st.mesh.lookAt(0, 0, 0);
      st.mesh.rotateX(Math.PI * 0.5);
      const lenScale = 0.5 + 1.1 * Math.sin(st.phase * Math.PI);
      st.mesh.scale.set(0.8 + 0.5 * easeP, lenScale, 1);
    }
  }

  public dispose(): void {
    this.hitFlash.restore();
    this.goldLightning.dispose();
    this.goldArcSprites.dispose();
    this.redArcSprites.dispose();
    this.overloadLabelMat?.dispose();
    this.overloadLabelTex?.dispose();
    this.floorRingGeo.dispose();
    this.floorRingMat.dispose();
    this.sparkMat.dispose();
    this.chargeCoreMat.dispose();
    this.chargeHaloMat.dispose();
    this.chargeRingMatA.dispose();
    this.chargeRingMatB.dispose();
    this.chargeStreakMat.dispose();
  }
}
