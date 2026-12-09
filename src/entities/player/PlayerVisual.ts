import * as THREE from 'three';
import type { MapId } from '../../config/assetsManifest';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import {
  MODULE_ID_TO_PREFIX,
  TankModelController,
} from '../../utils/TankModelController';
import type { TankColorId } from '../../core/SettingsManager';
import type { ModuleId } from '../../systems/UpgradeSystem';
import type { PlayerLogic } from './PlayerLogic';
import { ImmortalArmorStaticVfx } from '../../vfx/ImmortalArmorStaticVfx';
import { LaserChargeVfx } from '../../vfx/LaserChargeVfx';
import { LaserShieldVfx, type LightningTargetXZ } from '../../vfx/LaserShieldVfx';
import { MissileChargeVfx } from '../../vfx/MissileChargeVfx';
import { ShockwaveChargeVfx } from '../../vfx/ShockwaveChargeVfx';
import { LevelUpPillarVfx } from '../../vfx/LevelUpPillarVfx';

interface CachedTankMaterial {
  readonly material: THREE.Material;
  readonly baseOpacity: number;
  readonly baseTransparent: boolean;
}

function createHeadlightConeTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);

    // Longitudinal falloff: crisp bright warm beam near lens fading cleanly forward
    const vGrad = ctx.createLinearGradient(0, height, 0, 0);
    vGrad.addColorStop(0.0, 'rgba(255, 253, 235, 1.0)');
    vGrad.addColorStop(0.18, 'rgba(255, 247, 205, 0.85)');
    vGrad.addColorStop(0.55, 'rgba(254, 240, 138, 0.44)');
    vGrad.addColorStop(0.84, 'rgba(254, 240, 138, 0.14)');
    vGrad.addColorStop(1.0, 'rgba(254, 240, 138, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, width, height);

    // Soft lateral beam feathering so cone edges never look harsh
    ctx.globalCompositeOperation = 'destination-in';
    const hGrad = ctx.createLinearGradient(0, 0, width, 0);
    hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
    hGrad.addColorStop(0.24, 'rgba(255, 255, 255, 0.85)');
    hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    hGrad.addColorStop(0.76, 'rgba(255, 255, 255, 0.85)');
    hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createHeadlightTrapezoidGeometry(
  nearWidth: number,
  farWidth: number,
  length: number
): THREE.BufferGeometry {
  const halfNear = nearWidth * 0.5;
  const halfFar = farWidth * 0.5;
  const positions = new Float32Array([
    -halfNear, 0, 0,
    halfNear, 0, 0,
    halfFar, 0, length,
    -halfFar, 0, length,
  ]);
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    1, 1,
    0, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pure visual representation of the Player.
 * - Only reads state from PlayerLogic (`bodyAngle`, `turretAngle`, `isMoving`, etc.).
 * - Splits hull (`p-duoi`) and turret (`p-tren`) rotation when present in player_fix.glb,
 *   logging top-level nodes on load to simplify Blender export verification.
 * - Preserves the `onModuleUnlocked` hook ready for future real `.glb` module attachments
 *   without placing primitive placeholder blocks on top of `player_fix.glb`.
 * - Uses fast visibility blinking for both damage i-frames and Assault 3's 3s immortality.
 * - Drives subtle engine/terrain rumble when moving, smoothly settling to 0 when stopped.
 * Pivot is strictly at bottom-center (y = 0).
 */
export class PlayerVisual {
  public readonly root = new THREE.Group();
  private readonly rumbleGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly turretAimSlot = new THREE.Group();

  private readonly laserShieldVfx: LaserShieldVfx;
  private readonly laserChargeVfx: LaserChargeVfx;
  private readonly missileChargeVfx: MissileChargeVfx;
  private readonly shockwaveChargeVfx: ShockwaveChargeVfx;
  private readonly immortalArmorStaticVfx: ImmortalArmorStaticVfx;
  private readonly levelUpPillarVfx: LevelUpPillarVfx;
  private readonly rapidMuzzleGlow: THREE.Mesh;
  private readonly rapidMuzzleGlowMat: THREE.MeshBasicMaterial;
  // SPD-02 Breakthrough & Vanguard Charger: glowing V-wedge energy plow in front of `p-duoi` during Dash
  private readonly dashWedgeGroup = new THREE.Group();
  private readonly dashWedgeWingMat: THREE.MeshBasicMaterial;
  private readonly dashWedgeTipMat: THREE.MeshBasicMaterial;
  private readonly dashWedgeBoltsGroup = new THREE.Group();
  private readonly dashWedgeBoltGeos: THREE.BufferGeometry[] = [];
  private readonly dashWedgeBoltPositions: Float32Array[] = [];
  private readonly dashWedgeBoltMat: THREE.LineBasicMaterial;
  private dashWedgeBoltTimer = 0;
  // SPD-03 Breakthrough (`Hấp Thụ Năng Lượng`): 3-blade emerald suction vortex under tank during 3s immortality
  private readonly siphonVortexGroup = new THREE.Group();
  private readonly siphonVortexMat: THREE.MeshBasicMaterial;
  // Fake tank headlight cones (2 flat trapezoidal AdditiveBlending planes aligned to hull bodyAngle)
  private readonly headlightsGroup = new THREE.Group();
  private readonly headlightTexture: THREE.CanvasTexture;
  private readonly headlightGeo: THREE.BufferGeometry;
  private readonly headlightMat: THREE.MeshBasicMaterial;
  private readonly shieldHaloMesh: THREE.Mesh;
  private readonly tankMaterials: CachedTankMaterial[] = [];
  private invulnTransparencyActive = false;
  private isCurrentlyFaded = false;

  // Detected hull (`p-duoi`) and turret (`p-tren`) nodes inside player_full.glb
  private hullNode: THREE.Object3D | null = null;
  private turretNode: THREE.Object3D | null = null;
  private hullBaseYaw = 0;
  private turretBaseYaw = 0;
  private turretIsChildOfHull = false;
  private readonly tankController: TankModelController;

  // Measured real base-hull Box3 footprint & center anchor (in hullRef local space) for LevelUpPillarVfx
  private levelUpHullRef: THREE.Object3D | null = null;
  private readonly levelUpCenterInHullLocal = new THREE.Vector3();
  private readonly levelUpForwardInHullLocal = new THREE.Vector3(0, 0, 1);
  private readonly tmpVfxCenterWorld = new THREE.Vector3();
  private readonly tmpVfxForwardWorld = new THREE.Vector3();

  private readonly unsubUnlock: () => void;
  private readonly unsubReset: () => void;

  private elapsed = 0;
  private rumbleBlend = 0;

  constructor(
    assetLoader: AssetLoader,
    logic: PlayerLogic,
    initialColor: TankColorId
  ) {
    this.root.add(this.rumbleGroup);
    this.rumbleGroup.add(this.modelSlot);
    this.rumbleGroup.add(this.turretAimSlot);

    // Virtual shield ring (silver/gray) visible while currentShield > 0
    const shieldGeo = new THREE.TorusGeometry(0.82, 0.06, 10, 32);
    const shieldMat = new THREE.MeshBasicMaterial({
      color: GAME_CONFIG.player.placeholder.shieldHaloColor,
      transparent: true,
      opacity: 0.72,
    });
    this.shieldHaloMesh = new THREE.Mesh(shieldGeo, shieldMat);
    this.shieldHaloMesh.rotation.x = Math.PI / 2;
    this.shieldHaloMesh.position.y = 0.72;
    this.shieldHaloMesh.visible = false;
    this.root.add(this.shieldHaloMesh);

    // Armor 3: Electric Shield VFX (lazershield ref + real-time lightning zaps)
    this.laserShieldVfx = new LaserShieldVfx();
    this.root.add(this.laserShieldVfx.root);

    // Hull-hugging 4-stage cyan-blue Level-Up Pillar VFX (tracks position + hull bodyAngle)
    this.levelUpPillarVfx = new LevelUpPillarVfx();
    this.root.add(this.levelUpPillarVfx.root);

    // Firepower 3: 1s yellow-orange electric charge-up VFX around hull & ground
    this.shockwaveChargeVfx = new ShockwaveChargeVfx();
    this.root.add(this.shockwaveChargeVfx.root);

    // Assault 3: 3s immortality light static electricity shell around tank armor (50% density/intensity)
    this.immortalArmorStaticVfx = new ImmortalArmorStaticVfx();
    this.rumbleGroup.add(this.immortalArmorStaticVfx.root);

    // Firepower 1: 1s muzzle charge-up VFX anchored cleanly in front of `atk-01` barrel tip along `p-tren`
    const laserOrigin = GAME_CONFIG.upgrades.firepower1.laserMuzzleOffset;
    this.laserChargeVfx = new LaserChargeVfx();
    this.laserChargeVfx.root.position.set(
      laserOrigin.sideOffset,
      laserOrigin.heightOffset,
      laserOrigin.forwardOffset
    );

    // Firepower 2: Converging-particle charge-up VFX anchored at the top-barrel launcher on `p-tren`
    const missileOrigin = GAME_CONFIG.upgrades.firepower2.launchOrigin;
    this.missileChargeVfx = new MissileChargeVfx();
    this.missileChargeVfx.root.position.set(
      missileOrigin.sideOffset,
      missileOrigin.heightOffset,
      missileOrigin.forwardOffset
    );

    // Mount base model (`player_full.glb` if preloaded, otherwise greybox placeholder)
    const initialModel = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh()
    );
    this.modelSlot.add(initialModel);
    this.bindTankParts(initialModel);

    // Rapid Assault Circuit: subtle warm orange muzzle glow during 2.5s post-Dash rapid-fire window
    const glowGeo = new THREE.SphereGeometry(0.18, 10, 8);
    this.rapidMuzzleGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff8c1a,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rapidMuzzleGlow = new THREE.Mesh(glowGeo, this.rapidMuzzleGlowMat);
    this.rapidMuzzleGlow.position.set(
      0,
      GAME_CONFIG.player.muzzleHeight,
      GAME_CONFIG.player.muzzleForwardOffset
    );
    this.rapidMuzzleGlow.visible = false;

    // SPD-02 Breakthrough (`Cú Húc Phản Lực`) & Vanguard Charger: glowing V-shaped (`>`) energy plow on `p-duoi` bow
    const dashEvo = GAME_CONFIG.vfxEvolution.dash;
    this.dashWedgeWingMat = new THREE.MeshBasicMaterial({
      color: dashEvo.wedgeColor,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.dashWedgeTipMat = new THREE.MeshBasicMaterial({
      color: dashEvo.wedgeTipColor,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wingGeo = new THREE.PlaneGeometry(1.18, 0.56);
    const tipEdgeGeo = new THREE.PlaneGeometry(1.22, 0.14);

    for (let side = -1; side <= 1; side += 2) {
      const wing = new THREE.Mesh(wingGeo, this.dashWedgeWingMat);
      wing.position.set(side * 0.44, 0, -0.36);
      wing.rotation.y = side * -0.78;
      this.dashWedgeGroup.add(wing);

      const tipEdge = new THREE.Mesh(tipEdgeGeo, this.dashWedgeTipMat);
      tipEdge.position.set(side * 0.45, 0.04, -0.33);
      tipEdge.rotation.y = side * -0.78;
      this.dashWedgeGroup.add(tipEdge);
    }

    // Vanguard Charger electric lines along V-wedge flanks
    this.dashWedgeBoltMat = new THREE.LineBasicMaterial({
      color: dashEvo.vanguardColor,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let b = 0; b < 2; b++) {
      const pts = new Float32Array(6 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      this.dashWedgeBoltGeos.push(geo);
      this.dashWedgeBoltPositions.push(pts);
      this.dashWedgeBoltsGroup.add(new THREE.Line(geo, this.dashWedgeBoltMat));
    }
    this.dashWedgeBoltsGroup.visible = false;
    this.dashWedgeGroup.add(this.dashWedgeBoltsGroup);
    this.dashWedgeGroup.position.set(0, dashEvo.wedgeHeightY, dashEvo.wedgeForwardOffset);
    this.dashWedgeGroup.visible = false;

    if (this.hullNode) {
      this.hullNode.add(this.dashWedgeGroup);
    } else {
      this.modelSlot.add(this.dashWedgeGroup);
    }

    // SPD-03 Breakthrough (`Hấp Thụ Năng Lượng`): 3-blade emerald floor suction vortex at y = 0.05
    const immEvo = GAME_CONFIG.vfxEvolution.immortalityAndHeal;
    this.siphonVortexMat = new THREE.MeshBasicMaterial({
      color: immEvo.vortexColor,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let blade = 0; blade < 3; blade++) {
      const startA = (blade / 3) * Math.PI * 2;
      const arcGeo = new THREE.RingGeometry(
        immEvo.vortexRadius * 0.72,
        immEvo.vortexRadius * 0.96,
        16,
        1,
        startA,
        Math.PI * 0.42
      );
      arcGeo.rotateX(-Math.PI / 2);
      const bladeMesh = new THREE.Mesh(arcGeo, this.siphonVortexMat);
      this.siphonVortexGroup.add(bladeMesh);

      const innerArcGeo = new THREE.RingGeometry(
        immEvo.vortexRadius * 0.38,
        immEvo.vortexRadius * 0.52,
        14,
        1,
        startA + 0.45,
        Math.PI * 0.36
      );
      innerArcGeo.rotateX(-Math.PI / 2);
      this.siphonVortexGroup.add(new THREE.Mesh(innerArcGeo, this.siphonVortexMat));
    }
    this.siphonVortexGroup.position.y = immEvo.vortexHeightY;
    this.siphonVortexGroup.visible = false;
    this.root.add(this.siphonVortexGroup);

    // Fake Headlight Cones: 2 trapezoidal ground-skimming beams mounted at hull front (`y = 0.12`, zero Three.js Light)
    const hlCfg = GAME_CONFIG.visualPolish.headlights;
    this.headlightTexture = createHeadlightConeTexture();
    this.headlightGeo = createHeadlightTrapezoidGeometry(
      hlCfg.nearWidth,
      hlCfg.farWidth,
      hlCfg.length
    );
    this.headlightMat = new THREE.MeshBasicMaterial({
      map: this.headlightTexture,
      color: hlCfg.color,
      transparent: true,
      opacity: hlCfg.opacityByMap['rung-ram'],
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (let side = -1; side <= 1; side += 2) {
      const cone = new THREE.Mesh(this.headlightGeo, this.headlightMat);
      cone.position.set(side * hlCfg.sideOffset, 0, hlCfg.forwardOffset);
      cone.renderOrder = 3;
      this.headlightsGroup.add(cone);
    }
    this.headlightsGroup.position.set(
      0,
      hlCfg.groundY,
      GAME_CONFIG.player.hullPivotOffsetZ
    );
    this.root.add(this.headlightsGroup);

    // Anchor turret-tip charge VFX directly onto `p-tren` so they rotate around `p-tren`'s exact .glb origin
    if (this.turretNode) {
      this.turretNode.add(this.laserChargeVfx.root);
      this.turretNode.add(this.missileChargeVfx.root);
      this.turretNode.add(this.rapidMuzzleGlow);
    } else {
      this.turretAimSlot.add(this.laserChargeVfx.root);
      this.turretAimSlot.add(this.missileChargeVfx.root);
      this.turretAimSlot.add(this.rapidMuzzleGlow);
    }

    this.tankController = new TankModelController(
      initialModel,
      initialColor,
      'Gameplay'
    );
    // Clone materials locally so semi-transparent invulnerability blinking never mutates GarageVisual
    this.cloneAndCacheTankMaterials(initialModel);

    // Measure actual base hull/treads Box3 (after TankModelController hides upgrade modules & unused colors)
    // so LevelUpPillarVfx wraps symmetrically around the real hull center & follows hull rotation each frame.
    this.calibrateLevelUpVfxFootprint();

    // Subscribe to PlayerLogic module unlock events (ready for future real .glb module attachments)
    this.unsubUnlock = logic.onModuleUnlocked((moduleId) => {
      this.onModuleUnlocked(moduleId);
    });
    this.unsubReset = logic.onReset(() => {
      this.resetVisualState();
    });
  }

  /**
   * Locates `p-duoi` (hull) and `p-tren` (turret) inside the loaded model
   * (matching `-`, `_`, or `.` variants case-insensitively) and logs top-level
   * node names for quick Blender export inspection.
   */
  private bindTankParts(modelRoot: THREE.Object3D): void {
    const gltfScene = modelRoot.children[0] ?? modelRoot;
    const topLevelNodes = gltfScene.children.map((child) => child.name || '(unnamed)');

    this.hullNode = this.findNamedPart(modelRoot, 'duoi');
    this.turretNode = this.findNamedPart(modelRoot, 'tren');

    if (this.hullNode && this.turretNode) {
      this.turretIsChildOfHull = this.isDescendantOf(this.turretNode, this.hullNode);
      if (!this.turretIsChildOfHull) {
        // Parent `p-tren` directly under `p-duoi` preserving exact .glb rest transform
        // so `p-tren` rides on the hull ring while rotating directly around its own Blender origin.
        modelRoot.updateMatrixWorld(true);
        this.hullNode.attach(this.turretNode);
        this.turretIsChildOfHull = true;
      }
      this.hullBaseYaw = this.hullNode.rotation.y;
      this.turretBaseYaw = this.turretNode.rotation.y;
    } else {
      if (this.hullNode) {
        this.hullBaseYaw = this.hullNode.rotation.y;
      }
      if (this.turretNode) {
        this.turretBaseYaw = this.turretNode.rotation.y;
      }
    }

    console.log('[PlayerVisual] Loaded player_full.glb top-level nodes:', {
      rootName: gltfScene.name || '(root)',
      topLevelChildren: topLevelNodes,
      foundHullNode: this.hullNode ? this.hullNode.name : null,
      foundTurretNode: this.turretNode ? this.turretNode.name : null,
      turretIsChildOfHull: this.turretIsChildOfHull,
    });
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

  private isDescendantOf(child: THREE.Object3D, ancestor: THREE.Object3D): boolean {
    let current = child.parent;
    while (current) {
      if (current === ancestor) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  private isVisibleUpTo(obj: THREE.Object3D, stopAt: THREE.Object3D): boolean {
    let current: THREE.Object3D | null = obj;
    while (current) {
      if (!current.visible) {
        return false;
      }
      if (current === stopAt) {
        return true;
      }
      current = current.parent;
    }
    return true;
  }

  /**
   * Measures the exact `Box3` of the visible base hull/treads (`p-duoi`, excluding turret,
   * upgrade modules, and attached VFX) to derive its real center `(center.x, center.z)` and
   * `(width, depth)` + uniform 4-sided padding (~10%) for `LevelUpPillarVfx`.
   */
  private calibrateLevelUpVfxFootprint(): void {
    const hullRef = this.hullNode ?? this.modelSlot;
    this.levelUpHullRef = hullRef;

    this.root.updateMatrixWorld(true);

    const hullBox = new THREE.Box3();
    const meshBox = new THREE.Box3();

    hullRef.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) {
        return;
      }
      if (!this.isVisibleUpTo(obj, hullRef)) {
        return;
      }
      // Exclude turret (`p-tren`) and any attached non-hull VFX meshes
      if (
        (this.turretNode &&
          (obj === this.turretNode || this.isDescendantOf(obj, this.turretNode))) ||
        obj === this.rapidMuzzleGlow ||
        this.isDescendantOf(obj, this.dashWedgeGroup) ||
        this.isDescendantOf(obj, this.laserChargeVfx.root) ||
        this.isDescendantOf(obj, this.missileChargeVfx.root)
      ) {
        return;
      }

      if (!obj.geometry.boundingBox) {
        obj.geometry.computeBoundingBox();
      }
      if (!obj.geometry.boundingBox) {
        return;
      }
      meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
      hullBox.union(meshBox);
    });

    if (hullBox.isEmpty()) {
      this.levelUpCenterInHullLocal.set(0, 0, 0);
      this.levelUpForwardInHullLocal.set(0, 0, 1);
      return;
    }

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    hullBox.getSize(size);
    hullBox.getCenter(center);

    // Uniform padding around all 4 sides (+5% of max footprint span per side -> ~+10% total margin)
    const uniformPadPerSide = Math.max(size.x, size.z) * 0.05;
    const frameWidth = size.x + uniformPadPerSide * 2;
    const frameDepth = size.z + uniformPadPerSide * 2;

    // Cache true hull center & forward reference in `hullRef`'s local space (immune to model pivot/scale offsets)
    const invHullWorld = new THREE.Matrix4().copy(hullRef.matrixWorld).invert();
    this.levelUpCenterInHullLocal.set(center.x, 0, center.z).applyMatrix4(invHullWorld);
    this.levelUpForwardInHullLocal
      .set(center.x, 0, center.z + 1)
      .applyMatrix4(invHullWorld);

    this.levelUpPillarVfx.setFootprint(frameWidth, frameDepth);
    this.syncLevelUpVfxTransform(0, 0);
  }

  /** Tracks the exact measured hull Box3 center & yaw on the ground plane every frame */
  private syncLevelUpVfxTransform(playerX: number, playerZ: number): void {
    const hullRef = this.levelUpHullRef;
    if (!hullRef) {
      this.levelUpPillarVfx.root.position.set(0, 0, 0);
      return;
    }

    hullRef.updateWorldMatrix(true, false);
    this.tmpVfxCenterWorld
      .copy(this.levelUpCenterInHullLocal)
      .applyMatrix4(hullRef.matrixWorld);
    this.tmpVfxForwardWorld
      .copy(this.levelUpForwardInHullLocal)
      .applyMatrix4(hullRef.matrixWorld);

    const dx = this.tmpVfxForwardWorld.x - this.tmpVfxCenterWorld.x;
    const dz = this.tmpVfxForwardWorld.z - this.tmpVfxCenterWorld.z;

    this.levelUpPillarVfx.root.position.set(
      this.tmpVfxCenterWorld.x - playerX,
      0,
      this.tmpVfxCenterWorld.z - playerZ
    );
    this.levelUpPillarVfx.root.rotation.y = Math.atan2(dx, dz);
  }

  /**
   * Greybox fallback placeholder if player_fix.glb is missing (pivot at bottom-center y = 0).
   */
  public createPlaceholderMesh(): THREE.Object3D {
    const p = GAME_CONFIG.player.placeholder;
    const group = new THREE.Group();
    group.name = 'placeholder_tank';

    const hullGroup = new THREE.Group();
    hullGroup.name = 'p-duoi';
    const bodyGeometry = new THREE.CylinderGeometry(
      p.bodyRadius * 0.88,
      p.bodyRadius,
      p.bodyHeight,
      20
    );
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: p.bodyColor,
      roughness: 0.45,
      metalness: 0.15,
    });
    const bodyMesh = new THREE.Mesh(bodyGeometry, bodyMaterial);
    bodyMesh.position.y = p.bodyHeight / 2;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    hullGroup.add(bodyMesh);
    group.add(hullGroup);

    const turretGroup = new THREE.Group();
    turretGroup.name = 'p-tren';
    const visorGeometry = new THREE.BoxGeometry(p.visorWidth, p.visorHeight, p.visorDepth);
    const visorMaterial = new THREE.MeshStandardMaterial({
      color: p.visorColor,
      roughness: 0.3,
      metalness: 0.2,
    });
    const visorMesh = new THREE.Mesh(visorGeometry, visorMaterial);
    visorMesh.position.set(0, p.visorY, p.visorZ);
    visorMesh.castShadow = true;
    turretGroup.add(visorMesh);
    group.add(turretGroup);

    return group;
  }

  public setTankColor(colorId: TankColorId): void {
    this.tankController.setTankColor(colorId);
  }

  /**
   * Activates the matching 3D upgrade module meshes across `p-duoi` and `p-tren`
   * whenever a main branch module is unlocked (Assault 1 has no mesh module, activates ground track marks).
   */
  private onModuleUnlocked(moduleId: ModuleId): void {
    if (moduleId === 'armor_3') {
      this.laserShieldVfx.setEnabled(true);
    }

    const prefix = MODULE_ID_TO_PREFIX[moduleId];
    if (prefix) {
      this.tankController.setModuleVisible(prefix, true);
    }
  }

  private cloneAndCacheTankMaterials(modelRoot: THREE.Object3D): void {
    const clonedMap = new Map<THREE.Material, THREE.Material>();

    modelRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material) {
        return;
      }
      // Exclude attached VFX children (e.g. LaserChargeVfx, MissileChargeVfx, rapidMuzzleGlow, dashWedgeGroup)
      if (
        obj === this.rapidMuzzleGlow ||
        this.isDescendantOf(obj, this.dashWedgeGroup) ||
        this.isDescendantOf(obj, this.laserChargeVfx.root) ||
        this.isDescendantOf(obj, this.missileChargeVfx.root)
      ) {
        return;
      }

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => this.getOrCloneMaterial(m, clonedMap));
      } else {
        obj.material = this.getOrCloneMaterial(obj.material, clonedMap);
      }
    });
  }

  private getOrCloneMaterial(
    original: THREE.Material,
    clonedMap: Map<THREE.Material, THREE.Material>
  ): THREE.Material {
    let cloned = clonedMap.get(original);
    if (!cloned) {
      cloned = original.clone();
      clonedMap.set(original, cloned);
      this.tankMaterials.push({
        material: cloned,
        baseOpacity: cloned.opacity,
        baseTransparent: cloned.transparent,
      });
    }
    return cloned;
  }

  private syncInvulnerabilityBlink(isAlive: boolean, isInvulnerable: boolean): void {
    if (!isAlive) {
      this.modelSlot.visible = false;
      this.restoreTankOpacity();
      return;
    }

    this.modelSlot.visible = true;

    if (!isInvulnerable) {
      this.restoreTankOpacity();
      return;
    }

    const blinkCfg = GAME_CONFIG.player.invulnBlink;
    if (!this.invulnTransparencyActive) {
      this.invulnTransparencyActive = true;
      for (let i = 0; i < this.tankMaterials.length; i++) {
        const mat = this.tankMaterials[i].material;
        if (!mat.transparent) {
          mat.transparent = true;
          mat.needsUpdate = true;
        }
      }
    }

    const shouldFade = Math.sin(this.elapsed * blinkCfg.blinkFrequency) < 0;
    if (shouldFade !== this.isCurrentlyFaded) {
      this.isCurrentlyFaded = shouldFade;
      const factor = shouldFade ? blinkCfg.fadedOpacity : 1;
      for (let i = 0; i < this.tankMaterials.length; i++) {
        const entry = this.tankMaterials[i];
        entry.material.opacity = entry.baseOpacity * factor;
      }
    }
  }

  private restoreTankOpacity(): void {
    if (!this.invulnTransparencyActive && !this.isCurrentlyFaded) {
      return;
    }
    this.invulnTransparencyActive = false;
    this.isCurrentlyFaded = false;
    for (let i = 0; i < this.tankMaterials.length; i++) {
      const entry = this.tankMaterials[i];
      entry.material.opacity = entry.baseOpacity;
      if (entry.material.transparent !== entry.baseTransparent) {
        entry.material.transparent = entry.baseTransparent;
        entry.material.needsUpdate = true;
      }
    }
  }

  private resetVisualState(): void {
    this.rumbleBlend = 0;
    this.rumbleGroup.position.set(0, 0, 0);
    this.rumbleGroup.rotation.set(0, 0, 0);
    this.modelSlot.visible = true;
    this.restoreTankOpacity();
    this.tankController.hideAllModules();
    this.laserShieldVfx.setEnabled(false);
    this.laserShieldVfx.setChainBreakthrough(false);
    this.laserChargeVfx.sync(false, 0, 0);
    this.missileChargeVfx.sync(false, 0, 0);
    this.shockwaveChargeVfx.sync(false, 0, 0);
    this.immortalArmorStaticVfx.sync(false, 0);
    this.levelUpPillarVfx.reset();
    this.rapidMuzzleGlow.visible = false;
    this.dashWedgeGroup.visible = false;
    this.dashWedgeBoltsGroup.visible = false;
    this.siphonVortexGroup.visible = false;
    this.shieldHaloMesh.visible = false;
  }

  /** Triggers the 4-stage hull-hugging Level-Up Pillar VFX right as upgrade selection commits */
  public triggerLevelUpVfx(): void {
    this.levelUpPillarVfx.trigger();
  }

  /** Adjusts fake headlight cone opacity to suit the active map's lighting contrast */
  public setHeadlightMapTheme(mapId: MapId): void {
    const mapOpacities = GAME_CONFIG.visualPolish.headlights.opacityByMap;
    this.headlightMat.opacity = mapOpacities[mapId] ?? 0.22;
  }

  public syncFromLogic(logic: PlayerLogic, dt: number): void {
    this.elapsed += dt;
    this.root.position.set(logic.x, 0, logic.z);

    // 1. Apply independent hull (`p-duoi`) and turret (`p-tren`) rotations
    if (this.hullNode && this.turretNode) {
      this.modelSlot.rotation.y = 0;
      this.hullNode.rotation.y = this.hullBaseYaw + logic.bodyAngle;
      this.turretNode.rotation.y =
        this.turretBaseYaw +
        (this.turretIsChildOfHull
          ? logic.turretAngle - logic.bodyAngle
          : logic.turretAngle);
    } else if (this.turretNode) {
      this.modelSlot.rotation.y = logic.bodyAngle;
      this.turretNode.rotation.y =
        this.turretBaseYaw + (logic.turretAngle - logic.bodyAngle);
    } else {
      this.modelSlot.rotation.y = logic.turretAngle;
    }

    // Keep Level-Up Pillar VFX centered on the real measured hull Box3 center & aligned to hull yaw
    this.syncLevelUpVfxTransform(logic.x, logic.z);
    this.levelUpPillarVfx.update(dt);

    // Turret aim slot always follows exact turretAngle for barrel-tip VFX
    this.turretAimSlot.rotation.y = this.turretBaseYaw + logic.turretAngle;

    // Fake Headlight Cones track tank hull forward heading (`bodyAngle`) strictly at y = 0.12
    this.headlightsGroup.visible = logic.isAlive;
    this.headlightsGroup.rotation.y = logic.bodyAngle;

    // 2. Grounded Y-axis rotational vibration during Firepower 3 (atk-03) 1s charge-up
    //    (keeps tank planted strictly at y = 0), or subtle engine/terrain rumble when driving.
    if (logic.isAlive && logic.isChargingShockwave) {
      const shakeCfg = GAME_CONFIG.upgrades.firepower3.chargeShake;
      const chargeP = logic.shockwaveChargeProgress;
      const intensity = 0.5 + 0.85 * chargeP;
      const phase = this.elapsed * shakeCfg.frequency;

      this.rumbleGroup.position.set(
        Math.sin(phase * 1.13) * shakeCfg.positionAmplitude * intensity,
        0,
        Math.cos(phase * 1.31) * shakeCfg.positionAmplitude * intensity
      );
      this.rumbleGroup.rotation.set(
        0,
        Math.sin(phase) * shakeCfg.yawAmplitude * intensity,
        0
      );
      this.rumbleBlend = 0;
    } else {
      const rumbleCfg = GAME_CONFIG.player.rumble;
      const targetRumble = logic.isAlive && logic.isMoving ? 1 : 0;
      const rumbleAlpha = dt > 0 ? 1 - Math.exp(-rumbleCfg.blendSpeed * dt) : 1;
      this.rumbleBlend += (targetRumble - this.rumbleBlend) * rumbleAlpha;

      if (this.rumbleBlend > 0.002) {
        const bounce =
          (Math.sin(this.elapsed * rumbleCfg.verticalFrequency) * 0.5 + 0.5) *
          rumbleCfg.verticalAmplitude *
          this.rumbleBlend;
        const pitch =
          Math.sin(this.elapsed * rumbleCfg.tiltFrequency) *
          rumbleCfg.pitchAmplitude *
          this.rumbleBlend;
        const roll =
          Math.cos(this.elapsed * rumbleCfg.tiltFrequency * 1.23) *
          rumbleCfg.rollAmplitude *
          this.rumbleBlend;

        this.rumbleGroup.position.set(0, bounce, 0);
        this.rumbleGroup.rotation.set(pitch, 0, roll);
      } else {
        this.rumbleBlend = 0;
        this.rumbleGroup.position.set(0, 0, 0);
        this.rumbleGroup.rotation.set(0, 0, 0);
      }
    }

    // Slight forward stretch during Dash burst
    if (logic.isDashing) {
      this.modelSlot.scale.set(0.88, 0.94, 1.18);
    } else {
      this.modelSlot.scale.set(1, 1, 1);
    }

    // Semi-transparent blink (100% <-> fadedOpacity) for damage i-frames & Assault 3 immortality
    this.syncInvulnerabilityBlink(logic.isAlive, logic.isInvulnerable);

    // Assault 3: Light static electricity shell around tank armor during 3s Dash immortality
    this.immortalArmorStaticVfx.sync(logic.isAlive && logic.isImmortal, dt);

    // Virtual shield halo visible when player has active shield segments
    this.shieldHaloMesh.visible = logic.isAlive && logic.currentShield > 0;
    if (this.shieldHaloMesh.visible) {
      this.shieldHaloMesh.rotation.z += dt * 1.4;
    }

    // Firepower 1: 1s muzzle charge-up VFX synced with logic
    this.laserChargeVfx.sync(
      logic.isAlive && logic.isChargingLaser,
      logic.laserChargeProgress,
      dt
    );

    // Firepower 2: Top-barrel converging-particle charge-up VFX before 5-missile volley
    this.missileChargeVfx.sync(
      logic.isAlive && logic.isChargingMissiles,
      logic.missileChargeProgress,
      dt
    );

    // Firepower 3: 1s stationary yellow-orange electric charge VFX around hull & ground
    this.shockwaveChargeVfx.sync(
      logic.isAlive && logic.isChargingShockwave,
      logic.shockwaveChargeProgress,
      dt
    );

    // Rapid Assault Circuit: warm glowing muzzle tip while +60% fire rate buff is active
    this.rapidMuzzleGlow.visible = logic.isAlive && logic.isRapidAssaultActive;
    if (this.rapidMuzzleGlow.visible) {
      const pulse = 0.85 + Math.sin(this.elapsed * 32) * 0.25;
      this.rapidMuzzleGlow.scale.setScalar(pulse);
      this.rapidMuzzleGlowMat.opacity = 0.55 + Math.sin(this.elapsed * 26) * 0.2;
    }

    // SPD-02 Breakthrough (`Cú Húc Phản Lực`) & Vanguard Charger: glowing V-wedge energy plow during Dash
    const hasRam = logic.synergy.hasBreakthrough('bt_spd2_ram');
    const hasVanguard = logic.synergy.hasAwakening('vanguard_charger');
    this.dashWedgeGroup.visible = logic.isAlive && logic.isDashing && (hasRam || hasVanguard);
    if (this.dashWedgeGroup.visible) {
      this.dashWedgeWingMat.color.setHex(
        hasVanguard
          ? GAME_CONFIG.vfxEvolution.dash.vanguardColor
          : GAME_CONFIG.vfxEvolution.dash.wedgeColor
      );
      this.dashWedgeBoltsGroup.visible = hasVanguard;
      if (hasVanguard) {
        this.dashWedgeBoltTimer -= dt;
        if (this.dashWedgeBoltTimer <= 0) {
          this.dashWedgeBoltTimer = 0.04;
          for (let b = 0; b < this.dashWedgeBoltPositions.length; b++) {
            const side = b === 0 ? -1 : 1;
            const pts = this.dashWedgeBoltPositions[b];
            for (let s = 0; s < 6; s++) {
              const t = s / 5;
              pts[s * 3] = side * (0.08 + t * 0.95) + (Math.random() - 0.5) * 0.14;
              pts[s * 3 + 1] = (Math.random() - 0.5) * 0.34;
              pts[s * 3 + 2] = 0.12 - t * 1.15 + (Math.random() - 0.5) * 0.12;
            }
            this.dashWedgeBoltGeos[b].attributes.position.needsUpdate = true;
          }
        }
      }
    }

    // SPD-03 Breakthrough (`Hấp Thụ Năng Lượng`): 3-blade spinning emerald suction vortex under tank
    const showSiphonVortex =
      logic.isAlive &&
      logic.isImmortal &&
      logic.synergy.hasBreakthrough('bt_spd3_siphon');
    this.siphonVortexGroup.visible = showSiphonVortex;
    if (showSiphonVortex) {
      this.siphonVortexGroup.rotation.y +=
        dt * GAME_CONFIG.vfxEvolution.immortalityAndHeal.vortexSpinSpeed;
      const vPulse = 0.92 + Math.sin(this.elapsed * 18) * 0.08;
      this.siphonVortexGroup.scale.setScalar(vPulse);
      this.siphonVortexMat.opacity = 0.7 + Math.sin(this.elapsed * 14) * 0.2;
    }
  }

  /**
   * Updates Armor 3 Electric Shield ring (with Chain dual-rings & Faraday purple overdrive) & lightning arcs.
   */
  public syncElectricShield(
    logic: PlayerLogic,
    targetsInRange: readonly LightningTargetXZ[],
    dt: number
  ): void {
    const enabled = logic.isAlive && logic.hasModule('armor_3');
    this.laserShieldVfx.setEnabled(enabled);
    if (enabled) {
      this.laserShieldVfx.setChainBreakthrough(
        logic.synergy.hasBreakthrough('bt_def3_chain')
      );
      this.laserShieldVfx.setFaradayBoost(
        logic.isFaradayActive,
        logic.effectiveAuraRadius,
        dt
      );
      this.laserShieldVfx.sync(logic.x, logic.z, targetsInRange, dt);
    }
  }

  private disposeObject3D(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    });
  }

  public dispose(): void {
    this.unsubUnlock();
    this.unsubReset();
    this.resetVisualState();
    this.root.remove(this.levelUpPillarVfx.root);
    this.levelUpPillarVfx.dispose();
    this.laserShieldVfx.dispose();
    this.laserChargeVfx.dispose();
    this.missileChargeVfx.dispose();
    this.shockwaveChargeVfx.dispose();
    this.immortalArmorStaticVfx.dispose();
    for (const g of this.dashWedgeBoltGeos) {
      g.dispose();
    }
    this.dashWedgeBoltMat.dispose();
    this.headlightTexture.dispose();
    this.headlightGeo.dispose();
    this.headlightMat.dispose();
    this.disposeObject3D(this.root);
  }
}
