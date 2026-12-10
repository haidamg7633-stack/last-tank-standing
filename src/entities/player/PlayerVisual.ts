import * as THREE from 'three';
import type { MapId } from '../../config/assetsManifest';
import {
  GAME_CONFIG,
  HEADLIGHT_CONFIG,
  TRACK_DUST_CONFIG,
  TRACK_RIM_DUST_CONFIG,
} from '../../config/gameConfig';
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

const HEADLIGHT_BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HEADLIGHT_BEAM_FRAG = /* glsl */ `
  uniform float uLength;
  uniform float uNearWidth;
  uniform float uFarWidth;
  uniform float uOpacity;
  uniform vec3 uCoreColor;
  uniform vec3 uEdgeColor;

  varying vec2 vUv;
  varying vec3 vLocalPos;

  void main() {
    if (uOpacity <= 0.002) discard;

    // Exact perspective-correct trapezoid coordinates derived from linear local (x, z)
    // Guarantees 100% symmetrical u in [0, 1] (0 = left, 0.5 = exact center, 1 = right)
    // and v in [0, 1] (0 = lamp lens, 1 = far tip) with ZERO diagonal triangle distortion.
    float v = clamp(vLocalPos.z / max(0.001, uLength), 0.0, 1.0);
    float widthAtV = mix(uNearWidth, uFarWidth, v);
    float u = 0.5 + vLocalPos.x / max(0.001, widthAtV);
    if (u <= 0.0 || u >= 1.0) discard;

    // 1. Longitudinal falloff along v: strongest near lamp (v = 0..0.12), smooth pow decay to 0 at v = 1
    float lensOnset = smoothstep(0.0, 0.025, v);
    float longDecay = pow(1.0 - v, 1.8);
    float nearBoost = 1.0 + 0.32 * (1.0 - smoothstep(0.0, 0.14, v));
    float longitudinal = lensOnset * longDecay * nearBoost;

    // 2. Symmetrical lateral falloff along u: brightest on center axis (u = 0.5), filling out the wide cone cleanly
    float distFromCenter = abs(u - 0.5) * 2.0;
    float edgeSoftBase = 1.0 - smoothstep(0.14, 1.0, distFromCenter);
    float lateral = pow(edgeSoftBase, mix(1.05, 1.48, v));

    // Subtle rounded outer fan arc so far corners dissolve smoothly without a flat rectangular cutoff
    float fanRadius = length(vec2((u - 0.5) * 0.92, v));
    float arcEnvelope = 1.0 - smoothstep(0.74, 1.02, fanRadius);

    // 3. Lamp origin hotspot concentrated right at (u = 0.5, v = 0.0) so beam anchors cleanly to the lens
    vec2 hotDelta = vec2((u - 0.5) * 2.4, (v - 0.018) * 6.8);
    float hotspot = exp(-dot(hotDelta, hotDelta) * 2.5) * 0.72 * edgeSoftBase;

    float intensity = longitudinal * lateral * arcEnvelope + hotspot;
    float alpha = clamp(intensity * uOpacity, 0.0, 0.95);
    if (alpha <= 0.003) discard;

    // Optical color transition: warm bright white-yellow core near lamp -> soft warm yellow outward
    float colorT = clamp(v * 0.85 + distFromCenter * 0.35 - hotspot * 0.45, 0.0, 1.0);
    vec3 beamColor = mix(uCoreColor, uEdgeColor, colorT);

    gl_FragColor = vec4(beamColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Builds a cleanly subdivided symmetrical tapered trapezoid beam geometry in chassis local space:
 * - Near edge at `z = 0`, `y = yStart`, width `nearWidth` (`vUv.y = 0`)
 * - Far edge at `z = length`, `y = yEnd`, width `farWidth` (`vUv.y = 1`)
 * - Explicit UV mapping: `u = 0` left edge, `u = 0.5` center axis, `u = 1` right edge.
 */
function createHeadlightTrapezoidGeometry(
  nearWidth: number,
  farWidth: number,
  length: number,
  yStart: number,
  yEnd: number,
  segX: number,
  segZ: number
): THREE.BufferGeometry {
  const cols = Math.max(2, segX);
  const rows = Math.max(2, segZ);
  const vertCount = (cols + 1) * (rows + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  let pIdx = 0;
  let uvIdx = 0;
  for (let iz = 0; iz <= rows; iz++) {
    const v = iz / rows; // 0 at lamp lens, 1 at far tip
    const z = v * length;
    const y = yStart + (yEnd - yStart) * v;
    const halfW = (nearWidth + (farWidth - nearWidth) * v) * 0.5;

    for (let ix = 0; ix <= cols; ix++) {
      const u = ix / cols; // 0 left edge, 0.5 center axis, 1 right edge
      const x = (u - 0.5) * 2 * halfW;
      positions[pIdx++] = x;
      positions[pIdx++] = y;
      positions[pIdx++] = z;
      uvs[uvIdx++] = u;
      uvs[uvIdx++] = v;
    }
  }

  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iz * (cols + 1) + ix;
      const b = a + 1;
      const c = a + (cols + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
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
  // Symmetrical GLSL Headlight Beams mounted strictly as children of chassis hull (`p-duoi`)
  private readonly headlightsMount = new THREE.Group();
  private readonly headlightBeams: [THREE.Mesh, THREE.Mesh];
  private readonly headlightGeo: THREE.BufferGeometry;
  private readonly headlightMat: THREE.ShaderMaterial;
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

  // Measured real base-hull Box3 footprint & center anchor (in hullRef local space) for LevelUpPillarVfx & TrackDustVfx
  private levelUpHullRef: THREE.Object3D | null = null;
  private readonly levelUpCenterInHullLocal = new THREE.Vector3();
  private readonly levelUpForwardInHullLocal = new THREE.Vector3(0, 0, 1);
  private readonly tmpVfxCenterWorld = new THREE.Vector3();
  private readonly tmpVfxForwardWorld = new THREE.Vector3();
  /** 4 track dust emitter anchors in `hullRef` local space: [0]=side-1 mid, [1]=side-1 rear, [2]=side+1 mid, [3]=side+1 rear */
  private readonly trackEmittersInHullLocal: readonly [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  /** 4 tight outer track-rim rail endpoints in `hullRef` local space: [0]=side-1 rear, [1]=side-1 front, [2]=side+1 rear, [3]=side+1 front */
  private readonly trackRimRailsInHullLocal: readonly [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private hasCalibratedTrackEmitters = false;
  private readonly tmpTrackEmitterWorld = new THREE.Vector3();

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

    // Symmetrical Custom GLSL Headlight Beams mounted directly under chassis hull (`p-duoi`, never turret)
    const hlCfg = HEADLIGHT_CONFIG;
    this.headlightGeo = createHeadlightTrapezoidGeometry(
      hlCfg.nearWidth,
      hlCfg.farWidth,
      hlCfg.length,
      hlCfg.yStart,
      hlCfg.yEnd,
      hlCfg.segmentsX,
      hlCfg.segmentsZ
    );
    this.headlightMat = new THREE.ShaderMaterial({
      vertexShader: HEADLIGHT_BEAM_VERT,
      fragmentShader: HEADLIGHT_BEAM_FRAG,
      uniforms: {
        uLength: { value: hlCfg.length },
        uNearWidth: { value: hlCfg.nearWidth },
        uFarWidth: { value: hlCfg.farWidth },
        uOpacity: { value: hlCfg.opacityByMap['rung-ram'] ?? hlCfg.opacity },
        uCoreColor: { value: new THREE.Color(hlCfg.coreColor) },
        uEdgeColor: { value: new THREE.Color(hlCfg.edgeColor) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const leftBeam = new THREE.Mesh(this.headlightGeo, this.headlightMat);
    leftBeam.position.set(-hlCfg.sideOffset, 0, hlCfg.fallbackForwardOffset);
    leftBeam.rotation.set(0, 0, 0);
    leftBeam.renderOrder = 3;
    const rightBeam = new THREE.Mesh(this.headlightGeo, this.headlightMat);
    rightBeam.position.set(hlCfg.sideOffset, 0, hlCfg.fallbackForwardOffset);
    rightBeam.rotation.set(0, 0, 0);
    rightBeam.renderOrder = 3;
    this.headlightBeams = [leftBeam, rightBeam];
    this.headlightsMount.add(leftBeam, rightBeam);

    if (this.hullNode) {
      this.hullNode.add(this.headlightsMount);
    } else {
      this.modelSlot.add(this.headlightsMount);
    }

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
        this.isDescendantOf(obj, this.headlightsMount) ||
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
      this.hasCalibratedTrackEmitters = false;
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

    // Derive 4 dynamic track-dust emitter points hugging outer left/right wheels & rear sprockets from real hull Box3
    const emitCfg = TRACK_DUST_CONFIG.emitters;
    const halfW = size.x * 0.5;
    const halfL = size.z * 0.5;
    const outerX = halfW * emitCfg.trackOuterWidthRatio;
    const midZ = center.z + halfL * emitCfg.midFlankZRatio;
    const rearZ = center.z + halfL * emitCfg.rearTrackZRatio;

    // [0]: side -1 mid-flank, [1]: side -1 rear-track, [2]: side +1 mid-flank, [3]: side +1 rear-track
    this.trackEmittersInHullLocal[0].set(center.x - outerX, 0, midZ).applyMatrix4(invHullWorld);
    this.trackEmittersInHullLocal[1].set(center.x - outerX, 0, rearZ).applyMatrix4(invHullWorld);
    this.trackEmittersInHullLocal[2].set(center.x + outerX, 0, midZ).applyMatrix4(invHullWorld);
    this.trackEmittersInHullLocal[3].set(center.x + outerX, 0, rearZ).applyMatrix4(invHullWorld);

    // Derive tight wheel-rim contact rails (protruding strictly +0.04..0.08m past outer track face)
    const rimCfg = TRACK_RIM_DUST_CONFIG;
    const rimX = halfW + rimCfg.lateralOffset;
    const railHalfL = halfL * rimCfg.railLengthRatio;
    const railRearZ = center.z - railHalfL;
    const railFrontZ = center.z + railHalfL;
    this.trackRimRailsInHullLocal[0].set(center.x - rimX, 0, railRearZ).applyMatrix4(invHullWorld);
    this.trackRimRailsInHullLocal[1].set(center.x - rimX, 0, railFrontZ).applyMatrix4(invHullWorld);
    this.trackRimRailsInHullLocal[2].set(center.x + rimX, 0, railRearZ).applyMatrix4(invHullWorld);
    this.trackRimRailsInHullLocal[3].set(center.x + rimX, 0, railFrontZ).applyMatrix4(invHullWorld);

    // Align chassis-mounted HeadlightsMount strictly to real hull world-meter frame (+Z straight ahead)
    // and seat left/right beams symmetrically on the measured hull front bow (`hullBox.max.z`).
    invHullWorld.decompose(
      this.headlightsMount.position,
      this.headlightsMount.quaternion,
      this.headlightsMount.scale
    );
    const hlCfg = HEADLIGHT_CONFIG;
    const lampZ = hullBox.max.z + hlCfg.forwardInset;
    this.headlightBeams[0].position.set(center.x - hlCfg.sideOffset, 0, lampZ);
    this.headlightBeams[1].position.set(center.x + hlCfg.sideOffset, 0, lampZ);

    this.hasCalibratedTrackEmitters = true;

    this.levelUpPillarVfx.setFootprint(frameWidth, frameDepth);
    this.syncLevelUpVfxTransform(0, 0);
  }

  /**
   * Writes the 4 world-space XZ track dust emitter coordinates (`[leftMid, leftRear, rightMid, rightRear]`)
   * computed dynamically from the Player hull's measured `Box3` into a caller-owned `Float32Array(12)`
   * with zero per-frame allocations.
   */
  public writeTrackEmitterWorldPositions(
    outPositions: Float32Array,
    bodyAngle: number
  ): void {
    const hullRef = this.levelUpHullRef;
    if (hullRef && this.hasCalibratedTrackEmitters) {
      hullRef.updateWorldMatrix(true, false);
      for (let i = 0; i < 4; i++) {
        this.tmpTrackEmitterWorld
          .copy(this.trackEmittersInHullLocal[i])
          .applyMatrix4(hullRef.matrixWorld);
        const i3 = i * 3;
        outPositions[i3] = this.tmpTrackEmitterWorld.x;
        outPositions[i3 + 1] = 0;
        outPositions[i3 + 2] = this.tmpTrackEmitterWorld.z;
      }
      return;
    }

    // Fallback analytical placement if model Box3 was unavailable
    const emitCfg = TRACK_DUST_CONFIG.emitters;
    const fwdX = Math.sin(bodyAngle);
    const fwdZ = Math.cos(bodyAngle);
    const sideX = Math.cos(bodyAngle);
    const sideZ = -Math.sin(bodyAngle);
    const baseX = this.root.position.x;
    const baseZ = this.root.position.z + GAME_CONFIG.player.hullPivotOffsetZ;
    const outerX = emitCfg.fallbackHalfWidth * emitCfg.trackOuterWidthRatio;
    const midOff = emitCfg.fallbackHalfLength * emitCfg.midFlankZRatio;
    const rearOff = emitCfg.fallbackHalfLength * emitCfg.rearTrackZRatio;

    // [0] side -1 mid, [1] side -1 rear, [2] side +1 mid, [3] side +1 rear
    outPositions[0] = baseX - sideX * outerX + fwdX * midOff;
    outPositions[1] = 0;
    outPositions[2] = baseZ - sideZ * outerX + fwdZ * midOff;

    outPositions[3] = baseX - sideX * outerX + fwdX * rearOff;
    outPositions[4] = 0;
    outPositions[5] = baseZ - sideZ * outerX + fwdZ * rearOff;

    outPositions[6] = baseX + sideX * outerX + fwdX * midOff;
    outPositions[7] = 0;
    outPositions[8] = baseZ + sideZ * outerX + fwdZ * midOff;

    outPositions[9] = baseX + sideX * outerX + fwdX * rearOff;
    outPositions[10] = 0;
    outPositions[11] = baseZ + sideZ * outerX + fwdZ * rearOff;
  }

  /**
   * Writes the 4 tight track-rim rail world endpoints (`[side-1 rear, side-1 front, side+1 rear, side+1 front]`)
   * computed dynamically from the hull `Box3` into a caller-owned `Float32Array(12)` with zero allocations.
   */
  public writeTrackRimRailWorldPositions(
    outRails: Float32Array,
    bodyAngle: number
  ): void {
    const hullRef = this.levelUpHullRef;
    if (hullRef && this.hasCalibratedTrackEmitters) {
      hullRef.updateWorldMatrix(true, false);
      for (let i = 0; i < 4; i++) {
        this.tmpTrackEmitterWorld
          .copy(this.trackRimRailsInHullLocal[i])
          .applyMatrix4(hullRef.matrixWorld);
        const i3 = i * 3;
        outRails[i3] = this.tmpTrackEmitterWorld.x;
        outRails[i3 + 1] = 0;
        outRails[i3 + 2] = this.tmpTrackEmitterWorld.z;
      }
      return;
    }

    const emitCfg = TRACK_DUST_CONFIG.emitters;
    const rimCfg = TRACK_RIM_DUST_CONFIG;
    const fwdX = Math.sin(bodyAngle);
    const fwdZ = Math.cos(bodyAngle);
    const sideX = Math.cos(bodyAngle);
    const sideZ = -Math.sin(bodyAngle);
    const baseX = this.root.position.x;
    const baseZ = this.root.position.z + GAME_CONFIG.player.hullPivotOffsetZ;
    const rimX = emitCfg.fallbackHalfWidth + rimCfg.lateralOffset;
    const railHalfL = emitCfg.fallbackHalfLength * rimCfg.railLengthRatio;

    outRails[0] = baseX - sideX * rimX - fwdX * railHalfL;
    outRails[1] = 0;
    outRails[2] = baseZ - sideZ * rimX - fwdZ * railHalfL;

    outRails[3] = baseX - sideX * rimX + fwdX * railHalfL;
    outRails[4] = 0;
    outRails[5] = baseZ - sideZ * rimX + fwdZ * railHalfL;

    outRails[6] = baseX + sideX * rimX - fwdX * railHalfL;
    outRails[7] = 0;
    outRails[8] = baseZ + sideZ * rimX - fwdZ * railHalfL;

    outRails[9] = baseX + sideX * rimX + fwdX * railHalfL;
    outRails[10] = 0;
    outRails[11] = baseZ + sideZ * rimX + fwdZ * railHalfL;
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
        this.isDescendantOf(obj, this.headlightsMount) ||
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

  /** Adjusts GLSL headlight beam opacity to suit the active map's lighting contrast */
  public setHeadlightMapTheme(mapId: MapId): void {
    const mapOpacities = HEADLIGHT_CONFIG.opacityByMap;
    this.headlightMat.uniforms.uOpacity.value =
      mapOpacities[mapId] ?? HEADLIGHT_CONFIG.opacity;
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

    // Chassis-mounted Headlight Beams automatically track `p-duoi` straight ahead (+Z)
    this.headlightsMount.visible = logic.isAlive;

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
    this.headlightsMount.parent?.remove(this.headlightsMount);
    this.headlightGeo.dispose();
    this.headlightMat.dispose();
    this.disposeObject3D(this.root);
  }
}
