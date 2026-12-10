import type { MapId, MapObstacleAssetKey } from './assetsManifest';

export type TankColorId =
  | 'm-xanh-rung'
  | 'm-do'
  | 'm-xanh-duong'
  | 'm-bac'
  | 'm-den'
  | 'm-vang';

export type VisualSynergyState = 'CAMOUFLAGE' | 'NEUTRAL' | 'CONTRAST';

export interface ColorPassiveConfig {
  readonly id: TankColorId;
  readonly colorName: string;
  readonly coatingName: string;
  readonly shortDesc: string;
  readonly moveSpeedMult: number;
  readonly terrainSlowResist: number;
  readonly fireRateMult: number;
  readonly maxHpMult: number;
  readonly healOnUpgradePick: number;
  readonly expPickupRangeMult: number;
  readonly enemyProjectileSpeedMult: number;
  readonly damageMult: number;
  readonly attackRangeMult: number;
  readonly aoeRadiusMult: number;
}

export interface VisualSynergyEffectConfig {
  readonly id: VisualSynergyState;
  readonly label: string;
  readonly accentColor: string;
  readonly accentBg: string;
  readonly hint: string;
  readonly enemyMoveSpeedMult: number;
  readonly telegraphDurationMult: number;
  readonly enemyAttackCooldownMult: number;
  readonly playerDamageMult: number;
  readonly playerMoveSpeedMult: number;
  readonly expGainMult: number;
}

/**
 * Tier 1 — Fixed Coating Passives by tank paint color (active on every map).
 */
export const COLOR_PASSIVES: Record<TankColorId, ColorPassiveConfig> = {
  'm-xanh-rung': {
    id: 'm-xanh-rung',
    colorName: 'Xanh rừng',
    coatingName: 'Phủ Dã Chiến',
    shortDesc: '+10% Tốc chạy · Kháng 50% làm chậm địa hình',
    moveSpeedMult: 1.1,
    terrainSlowResist: 0.5,
    fireRateMult: 1.0,
    maxHpMult: 1.0,
    healOnUpgradePick: 0,
    expPickupRangeMult: 1.0,
    enemyProjectileSpeedMult: 1.0,
    damageMult: 1.0,
    attackRangeMult: 1.0,
    aoeRadiusMult: 1.0,
  },
  'm-vang': {
    id: 'm-vang',
    colorName: 'Vàng',
    coatingName: 'Hợp Kim Tản Nhiệt',
    shortDesc: '+12% Tốc độ bắn',
    moveSpeedMult: 1.0,
    terrainSlowResist: 0,
    fireRateMult: 1.12,
    maxHpMult: 1.0,
    healOnUpgradePick: 0,
    expPickupRangeMult: 1.0,
    enemyProjectileSpeedMult: 1.0,
    damageMult: 1.0,
    attackRangeMult: 1.0,
    aoeRadiusMult: 1.0,
  },
  'm-bac': {
    id: 'm-bac',
    colorName: 'Bạc',
    coatingName: 'Titan Phản Quang',
    shortDesc: '+20% Máu tối đa · Hồi 1 vạch máu mỗi khi chọn nâng cấp',
    moveSpeedMult: 1.0,
    terrainSlowResist: 0,
    fireRateMult: 1.0,
    maxHpMult: 1.2,
    healOnUpgradePick: 1,
    expPickupRangeMult: 1.0,
    enemyProjectileSpeedMult: 1.0,
    damageMult: 1.0,
    attackRangeMult: 1.0,
    aoeRadiusMult: 1.0,
  },
  'm-den': {
    id: 'm-den',
    colorName: 'Đen',
    coatingName: 'Sơn Hấp Thụ Sóng',
    shortDesc: '+35% Tầm hút EXP · Đạn địch chậm 10%',
    moveSpeedMult: 1.0,
    terrainSlowResist: 0,
    fireRateMult: 1.0,
    maxHpMult: 1.0,
    healOnUpgradePick: 0,
    expPickupRangeMult: 1.35,
    enemyProjectileSpeedMult: 0.9,
    damageMult: 1.0,
    attackRangeMult: 1.0,
    aoeRadiusMult: 1.0,
  },
  'm-do': {
    id: 'm-do',
    colorName: 'Đỏ',
    coatingName: 'Sơn Quá Nhiệt',
    shortDesc: '+12% Sát thương toàn bộ đòn đánh',
    moveSpeedMult: 1.0,
    terrainSlowResist: 0,
    fireRateMult: 1.0,
    maxHpMult: 1.0,
    healOnUpgradePick: 0,
    expPickupRangeMult: 1.0,
    enemyProjectileSpeedMult: 1.0,
    damageMult: 1.12,
    attackRangeMult: 1.0,
    aoeRadiusMult: 1.0,
  },
  'm-xanh-duong': {
    id: 'm-xanh-duong',
    colorName: 'Xanh dương',
    coatingName: 'Phủ Từ Trường',
    shortDesc: '+15% Tầm bắn mặc định · +12% Phạm vi AOE',
    moveSpeedMult: 1.0,
    terrainSlowResist: 0,
    fireRateMult: 1.0,
    maxHpMult: 1.0,
    healOnUpgradePick: 0,
    expPickupRangeMult: 1.0,
    enemyProjectileSpeedMult: 1.0,
    damageMult: 1.0,
    attackRangeMult: 1.15,
    aoeRadiusMult: 1.12,
  },
};

/**
 * Tier 2 — Visual Synergy State effects (`Paint Color × Map`).
 */
export const VISUAL_SYNERGY_EFFECTS: Record<
  VisualSynergyState,
  VisualSynergyEffectConfig
> = {
  CAMOUFLAGE: {
    id: 'CAMOUFLAGE',
    label: 'NGỤY TRANG',
    accentColor: '#34d399',
    accentBg: 'rgba(52, 211, 153, 0.16)',
    hint: 'An toàn · Quái chậm -8%, tụ lực & vệt đỏ chậm -15%',
    enemyMoveSpeedMult: 0.92,
    telegraphDurationMult: 1.15,
    enemyAttackCooldownMult: 1.0,
    playerDamageMult: 1.0,
    playerMoveSpeedMult: 1.0,
    expGainMult: 1.0,
  },
  NEUTRAL: {
    id: 'NEUTRAL',
    label: 'TRUNG TÍNH',
    accentColor: '#38bdf8',
    accentBg: 'rgba(56, 189, 248, 0.16)',
    hint: 'Toàn diện · +5% Sát thương, +5% Tốc chạy',
    enemyMoveSpeedMult: 1.0,
    telegraphDurationMult: 1.0,
    enemyAttackCooldownMult: 1.0,
    playerDamageMult: 1.05,
    playerMoveSpeedMult: 1.05,
    expGainMult: 1.0,
  },
  CONTRAST: {
    id: 'CONTRAST',
    label: 'TƯƠNG PHẢN',
    accentColor: '#f97316',
    accentBg: 'rgba(249, 115, 22, 0.18)',
    hint: 'Mạo hiểm · Quái +10% tốc độ & tấn công, nhận +25% EXP',
    enemyMoveSpeedMult: 1.1,
    telegraphDurationMult: 1.0,
    enemyAttackCooldownMult: 1 / 1.1,
    playerDamageMult: 1.0,
    playerMoveSpeedMult: 1.0,
    expGainMult: 1.25,
  },
};

/**
 * Balanced 2-2-2 Paint × Map Visual Synergy Matrix across all 3 maps
 * (`mat-trang` = moon, `rung-ram` = jungle, `sa-mac` = desert).
 */
export const MAP_COLOR_MATRIX: Record<
  MapId,
  Record<VisualSynergyState, readonly TankColorId[]>
> = {
  'mat-trang': {
    CAMOUFLAGE: ['m-bac', 'm-den'],
    NEUTRAL: ['m-xanh-rung', 'm-xanh-duong'],
    CONTRAST: ['m-vang', 'm-do'],
  },
  'rung-ram': {
    CAMOUFLAGE: ['m-xanh-rung', 'm-den'],
    NEUTRAL: ['m-bac', 'm-xanh-duong'],
    CONTRAST: ['m-vang', 'm-do'],
  },
  'sa-mac': {
    CAMOUFLAGE: ['m-vang', 'm-bac'],
    NEUTRAL: ['m-xanh-rung', 'm-do'],
    CONTRAST: ['m-den', 'm-xanh-duong'],
  },
};

export type MapObstacleLayoutStyle =
  | 'scattered'
  | 'island_clusters'
  | 'diagonal_bands';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface TankColorStatEntry {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'buff' | 'nerf' | 'neutral';
}

export type StageId =
  | 'rung-ram-1'
  | 'rung-ram-2'
  | 'rung-ram-3'
  | 'sa-mac-1'
  | 'sa-mac-2'
  | 'sa-mac-3'
  | 'mat-trang-1'
  | 'mat-trang-2'
  | 'mat-trang-3';

export interface StageDefinition {
  readonly id: StageId;
  readonly mapId: MapId;
  readonly stageIndex: 1 | 2 | 3;
  readonly code: string;
  readonly name: string;
  readonly objective: string;
  readonly description: string;
  /** When true, stage is locked and cannot be launched; when false, stage is unlocked by default */
  readonly locked: boolean;
  readonly nodePosition: {
    readonly xPct: number;
    readonly yPct: number;
  };
}

export interface BossAuraThemeConfig {
  readonly blending: 'additive' | 'normal';
  readonly coreColor: number;
  readonly sheathColor: number;
  readonly branchColor: number;
  readonly floorRingColor: number;
  readonly coreOpacity: number;
  readonly sheathOpacity: number;
  readonly branchOpacity: number;
  readonly spriteOpacity: number;
  readonly floorRingBaseOpacity: number;
  readonly floorRingMaxOpacity: number;
  readonly sparkBaseOpacity: number;
  readonly sparkMaxOpacity: number;
}

export interface BossVariantConfig {
  readonly assetKey: 'boss' | 'boss2' | 'boss3';
  readonly code: string;
  readonly displayName: string;
  readonly aura: BossAuraThemeConfig;
  /** Hull-local Z offset (meters) of the normalized `p-tren` turret ring pivot relative to centered Boss root */
  readonly turretPivotOffsetZ: number;
  /** Turret-local muzzle offset (x: right, y: height, z: forward from turret ring pivot) for Boss projectiles/missiles */
  readonly projectileOriginOffset: Vec3Tuple;
  /** Turret-local muzzle offset (x: right, y: height, z: forward from turret ring pivot) for Boss laser beam & charge-up */
  readonly laserOriginOffset: Vec3Tuple;
}

export interface MapStageVisualTheme {
  readonly bgTop: string;
  readonly bgBottom: string;
  readonly gridColor: string;
  readonly accentColor: string;
  readonly contourColor: string;
}

export interface MapObstaclePresetConfig {
  readonly assetKey: MapObstacleAssetKey;
  /** Relative spawn frequency weight (higher = spawns more frequently) */
  readonly spawnWeight: number;
  /** Fallback base visual radius (meters) when `playerSizeMultiplier` is omitted */
  readonly baseRadius: number;
  /** Optional footprint scale multiplier relative to real Player chassis bounding box (e.g. `2.0` = 2x Player diameter) */
  readonly playerSizeMultiplier?: number;
  /** Optional collider radius ratio relative to `visualRadius` for multi-part/oblong compounds (default `1.0`) */
  readonly colliderRadiusRatio?: number;
  readonly scaleMin: number;
  readonly scaleMax: number;
  /** Optional cap on how many times this obstacle type can appear in one match */
  readonly maxCount?: number;
}

export interface MapObstacleGenerationConfig {
  /** Biome layout pattern: sparse solo points (Moon), 2-3 island clusters (Jungle), diagonal wind corridors (Desert) */
  readonly layoutStyle?: MapObstacleLayoutStyle;
  /** Safe clear radius around player spawn (0, 0) where no obstacle may intrude */
  readonly spawnSafeRadius: number;
  /** Margin inside arenaHalfSize so obstacles stay neatly within the playable perimeter */
  readonly arenaEdgeMargin: number;
  /** Total obstacle count range across the arena (moderate density so tank never feels cramped) */
  readonly totalCountMin: number;
  readonly totalCountMax: number;
  /** Fraction of obstacles placed in small 2-3 obstacle clusters vs scattered solos (0..1) */
  readonly clusterRatio: number;
  readonly clusterSizeMin: number;
  readonly clusterSizeMax: number;
  /** Surface-to-surface gap (meters) between obstacles inside the same small cluster */
  readonly clusterMemberGapMin: number;
  readonly clusterMemberGapMax: number;
  /** Guaranteed minimum corridor clearance (meters) between separate clusters / solo obstacles */
  readonly minClearanceBetweenGroups: number;
  /** Diagonal ridge orientation (radians) when `layoutStyle === 'diagonal_bands'` */
  readonly bandAngleRad?: number;
  /** Maximum rejection-sampling attempts per obstacle placement */
  readonly maxPlacementAttempts: number;
  readonly presets: readonly MapObstaclePresetConfig[];
}

export interface MapBorderAssetWeight {
  readonly assetKey: MapObstacleAssetKey;
  readonly weight: number;
  readonly baseRadius: number;
}

export interface MapBorderLayerConfig {
  /** Outward distance (meters) from `arenaHalfSize` to this layer's centerline */
  readonly outwardOffset: number;
  /** Average spacing (meters) between consecutive border obstacles along each edge */
  readonly spacing: number;
  /** Fractional phase shift along edge (0.0 for inner, 0.5 for staggered outer) */
  readonly staggerPhase: number;
  /** Random scale multiplier range applied on top of preset baseRadius */
  readonly minScale: number;
  readonly maxScale: number;
  /** Random position jitter along the edge tangent (meters) */
  readonly tangentJitter: number;
  /** Random position jitter perpendicular to the edge (meters) */
  readonly radialJitter: number;
  /** Extra vertical ground sink (meters) so sloped bases never float */
  readonly groundEmbedY: number;
  /** Toggle shadow casting for GPU performance tuning */
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly assets: readonly MapBorderAssetWeight[];
}

export interface MapBorderConfig {
  readonly innerLayer: MapBorderLayerConfig;
  readonly outerLayer: MapBorderLayerConfig;
}

export interface MapGroundTilingConfig {
  /** Real-world width (meters) of 1 terrain tile (~4.5x–5.5x Player tank length of ~3.25m) */
  readonly tileWorldSize: number;
  /** Extra tiled margin (meters) extending beyond `arenaHalfSize` on every side */
  readonly outerMargin: number;
  /** Deterministic 0/90/180/270 deg tile rotation to break visible repetition */
  readonly allowRandomRotation: boolean;
  /** Y-axis relief compression multiplier relative to uniform XZ tile scale */
  readonly tileHeightScale: number;
  /** Fine vertical alignment offset (meters) relative to y = 0 */
  readonly yOffset: number;
  /** Subtle per-tile brightness jitter around #ffffff (e.g. 0.035 -> 0.965..1.035; 0 disables) */
  readonly subtleColorJitter: number;
  /** Perceptual sRGB ground surface brightness multiplier (e.g. 0.8 = 20% darker ground only, 1.0 = original) */
  readonly surfaceBrightness: number;
}

/**
 * Per-map true-scale `THREE.InstancedMesh` Ground Grid Tiling configuration
 * across all 3 biomes (`mat-trang` = moon, `rung-ram` = jungle, `sa-mac` = desert `samac-v2`).
 */
export const MAP_GROUND_TILING_CONFIG: Record<MapId, MapGroundTilingConfig> = {
  'mat-trang': {
    tileWorldSize: 16.5,
    outerMargin: 56,
    allowRandomRotation: true,
    tileHeightScale: 0.3,
    yOffset: 0,
    subtleColorJitter: 0.035,
    surfaceBrightness: 0.7,
  },
  'rung-ram': {
    tileWorldSize: 16.5,
    outerMargin: 56,
    allowRandomRotation: true,
    tileHeightScale: 0.24,
    yOffset: 0,
    subtleColorJitter: 0.035,
    surfaceBrightness: 0.7,
  },
  'sa-mac': {
    tileWorldSize: 16.5,
    outerMargin: 56,
    allowRandomRotation: true,
    tileHeightScale: 0.35,
    yOffset: 0,
    subtleColorJitter: 0.035,
    surfaceBrightness: 0.7,
  },
};

export type TrackDustBiomeKey = 'jungle' | 'desert' | 'moon';

export const MAP_ID_TO_TRACK_DUST_BIOME: Record<MapId, TrackDustBiomeKey> = {
  'rung-ram': 'jungle',
  'sa-mac': 'desert',
  'mat-trang': 'moon',
};

export interface TrackDustBiomeConfig {
  /** Randomized volumetric dust plume palette (sRGB hex strings) */
  readonly plumeColors: readonly string[];
  /** Randomized kicked-up grit / soil / pebble palette (sRGB hex strings) */
  readonly gritColors: readonly string[];
  /** Optional wet-mud dust plume palette when driving inside Jungle mud patches */
  readonly mudPlumeColors?: readonly string[];
  /** Optional wet-mud grit palette (`#2b1e14`) when driving inside Jungle mud patches */
  readonly mudGritColors?: readonly string[];
  /** Plume opacity multiplier while in Jungle mud (reduces dry puffiness) */
  readonly mudPlumeOpacityMult: number;
  /** Plume size multiplier while in Jungle mud */
  readonly mudPlumeScaleMult: number;
  /** Grit emission rate multiplier while churning through Jungle mud */
  readonly mudGritRateMult: number;
  /** Layer 1 base dust plumes spawned per second at reference cruise speed (across 4 emitters) */
  readonly plumeRatePerSec: number;
  /** Layer 2 base grit shards spawned per second at reference cruise speed */
  readonly gritRatePerSec: number;
  /** Layer 1 dust plume lifetime range (seconds) */
  readonly plumeLifetimeMin: number;
  readonly plumeLifetimeMax: number;
  /** Layer 1 base world quad size (meters) before 0.55x -> 2.1x growth curve */
  readonly plumeBaseSizeMin: number;
  readonly plumeBaseSizeMax: number;
  readonly plumeScaleStart: number;
  readonly plumeScaleEnd: number;
  /** Peak opacity of dust plumes (0..1) */
  readonly plumeOpacity: number;
  /** Exponential air drag coefficient (1/s) decelerating plumes smoothly */
  readonly plumeDrag: number;
  /** Initial gentle vertical lift range (m/s) */
  readonly plumeLiftMin: number;
  readonly plumeLiftMax: number;
  /** Subtle gravity settling on dust clouds (m/s^2) */
  readonly plumeGravity: number;
  /** Backward kick speed multiplier relative to tank speed */
  readonly plumeBackSpeedFactor: number;
  /** Lateral outward flare speed away from left/right treads (m/s) */
  readonly plumeOutwardSpeedMin: number;
  readonly plumeOutwardSpeedMax: number;
  /** Plume slow organic rotation speed range (rad/s) */
  readonly plumeRotSpeedMin: number;
  readonly plumeRotSpeedMax: number;
  /** Layer 2 parabolic gravity (m/s^2; Moon ~0.35x Earth) */
  readonly gritGravity: number;
  readonly gritLifetimeMin: number;
  readonly gritLifetimeMax: number;
  readonly gritSizeMin: number;
  readonly gritSizeMax: number;
  readonly gritOpacity: number;
  readonly gritUpSpeedMin: number;
  readonly gritUpSpeedMax: number;
  readonly gritBackSpeedFactor: number;
  readonly gritOutwardSpeedMin: number;
  readonly gritOutwardSpeedMax: number;
  /** Ambient wind drift speed along map wind direction (m/s, Desert) */
  readonly windDriftBaseSpeed: number;
  /** Additional wind drift speed at peak Sandstorm (m/s, Desert) */
  readonly windDriftStormSpeed: number;
  /** Extra plume opacity multiplier during peak Sandstorm */
  readonly stormOpacityBoost: number;
  /** Extra emission rate multiplier during peak Sandstorm */
  readonly stormRateBoost: number;
}

/**
 * Data-driven configuration for the 2-layer procedural Billboard Track Dust VFX (`TrackDustVfx`).
 * Tuned per biome (`jungle`, `desert`, `moon`) so dust hugs and naturally softens both side treads
 * while maintaining strict 60 FPS via fixed GPU-instanced Object Pools.
 */
export const TRACK_DUST_CONFIG = {
  pool: {
    /** Layer 1 volumetric dust plume pool capacity (~140–180) */
    plumeCapacity: 168,
    /** Layer 2 kicked-up grit/clod shard pool capacity (~80–100) */
    gritCapacity: 96,
    /** Render orders strictly above ground decals (TankTrackMarks=3, ScorchMarks=3) */
    plumeRenderOrder: 5,
    gritRenderOrder: 6,
    /** View-space pull toward camera (fraction of quad size) to prevent harsh y=0 ground slicing */
    plumeDepthBiasFactor: 0.28,
    gritDepthBiasFactor: 0.22,
  },
  emitters: {
    /** Fraction of measured hull Box3 half-width placing emitters along outer edge of treads */
    trackOuterWidthRatio: 0.94,
    /** Fraction of measured hull Box3 half-length for mid-flank emitters (negative = toward rear) */
    midFlankZRatio: -0.14,
    /** Fraction of measured hull Box3 half-length for rear-sprocket emitters */
    rearTrackZRatio: -0.82,
    /** Spawn height range hugging lower wheels/treads (meters) */
    emitHeightMin: 0.08,
    emitHeightMax: 0.22,
    /** Slight longitudinal & lateral jitter so emission looks organic rather than beaded */
    jitterXZ: 0.14,
    /** Probability share of particles emitted from mid-flank vs rear-track (0.46 = strong side hug) */
    midFlankWeight: 0.46,
    /** Fallback hull half-dimensions if Box3 is empty before model load */
    fallbackHalfWidth: 0.92,
    fallbackHalfLength: 1.45,
  },
  driving: {
    /** Below this actual speed (m/s), stop emitting new dust particles */
    stopSpeedThreshold: 0.15,
    /** Reference cruise speed (m/s) matching Player base moveSpeed */
    referenceSpeed: 6.375,
    /** Fast fade-in share of plume lifetime (first 12%), remaining 88% fades ease-out */
    plumeFadeInFraction: 0.12,
    /** Emission rate & kick boosts during Dash (`Xung kích`) */
    dashPlumeRateMult: 2.35,
    dashGritRateMult: 2.45,
    dashVelocityMult: 1.42,
    dashSizeMult: 1.16,
    /** Emission boost while accelerating or post-dash boosted */
    accelThreshold: 4.0,
    accelRateBonus: 0.45,
    postDashRateMult: 1.38,
    /** Sharp turn detection (rad/s) -> denser outer-track spray & centrifugal fling */
    turnAngularThreshold: 1.15,
    turnMaxAngularRef: 4.6,
    turnMaxRateBonus: 0.72,
    turnOuterSideShare: 0.7,
    turnCentrifugalFlingSpeed: 1.85,
  },
  jungle: {
    plumeColors: ['#8f7b62', '#78654e', '#a18e73'] as readonly string[],
    gritColors: ['#574634', '#6b5843'] as readonly string[],
    mudPlumeColors: ['#4a3524', '#3a281b', '#573f2b'] as readonly string[],
    mudGritColors: ['#2b1e14', '#22170f', '#38271a'] as readonly string[],
    mudPlumeOpacityMult: 0.78,
    mudPlumeScaleMult: 0.86,
    mudGritRateMult: 1.55,
    plumeRatePerSec: 32,
    gritRatePerSec: 26,
    plumeLifetimeMin: 0.42,
    plumeLifetimeMax: 0.68,
    plumeBaseSizeMin: 0.4,
    plumeBaseSizeMax: 0.58,
    plumeScaleStart: 0.55,
    plumeScaleEnd: 1.85,
    plumeOpacity: 0.46,
    plumeDrag: 3.9,
    plumeLiftMin: 0.3,
    plumeLiftMax: 0.62,
    plumeGravity: 1.05,
    plumeBackSpeedFactor: 0.24,
    plumeOutwardSpeedMin: 0.28,
    plumeOutwardSpeedMax: 0.62,
    plumeRotSpeedMin: 0.45,
    plumeRotSpeedMax: 1.15,
    gritGravity: 14.5,
    gritLifetimeMin: 0.26,
    gritLifetimeMax: 0.46,
    gritSizeMin: 0.075,
    gritSizeMax: 0.135,
    gritOpacity: 0.88,
    gritUpSpeedMin: 1.55,
    gritUpSpeedMax: 2.65,
    gritBackSpeedFactor: 0.42,
    gritOutwardSpeedMin: 0.48,
    gritOutwardSpeedMax: 1.2,
    windDriftBaseSpeed: 0,
    windDriftStormSpeed: 0,
    stormOpacityBoost: 0,
    stormRateBoost: 0,
  } as TrackDustBiomeConfig,
  desert: {
    plumeColors: ['#edd59e', '#dec07e', '#f3dfae'] as readonly string[],
    gritColors: ['#c4984c', '#b0843c'] as readonly string[],
    mudPlumeOpacityMult: 1.0,
    mudPlumeScaleMult: 1.0,
    mudGritRateMult: 1.0,
    plumeRatePerSec: 36,
    gritRatePerSec: 30,
    plumeLifetimeMin: 0.68,
    plumeLifetimeMax: 1.08,
    plumeBaseSizeMin: 0.44,
    plumeBaseSizeMax: 0.64,
    plumeScaleStart: 0.55,
    plumeScaleEnd: 2.05,
    plumeOpacity: 0.48,
    plumeDrag: 2.7,
    plumeLiftMin: 0.4,
    plumeLiftMax: 0.78,
    plumeGravity: 0.36,
    plumeBackSpeedFactor: 0.26,
    plumeOutwardSpeedMin: 0.34,
    plumeOutwardSpeedMax: 0.75,
    plumeRotSpeedMin: 0.5,
    plumeRotSpeedMax: 1.3,
    gritGravity: 13.5,
    gritLifetimeMin: 0.3,
    gritLifetimeMax: 0.52,
    gritSizeMin: 0.068,
    gritSizeMax: 0.12,
    gritOpacity: 0.88,
    gritUpSpeedMin: 1.65,
    gritUpSpeedMax: 2.8,
    gritBackSpeedFactor: 0.45,
    gritOutwardSpeedMin: 0.55,
    gritOutwardSpeedMax: 1.35,
    windDriftBaseSpeed: 0.85,
    windDriftStormSpeed: 3.6,
    stormOpacityBoost: 0.16,
    stormRateBoost: 0.28,
  } as TrackDustBiomeConfig,
  moon: {
    plumeColors: ['#dce4ee', '#bfc9d6', '#cfd8e4'] as readonly string[],
    gritColors: ['#d4dde8', '#98a6b6'] as readonly string[],
    mudPlumeOpacityMult: 1.0,
    mudPlumeScaleMult: 1.0,
    mudGritRateMult: 1.0,
    plumeRatePerSec: 34,
    gritRatePerSec: 28,
    plumeLifetimeMin: 0.76,
    plumeLifetimeMax: 1.22,
    plumeBaseSizeMin: 0.42,
    plumeBaseSizeMax: 0.62,
    plumeScaleStart: 0.55,
    plumeScaleEnd: 1.98,
    plumeOpacity: 0.44,
    plumeDrag: 2.15,
    plumeLiftMin: 0.52,
    plumeLiftMax: 0.92,
    plumeGravity: 0.36,
    plumeBackSpeedFactor: 0.28,
    plumeOutwardSpeedMin: 0.45,
    plumeOutwardSpeedMax: 0.92,
    plumeRotSpeedMin: 0.35,
    plumeRotSpeedMax: 0.95,
    gritGravity: 5.05,
    gritLifetimeMin: 0.64,
    gritLifetimeMax: 1.12,
    gritSizeMin: 0.072,
    gritSizeMax: 0.13,
    gritOpacity: 0.86,
    gritUpSpeedMin: 2.05,
    gritUpSpeedMax: 3.25,
    gritBackSpeedFactor: 0.46,
    gritOutwardSpeedMin: 0.55,
    gritOutwardSpeedMax: 1.25,
    windDriftBaseSpeed: 0,
    windDriftStormSpeed: 0,
    stormOpacityBoost: 0,
    stormRateBoost: 0,
  } as TrackDustBiomeConfig,
} as const;

export interface TrackRimDustBiomeConfig {
  /** Subtle desaturated stylized dust colors matching terrain */
  readonly colors: readonly string[];
  /** Optional wet-mud palette when driving inside Jungle mud patches */
  readonly mudColors?: readonly string[];
  /** Peak micro-dust opacity (airy 0.42–0.55, never muddy/opaque) */
  readonly opacity: number;
  /** Size scale multiplier for this biome */
  readonly scale: number;
  /** Extra opacity lift during peak Desert sandstorm */
  readonly stormOpacityBoost: number;
}

/**
 * Data-driven configuration for `TrackRimMicroDust` — World-Space stylized micro-puffs
 * hugging strictly along the bottom outer edge of both tank treads (zero static meshes,
 * zero wide lateral sprawl, fast 0.18–0.32s pop-swell-shrink morphing).
 */
export const TRACK_RIM_DUST_CONFIG = {
  /** Pool capacity dedicated to rim micro-dust particles inside TrackDustVfx */
  poolCapacity: 112,
  /** Maximum outward protrusion past measured Box3 track edge (0.04–0.08m — tucked strictly along wheel rim) */
  lateralOffset: 0.055,
  /** Tiny lateral jitter (meters) so puffs stay tightly hugged against the tread edge */
  lateralJitter: 0.025,
  /** Fraction of measured hull Box3 length spanned by the track contact run */
  railLengthRatio: 0.92,
  /** Very low spawn height range (meters) softening only the bottom 25–35% wheel-ground contact */
  heightOffset: {
    min: 0.04,
    max: 0.16,
  },
  /** Compact world diameter before per-particle 0.6x–1.35x randomization (meters) */
  scale: {
    base: 0.25,
    minMult: 0.6,
    maxMult: 1.35,
    /** Quick pop-swell peak factor (~26% life) then shrinks away cleanly */
    startRatio: 0.72,
    peakRatio: 1.18,
    endRatio: 0.26,
  },
  /** Global opacity multiplier (biome opacity stays in 0.42–0.55 range) */
  opacity: 1.0,
  /** Ultra-short World-Space lifetime so puffs continuously morph and break apart (seconds) */
  lifetime: {
    min: 0.18,
    max: 0.32,
  },
  /** Jittered non-uniform spawn cadence (seconds between bursts per track side at cruise speed) */
  spawn: {
    baseIntervalSec: 0.032,
    jitterMinMult: 0.45,
    jitterMaxMult: 1.65,
    /** Chance to spawn a tiny 2-puff micro-cluster instead of 1 for uneven bumpy variety */
    doubleClusterChance: 0.35,
    /** Gentle backward drift factor relative to tank speed */
    backSpeedFactor: 0.14,
    /** Minimal outward nudge (m/s) so rim puffs never flare out into wide side bars */
    outwardSpeedMax: 0.16,
    /** Gentle vertical lift (m/s) keeping dust strictly below y = 0.20 */
    upSpeedMin: 0.08,
    upSpeedMax: 0.24,
  },
  /** Render order right above ground tread decals (3) */
  renderOrder: 5,
  depthBiasFactor: 0.24,
  colors: {
    jungle: ['#8f7b62', '#78654e', '#a18e73'] as readonly string[],
    jungleMud: ['#3d2b1d', '#2e1f14', '#4d3726'] as readonly string[],
    desert: ['#edd59e', '#dec07e'] as readonly string[],
    moon: ['#dce4ee', '#bfc9d6'] as readonly string[],
  },
  jungle: {
    colors: ['#8f7b62', '#78654e', '#a18e73'] as readonly string[],
    mudColors: ['#3d2b1d', '#2e1f14', '#4d3726'] as readonly string[],
    opacity: 0.46,
    scale: 1.0,
    stormOpacityBoost: 0,
  } as TrackRimDustBiomeConfig,
  desert: {
    colors: ['#edd59e', '#dec07e'] as readonly string[],
    opacity: 0.5,
    scale: 1.05,
    stormOpacityBoost: 0.08,
  } as TrackRimDustBiomeConfig,
  moon: {
    colors: ['#dce4ee', '#bfc9d6'] as readonly string[],
    opacity: 0.44,
    scale: 1.02,
    stormOpacityBoost: 0,
  } as TrackRimDustBiomeConfig,
} as const;

/**
 * Data-driven configuration for Player tank chassis-mounted GLSL Headlight Beams (`PlayerVisual.ts`).
 * Uses a custom unlit AdditiveBlending ShaderMaterial with exact perspective-correct trapezoid UV math
 * for 100% symmetrical left-right optical falloff and a focused lamp-origin hotspot.
 */
export const HEADLIGHT_CONFIG = {
  /** Forward beam reach from headlamp lens (meters) */
  length: 4.5,
  /** Width right at headlamp cluster (`v = 0`, meters) */
  nearWidth: 0.36,
  /** Wide flared fan width at far tip (`v = 1`, 1.5x widened sweeping cone, meters) */
  farWidth: 5.18,
  /** Default beam opacity (0.38–0.50 keeps ground readable without white-out) */
  opacity: 0.44,
  /** Per-map opacity tuning matching biome ground brightness */
  opacityByMap: {
    'mat-trang': 0.48,
    'rung-ram': 0.44,
    'sa-mac': 0.34,
  } as Record<MapId, number>,
  /** Warm bright white-yellow core near lamp lens */
  coreColor: '#fff7d6',
  /** Softer pale warm yellow toward outer edges & far tip */
  edgeColor: '#ffe5a3',
  /** Beam height at lamp lens (`v = 0`, meters) sloping gently down toward ground */
  yStart: 0.24,
  /** Beam height at far tip (`v = 1`, safely above floor decals y = 0.055–0.062) */
  yEnd: 0.09,
  /** Symmetrical lateral spacing of left & right headlamps from chassis centerline (meters) */
  sideOffset: 0.46,
  /** Longitudinal offset relative to measured hull Box3 front (`max.z`, negative tucks right onto lens) */
  forwardInset: -0.06,
  /** Fallback forward Z offset if hull Box3 is unavailable */
  fallbackForwardOffset: 1.24,
  /** Longitudinal & lateral subdivision segments for smooth tapered trapezoid mesh */
  segmentsX: 16,
  segmentsZ: 12,
} as const;

export interface MapWorldThemeConfig {
  readonly backgroundColor: number;
  readonly skirtFloorColor: number;
  readonly ambientLightColor: number;
  readonly ambientLightIntensity: number;
  readonly directionalLightColor: number;
  readonly directionalLightIntensity: number;
  /** Biome-specific terrain visual padding (meters) beyond `arenaHalfSize` */
  readonly visualPadding: number;
  /** Optional distance fog (`FogExp2`) color & baseline density */
  readonly fogColor?: number;
  readonly fogDensity?: number;
  /** Optional PBR terrain texture sampling tuning (RepeatWrapping, repeat, anisotropy) */
  readonly terrainTexture?: {
    readonly repeat: readonly [number, number];
    readonly anisotropy: number;
  };
}

export interface MapDefinition {
  readonly id: MapId;
  readonly index: string;
  readonly keyNumber: number;
  readonly name: string;
  readonly shortName: string;
  readonly zoneLabel: string;
  readonly stageLabel: string;
  readonly envFeature: string;
  readonly envDetailDesc: string;
  readonly thumbnailKey: MapId;
  readonly clearedStages: number;
  readonly totalStages: number;
  readonly description: string;
  readonly tiltDeg: number;
}

export const GAME_CONFIG = {
  /** Toggle in-match Debug Panel (+1 Level, +50 Kills) */
  ENABLE_DEBUG_PANEL: true,
  /** Toggle isolated experimental 3D Laser VFX for Firepower 1 */
  USE_EXPERIMENTAL_LASER_VFX: true,

  engine: {
    /** Clamp deltaTime to avoid huge simulation jumps when switching tabs */
    maxDeltaTime: 0.05,
  },

  /** In-match Tactical HUD display labels & segmented bar resolution */
  hud: {
    unitCallsign: 'RT07',
    unitName: 'Rùa thép 07',
    zoneName: 'VÙNG · RỪNG RẬM',
    defaultAuraMessage: 'AURA · PHÁT HIỆN TÍN HIỆU LẠ',
    expSegmentCount: 20,
  },

  /** Match End Report (`BIÊN BẢN TRẬN`) labels, 3D final-tank turntable stage, record persistence & timeline limits */
  matchEnd: {
    title: 'BIÊN BẢN TRẬN',
    victoryTag: 'CHIẾN THẮNG',
    defeatTag: 'THẤT BẠI',
    statsSectionTitle: 'BÁO CÁO CHIẾN TRƯỜNG',
    finalUpgradesTitle: 'NÂNG CẤP CUỐI TRẬN',
    timelineTitle: 'DÒNG THỜI GIAN NÂNG CẤP',
    newRecordTop: 'KỶ LỤC',
    newRecordBottom: 'MỚI',
    emptyUpgradesHint: 'Chưa trang bị lõi nâng cấp trong trận này.',
    emptyTimelineHint: 'Chưa ghi nhận mốc nâng cấp nào.',
    statLabels: {
      time: 'THỜI GIAN',
      kills: 'TIÊU DIỆT',
      damage: 'SÁT THƯƠNG',
      upgrades: 'SỐ NÂNG CẤP',
    },
    /** Maximum milestone cards displayed evenly along the bottom-right timeline */
    maxTimelineCards: 5,
    /** localStorage key for per-stage best kills, damage, survival & clear time records */
    recordsStorageKey: 'last_tank_standing_match_records_v1',
    /** Isolated transparent 3D turntable showcase rendering the final Player tank & all unlocked modules */
    showroom: {
      cameraFov: 32,
      cameraDistance: 8.6,
      cameraElevationDeg: 20,
      lookAtY: 0.52,
      pedestalRadius: 2.85,
      pedestalHeight: 0.16,
      pedestalFitMargin: 0.55,
      pedestalColor: 0x222933,
      pedestalOuterColor: 0x13171d,
      pedestalRimColor: 0x5aa8f5,
      pedestalInnerRimColor: 0x38bdf8,
      initialYawRad: 0.62,
      autoRotateSpeedRad: 0.34,
      dragSensitivity: 0.0085,
      rotationFollowSpeed: 12,
      inertiaDamping: 6.0,
      ambientIntensity: 0.42,
      spotLightColor: 0xdbeafe,
      spotLightIntensity: 145,
      spotLightDistance: 30,
      spotLightAngleRad: 0.48,
      spotLightPenumbra: 0.96,
      spotLightPosition: { x: 0, y: 10.6, z: 1.2 } as Vec3Tuple,
      fillLightIntensity: 0.52,
      rimLightIntensity: 1.05,
      shadowOpacity: 0.52,
    },
  },

  /** Startup Title / Splash screen timings, palette & idle ceiling spark VFX */
  titleScreen: {
    backgroundColor: '#1C1C1C',
    titleColor: '#FFFFFF',
    promptColor: '#B0B0B0',
    reflectionColor: '#6E737B',
    /** Logo + game title slow fade-in duration from blank #1C1C1C screen (ms) */
    logoFadeInDurationMs: 2000,
    /** Smooth fade-in duration for "NHẤN NÚT BẤT KỲ" after logo finishes appearing (ms) */
    promptFadeInDurationMs: 500,
    /** Smooth full blink cycle duration for "NHẤN NÚT BẤT KỲ" (ms) */
    promptBlinkPeriodMs: 2000,
    /** Smooth fade-out transition duration when entering MENU (ms) */
    exitTransitionDurationMs: 2000,
    /** Idle ceiling sparks (2D Canvas overlay) triggered every 5s after logo finishes fade-in */
    sparks: {
      idleIntervalMs: 5000,
      burstCountMin: 7,
      burstCountMax: 13,
      /** Non-uniform stagger release window per burst so sparks drop organically (ms) */
      staggerWindowMs: 1150,
      gravity: 330,
      initialSpeedYMin: 32,
      initialSpeedYMax: 130,
      driftXRange: 62,
      radiusMin: 1.15,
      radiusMax: 2.75,
      trailLengthFactor: 0.05,
      colors: ['#fffbeb', '#fde047', '#fbbf24', '#f97316'] as readonly string[],
    },
  },

  /** Screen transition timings (Menu black fade, CRT Pause, and Armored Blast Door) */
  transitions: {
    menuFadeOutMs: 2000,
    menuFadeInMs: 2000,
    pauseCrtTotalMs: 1000,
    pauseCrtHalfMs: 500,
    /** Heavy armored blast door transition (MENU -> GARAGE & GARAGE -> PLAYING only) */
    blastDoor: {
      closeDurationMs: 420,
      holdDurationMs: 320,
      openDurationMs: 520,
      closeEasing: 'cubic-bezier(0.55, 0.04, 0.92, 0.22)',
      openEasing: 'cubic-bezier(0.2, 0.85, 0.3, 1)',
      /** Single heavy screen impact shake triggered the instant both leaves lock shut */
      shakeDurationMs: 220,
      shakeAmplitudePx: 9,
      /** Extra bleed margin beyond viewport edges so screen shake never exposes gaps */
      overscanPx: 48,
      /** Interlocking trapezoidal seam proportions (normalized to viewport dimensions) */
      notchDepthRatio: 0.125,
      notchTopYRatio: 0.285,
      notchInnerTopYRatio: 0.39,
      notchInnerBottomYRatio: 0.61,
      notchBottomYRatio: 0.715,
      /** Mechanical detail proportions */
      flangeWidthRatio: 0.082,
      crossbarHeightRatio: 0.076,
      wheelRadiusRatio: 0.088,
      wheelLockAngleDeg: 58,
    },
    /** Vertical slide transition between MAP_SELECT and STAGE_SELECT over shared briefing board */
    stageSlide: {
      slideOutDurationMs: 320,
      slideInDurationMs: 380,
      slideOutEasing: 'cubic-bezier(0.55, 0.06, 0.85, 0.25)',
      slideInEasing: 'cubic-bezier(0.18, 0.88, 0.28, 1)',
    },
  },

  defaultSettings: {
    storageKey: 'last_tank_standing_settings_v1',
    tankColor: 'm-xanh-rung' as const,
    tankName: 'RÙA THÉP',
    tankNumber: 7,
    /** 24 discrete segments per horizontal bar in SettingsUI */
    sliderSegments: 24,
    audio: {
      /** Âm lượng tổng (default 80) */
      masterVolume: 0.8,
      /** Nhạc nền (default 60 — controls BGM playback volume) */
      musicVolume: 0.6,
      /** Hiệu ứng (default 100) */
      sfxVolume: 1.0,
      /** Thông báo hệ thống AURA (default 70) */
      auraVolume: 0.7,
      muted: false,
      /** Hiện phụ đề cho tiếng động quan trọng (default BẬT) */
      soundSubtitles: true,
      /** Tắt tiếng khi thu nhỏ cửa sổ (default TẮT) */
      muteOnMinimize: false,
    },
    graphics: {
      /** Cường độ hiệu ứng VFX (0..100, default 100) */
      effectsIntensity: 1.0,
      /** Độ sáng / rõ HUD (0.5..1.0, default 100) */
      hudBrightness: 1.0,
      /** Rung màn hình khi nổ / trúng đòn (default BẬT) */
      screenShake: true,
      /** Hiển thị góc FPS nhỏ (default TẮT) */
      showFps: false,
    },
    accessibility: {
      /** Độ rõ viền cảnh báo AOE (0.5..1.0, default 85) */
      aoeClarity: 0.85,
      /** Giảm chớp sáng màn hình (default TẮT) */
      reducedFlash: false,
    },
    keybindings: {
      moveUp: 'KeyW',
      moveDown: 'KeyS',
      moveLeft: 'KeyA',
      moveRight: 'KeyD',
      dash: 'Space',
      activeSkill: 'KeyE',
      pause: 'Escape',
    },
  },

  world: {
    /** Full ground plane size in meters (1 unit = 1m) */
    groundSize: 120,
    /** Number of grid cells across the ground plane */
    gridDivisions: 120,
    /** Playable half-extent boundary so the player stays on the arena */
    arenaHalfSize: 55,
    /** Extra visual terrain padding (meters) extending beyond playableBounds on every side so isometric camera never sees black void */
    visualPadding: 74,
    /** Outer matte under-skirt extent (meters) ensuring zero background gap at extreme aspect ratios */
    underSkirtSize: 440,
    backgroundColor: 0x161a24,
    groundColor: 0x222836,
    gridCenterColor: 0x3f4c6b,
    gridColor: 0x2e374d,
    ambientLightColor: 0xcbd5e1,
    ambientLightIntensity: 0.75,
    directionalLightColor: 0xfff7ed,
    directionalLightIntensity: 1.35,
    directionalLightOffset: { x: 18, y: 30, z: 14 } as Vec3Tuple,
    shadowMapSize: 2048,
    shadowCameraBounds: 32,
    /** Per-map visual atmosphere overrides (lighting, fog, backdrop & ground visualPadding) */
    mapThemes: {
      'rung-ram': {
        backgroundColor: 0x1e2c1c,
        skirtFloorColor: 0x243420,
        ambientLightColor: 0xc2e6bc,
        ambientLightIntensity: 0.78,
        directionalLightColor: 0xfff2cc,
        directionalLightIntensity: 1.46,
        visualPadding: 74,
      },
      'sa-mac': {
        backgroundColor: 0xd0a66e,
        skirtFloorColor: 0xc2955e,
        ambientLightColor: 0xffebd0,
        ambientLightIntensity: 0.88,
        directionalLightColor: 0xffe8b8,
        directionalLightIntensity: 1.54,
        visualPadding: 74,
        fogColor: 0xd9b885,
        fogDensity: 0.0042,
        terrainTexture: {
          repeat: [1, 1],
          anisotropy: 8,
        },
      },
      'mat-trang': {
        backgroundColor: 0x252b36,
        skirtFloorColor: 0x333a46,
        ambientLightColor: 0xb8cae6,
        ambientLightIntensity: 0.62,
        directionalLightColor: 0xf2f7ff,
        directionalLightIntensity: 1.72,
        visualPadding: 74,
      },
    } as Record<MapId, MapWorldThemeConfig>,
  },

  /** Per-map `InstancedMesh` Ground Grid Tiling parameters (moon, jungle, desert) */
  mapGroundTiling: MAP_GROUND_TILING_CONFIG,

  /** Per-map procedural 2-layer Track Dust VFX configuration (jungle, desert, moon) */
  trackDust: TRACK_DUST_CONFIG,

  /** Per-map World-Space stylized TrackRimMicroDust configuration (jungle, desert, moon) */
  trackRimDust: TRACK_RIM_DUST_CONFIG,

  /** Data-driven per-map environmental mechanics, enemy spawn weights, & atmospheric VFX */
  mapEnvironment: {
    /** Base knockback impulses applied to Player & enemies */
    knockback: {
      chargerHitPlayerImpulse: 12.5,
      enemyContactPlayerImpulse: 4.5,
      bossContactPlayerImpulse: 11.0,
      bossExplosionPlayerImpulse: 13.5,
      missileBlastEnemyImpulse: 2.2,
      playerVelocityDamping: 8.5,
    },
    'mat-trang': {
      /** Periodic Meteor Shower: 1.5x faster (~7.33s) & 2x density (4-6 meteors around Player, clamped inside Boss ring during Boss phase) */
      meteorShower: {
        cycleIntervalSec: 11.0 / 1.5,
        countMin: 4,
        countMax: 6,
        /** Base red expanding AOE warning duration (scaled by CAMOUFLAGE telegraphDurationMult) */
        telegraphDurationSec: 1.5,
        /** Diagonal blazing descent duration after telegraph finishes before detonation */
        fallDurationSec: 0.26,
        aoeRadius: 3.1,
        spawnDistMin: 2.2,
        spawnDistMax: 13.5,
        minSeparation: 4.6,
        arenaEdgeMargin: 4.0,
        bossZoneEdgeMargin: 2.5,
        /** 2-way damage: hurts both Player (segments) and normal enemies (HP) */
        playerDamage: 1,
        enemyDamage: 65,
        impactShakeIntensity: 0.36,
        impactShakeDuration: 0.18,
        fallStartHeight: 26.0,
        fallDiagonalOffsetX: 11.0,
        fallDiagonalOffsetZ: -9.0,
      },
      /** Slight boost to quai-03 (Charger) spawn ratio */
      chargerSpawnChanceMult: 1.35,
      rangedSpawnChanceMult: 1.0,
      meleeSpawnIntervalMult: 1.0,
      vfx: {
        ambientDustCount: 150,
        ambientDustAreaHalf: 46,
        ambientDustColor: 0xdbeafe,
        ambientDustSize: 0.16,
        ambientDustOpacity: 0.58,
        ambientDustDriftSpeed: 0.48,
        ambientDustLiftSpeed: 0.24,
        trackDustSpawnInterval: 0.095,
        trackDustColor: 0xcbd5e1,
        trackDustCountPerTick: 2,
        trackDustLifetime: 1.25,
      },
      /** Subtle decorative lunar surface craters color-matched to Moon regolith terrain */
      craters: {
        textureSize: 384,
        /** Strictly above tiled ground peak (y = 0) and below tank tracks (0.055) / scorch marks (0.062) */
        groundY: 0.024,
        renderOrder: 1,
        /** Pre-existing decorative impact craters scattered organically across the lunar surface */
        surfaceCraters: {
          count: 34,
          largeRatio: 0.24,
          mediumRatio: 0.42,
          radiusLargeMin: 3.8,
          radiusLargeMax: 5.6,
          radiusMediumMin: 2.2,
          radiusMediumMax: 3.5,
          radiusSmallMin: 1.2,
          radiusSmallMax: 2.0,
          minSpacing: 4.8,
          obstacleClearance: 1.4,
          spawnClearRadius: 5.0,
          outerArenaPadding: 14,
          opacity: 0.88,
        },
        /** Soft low-contrast lunar relief matched to scene sun azimuth (zero harsh black blobs) */
        relief: {
          sunElevationDeg: 46.0,
          minInnerShade: 0.66,
          maxRimHighlight: 1.18,
          normalStrength: 0.42,
          bowlAoDepth: 0.08,
          fallbackRegolithHex: '#9aa3b0',
        },
      },
    },
    'rung-ram': {
      /** Mud Patches: 4-6 organic mud pools (2x radius) slowing Player down toward 1.25x quai-01 speed (mitigated by terrainSlowResist) & enemies by 10% */
      mudPatchCountMin: 4,
      mudPatchCountMax: 6,
      mudRadiusMin: 8.4,
      mudRadiusMax: 12.4,
      mudSpawnSafeRadius: 11.0,
      mudObstacleClearance: 1.15,
      mudPatchSeparation: 3.5,
      mudArenaEdgeMargin: 8.0,
      /** Target Player move speed in mud = quai-01 speed * 1.25 (applied only if Player speed exceeds this) */
      playerMudSpeedQuai01Mult: 1.25,
      enemyMudSlowRatio: 0.1,
      /** Slight boost to quai-01 (Melee) pressure */
      chargerSpawnChanceMult: 0.9,
      rangedSpawnChanceMult: 0.85,
      meleeSpawnIntervalMult: 0.93,
      vfx: {
        fireflyCount: 120,
        fireflyAreaHalf: 46,
        fireflyColor: 0xd9f99d,
        fireflySize: 0.22,
        fireflyOpacity: 0.72,
        mudSplashInterval: 0.065,
        mudSplashColor: 0x3f2d1d,
        mudSplashCountPerTick: 4,
        mudSplashLifetime: 0.55,
      },
    },
    'sa-mac': {
      /** Periodic Sandstorm: 3x peak duration (21s) with calm cooldown strictly counted AFTER previous storm finishes (zero overlap) */
      stormCooldownSec: 17.5,
      stormWarningDurationSec: 2.0,
      stormPeakDurationSec: 21.0,
      stormFadeOutDurationSec: 1.5,
      /** Diagonal lateral wind push (m/s) felt clearly without stealing steering control */
      windAngleRad: 0.52,
      windPlayerPushSpeed: 1.65,
      windEnemyPushSpeed: 1.45,
      /** Temporary -24% Player default attack range (2x old -12%) & -20% fire rate (x0.80) during sandstorm */
      stormAttackRangePenalty: 0.24,
      stormFireRateMult: 0.8,
      /** Slight boost to quai-02 (Ranged) spawn ratio */
      chargerSpawnChanceMult: 0.95,
      rangedSpawnChanceMult: 1.38,
      meleeSpawnIntervalMult: 1.0,
      vfx: {
        calmSandCount: 180,
        sandAreaHalf: 44,
        sandColor: 0xe7c896,
        sandSizeCalm: 0.14,
        sandSizeStorm: 0.22,
        sandSpeedCalm: 4.2,
        sandSpeedStorm: 21.0,
        windRibbonCount: 28,
        windRibbonColor: 0xe7c896,
        windRibbonLengthMin: 7.5,
        windRibbonLengthMax: 14.5,
        windRibbonWidth: 0.24,
        windRibbonSpeedMin: 24.0,
        windRibbonSpeedMax: 36.0,
        calmFogDensity: 0.0042,
        stormFogDensity: 0.0138,
        fogColor: 0xd9b885,
      },
    },
  },

  /** Data-driven procedural map obstacle generation & static collision parameters per biome */
  mapObstacles: {
    /** Full tank hull (`p-duoi`) collision radius vs static rocks/towers (prevents nose/tail clipping even during Dash) */
    playerCollisionRadius: 1.72,
    /** Extra physical outer buffer (meters) added to obstacle collider radius to cover irregular rock edges */
    obstacleColliderPadding: 0.28,
    /** Maximum single substep distance (meters) when resolving swept fast movement / Dash against obstacles */
    sweptSubstepMaxDist: 0.45,
    /** Relaxation passes per step when resolving circle-vs-static obstacle pushout */
    collisionResolutionPasses: 4,
    /** Minimum corridor clearance multiplier relative to Player hull width (2.8x width) */
    minCorridorPlayerWidthMultiplier: 2.8,
    /** Fallback placeholder rock color if a map obstacle .glb fails to load */
    fallbackColor: 0xa68055,
    byMap: {
      'rung-ram': {
        layoutStyle: 'island_clusters',
        spawnSafeRadius: 12.5,
        arenaEdgeMargin: 6.5,
        totalCountMin: 18,
        totalCountMax: 24,
        clusterRatio: 0.74,
        clusterSizeMin: 2,
        clusterSizeMax: 3,
        clusterMemberGapMin: 1.4,
        clusterMemberGapMax: 2.7,
        minClearanceBetweenGroups: 10.2,
        maxPlacementAttempts: 56,
        presets: [
          {
            assetKey: 'da-rung-1',
            spawnWeight: 1.5,
            baseRadius: 2.05,
            scaleMin: 0.88,
            scaleMax: 1.12,
          },
          {
            assetKey: 'da-rung-02',
            spawnWeight: 1.5,
            baseRadius: 2.15,
            scaleMin: 0.88,
            scaleMax: 1.12,
          },
          {
            assetKey: 'da-rung-04',
            spawnWeight: 1.4,
            baseRadius: 2.0,
            scaleMin: 0.88,
            scaleMax: 1.12,
          },
          {
            assetKey: 'da-rung-nho-01',
            spawnWeight: 1.7,
            baseRadius: 1.25,
            scaleMin: 0.85,
            scaleMax: 1.15,
          },
          {
            assetKey: 'da-rung-nho-02',
            spawnWeight: 1.8,
            baseRadius: 1.15,
            scaleMin: 0.85,
            scaleMax: 1.18,
          },
          {
            assetKey: 'bui-cay',
            spawnWeight: 6.5,
            baseRadius: 1.5,
            scaleMin: 0.9,
            scaleMax: 1.22,
          },
          {
            assetKey: 'tram-rung',
            spawnWeight: 1.35,
            baseRadius: 4.3,
            playerSizeMultiplier: 2.65,
            colliderRadiusRatio: 0.96,
            scaleMin: 0.96,
            scaleMax: 1.04,
            maxCount: 2,
          },
        ],
      },
      'sa-mac': {
        layoutStyle: 'diagonal_bands',
        spawnSafeRadius: 13.5,
        arenaEdgeMargin: 6.5,
        totalCountMin: 14,
        totalCountMax: 18,
        clusterRatio: 0.68,
        clusterSizeMin: 2,
        clusterSizeMax: 3,
        clusterMemberGapMin: 1.35,
        clusterMemberGapMax: 2.4,
        minClearanceBetweenGroups: 11.8,
        bandAngleRad: 0.52,
        maxPlacementAttempts: 56,
        presets: [
          {
            assetKey: 'da-samac-01',
            spawnWeight: 1.9,
            baseRadius: 2.05,
            scaleMin: 0.88,
            scaleMax: 1.12,
          },
          {
            assetKey: 'da-samac-02',
            spawnWeight: 2.1,
            baseRadius: 2.15,
            scaleMin: 0.88,
            scaleMax: 1.12,
          },
          {
            assetKey: 'da-samac-03',
            spawnWeight: 1.9,
            baseRadius: 2.05,
            scaleMin: 0.88,
            scaleMax: 1.12,
          },
          {
            assetKey: 'da-samac-nho-01',
            spawnWeight: 2.4,
            baseRadius: 1.25,
            scaleMin: 0.85,
            scaleMax: 1.15,
          },
          {
            assetKey: 'da-samac-nho-02',
            spawnWeight: 2.6,
            baseRadius: 1.15,
            scaleMin: 0.85,
            scaleMax: 1.18,
          },
          {
            assetKey: 'thap-samac',
            spawnWeight: 1.35,
            baseRadius: 3.25,
            playerSizeMultiplier: 2.0,
            scaleMin: 0.96,
            scaleMax: 1.04,
            maxCount: 2,
          },
        ],
      },
      'mat-trang': {
        layoutStyle: 'scattered',
        spawnSafeRadius: 14.5,
        arenaEdgeMargin: 7.0,
        totalCountMin: 10,
        totalCountMax: 13,
        clusterRatio: 0,
        clusterSizeMin: 1,
        clusterSizeMax: 1,
        clusterMemberGapMin: 2.0,
        clusterMemberGapMax: 3.4,
        minClearanceBetweenGroups: 14.8,
        maxPlacementAttempts: 56,
        presets: [
          {
            assetKey: 'da-mtrang-03',
            spawnWeight: 2.6,
            baseRadius: 2.15,
            scaleMin: 0.88,
            scaleMax: 1.14,
          },
          {
            assetKey: 'da-mtrang-nho-01',
            spawnWeight: 2.7,
            baseRadius: 1.28,
            scaleMin: 0.85,
            scaleMax: 1.18,
          },
          {
            assetKey: 'da-mtrang-nho-02',
            spawnWeight: 2.8,
            baseRadius: 1.18,
            scaleMin: 0.85,
            scaleMax: 1.2,
          },
          {
            assetKey: 'ten-lua-map-mtrang',
            spawnWeight: 0.8,
            baseRadius: 2.45,
            scaleMin: 0.92,
            scaleMax: 1.08,
            maxCount: 2,
          },
          {
            assetKey: 'tram-mtrang',
            spawnWeight: 1.45,
            baseRadius: 5.52,
            playerSizeMultiplier: 3.4,
            colliderRadiusRatio: 0.92,
            scaleMin: 0.96,
            scaleMax: 1.04,
            maxCount: 2,
          },
        ],
      },
    } as Partial<Record<MapId, MapObstacleGenerationConfig>>,
  },

  /**
   * Visual-only natural 2-layer staggered perimeter borders rendered via `THREE.InstancedMesh`.
   * Zero physics colliders — player/enemy clamping stays handled by rectangular `arenaHalfSize`.
   */
  mapBorder: {
    byMap: {
      'rung-ram': {
        innerLayer: {
          outwardOffset: 4.9,
          spacing: 4.5,
          staggerPhase: 0.0,
          minScale: 0.9,
          maxScale: 1.2,
          tangentJitter: 0.95,
          radialJitter: 0.55,
          groundEmbedY: 0.16,
          castShadow: true,
          receiveShadow: true,
          assets: [
            { assetKey: 'da-rung-1', weight: 2.2, baseRadius: 2.55 },
            { assetKey: 'da-rung-02', weight: 2.3, baseRadius: 2.65 },
            { assetKey: 'da-rung-04', weight: 2.2, baseRadius: 2.5 },
            { assetKey: 'da-rung-nho-01', weight: 1.1, baseRadius: 1.95 },
            { assetKey: 'da-rung-nho-02', weight: 1.0, baseRadius: 1.85 },
            { assetKey: 'bui-cay', weight: 3.4, baseRadius: 2.15 },
          ],
        },
        outerLayer: {
          outwardOffset: 9.8,
          spacing: 5.3,
          staggerPhase: 0.5,
          minScale: 1.28,
          maxScale: 1.72,
          tangentJitter: 1.25,
          radialJitter: 0.95,
          groundEmbedY: 0.24,
          castShadow: false,
          receiveShadow: true,
          assets: [
            { assetKey: 'da-rung-1', weight: 2.6, baseRadius: 2.75 },
            { assetKey: 'da-rung-02', weight: 2.6, baseRadius: 2.85 },
            { assetKey: 'da-rung-04', weight: 2.6, baseRadius: 2.7 },
            { assetKey: 'bui-cay', weight: 2.4, baseRadius: 2.55 },
          ],
        },
      },
      'sa-mac': {
        innerLayer: {
          outwardOffset: 4.9,
          spacing: 4.6,
          staggerPhase: 0.0,
          minScale: 0.9,
          maxScale: 1.18,
          tangentJitter: 0.95,
          radialJitter: 0.55,
          groundEmbedY: 0.16,
          castShadow: true,
          receiveShadow: true,
          assets: [
            { assetKey: 'da-samac-01', weight: 2.6, baseRadius: 2.55 },
            { assetKey: 'da-samac-02', weight: 2.8, baseRadius: 2.65 },
            { assetKey: 'da-samac-03', weight: 2.6, baseRadius: 2.55 },
            { assetKey: 'da-samac-nho-01', weight: 1.3, baseRadius: 1.95 },
            { assetKey: 'da-samac-nho-02', weight: 1.2, baseRadius: 1.85 },
          ],
        },
        outerLayer: {
          outwardOffset: 9.8,
          spacing: 5.4,
          staggerPhase: 0.5,
          minScale: 1.28,
          maxScale: 1.72,
          tangentJitter: 1.25,
          radialJitter: 0.95,
          groundEmbedY: 0.24,
          castShadow: false,
          receiveShadow: true,
          assets: [
            { assetKey: 'da-samac-01', weight: 2.8, baseRadius: 2.75 },
            { assetKey: 'da-samac-02', weight: 2.8, baseRadius: 2.85 },
            { assetKey: 'da-samac-03', weight: 2.8, baseRadius: 2.75 },
            { assetKey: 'thap-samac', weight: 0.55, baseRadius: 2.15 },
          ],
        },
      },
      'mat-trang': {
        innerLayer: {
          outwardOffset: 4.9,
          spacing: 4.6,
          staggerPhase: 0.0,
          minScale: 0.92,
          maxScale: 1.2,
          tangentJitter: 0.95,
          radialJitter: 0.55,
          groundEmbedY: 0.16,
          castShadow: true,
          receiveShadow: true,
          assets: [
            { assetKey: 'da-mtrang-03', weight: 3.2, baseRadius: 2.65 },
            { assetKey: 'da-mtrang-nho-01', weight: 1.8, baseRadius: 2.05 },
            { assetKey: 'da-mtrang-nho-02', weight: 1.6, baseRadius: 1.95 },
          ],
        },
        outerLayer: {
          outwardOffset: 9.8,
          spacing: 5.4,
          staggerPhase: 0.5,
          minScale: 1.3,
          maxScale: 1.74,
          tangentJitter: 1.25,
          radialJitter: 0.95,
          groundEmbedY: 0.24,
          castShadow: false,
          receiveShadow: true,
          assets: [
            { assetKey: 'da-mtrang-03', weight: 3.4, baseRadius: 2.85 },
            { assetKey: 'da-mtrang-nho-01', weight: 1.5, baseRadius: 2.35 },
            { assetKey: 'ten-lua-map-mtrang', weight: 0.4, baseRadius: 2.45 },
          ],
        },
      },
    } as Partial<Record<MapId, MapBorderConfig>>,
  },

  camera: {
    /** Narrow perspective FOV (~35 deg) gives a crisp 3D isometric feel */
    fov: 35,
    near: 0.5,
    far: 160,
    /** 3/4 top-down isometric offset from the player */
    offset: { x: 15, y: 20, z: 15 } as Vec3Tuple,
    /** Smooth follow interpolation speed (higher = snappier) */
    followLerpSpeed: 8,
    /** Camera shake presets (weapons, player damage, zone tick, and boss attacks) */
    shake: {
      laserFireIntensity: 0.64,
      laserFireDuration: 0.15,
      missileLaunchIntensity: 0.48,
      missileLaunchDuration: 0.14,
      shockwaveIntensity: 1.28,
      shockwaveDuration: 0.28,
      /** Player loses Virtual Shield (def-02): crisp light-medium impact jolt */
      playerShieldHitIntensity: 0.36,
      playerShieldHitDuration: 0.16,
      /** Player loses real HP: stronger punchy impact jolt */
      playerHpHitIntensity: 0.58,
      playerHpHitDuration: 0.22,
      /** Outside red static zone 1s damage tick */
      zoneTickIntensity: 0.44,
      zoneTickDuration: 0.18,
    },
  },

  garage: {
    subtitle: 'Sửa diện mạo xe trước khi xuất kích.',
    controlsHint: 'Kéo chuột để xoay 360° · cuộn để thu phóng',
    identity: {
      defaultName: 'RÙA THÉP',
      maxNameLength: 12,
      defaultNumber: 7,
      minNumber: 1,
      maxNumber: 99,
    },
    /** Industrial Hangar dark palette, turntable & 5s double-flicker spotlight system */
    backgroundColor: 0x0a0f16,
    floorShadowOpacity: 0.45,
    pedestalColor: 0x262f3a,
    pedestalOuterColor: 0x151a22,
    pedestalRimColor: 0x5aa8f5,
    pedestalInnerRimColor: 0x60a5fa,
    pedestalRadius: 3.15,
    pedestalHeight: 0.24,
    pedestalFitMargin: 0.35,
    floorSize: 56,
    /** Left-shifted optical-axis center ratio (0.64 -> turntable dead-level at ~32% X, clear of right panels) */
    viewportWidthRatio: 0.64,
    /** Camera framing & mouse-wheel zoom limits (meters) */
    cameraFov: 36,
    cameraDistance: 10.6,
    minZoomDistance: 6.4,
    maxZoomDistance: 13.2,
    zoomStep: 0.85,
    zoomFollowSpeed: 12,
    cameraElevationDeg: 14.0,
    lookAtY: 0.48,
    /** Forward Z offset past pedestal rim used to project the cream tank nameplate */
    nameplateOffsetZ: 0.24,
    anchorClamp: {
      minXNorm: 0.28,
      maxXNorm: 0.38,
      minPlateYNorm: 0.72,
      maxPlateYNorm: 0.81,
    },
    /** Smooth 360-degree horizontal drag rotation around Y axis */
    initialYawRad: 0.58,
    dragSensitivity: 0.0085,
    rotationFollowSpeed: 14,
    inertiaDamping: 6.5,
    /** Synchronized single overhead 3D SpotLight + studio fill/rim */
    ambientIntensity: 0.22,
    spotLightColor: 0xe2eeff,
    spotLightIntensity: 145,
    spotLightDistance: 34,
    spotLightAngleRad: 0.46,
    spotLightPenumbra: 0.96,
    spotLightPosition: { x: 0, y: 11.4, z: 1.0 } as Vec3Tuple,
    spotLightTargetY: 0.5,
    fillLightIntensity: 0.38,
    rimLightIntensity: 1.05,
    shadowMapSize: 2048,
    /** Subtle CSS spotlight bloom synced to 5s double-flicker (complements 3D volumetric shafts) */
    spotlightBeam: {
      topOffsetVh: -22,
      widthVh: 220,
      heightVh: 116,
      blurPx: 40,
      peakOpacity: 0.36,
    },
    /** Double-flicker every 5.0 seconds (identical to Pause showroom VFX) */
    spotlightFlicker: {
      steadyDurationSec: 5.0,
      firstDipSec: 0.07,
      midRecoverSec: 0.07,
      secondDipSec: 0.08,
      dipFactor: 0.14,
      midRecoverFactor: 0.88,
    },
    /**
     * 6 selectable tank paint presets matching node prefixes in `player_full.glb` & `TankModelController.ts`.
     * `stats` holds per-color stat bonuses/penalties for the `Chỉ số -` panel (empty placeholder for now).
     */
    tankColors: [
      {
        id: 'm-xanh-rung',
        label: 'Rừng rậm',
        swatchHex: '#577346',
        swatchAccentHex: '#3d5431',
        stats: [] as readonly TankColorStatEntry[],
      },
      {
        id: 'm-do',
        label: 'Đỏ',
        swatchHex: '#d96459',
        swatchAccentHex: '#ab4038',
        stats: [] as readonly TankColorStatEntry[],
      },
      {
        id: 'm-xanh-duong',
        label: 'Xanh dương',
        swatchHex: '#5484b5',
        swatchAccentHex: '#37618d',
        stats: [] as readonly TankColorStatEntry[],
      },
      {
        id: 'm-bac',
        label: 'Bạc',
        swatchHex: '#d5dce4',
        swatchAccentHex: '#8d97a5',
        stats: [] as readonly TankColorStatEntry[],
      },
      {
        id: 'm-den',
        label: 'Đen',
        swatchHex: '#525860',
        swatchAccentHex: '#2c3138',
        stats: [] as readonly TankColorStatEntry[],
      },
      {
        id: 'm-vang',
        label: 'Vàng',
        swatchHex: '#d8cb9e',
        swatchAccentHex: '#aa9d72',
        stats: [] as readonly TankColorStatEntry[],
      },
    ] as const,
  },

  /** Map Selection Screen (`MAP_SELECT`: 3 tactical campaign maps) */
  mapSelect: {
    title: 'CHỌN BẢN ĐỒ',
    subtitle: 'Chọn chiến trường để xem các màn. Màu sơn trong Garage quyết định trạng thái Thị giác.',
    synergyFooterHint:
      'Màu sơn trong Garage sẽ thay đổi trạng thái Ngụy trang / Trung tính / Tương phản của từng bản đồ.',
    progressLabel: 'MÀN ĐÃ QUA',
    defaultMapId: 'rung-ram' as MapId,
    maps: [
      {
        id: 'rung-ram',
        index: '01',
        keyNumber: 1,
        name: 'VÙNG RỪNG RẬM',
        shortName: 'Rừng Rậm',
        zoneLabel: 'VÙNG · RỪNG RẬM',
        stageLabel: 'vùng Rừng rậm',
        envFeature: 'Bãi bùn lầy · Địa hình cụm',
        envDetailDesc:
          'Địa hình rậm rạp chia theo các cụm đảo tạo nhiều góc khuất. Rải rác các <strong>vũng bùn lầy diện rộng</strong> làm giảm mạnh tốc độ di chuyển của xe khi lăn bánh qua (giảm xuống gần bằng <strong>1.25x</strong> tốc độ <strong>quai-01</strong>).',
        thumbnailKey: 'rung-ram',
        clearedStages: 0,
        totalStages: 3,
        description: 'Bãi bùn lầy làm chậm xe, địa hình cụm nhiều góc khuất',
        tiltDeg: 0,
      },
      {
        id: 'sa-mac',
        index: '02',
        keyNumber: 2,
        name: 'SA MẠC',
        shortName: 'Sa Mạc',
        zoneLabel: 'VÙNG · SA MẠC',
        stageLabel: 'Sa mạc',
        envFeature: 'Bão cát định kỳ · Giảm tầm & tốc độ bắn',
        envDetailDesc:
          'Địa hình đá sa thạch tạo các hành lang gió hẹp. <strong>Bão cát kéo dài</strong> quét qua định kỳ theo chu kỳ, tạo gió đẩy ngang, tạm <strong>giảm 24% tầm bắn</strong> và <strong>giảm 20% tốc độ bắn</strong> trong suốt thời gian bão.',
        thumbnailKey: 'sa-mac',
        clearedStages: 0,
        totalStages: 3,
        description: 'Bão cát định kỳ đẩy gió, giảm tầm & tốc độ bắn, dải đá nấp đạn',
        tiltDeg: 0,
      },
      {
        id: 'mat-trang',
        index: '03',
        keyNumber: 3,
        name: 'BỀ MẶT MẶT TRĂNG',
        shortName: 'Mặt Trăng',
        zoneLabel: 'BỀ MẶT · MẶT TRĂNG',
        stageLabel: 'Bề mặt Mặt Trăng',
        envFeature: 'Mưa thiên thạch · Nổ gây sát thương cả địch',
        envDetailDesc:
          'Địa hình đá mặt trăng thưa thoáng, không khí quyển bảo vệ. <strong>Mưa thiên thạch</strong> rơi định kỳ (mật độ dày <strong>4–6</strong> thiên thạch/đợt, chu kỳ nhanh), phát nổ gây sát thương lên cả xe tăng lẫn kẻ địch trong vùng nổ.',
        thumbnailKey: 'mat-trang',
        clearedStages: 0,
        totalStages: 3,
        description: 'Mưa thiên thạch định kỳ nổ gây sát thương cả địch, không gian thoáng',
        tiltDeg: 0,
      },
    ] as readonly MapDefinition[],
  },

  /** Stage Selection Screen (`STAGE_SELECT`: 3 maps x 3 stages = 9 campaign stages) */
  stageSelect: {
    storageKey: 'last_tank_standing_campaign_v1',
    defaultStageId: 'rung-ram-3' as StageId,
    emptyRecordLabel: '--:--',
    subtitleSuffix: '3 màn · hiện mở sẵn màn 3 (Tiêu diệt Boss).',
    labels: {
      objective: 'MỤC TIÊU',
      bestClearTime: 'KỶ LỤC THỜI GIAN NGẮN NHẤT',
      mapProgress: 'TIẾN ĐỘ MAP',
    },
    /** Distinct dark tactical placeholder tones per map for the left stage-map canvas */
    mapThemes: {
      'rung-ram': {
        bgTop: '#1c261f',
        bgBottom: '#111813',
        gridColor: 'rgba(134, 188, 122, 0.085)',
        accentColor: '#6ea85e',
        contourColor: 'rgba(134, 188, 122, 0.16)',
      },
      'sa-mac': {
        bgTop: '#292118',
        bgBottom: '#17120d',
        gridColor: 'rgba(218, 174, 114, 0.085)',
        accentColor: '#d4a35d',
        contourColor: 'rgba(218, 174, 114, 0.16)',
      },
      'mat-trang': {
        bgTop: '#1e242e',
        bgBottom: '#11151c',
        gridColor: 'rgba(166, 188, 218, 0.085)',
        accentColor: '#8ea8c9',
        contourColor: 'rgba(166, 188, 218, 0.16)',
      },
    } as Record<MapId, MapStageVisualTheme>,
    /** 9 campaign stages: Stages 1 & 2 locked across all maps; Stage 3 unlocked by default (`Tiêu diệt Boss`) */
    stages: [
      // 01 · RỪNG RẬM
      {
        id: 'rung-ram-1',
        mapId: 'rung-ram',
        stageIndex: 1,
        code: '1-1',
        name: 'Bìa rừng',
        objective: 'Đang cập nhật...',
        description: 'Mô tả màn chơi đang được cập nhật.',
        locked: true,
        nodePosition: { xPct: 50, yPct: 77 },
      },
      {
        id: 'rung-ram-2',
        mapId: 'rung-ram',
        stageIndex: 2,
        code: '1-2',
        name: 'Lối mòn rêu phong',
        objective: 'Đang cập nhật...',
        description: 'Mô tả màn chơi đang được cập nhật.',
        locked: true,
        nodePosition: { xPct: 46, yPct: 50 },
      },
      {
        id: 'rung-ram-3',
        mapId: 'rung-ram',
        stageIndex: 3,
        code: '1-3',
        name: 'Thánh địa hoang dã',
        objective: 'Tiêu diệt Boss',
        description: 'Đối đầu Boss Đại Ngàn giữa thánh địa rừng sâu.',
        locked: false,
        nodePosition: { xPct: 53, yPct: 22 },
      },
      // 02 · SA MẠC
      {
        id: 'sa-mac-1',
        mapId: 'sa-mac',
        stageIndex: 1,
        code: '2-1',
        name: 'Rìa sa mạc',
        objective: 'Đang cập nhật...',
        description: 'Mô tả màn chơi đang được cập nhật.',
        locked: true,
        nodePosition: { xPct: 44, yPct: 77 },
      },
      {
        id: 'sa-mac-2',
        mapId: 'sa-mac',
        stageIndex: 2,
        code: '2-2',
        name: 'Biển cát',
        objective: 'Đang cập nhật...',
        description: 'Mô tả màn chơi đang được cập nhật.',
        locked: true,
        nodePosition: { xPct: 54, yPct: 50 },
      },
      {
        id: 'sa-mac-3',
        mapId: 'sa-mac',
        stageIndex: 3,
        code: '2-3',
        name: 'Bão cát tâm điểm',
        objective: 'Tiêu diệt Boss',
        description: 'Tiêu diệt Tổng Lệnh Sa Mạc giữa vùng bão cát.',
        locked: false,
        nodePosition: { xPct: 47, yPct: 22 },
      },
      // 03 · MẶT TRĂNG
      {
        id: 'mat-trang-1',
        mapId: 'mat-trang',
        stageIndex: 1,
        code: '3-1',
        name: 'Trạm tiền tiêu',
        objective: 'Đang cập nhật...',
        description: 'Mô tả màn chơi đang được cập nhật.',
        locked: true,
        nodePosition: { xPct: 52, yPct: 77 },
      },
      {
        id: 'mat-trang-2',
        mapId: 'mat-trang',
        stageIndex: 2,
        code: '3-2',
        name: 'Vành đai hố thiên thạch',
        objective: 'Đang cập nhật...',
        description: 'Mô tả màn chơi đang được cập nhật.',
        locked: true,
        nodePosition: { xPct: 45, yPct: 50 },
      },
      {
        id: 'mat-trang-3',
        mapId: 'mat-trang',
        stageIndex: 3,
        code: '3-3',
        name: 'Mặt khuất Ánh Trăng',
        objective: 'Tiêu diệt Boss',
        description: 'Tiêu diệt Bóng Tối Nguyệt Thực trên mặt khuất Mặt Trăng.',
        locked: false,
        nodePosition: { xPct: 54, yPct: 22 },
      },
    ] as readonly StageDefinition[],
  },

  /** Pause Showroom 3D Turntable, Tank Identity, Stage Name & 5s Double-Flicker Spotlight */
  pauseScreen: {
    currentStageName: 'vùng Rừng rậm',
    tankDisplayName: 'RÙA THÉP',
    tankCode: '07',
    colorDisplayNames: {
      'm-xanh-rung': 'Rừng rậm',
      'm-xanh-duong': 'Xanh dương',
      'm-vang': 'Vàng',
      'm-do': 'Đỏ',
      'm-den': 'Đen',
      'm-bac': 'Bạc',
    } as const,
    /** Deep tactical showroom palette & 1.5x wider 3D turntable geometry */
    backgroundColor: 0x070a0f,
    floorShadowOpacity: 0.45,
    pedestalColor: 0x262f3a,
    pedestalOuterColor: 0x151a22,
    pedestalRimColor: 0x5aa8f5,
    pedestalRadius: 3.15,
    pedestalHeight: 0.24,
    /** Extra world-space horizontal margin kept inside left viewport so 360° rotation never clips */
    pedestalFitMargin: 0.35,
    floorSize: 56,
    /** Optical-axis-centered left viewport (0.60 width -> turntable centered dead-level at 30% X) */
    viewportWidthRatio: 0.6,
    /** Camera centered strictly on X = 0 looking straight at (0, lookAtY, 0) with zero roll */
    cameraFov: 34,
    cameraDistance: 10.8,
    cameraElevationDeg: 16.5,
    /** Look-at Y height balancing turret clearance below header & nameplate clearance above footer */
    lookAtY: 0.36,
    /** Forward Z offset past pedestal rim used to project the cream tank nameplate */
    nameplateOffsetZ: 0.22,
    /** Safe normalized screen clamps for projected turntable anchor & nameplate */
    anchorClamp: {
      minXNorm: 0.26,
      maxXNorm: 0.34,
      minPlateYNorm: 0.72,
      maxPlateYNorm: 0.85,
    },
    initialYawRad: 0.58,
    dragSensitivity: 0.0085,
    rotationFollowSpeed: 14,
    inertiaDamping: 6.5,
    /** Synchronized single overhead 3D SpotLight (tightened to fade before viewport edge) + studio fill/rim */
    ambientIntensity: 0.24,
    spotLightColor: 0xdbeafe,
    spotLightIntensity: 135,
    spotLightDistance: 32,
    spotLightAngleRad: 0.44,
    spotLightPenumbra: 0.98,
    spotLightPosition: { x: 0, y: 11.4, z: 0.8 } as Vec3Tuple,
    spotLightTargetY: 0.5,
    fillLightIntensity: 0.36,
    rimLightIntensity: 0.92,
    shadowMapSize: 2048,
    /** Subtle overhead CSS spotlight bloom synced to 5s double-flicker (preserves terrain & headlight readability) */
    spotlightBeam: {
      topOffsetVh: -22,
      widthVh: 220,
      heightVh: 116,
      blurPx: 38,
      peakOpacity: 0.56,
    },
    /** Double-flicker every 5.0 seconds (synced between 3D SpotLight & single Volumetric Cone) */
    spotlightFlicker: {
      steadyDurationSec: 5.0,
      firstDipSec: 0.07,
      midRecoverSec: 0.07,
      secondDipSec: 0.08,
      dipFactor: 0.14,
      midRecoverFactor: 0.88,
    },
  },

  player: {
    /** Segmented HP: integer number of health bars */
    initialMaxHp: 5,
    /** Virtual shield segments at game start */
    initialMaxShield: 0,
    /** Base seconds to regenerate +1 virtual shield segment whenever currentShield < maxShield */
    shieldRegenInterval: 10,
    /** Minimum shield regen cooldown multiplier floor when stacking cooldown reductions */
    minShieldRegenMultiplier: 0.25,
    /** Segments lost per enemy hit */
    damagePerHit: 1,
    /** Phase 3 balancing: 75% of original 8.5 m/s */
    moveSpeed: 6.375,
    hitboxRadius: 0.65,
    attackRange: 14,
    /** Shots per second */
    fireRate: 3.2,
    /** Fan angular spacing (radians) when firing multiple primary projectiles */
    primarySpreadRad: 0.1,
    /** Short invulnerability window (i-frames) in seconds after taking damage */
    invulnerabilityDuration: 0.75,
    /** Semi-transparent blinking during damage i-frames & Assault 3 immortality (100% <-> fadedOpacity) */
    invulnBlink: {
      blinkFrequency: 18,
      fadedOpacity: 0.35,
    },
    /** Independent angular turn speeds & hull inertia (radians/sec, radians/sec^2) */
    turnSpeed: 16,
    bodyTurnSpeed: 4.6,
    bodyTurnAccel: 16.0,
    bodyTurnResponse: 6.8,
    turretTurnSpeed: 18,
    turretReturnSpeed: 7,
    /**
     * Node origin geometry from player_full.glb so Logic weapon/trail origins stay synced
     * with the visual hull (`p-duoi`) and turret (`p-tren`) without importing Three.js.
     */
    hullPivotOffsetZ: -0.255,
    turretMountOffsetZ: -0.204,
    /** Primary barrel tip offsets relative to `p-tren` origin in player_full.glb */
    muzzleHeight: 1.27,
    muzzleForwardOffset: 1.88,
    /** Primary shot muzzle flash VFX configuration (sparks-only, 2x spark size, no oval halo/core blob) */
    muzzleFlash: {
      duration: 0.12,
      scale: 0.85,
      spreadAngle: 0.68,
      sparkCount: 8,
      emberCount: 6,
      sparkSpeedMin: 4.5,
      sparkSpeedMax: 9.5,
      sparkDrag: 0.85,
      sparkLength: 0.72,
      sparkRadius: 0.064,
      emberSize: 0.09,
      sparkCoreColor: 0xfff3b0,
      sparkOuterColor: 0xff8c1a,
      emberColor: 0xff5a1f,
      lightColor: 0xff9f33,
      lightIntensity: 1.5,
      lightDistance: 3.6,
    },
    /** Hull-hugging synchronized Cyan-Blue Level-Up Pillar VFX (floor pad & vertical beam end together) */
    levelUpVfx: {
      frameWidth: 2.34,
      frameLength: 3.64,
      frameCenterOffsetZ: 0.057,
      totalDurationSec: 0.96,
      beat1EndSec: 0.26,
      beat2EndSec: 0.58,
      beat3EndSec: 0.96,
      columnMaxHeight: 7.0,
      barCount: 16,
      coreColor: 0xffffff,
      cyanColor: 0x38bdf8,
      brightCyanColor: 0x7dd3fc,
      deepBlueColor: 0x2563eb,
      violetRimColor: 0xa855f7,
    },
    /** Subtle driving engine/terrain rumble animation parameters (50% reduced amplitude) */
    rumble: {
      verticalAmplitude: 0.014,
      pitchAmplitude: 0.013,
      rollAmplitude: 0.011,
      verticalFrequency: 34,
      tiltFrequency: 26,
      blendSpeed: 12,
    },
    /** Greybox placeholder dimensions (meters) & colors */
    placeholder: {
      bodyRadius: 0.55,
      bodyHeight: 1.35,
      bodyColor: 0x2563eb,
      visorWidth: 0.45,
      visorHeight: 0.25,
      visorDepth: 0.5,
      visorY: 0.95,
      visorZ: 0.42,
      visorColor: 0x93c5fd,
      invulnBlinkRate: 18,
      immortalBlinkRate: 24,
      immortalMinOpacity: 0.32,
      immortalGlowColor: 0x38bdf8,
      immortalPulseSpeed: 12,
      shieldHaloColor: 0x9ca3af,
      moduleArmorColor: 0x60a5fa,
      moduleAssaultColor: 0x34d399,
      moduleFirepowerColor: 0xf97316,
    },
  },

  enemy: {
    /** Normalized model scale relative to Player base hull bounding box (0.5x Player) */
    scaleRatioToPlayer: 0.5,
    /** Balance update: -25% HP applied directly (45 * 0.75 = 33.75 -> 34) */
    hpBalanceMultiplier: 0.75,
    maxHp: Math.round(45 * 0.75),
    moveSpeed: 3.8,
    /** Updated collision radius matched to scaled quai-01 (0.5x Player) */
    hitboxRadius: 0.72,
    /** Segmented damage dealt to player shield/HP on contact */
    contactDamage: 1,
    /** Spawner pacing parameters */
    initialSpawnDelay: 0.4,
    spawnIntervalInitial: 1.35,
    spawnIntervalMin: 0.35,
    spawnIntervalDecayPerSec: 0.012,
    maxActiveEnemies: 80,
    /** Spawn ring outside the visible screen edge around the player */
    spawnRadiusMin: 20,
    spawnRadiusMax: 26,
    /** Soft separation so enemies don't stack into a single point */
    separationRadius: 1.55,
    separationStrength: 4.0,
    /** Hit flash duration & shared flash tint */
    hitFlashDuration: 0.1,
    hitFlashColor: 0xffffff,
    /** Corpse opacity fade-out settings after hp <= 0 */
    deathFadeDuration: 1.0,
    /** Immediate opacity drop on the exact frame an enemy dies */
    deathInitialOpacity: 0.45,
    /** Color brightness multiplier applied immediately on death to distinguish corpses */
    deathDarkenMultiplier: 0.42,
    /** Enemy destroy starburst VFX duration in seconds */
    destroyVfxDuration: 0.36,
    /** Shared StylizedExplosionVfx scale when quai-01 (0.5x Player) is killed */
    deathExplosionScale: 0.58,
    /** Stylized orange static-electricity VFX around quai-01 */
    electricVfx: {
      coreColor: 0xffffff,
      sheathColor: 0xf97316,
      branchColor: 0xfb923c,
      blending: 'additive' as const,
      boltCount: 2,
      segments: 4,
      coreHalfWidth: 0.015,
      sheathHalfWidth: 0.036,
      coreOpacity: 0.9,
      sheathOpacity: 0.52,
      branchOpacity: 0.78,
      opacityMultiplier: 0.65,
      radiusMin: 0.42,
      radiusMax: 0.82,
      heightMin: 0.14,
      heightMax: 0.8,
      refreshInterval: 0.095,
    },
    /** Front circular saw-blade friction sparks + flickering glow core on quai-01 */
    sawSparksVfx: {
      emitterOffsetX: 0.45,
      emitterOffsetY: 0.24,
      emitterOffsetZ: 0.76,
      /** Maintains ~5–7 bold alternating streaks per enemy (~2x denser) */
      sparksPerEnemy: 6,
      headColor: 0xfef9c3,
      midColor: 0xfde047,
      tailColor: 0xf97316,
      sparkLength: 0.42,
      sparkHalfWidth: 0.032,
      speedMin: 2.6,
      speedMax: 4.8,
      lifetimeMin: 0.14,
      lifetimeMax: 0.24,
      sideSpreadMin: 0.85,
      sideSpreadMax: 1.55,
      backwardSpeed: 1.45,
      upwardSpeed: 1.85,
      gravity: 3.2,
      /** Flickering hot friction glow core right at each saw contact point */
      glowCoreColor: 0xfef9c3,
      glowOuterColor: 0xf97316,
      glowRadius: 0.19,
      glowFlickerFreq: 42,
    },
  },

  rangedEnemy: {
    /** Normalized model scale relative to Player base hull bounding box (0.6x Player) */
    scaleRatioToPlayer: 0.6,
    /** Starts spawning once player reaches >= 100 kills */
    unlockKills: 100,
    /** Strict cap on simultaneous RangedEnemy instances on the field */
    maxActive: 4,
    /** Spawn chance per spawn tick when unlocked & below cap */
    spawnChance: 0.25,
    maxHp: 55,
    moveSpeed: 3.1,
    /** Updated collision radius matched to scaled quai-02 (0.6x Player) */
    hitboxRadius: 0.78,
    contactDamage: 1,
    /** Preferred standoff range band from the player */
    preferredDistanceMin: 9.5,
    preferredDistanceMax: 13.5,
    /** Fires a 2-shot burst every fireCooldown seconds after a 1.0s charge-up */
    fireCooldown: 3.2,
    chargeDuration: 1.0,
    /** Movement speed multiplier while charging (slows down while aiming at Player) */
    chargeMoveSpeedRatio: 0.16,
    burstCount: 2,
    burstInterval: 0.22,
    burstSpreadRad: 0.1,
    muzzleForwardOffset: 0.98,
    muzzleHeight: 1.61,
    /** Purple EXP orb worth 2x normal quai-01 orb (5 * 2 = 10) */
    expValue: 10,
    /** Shared StylizedExplosionVfx scale when quai-02 (0.6x Player) is killed */
    deathExplosionScale: 0.72,
    /** Subtle crouch/compression during 1.0s charge-up + pitch-up kickback recoil on fire */
    chargeAnim: {
      squatScaleY: 0.9,
      squatScaleXZ: 1.05,
      forwardPitchRad: 0.09,
    },
    recoilAnim: {
      /** Subtle, crisp single backward tilt on shot (7–10 deg) */
      pitchUpDeg: 8.5,
      /** Very light backward kick along firing axis (meters) */
      kickbackDistance: 0.1,
      /** Fast single kick-up duration (seconds) */
      kickDuration: 0.08,
      /** Smooth monotonic return with zero bounce (seconds) */
      recoverDuration: 0.22,
    },
    /** Stylized purple static-electricity & rich 1.0s inward-suction muzzle charge VFX */
    electricVfx: {
      coreColor: 0xffffff,
      sheathColor: 0xa855f7,
      branchColor: 0xc084fc,
      blending: 'additive' as const,
      boltCount: 3,
      chargeBonusBolts: 2,
      segments: 4,
      coreHalfWidth: 0.017,
      sheathHalfWidth: 0.04,
      coreOpacity: 0.92,
      sheathOpacity: 0.56,
      branchOpacity: 0.82,
      opacityMultiplier: 0.65,
      chargeOpacityMultiplier: 1.2,
      radiusMin: 0.45,
      radiusMax: 0.88,
      heightMin: 0.35,
      heightMax: 1.72,
      refreshInterval: 0.085,
      /** Muzzle core, inward converging particles (~0.8m radius), & radial energy sparks */
      muzzleGlowColor: 0xa855f7,
      muzzleCoreColor: 0xf5f3ff,
      muzzleGlowRadius: 0.28,
      inwardParticleCount: 14,
      inwardStartRadius: 0.82,
      inwardParticleColors: [0xe9d5ff, 0xa855f7] as readonly number[],
      muzzleSparkCount: 6,
      muzzleSparkLength: 0.36,
      fireBurstDuration: 0.11,
    },
  },

  enemyProjectile: {
    /** Dark purple-black void energy orb (`quai-02`, Ref Image) */
    speed: 7.5,
    damage: 1,
    hitboxRadius: 0.34,
    maxLifetime: 4.5,
    flightHeight: 1.15,
    placeholder: {
      radius: 0.34,
      coreWhiteColor: 0xffffff,
      corePinkColor: 0xf0abfc,
      lightningColor: 0xd946ef,
      shellDarkColor: 0x2e0249,
      shellVoidColor: 0x120024,
      tendrilColor: 0x120024,
      tendrilHighlightColor: 0x3b0764,
    },
  },

  chargerEnemy: {
    /** Normalized model scale matched 1:1 to Player base hull bounding box (1.0x Player) */
    scaleRatioToPlayer: 1.0,
    /** Starts spawning once player reaches >= 250 kills */
    unlockKills: 250,
    maxActive: 5,
    spawnChance: 0.2,
    maxHp: 95,
    moveSpeed: 3.5,
    /** Fallback collision half-width matched to 1.0x Player quai-03 (~2.44m wide) */
    hitboxRadius: 1.22,
    /** Width multiplier applied to both ground warning lane and charge hitbox vs measured quai-03 width */
    chargeWidthMultiplier: 1.0,
    contactDamage: 1,
    /** Distance at which the charger stops and starts its 3s windup */
    triggerRange: 13.5,
    /** Windup duration in seconds before charging */
    windupDuration: 3.0,
    /**
     * Remaining windup seconds when aim direction locks permanently.
     * Set equal to windupDuration (3.0) to lock immediately on start,
     * or 1.0 to track player during the first 2s and lock in the final 1s.
     */
    lockDirectionAtRemainingSec: 1.0,
    /** Charge dash speed & total distance */
    chargeSpeed: 22,
    chargeDistance: 16,
    /** Brief recovery rest after finishing a charge */
    recoverDuration: 1.4,
    /** Purple EXP orb worth 2x normal quai-01 orb (5 * 2 = 10) */
    expValue: 10,
    /** Shared StylizedExplosionVfx scale when quai-03 (1.0x Player) is killed */
    deathExplosionScale: 1.05,
    /** Red ground warning lane visuals */
    telegraph: {
      color: 0xef4444,
      lockedColor: 0xff2222,
      opacity: 0.32,
      lockedOpacity: 0.44,
      fillOpacity: 0.45,
      fillLockedOpacity: 0.72,
      innerWidthRatio: 0.88,
    },
    /** Grounded rotational windup vibration matching atk-03 chargeShake style (visual mesh only) */
    windupShake: {
      yawAmplitude: 0.048,
      positionAmplitude: 0.055,
      frequency: 58,
    },
    /** High-visibility helical wind vortex + sliding compression rings + orbiting streaks on 1.0x drill */
    drillVortexVfx: {
      offsetY: 0.73,
      offsetZ: 1.18,
      ribbonCount: 4,
      ribbonColors: [0xffffff, 0xbae6fd, 0x38bdf8, 0xe0f2fe] as readonly number[],
      tipRadius: 0.1,
      baseRadius: 0.68,
      ribbonHalfWidth: 0.115,
      windupLength: 1.38,
      dashLengthMultiplier: 1.58,
      dashRadiusMultiplier: 1.16,
      windupSpinSpeed: 18,
      dashSpinSpeed: 34,
      windupOpacity: 0.76,
      dashOpacity: 0.88,
      fadeOutSpeed: 9.0,
      /** Air compression rings sliding backward along the drill every ~0.14s */
      compressionRingIntervalSec: 0.14,
      compressionRingDashIntervalSec: 0.1,
      compressionRingLifetimeSec: 0.34,
      compressionRingColor: 0xe0f2fe,
      compressionRingAccentColor: 0x7dd3fc,
      compressionRingStartZ: 0.44,
      compressionRingEndZ: -0.95,
      compressionRingStartScale: 0.22,
      compressionRingEndScale: 0.92,
      /** Thin swirling wind streaks orbiting around the drill cone */
      orbitStreakCount: 6,
      orbitStreakColor: 0xbae6fd,
    },
    /** Short swirling vortex dash trail behind tail (~1.5–2x body length, ~0.25s lifetime) */
    dashTrailVfx: {
      rearOffsetZ: 1.15,
      heightY: 0.72,
      spawnIntervalSec: 0.032,
      lifetimeSec: 0.25,
      primaryColor: 0xe0f2fe,
      secondaryColor: 0x7dd3fc,
      startScale: 0.78,
      endScale: 1.48,
      initialOpacity: 0.72,
      spinSpeed: 16,
    },
    /** Dark blue-black static electricity using NormalBlending + crisp deep-blue rim (scaled for 1.0x) */
    electricVfx: {
      coreColor: 0x0f172a,
      sheathColor: 0x1d4ed8,
      branchColor: 0x3b82f6,
      blending: 'normal' as const,
      boltCount: 3,
      segments: 4,
      coreHalfWidth: 0.026,
      sheathHalfWidth: 0.054,
      coreOpacity: 0.94,
      sheathOpacity: 0.78,
      branchOpacity: 0.86,
      opacityMultiplier: 0.94,
      radiusMin: 0.78,
      radiusMax: 1.42,
      heightMin: 0.22,
      heightMax: 1.48,
      refreshInterval: 0.085,
    },
  },

  projectile: {
    speed: 22,
    damage: 15,
    hitboxRadius: 0.28,
    /** Despawn automatically after this many seconds */
    maxLifetime: 2.0,
    /** Visual flight height above the y = 0 ground plane (aligned with primary barrel tip) */
    flightHeight: 1.27,
    /** Supersonic fiery tracer streak dimensions & palette (Ref Image 1) */
    tracerVisual: {
      length: 2.85,
      width: 1.05,
      tipForwardOffset: 0.38,
      coreColor: 0xffffff,
      midColor: 0xfde047,
      flameColor: 0xf97316,
      glowColor: 0xef4444,
    },
    /** Greybox placeholder dimensions & color */
    placeholder: {
      radius: 0.22,
      color: 0xfacc15,
      emissiveColor: 0xf59e0b,
      emissiveIntensity: 0.65,
    },
  },

  exp: {
    /**
     * Polynomial EXP curve with -30% balancing multiplier (`requiredExpMultiplier = 0.70`):
     * EXP_required(level) = max(1, round((baseExp + linearCoeff * level + quadraticCoeff * level^2) * 0.70))
     */
    baseExp: 20,
    linearCoeff: 10,
    quadraticCoeff: 4,
    requiredExpMultiplier: 0.7,
    /** EXP value dropped per defeated normal enemy (quai-01) */
    orbValue: 5,
    /** Purple EXP orb dropped by quai-02 & quai-03 is worth 2x normal orbValue */
    purpleOrbValueMultiplier: 2,
    /** Base distance in meters at which EXP orbs begin flying toward the player */
    pickupRadius: 4.8,
    /** Distance in meters at which the orb is absorbed */
    collectRadius: 0.85,
    /** Magnet travel speed toward the player (m/s) */
    magnetSpeed: 16,
    hitboxRadius: 0.3,
    floatHeight: 0.5,
    bobAmplitude: 0.12,
    bobSpeed: 3.5,
    spinSpeed: 2.4,
    placeholder: {
      radius: 0.28,
      /** Identical VFX structure to purpleVisual, colored to match Xung Kích (spd) border (#22c55e / #4ade80) */
      color: 0x22c55e,
      coreColor: 0xdcfce7,
      emissiveColor: 0x4ade80,
      emissiveIntensity: 1.05,
      scaleMultiplier: 1.2,
      glowRadius: 0.56,
      glowOpacity: 0.48,
    },
    /** Vibrant purple EXP orb (quai-02 & quai-03): 1.2x size + white-purple core + soft purple glow */
    purpleVisual: {
      color: 0xa855f7,
      coreColor: 0xf3e8ff,
      emissiveColor: 0xc084fc,
      emissiveIntensity: 1.05,
      scaleMultiplier: 1.2,
      glowRadius: 0.56,
      glowOpacity: 0.48,
    },
  },

  /** 500-Kill Endgame Red Static Arena Zone (shrinks to 4x default Player attackRange diameter) */
  arenaZone: {
    triggerKills: 500,
    /** Initial zone radius at outer arena edge (meters) */
    startRadius: 56,
    /** Final zone diameter = 4 * defaultAttackRange (radius = 2 * 14 = 28m) */
    finalDiameterAttackRangeMultiplier: 4,
    /** Smooth shrink duration from startRadius down to finalRadius (seconds) */
    shrinkDurationSec: 16,
    /** Normal enemy spawn rate multiplier while the red zone is shrinking */
    shrinkingSpawnRateMultiplier: 1.5,
    /** True HP damage dealt per second while outside currentZoneRadius */
    outsideDamagePerTick: 1,
    outsideDamageTickSec: 1.0,
    visual: {
      outerOverlayColor: 0x090408,
      outerOverlayOpacity: 0.72,
      outerOverlayExtent: 155,
      overlayHeightY: 0.04,
      borderHeightY: 0.065,
      borderColor: 0xef4444,
      borderCoreColor: 0xffe4e6,
      borderThickness: 0.34,
      borderCoreThickness: 0.1,
      arcColor: 0xef4444,
      arcCoreColor: 0xffcdd2,
      arcHeight: 0.62,
      arcCount: 30,
      arcRefreshInterval: 0.065,
    },
  },

  /** Boss Endgame Encounters (`boss-01` Desert, `boss-02` Moon, `boss-03` Forest — shared 3.0x stats & Phase 2) */
  boss: {
    code: 'BOSS-01',
    displayName: 'TỔNG LỆNH · SA MẠC',
    /** Explosion scale bounds when Boss smashes or shoots playable map obstacles */
    obstacleDestroyVfxScaleMultiplier: 1.15,
    obstacleDestroyVfxMinScale: 0.65,
    obstacleDestroyVfxMaxScale: 1.45,
    /** Biome-mapped Boss models, display identities, static-electric VFX palettes, and measured barrel offsets */
    variantsByMap: {
      'sa-mac': {
        assetKey: 'boss',
        code: 'BOSS-01',
        displayName: 'TỔNG LỆNH · SA MẠC',
        aura: {
          blending: 'additive',
          coreColor: 0xe0f2fe,
          sheathColor: 0x3b82f6,
          branchColor: 0x60a5fa,
          floorRingColor: 0x38bdf8,
          coreOpacity: 0.54,
          sheathOpacity: 0.36,
          branchOpacity: 0.44,
          spriteOpacity: 0.56,
          floorRingBaseOpacity: 0.34,
          floorRingMaxOpacity: 0.58,
          sparkBaseOpacity: 0.5,
          sparkMaxOpacity: 0.72,
        },
        turretPivotOffsetZ: -1.25,
        projectileOriginOffset: { x: 0, y: 3.2, z: 6.12 },
        laserOriginOffset: { x: 0, y: 3.2, z: 6.12 },
      },
      'mat-trang': {
        assetKey: 'boss2',
        code: 'BOSS-02',
        displayName: 'BÓNG TỐI · NGUYỆT THỰC',
        /** High-contrast black static electricity using NormalBlending + smoky charcoal/slate rim so it stays crisp on Moon */
        aura: {
          blending: 'normal',
          coreColor: 0x05070b,
          sheathColor: 0x475569,
          branchColor: 0x1e293b,
          floorRingColor: 0x0f172a,
          coreOpacity: 0.96,
          sheathOpacity: 0.82,
          branchOpacity: 0.92,
          spriteOpacity: 0.88,
          floorRingBaseOpacity: 0.78,
          floorRingMaxOpacity: 0.94,
          sparkBaseOpacity: 0.88,
          sparkMaxOpacity: 1.0,
        },
        turretPivotOffsetZ: 0.01,
        projectileOriginOffset: { x: 0, y: 3.05, z: 4.85 },
        laserOriginOffset: { x: 0, y: 3.05, z: 4.85 },
      },
      'rung-ram': {
        assetKey: 'boss3',
        code: 'BOSS-03',
        displayName: 'ÁM ẢNH · ĐẠI NGÀN',
        aura: {
          blending: 'additive',
          coreColor: 0xf7fee7,
          sheathColor: 0xa3e635,
          branchColor: 0xd9f99d,
          floorRingColor: 0xbef264,
          coreOpacity: 0.54,
          sheathOpacity: 0.36,
          branchOpacity: 0.44,
          spriteOpacity: 0.56,
          floorRingBaseOpacity: 0.34,
          floorRingMaxOpacity: 0.58,
          sparkBaseOpacity: 0.5,
          sparkMaxOpacity: 0.72,
        },
        turretPivotOffsetZ: -2.31,
        projectileOriginOffset: { x: 0, y: 3.0, z: 7.17 },
        laserOriginOffset: { x: 0, y: 3.0, z: 7.17 },
      },
    } as Record<MapId, BossVariantConfig>,
    /** Scale normalized strictly to 3.0x Player base hull bounding box (1.5x previous 2.0x) */
    scaleRatioToPlayer: 3.0,
    /** Boss HP halved from previous 32000 (32000 * 0.5 = 16000) */
    baseMaxHp: 3200,
    hpMultiplier: 5,
    maxHp: 3200 * 10 * 0.5,
    /** Global hitbox multiplier applied to all 4 Boss attacks (-25% reduced: 1.5 * 0.75 = 1.125) */
    attackHitboxMultiplier: 1.5 * 0.75,
    /** Fallback collision radius synced to 3.0x normalized boss-01 width * 0.5 (~3.142m) */
    hitboxRadius: 3.15,
    contactDamage: 1,
    /** 3.0-second red military warning banner before Boss walks into center */
    warningDurationSec: 3.0,
    /** Entrance spawn outside top edge of locked zone walking smoothly to (0, 0) */
    entranceStartOffsetZ: -38,
    entranceSpeed: 7.8,
    entranceStepRumbleFreq: 16,
    entranceStepRumbleAmp: 0.075,
    /** Heavy turret (`p-tren`) slow smooth tracking + `1.0s`-delayed hull (`p-duoi`) & pursuit heading */
    bossTurretTurnSpeed: 1.1,
    bossHullDelaySec: 1.0,
    bossHullTurnSpeed: 3.8,
    turnSpeed: 1.1,
    chasePlayerSpeedRatio: 0.25,
    chaseStopDistance: 0.35,
    centerDriftRadius: 1.25,
    centerDriftSpeed: 0.42,
    /** Exact barrel muzzle tip offsets of normalized 3.0x boss-01.glb (Z max = 4.868, barrel center Y = 3.197) */
    muzzleForwardOffset: 4.87,
    muzzleHeight: 3.2,
    /** Attack cooldown speed-up (+50% faster over previous cadence: current / 1.5) */
    attackCooldownSpeedMultiplier: 1.5,
    bossAttackCooldownMinSec: 1.25 / 1.5 / 1.5,
    bossAttackCooldownMaxSec: 1.85 / 1.5 / 1.5,
    /** Global Boss charge-up multiplier (* 0.5) and red AOE telegraph speed multiplier (slowed * 1.3 -> 1.0x) */
    chargeDurationMultiplier: 0.5,
    aoeTelegraphSpeedMultiplier: ((1.5 * 1.3) / 1.5) / 1.3,
    /** Max consecutive repeats allowed before forcing a different random attack */
    maxConsecutiveSameAttack: 2,
    /** Boss death sequence: mini-blasts -> hide model on main detonation -> let VFX finish -> Victory */
    deathMiniBlastDurationSec: 1.05,
    deathFinalVfxWaitSec: 1.15,
    deathSequenceDurationSec: 2.2,
    /** Phase 2 Overload (< 25% HP): 2s flashing red overhead label, red static aura, 2 simultaneous attacks */
    phase2: {
      hpThresholdRatio: 0.25,
      bannerText: 'TRẠNG THÁI QUÁ TẢI',
      bannerDurationSec: 2.0,
      bannerColorHex: '#ef4444',
      bannerFlashHz: 11,
      bannerHeightOffset: 5.55,
      simultaneousAttackCount: 2,
      redAura: {
        coreColor: 0xffffff,
        sheathColor: 0xef4444,
        branchColor: 0xff2a2a,
        floorRingColor: 0xff2a2a,
      },
    },
    /** Golden stylized static electricity aura around 3.0x Boss body (50% reduced bolt count & opacity) */
    goldAuraVfx: {
      coreColor: 0xffffff,
      sheathColor: 0xfacc15,
      branchColor: 0xfef08a,
      floorRingColor: 0xfacc15,
      intensityMultiplier: 0.5,
      boltCount: 3,
      chargeBoltCount: 5,
      segments: 5,
      coreHalfWidth: 0.036,
      sheathHalfWidth: 0.081,
      coreOpacity: 0.96 * 0.5,
      sheathOpacity: 0.64 * 0.5,
      branchOpacity: 0.88 * 0.5,
      lightningOpacityMultiplier: 0.78,
      lightningMaxOpacityMultiplier: 1.35,
      floorRingBaseOpacity: 0.48 * 0.5,
      floorRingMaxOpacity: 0.95 * 0.5,
      sparkBaseOpacity: 0.72 * 0.5,
      sparkMaxOpacity: 1.0 * 0.5,
      radiusMin: 2.55,
      radiusMax: 3.98,
      heightMin: 0.36,
      heightMax: 4.28,
      sparkCount: 7,
      refreshInterval: 0.072,
      floorRingInnerRatio: 0.96,
      floorRingOuterRatio: 1.08,
    },
    /** Unified charge-up VFX scaled to 3.0x Boss muzzle tip */
    chargeUpVfx: {
      coreColor: 0xffffff,
      glowColor: 0xfacc15,
      streakColor: 0xfef08a,
      ringColor: 0xfde047,
      coreMaxRadius: 1.17,
      inwardStreakCount: 12,
      inwardStartRadius: 3.6,
    },
    /** Shared Explosion Smoke & Ballistic Spark VFX parameters for Boss attacks */
    explosionVfx: {
      smokePuffCountMin: 4,
      smokePuffCountMax: 7,
      smokeStartScale: 0.4,
      smokeEndScale: 1.65,
      smokeRiseSpeed: 1.55,
      smokeSpreadRatio: 0.55,
      smokeDurationMinSec: 0.72,
      smokeDurationMaxSec: 1.08,
      smokeWarmTint: 0x4b4244,
      smokeDarkTint: 0x18181b,
      smokeOpacity: 0.62,
      sparkHeadColor: 0xfef08a,
      sparkTailColor: 0xf97316,
      sparkLifetimeMinSec: 0.25,
      sparkLifetimeMaxSec: 0.45,
      sparkGravity: 14.5,
      sparkLength: 0.72,
      sparkHalfWidth: 0.045,
    },
    /** Attack 1: Golden Homing Missile (scale * 0.5, lifetime - 1.5s = 3.5s, hitbox * 0.75) */
    attack1HomingMissile: {
      chargeDurationSec: 0.85 * 0.5,
      speedPlayerRatio: 0.75,
      turnRateRadPerSec: 3.4,
      lifetimeSec: 5.0 - 1.5,
      hitboxRadius: 1.0 * 1.5 * 0.75,
      explosionRadius: 3.4 * 1.5 * 0.75,
      visualScale: 2.55 * 0.5,
      bodyColor: 0xd97706,
      noseColor: 0xfacc15,
      finColor: 0xb45309,
      jetCoreColor: 0xffffff,
      jetMidColor: 0xfef08a,
      jetOuterColor: 0xfacc15,
      sparkColor: 0xfef08a,
      smokeColor: 0x23252c,
      smokeAltColor: 0x383b45,
      damage: 1,
      flightHeight: 1.65,
      launchShakeIntensity: 0.58,
      launchShakeDuration: 0.2,
      explodeShakeIntensity: 0.96,
      explodeShakeDuration: 0.32,
    },
    /** Attack 2: 5-Shot Artillery (hitbox/AOE * 0.75) + Borderless Ground Electric Pool */
    attack2Artillery: {
      chargeDurationSec: 2.0 * 0.5,
      shotCount: 5,
      shotIntervalSec: 0.4,
      aoeFillDurationSec: (1.0 / 1.5 / 1.3) * 1.5 * 1.3,
      aoeDiameterPlayerRatio: 1.25 * 1.5 * 0.75,
      damage: 1,
      launchShakeIntensity: 0.44,
      launchShakeDuration: 0.14,
      impactShakeIntensity: 0.74,
      impactShakeDuration: 0.24,
      electricPool: {
        activeDurationSec: 3.0,
        fadeDurationSec: 1.0,
        damageTickIntervalSec: 0.65,
        damagePerTick: 1,
        glowColor: 0xfacc15,
        accentColor: 0x38bdf8,
        coreColor: 0xffffff,
        discOpacity: 0.46,
        arcCount: 5,
        arcRefreshInterval: 0.075,
      },
    },
    /** Attack 3: Colossal Golden Laser Cannon (width/hitbox * 0.75 = 3.15m, VFX matched 1:1) */
    attack3GoldLaser: {
      chargeDurationSec: 2.0 * 0.5,
      aoeFillDurationSec: ((2.0 * 0.5) / 1.5 / 1.3) * 1.5 * 1.3,
      lockDirectionRemainingSec: ((0.6 * 0.5) / 1.5 / 1.3) * 1.5 * 1.3,
      beamDurationSec: 0.95,
      beamLength: 36,
      beamWidth: 2.8 * 1.5 * 0.75,
      beamHalfWidth: 1.4 * 1.5 * 0.75,
      /** Exact 3.0x boss-01 gun muzzle tip offset shared by red AOE strip & golden laser beam */
      muzzleOffset: {
        forward: 4.87,
        height: 3.2,
        side: 0,
      },
      damage: 1,
      beamShakeIntensity: 0.86,
      beamShakeDuration: 0.95,
    },
    /** Attack 4: Full-Map Carpet Bombing (width/hitbox * 0.75 = 2.25x Player, shared StylizedExplosionVfx) */
    attack4CarpetBomb: {
      chargeDurationSec: 2.0 * 0.5,
      aoeFillDurationSec: ((2.0 * 0.5) / 1.5 / 1.3) * 1.5 * 1.3,
      detonationDurationSec: 1.0,
      stripWidthPlayerRatio: 2.0 * 1.5 * 0.75,
      stripLength: 60,
      damage: 1,
      explosionBurstIntervalSec: 0.085,
      impactVfxRadiusScale: 1.0,
      detonationShakeIntensity: 0.9,
      detonationShakeDuration: 0.24,
    },
  },

  /** Shared 4-Phase Stylized Explosion VFX (ref-accurate pooled system used by all explosions) */
  stylizedExplosion: {
    /** World blast radius represented by scale = 1.0 (matches atk-02 missile blast radius) */
    baseRadius: 2.8,
    /** Total animation duration in seconds (0.0s -> 0.9s) */
    durationSec: 0.9,
    /** Maximum simultaneous pooled instances to keep 60 FPS under heavy barrages */
    maxPoolSize: 48,
    /** Safety upper clamp on pooled explosion scale to prevent runaway/corrupted blasts */
    maxScale: 7.0,
    /** Extra scale multiplier for Boss final death explosion */
    bossFinalScaleBoost: 1.4,
    phase1: {
      endSec: 0.2,
      coreWhiteColor: 0xffffff,
      coreYellowColor: 0xfde047,
      flameCount: 5,
    },
    phase2: {
      startSec: 0.05,
      endSec: 0.45,
      ringStartColor: 0xfef9c3,
      ringEndColor: 0xf97316,
      ringInnerRatio: 0.955,
      ringOuterRatio: 1.0,
    },
    phase3: {
      startSec: 0.15,
      endSec: 0.75,
      streakCount: 5,
      trailSmokePerStreak: 3,
      fireHotColor: 0xfef08a,
      fireMidColor: 0xf97316,
      fireEmberColor: 0xea580c,
    },
    phase4: {
      startSec: 0.2,
      endSec: 0.9,
      smokeCount: 8,
      smokeColor: 0x1c1c21,
      smokeAltColor: 0x26262d,
    },
  },

  upgrades: {
    /** Number of cards presented each level-up */
    cardsPerLevelUp: 3,

    /** Centralized Level-Up card rarity palette by tier (1: Neutral, 2: Blue, 3: Gold) */
    cardRarity: {
      1: {
        border: 'rgba(148, 163, 184, 0.5)',
        borderHover: 'rgba(203, 213, 225, 0.78)',
        glow: 'rgba(0, 0, 0, 0.36)',
        glowHover: 'rgba(0, 0, 0, 0.48)',
        titleColor: '#f8fafc',
        labelColor: '#94a3b8',
        pillBg: 'rgba(71, 85, 105, 0.42)',
        pillBorder: 'rgba(148, 163, 184, 0.38)',
        pillText: '#cbd5e1',
        ctaBg: 'rgba(71, 85, 105, 0.48)',
        ctaText: '#e2e8f0',
        surfaceTop: 'rgba(30, 41, 59, 0.94)',
        surfaceBottom: 'rgba(15, 23, 42, 0.98)',
        /** Outer perimeter VFX colors strictly for Tier-1 Module cards (soft neutral white-silver) */
        moduleOuterAura: 'rgba(226, 232, 240, 0.32)',
        moduleOuterAuraHover: 'rgba(248, 250, 252, 0.50)',
        moduleVfxPrimary: '#e2e8f0',
        moduleVfxSecondary: '#ffffff',
      },
      2: {
        border: '#38bdf8',
        borderHover: '#7dd3fc',
        glow: 'rgba(37, 99, 235, 0.28)',
        glowHover: 'rgba(56, 189, 248, 0.44)',
        titleColor: '#e0f2fe',
        labelColor: '#38bdf8',
        pillBg: 'rgba(37, 99, 235, 0.24)',
        pillBorder: 'rgba(56, 189, 248, 0.58)',
        pillText: '#bae6fd',
        ctaBg: 'rgba(37, 99, 235, 0.30)',
        ctaText: '#e0f2fe',
        surfaceTop: 'rgba(22, 43, 74, 0.95)',
        surfaceBottom: 'rgba(13, 22, 42, 0.98)',
        /** Outer perimeter VFX colors strictly for Tier-2 Module cards (electric blue) */
        moduleOuterAura: 'rgba(56, 189, 248, 0.48)',
        moduleOuterAuraHover: 'rgba(125, 211, 252, 0.72)',
        moduleVfxPrimary: '#38bdf8',
        moduleVfxSecondary: '#bae6fd',
      },
      3: {
        border: '#facc15',
        borderHover: '#fef08a',
        glow: 'rgba(234, 179, 8, 0.36)',
        glowHover: 'rgba(250, 204, 21, 0.56)',
        titleColor: '#fef9c3',
        labelColor: '#facc15',
        pillBg: 'rgba(234, 179, 8, 0.22)',
        pillBorder: 'rgba(250, 204, 21, 0.65)',
        pillText: '#fef08a',
        ctaBg: 'rgba(234, 179, 8, 0.28)',
        ctaText: '#fef9c3',
        surfaceTop: 'rgba(56, 44, 18, 0.95)',
        surfaceBottom: 'rgba(21, 18, 22, 0.98)',
        /** Outer perimeter VFX colors strictly for Tier-3 Module cards (radiant gold) */
        moduleOuterAura: 'rgba(250, 204, 21, 0.56)',
        moduleOuterAuraHover: 'rgba(254, 240, 138, 0.80)',
        moduleVfxPrimary: '#facc15',
        moduleVfxSecondary: '#fef08a',
      },
    },

    /** Branch-specific border highlight VFX line colors for Module upgrade cards */
    moduleBranchHighlightVfx: {
      /** Hỏa lực (Firepower): Cam đỏ */
      atk: {
        primary: '#ff4d24',
        secondary: '#f97316',
        outerAura: 'rgba(255, 77, 36, 0.48)',
        outerAuraHover: 'rgba(249, 115, 22, 0.78)',
      },
      /** Thiết giáp (Armor): Xanh trắng */
      def: {
        primary: '#7dd3fc',
        secondary: '#e0f2fe',
        outerAura: 'rgba(125, 211, 252, 0.48)',
        outerAuraHover: 'rgba(224, 242, 254, 0.78)',
      },
      /** Xung kích (Assault): Lục */
      spd: {
        primary: '#22c55e',
        secondary: '#4ade80',
        outerAura: 'rgba(34, 197, 94, 0.48)',
        outerAuraHover: 'rgba(74, 222, 128, 0.78)',
      },
    },

    /** Max rerolls allowed per individual upgrade slot each level-up */
    maxRollsPerSlot: 1,

    /** Branch A: Armor */
    armor1: {
      bonusMaxHp: 2,
    },
    armor2: {
      bonusMaxShield: 3,
    },
    armor3: {
      /** Phase 3: x2 electric aura radius (4.5m -> 9.0m) */
      auraRadius: 9.0,
      /** Base damage per second (scales with player damageMultiplier) */
      dps: 22,
      /** Tick interval for applying aura DPS smoothly */
      tickInterval: 0.25,
      visual: {
        ringThickness: 0.3,
        color: 0x38bdf8,
        emissiveColor: 0x0284c7,
        ringHeight: 0.08,
        pulseSpeed: 5,
        /** Multi-bolt tapered lightning configuration (25% thinner & decluttered visual caps) */
        lightning: {
          coreColor: 0xffffff,
          sheathColor: 0x38bdf8,
          branchColor: 0x7dd3fc,
          zapCoreHalfWidth: 0.032,
          zapSheathHalfWidth: 0.075,
          boltsPerZap: 1,
          maxSimultaneousLightningBolts: 4,
          perimeterArcCount: 5,
          perimeterCoreHalfWidth: 0.022,
          perimeterSheathHalfWidth: 0.0525,
          branchesPerZap: 1,
          branchesPerPerimeterArc: 1,
          coreOpacity: 0.96,
          sheathOpacity: 0.5,
          branchOpacity: 0.78,
          refreshInterval: 0.048,
        },
      },
    },

    /** Branch B: Assault */
    assault1: {
      /** +20% movement speed bonus */
      speedBonusRatio: 0.2,
      /** Dual blue-white ground track marks VFX */
      trackMarks: {
        color: 0xcbeeff,
        initialOpacity: 0.46,
        trackWidth: 0.34,
        segmentLength: 0.38,
        trackSpacing: 1.34,
        rearOffset: 0.82,
        groundOffsetY: 0.018,
        segmentSpacing: 0.34,
        lifetime: 0.35,
        maxSegments: 11,
      },
    },
    assault2: {
      /** Dash cooldown in seconds */
      dashCooldown: 7,
      /** Total dash travel distance in meters */
      dashDistance: 6.5,
      /** Duration of the dash burst in seconds */
      dashDuration: 0.16,
      maxCharges: 1,
      /** Post-Dash temporary speed boost (+20% for 2.0s immediately after Dash finishes) */
      postDashSpeedBonusRatio: 0.2,
      postDashSpeedBoostDuration: 2.0,
      /** Dual rear exhaust-pipe smoke puffs while driving (matched to `spd-02-duoi` pipes in player_full.glb) */
      smokeSpawnInterval: 0.075,
      smokeDuration: 0.62,
      smokeRearOffset: 1.44,
      smokeTrackHalfWidth: 0.64,
      smokeStartHeight: 0.96,
      smokeInitialRadius: 0.16,
      smokeExpandScale: 2.25,
      smokeRiseSpeed: 0.68,
      smokeDriftSpeed: 0.55,
      smokeColor: 0xd1d5db,
      smokeOpacity: 0.44,
      /** Blue rocket-jet exhaust plumes (1.5x size) emitted from rear of `p-duoi`: 0.7s sustain + 0.3s shrink = 1.0s */
      dashJet: {
        sustainDuration: 0.7,
        shrinkDuration: 0.3,
        nozzleHalfSpacing: 0.29,
        nozzleHeight: 0.42,
        rearOffset: 1.16,
        jetLength: 2.625,
        outerRadius: 0.33,
        coreRadius: 0.165,
        ringScale: 1.5,
        outerColor: 0x2563eb,
        midColor: 0x38bdf8,
        coreColor: 0xe0f2fe,
        sparkColor: 0x7dd3fc,
        outerOpacity: 0.82,
        coreOpacity: 0.96,
        sparkCount: 14,
        sparkSpeedMin: 5.5,
        sparkSpeedMax: 11.5,
      },
    },
    assault3: {
      /** Max stored dash charges (each recharges independently in dashCooldown seconds) */
      maxCharges: 2,
      /** Full immortality duration after dashing in seconds */
      immortalDuration: 3,
      /** Light static electricity shell around tank armor during 3s immortality (50% intensity, pure white core) */
      immortalStatic: {
        coreColor: 0xffffff,
        sheathColor: 0x38bdf8,
        branchColor: 0x7dd3fc,
        boltCount: 4,
        coreHalfWidth: 0.021,
        sheathHalfWidth: 0.0475,
        branchesPerBolt: 1,
        opacityMultiplier: 0.5,
        hullRadiusMin: 0.82,
        hullRadiusMax: 1.32,
        heightMin: 0.25,
        heightMax: 1.55,
        refreshInterval: 0.082,
      },
    },

    /** Branch C: Firepower */
    firepower1: {
      /** Automatic piercing laser cooldown in seconds */
      cooldown: 3,
      /** Charge-up duration at the muzzle before firing (seconds) */
      chargeDuration: 1.0,
      /**
       * Local muzzle origin offsets relative to `p-tren`'s Blender origin along turretAngle,
       * positioned ~0.23m cleanly in front of `atk-01-tren`'s barrel tip (local Z = 2.571)
       * so base beam, Overheat helical coils, Ghost Gunner plasma/shock rings, and 1s charge VFX
       * never clip back into the barrel mesh. Shared synchronously with Laser logic hitbox.
       */
      laserMuzzleOffset: {
        forwardOffset: 2.8,
        heightOffset: 1.26,
        sideOffset: 0,
      },
      muzzleOrigin: {
        forwardOffset: 2.8,
        heightOffset: 1.26,
        sideOffset: 0,
      },
      /** Laser beam length in meters */
      beamLength: 19,
      /** Phase 3: enlarged hitbox half-width matching thicker beam */
      beamHalfWidth: 1.45,
      /** Base damage dealt to every enemy intersected by the beam (scales with damageMultiplier) */
      damage: 40,
      /** Visual lifetime before fading out completely */
      visualDuration: 0.28,
      visual: {
        /** Phase 3: visibly thicker laser radius */
        radius: 0.68,
        color: 0xef4444,
        emissiveColor: 0xfacc15,
        emissiveIntensity: 1.5,
      },
    },
    firepower2: {
      /** Automatic 5-missile curved volley cooldown in seconds */
      cooldown: 5,
      /** Charge-up duration at the top-barrel launcher before releasing the 5-missile volley (seconds) */
      chargeDuration: 0.85,
      /** Number of simultaneous homing missiles fired */
      missileCount: 5,
      /** Local launch & charge origin protruding forward above the barrel on `p-tren` (shared by charge VFX, launch VFX, and 5 missiles) */
      launchOrigin: {
        forwardOffset: 1.28,
        heightOffset: 1.94,
        sideOffset: 0,
      },
      /** Converging-particle + core + thin-arc charge-up VFX (no rings) at the top-barrel launcher */
      chargeVfx: {
        coreColor: 0xfffbeb,
        glowColor: 0xf97316,
        arcColor: 0xfde047,
        particleColor: 0xfef08a,
        particleSecondaryColor: 0xf97316,
        coreBaseRadius: 0.26,
        particleCount: 28,
        particleStartRadius: 1.7,
        arcCount: 4,
      },
      /** Seconds for newly launched missiles to descend smoothly from top-barrel height to cruising flightHeight */
      launchDescendDuration: 0.32,
      /** Compact ignition burst VFX triggered at the top-barrel launcher on volley fire */
      launchVfx: {
        duration: 0.28,
        scale: 0.95,
        coreColor: 0xfffbeb,
        blastColor: 0xf97316,
        ringColor: 0xfacc15,
        smokeColor: 0x9ca3af,
        sparkCount: 8,
      },
      /** Phase 6 balancing: -25% missile flight speed (75% of original) */
      initialSpeed: 8.25,
      maxSpeed: 15.75,
      acceleration: 12,
      turnRate: 5.2,
      launchSpreadRad: 1.85,
      weaveFrequency: 11,
      weaveAmplitude: 2.2,
      weaveDampenDistance: 3.0,
      hitboxRadius: 0.42,
      maxLifetime: 3.2,
      flightHeight: 1.25,
      /** Base AoE explosion damage (scales with player damageMultiplier) */
      damage: 28,
      /** Small AoE blast radius on hit or expiry */
      explosionRadius: 2.8,
      /** impact2 VFX total duration (flash -> volcanic smoke -> magma cracks fade) */
      explosionVisualDuration: 0.68,
      visual: {
        bodyRadius: 0.22,
        bodyLength: 1.05,
        bodyColor: 0x64748b,
        noseColor: 0xdc2626,
        finColor: 0x334155,
        nozzleColor: 0x92400e,
        thrusterColor: 0xf97316,
      },
    },
    firepower3: {
      /** Active skill (E / HUD button) cooldown in seconds */
      cooldown: 20,
      /** Stationary charge-up lock duration before detonation (seconds) */
      chargeDuration: 1.0,
      /** Grounded Y-axis rotational vibration (0.5x amplitude, stays flat at y = 0) during 1s charge-up */
      chargeShake: {
        yawAmplitude: 0.045,
        positionAmplitude: 0.042,
        frequency: 58,
      },
      /** Yellow-orange ground-spreading stylized electric bolts */
      chargeElectric: {
        coreColor: 0xffffff,
        sheathColor: 0xf97316,
        branchColor: 0xfacc15,
        groundBoltCount: 4,
        companionBoltCount: 3,
        boltSegments: 5,
        groundCoreHalfWidth: 0.0255,
        groundSheathHalfWidth: 0.062,
        coreOpacity: 0.96,
        sheathOpacity: 0.54,
        branchOpacity: 0.78,
        groundHeightY: 0.06,
        groundMinRadius: 1.45,
        groundMaxRadius: 3.35,
        branchesPerBolt: 1,
        refreshInterval: 0.055,
      },
      /** impact1 VFX total expansion & sparkle duration in seconds */
      visualDuration: 0.78,
      visual: {
        sphereColor: 0xfacc15,
        ringColor: 0xfef08a,
        emissiveColor: 0xf59e0b,
      },
    },

      /** 8 Sequential Stat Upgrade Lines */
    statUpgrades: {
      shield: [1, 2, 3] as readonly [number, number, number],
      speed: [0.05, 0.1, 0.15] as readonly [number, number, number],
      damage: [0.1, 0.2, 0.3] as readonly [number, number, number],
      pickupRadius: [0.1, 0.25, 0.5] as readonly [number, number, number],
      maxHp: [1, 2, 3] as readonly [number, number, number],
      shieldCooldownReduction: [0.1, 0.2, 0.3] as readonly [number, number, number],
      attackRange: [0.1, 0.2, 0.3] as readonly [number, number, number],
      extraProjectiles: [1, 2] as readonly [number, number],
    },
  },

  /** Centralized geometric & color evolution parameters for Breakthrough / Circuit / Awakening VFX */
  vfxEvolution: {
    rapidAssault: {
      needleLength: 0.9,
      needleCoreRadius: 0.055,
      needleShellRadius: 0.11,
      tailLength: 0.72,
      tailWidth: 0.16,
      coreColor: 0xffffff,
      shellColor: 0xfbbf24,
      tailColor: 0xfef08a,
      muzzleStarDuration: 0.07,
      muzzleStarLength: 0.95,
      muzzleStarWidth: 0.18,
      muzzleRingColor: 0xf97316,
      muzzleRingMaxRadius: 0.52,
    },
    laser: {
      overheatCoreColor: 0xffffff,
      overheatShellColor: 0xff4500,
      overheatHelixColor: 0xfbbf24,
      overheatHelixTurns: 3.5,
      overheatHelixSpinSpeed: 20,
      hitSparkCount: 4,
      hitSparkDuration: 0.18,
      hitSparkColor: 0xfbbf24,
      hitSparkMaxPerBeam: 8,
      ghostCoreColor: 0xffffff,
      ghostOuterColor: 0x22d3ee,
      ghostHaloColor: 0x06b6d4,
      ghostRingDuration: 0.25,
      ghostRingFirstOffset: 0.22,
      ghostRingSpacing: 0.4,
      ghostRingMaxScale: 2.35,
    },
    missile: {
      sidePuffCount: 5,
      sidePuffDuration: 0.34,
      sidePuffOffsetX: 0.72,
      trailInterval: 0.028,
      fireDotLifetime: 0.14,
      smokeLifetime: 0.34,
      flatRingHeightY: 0.08,
      flatRingRadius: 2.5,
      flatRingDuration: 0.28,
      defaultFireColor: 0xfbbf24,
      defaultRingColor: 0xf97316,
      emeraldColor: 0x4ade80,
      thunderBoltColor: 0x38bdf8,
      thunderRefreshInterval: 0.04,
    },
    shockwave: {
      aftershockRingDuration: 0.45,
      aftershockInnerColor: 0xfef08a,
      aftershockOuterColor: 0xf97316,
      emberCount: 18,
      emberDuration: 0.8,
      cagePillarCount: 6,
      cagePillarHeight: 1.75,
      cagePillarSegments: 5,
      cagePillarOpacity: 0.76,
      cageRefreshInterval: 0.085,
      cageColor: 0x38bdf8,
    },
    shield: {
      hitDomeDuration: 0.2,
      hitDomeRadius: 1.48,
      hitDomeColor: 0x38bdf8,
      hitDomeMaxOpacity: 0.55,
      shatterShardCount: 12,
      shatterShardRadius: 0.2,
      shatterDuration: 0.5,
      shatterColor: 0x7dd3fc,
      shatterRingColor: 0xe0f2fe,
    },
    electricAura: {
      chainInnerRadiusRatio: 0.85,
      chainOuterSpinSpeed: 0.85,
      chainInnerSpinSpeed: -1.15,
      chainArcDuration: 0.12,
      chainArcColor: 0x7dd3fc,
      chainCoreHalfWidth: 0.018,
      chainSheathHalfWidth: 0.043,
      maxChainArcsPerPulse: 8,
      maxSlowSparksPerPulse: 3,
      slowArcDuration: 0.22,
      faradayOuterColor: 0xa855f7,
      faradayCoreColor: 0xe0f2fe,
      faradayBranchColor: 0xd8b4fe,
    },
    dash: {
      wedgeColor: 0x34d399,
      wedgeTipColor: 0xffffff,
      wedgeForwardOffset: 1.32,
      wedgeHeightY: 0.48,
      ramSparkCount: 6,
      ramSparkDuration: 0.22,
      vanguardEndBlastStartRadius: 0.5,
      vanguardEndBlastEndRadius: 4.5,
      vanguardEndBlastDuration: 0.25,
      vanguardEndArcCount: 6,
      vanguardColor: 0x38bdf8,
    },
    immortalityAndHeal: {
      vortexHeightY: 0.05,
      vortexRadius: 1.65,
      vortexSpinSpeed: 5.5,
      vortexColor: 0x4ade80,
      expTetherDuration: 0.15,
      turretPulseDuration: 0.22,
      healCylinderHeight: 2.2,
      healCylinderRadius: 1.28,
      healCylinderDuration: 0.5,
      healHpColor: 0x4ade80,
      healShieldColor: 0x38bdf8,
    },
  },
  uiTheme: {
    buttons: {
      basicWingColor: '#6baae6',
      basicWingHoverColor: '#81baf0',
      specialWingColor: '#e5562c',
      specialWingHoverColor: '#f16940',
      steelTop: '#646d7b',
      steelMid: '#434b57',
      steelBottom: '#2f3540',
      keycapBg: '#151921',
    },
    upgradeCard: {
      steelTop: '#454d5b',
      steelBottom: '#2d333f',
      plateBg: '#e4d4b0',
      plateText: '#14181e',
      accentBarT1: '#6baae6',
      accentBarT2: '#38bdf8',
      accentBarT3: '#facc15',
      statArrowColor: '#4fb8ac',
    },
    levelUpCinematic: {
      // Stage 1 — Rocket-Launch Staggered Entrance (Left -> Center -> Right)
      overlayFadeInMs: 180,
      cardEntranceDurationMs: 280,
      cardEntranceStaggerMs: 170,
      cardEntranceEasing: 'cubic-bezier(0.12, 0.9, 0.22, 1)',
      /** Trigger each card's landing impact shake + spotlight ON right as it visually locks at peak */
      cardLandImpactRatio: 0.88,
      cardStartOffsetVh: 115,
      // Stage 2 — Overhead Spotlights & Hover
      spotlightTransitionMs: 200,
      hoverScale: 1.06,
      unhoveredScale: 0.94,
      dimmedBrightness: 0.42,
      dimmedSaturate: 0.75,
      lampWarmColor: '#fef08a',
      lampGlowColor: '#fde68a',
      // Stage 3 & 4 — Selection 360° Spin, Drop, Light-Out & Smooth Overlay Fade-Out
      unselectedDropDurationMs: 320,
      selectedSpinDurationMs: 450,
      selectedDropDurationMs: 320,
      selectedLightOffMs: 150,
      overlayFadeOutMs: 280,
      // Screen Shake Impacts (runs via RAF on Level-Up stage while 3D loop is paused)
      screenShake: {
        cardLand: {
          durationMs: 120,
          amplitudePx: 5.5,
          horizontalRatio: 0.35,
          verticalRatio: 1.0,
          frequencyHz: 44,
        },
        cardSelect: {
          durationMs: 200,
          amplitudePx: 9.0,
          horizontalRatio: 0.85,
          verticalRatio: 0.95,
          frequencyHz: 38,
        },
      },
      // 2D Canvas Bottom-Edge Thruster Sparks & Slow-Falling Embers VFX
      sparks: {
        sparksPerFrame: 6,
        dustPerFrame: 5,
        sparkColors: ['#fbbf24', '#fde68a', '#fff7ed', '#fb923c'] as readonly string[],
        dustColors: ['#fef08a', '#fed7aa', '#ffffff'] as readonly string[],
        sparkLaunchSpeedMin: 260,
        sparkLaunchSpeedMax: 460,
        sparkSlowFallMin: 95,
        sparkSlowFallMax: 165,
        dustSlowFallMin: 55,
        dustSlowFallMax: 115,
        horizontalDampingPerSec: 4.5,
        verticalSettleRate: 5.5,
        gentleGravity: 26,
        offscreenMarginPx: 20,
      },
    },
  },

  /**
   * Data-driven Visual Polish configuration (zero gameplay/hitbox impact):
   * - Biome environmental details (Jungle fireflies/mud bubbles/dappled light, Moon crystal dust/shooting stars, Desert rock sand streaks/dust devils)
   * - Pooled ground decals (Tank tread marks w/ Jungle mud interaction, Explosion scorch marks) & Low-poly obstacle debris
   * - Fake tank headlight cones & Dynamic Boss Zone / Phase 2 atmosphere lighting + vignette
   */
  visualPolish: {
    jungle: {
      fireflies: {
        minPerObstacle: 6,
        maxPerObstacle: 10,
        orbitRadiusMin: 0.75,
        orbitRadiusMax: 2.35,
        heightMin: 1.0,
        heightMax: 2.8,
        orbitSpeedMin: 0.6,
        orbitSpeedMax: 1.25,
        blinkSpeedMin: 2.8,
        blinkSpeedMax: 5.2,
        size: 1.08,
        opacityMax: 0.98,
        scatterDurationSec: 0.8,
        scatterSpeed: 4.2,
        colors: [0xd9f99d, 0x84cc16, 0xfef08a] as readonly number[],
      },
      fallingLeaves: {
        count: 18,
        areaHalf: 24,
        heightMin: 1.5,
        heightMax: 4.0,
        driftSpeedX: 2.35,
        driftSpeedZ: 1.45,
        fallSpeed: 0.62,
        leafLength: 0.56,
        leafWidth: 0.28,
        colors: [0x65a30d, 0x4d7c0f, 0x84cc16, 0xca8a04, 0xeab308] as readonly number[],
      },
      mudBubbles: {
        poolSize: 24,
        intervalMinSec: 0.5,
        intervalMaxSec: 0.9,
        burstMin: 2,
        burstMax: 3,
        durationSec: 0.75,
        startRadius: 0.35,
        endRadius: 1.6,
        bubbleCoreRadius: 0.3,
        color: 0xd8c37a,
        coreColor: 0xede0ad,
        opacity: 0.78,
        groundY: 0.074,
      },
      dappledLight: {
        countMin: 5,
        countMax: 8,
        radiusMin: 7.2,
        radiusMax: 11.5,
        color: 0xfef08a,
        opacityMin: 0.22,
        opacityMax: 0.3,
        driftSpeed: 0.22,
        driftAmplitude: 1.45,
        groundY: 0.068,
      },
      lightShafts: {
        countMin: 4,
        countMax: 6,
        widthMin: 2.8,
        widthMax: 4.4,
        heightMin: 9.5,
        heightMax: 13.5,
        tiltRad: 0.42,
        color: 0xfef08a,
        opacity: 0.14,
      },
    },
    moon: {
      crystalDust: {
        minPerObstacle: 4,
        maxPerObstacle: 6,
        orbitRadiusMin: 0.75,
        orbitRadiusMax: 1.85,
        heightMin: 0.15,
        heightMax: 3.2,
        driftSpeed: 0.26,
        riseSpeed: 0.62,
        size: 0.36,
        opacity: 0.84,
        fadeDurationSec: 0.7,
        colors: [0xffffff, 0x38bdf8, 0xe0f2fe] as readonly number[],
        ambientFieldCount: 135,
        ambientFieldAreaHalf: 28,
        ambientHeightMin: 0.15,
        ambientHeightMax: 3.8,
        ambientSize: 0.34,
        ambientOpacity: 0.82,
        ambientRiseSpeed: 0.72,
      },
      lunarVents: {
        countMin: 4,
        countMax: 6,
        plumesPerVent: 7,
        maxHeight: 3.2,
        riseSpeed: 1.35,
        startRadius: 0.32,
        endRadius: 1.35,
        color: 0xbae6fd,
        opacity: 0.48,
      },
      shootingStars: {
        intervalMinSec: 2.5,
        intervalMaxSec: 4.5,
        durationSec: 0.72,
        length: 18.0,
        width: 0.58,
        travelDistance: 24.0,
        viewportEdgeOffsetMin: 8.5,
        viewportEdgeOffsetMax: 13.5,
        heightMin: 4.5,
        heightMax: 7.5,
        color: 0xffffff,
        opacity: 0.98,
      },
    },
    desert: {
      rockSandStreaks: {
        maxTotal: 36,
        perObstacleMin: 1,
        perObstacleMax: 2,
        lengthMin: 3.8,
        lengthMax: 6.8,
        width: 0.46,
        color: 0xf5d08a,
        calmSpeed: 4.8,
        warningPeakSpeed: 16.5,
        calmOpacity: 0.38,
        warningPeakOpacity: 0.84,
        groundY: 0.14,
      },
      ambientWindRibbons: {
        calmCount: 28,
        stormMaxCount: 56,
        /** Calm-state ribbon size scale (0.5x length & width before sandstorm) */
        calmSizeScale: 0.5,
        /** Calm-state ribbon spawn density multiplier (0.75x -> 25% fewer ribbons before sandstorm) */
        calmDensityScale: 0.75,
        areaHalf: 24,
        heightMin: 0.6,
        heightMax: 2.8,
        lengthMin: 12.5,
        lengthMax: 21.5,
        widthCalm: 0.82,
        widthStorm: 1.12,
        color: 0xfff3d1,
        calmOpacity: 0.62,
        stormOpacity: 0.88,
        calmSpeedMin: 15.0,
        calmSpeedMax: 23.0,
        stormSpeedMin: 30.0,
        stormSpeedMax: 44.0,
      },
      calmWindDust: {
        count: 36,
        areaHalf: 22,
        heightMin: 0.55,
        heightMax: 2.8,
        color: 0xfff4d6,
        sizeCalm: 0.25,
        sizeStorm: 0.36,
        opacityCalm: 0.68,
        opacityStorm: 0.9,
        speedCalm: 14.5,
        speedStorm: 30.0,
      },
      dustDevils: {
        countMin: 1,
        countMax: 2,
        orbitDistMin: 15.5,
        orbitDistMax: 24.5,
        moveSpeed: 3.6,
        spinSpeed: 6.2,
        heightMin: 3.6,
        heightMax: 4.5,
        baseRadius: 1.15,
        topRadius: 3.4,
        tiers: 4,
        color: 0xe7c896,
        opacity: 0.72,
      },
      screenStormOverlay: {
        maxTintOpacity: 0.32,
        maxStreakOpacity: 0.62,
        /** Smooth 18% lighting dim (within 15%-20%) when Desert sandstorm is active */
        stormDimRatio: 0.18,
      },
    },
    treadMarks: {
      /** Short trail (~1.0x tank hull length): 5 left+right pairs (10 decals) fading quickly behind treads */
      maxDecals: 10,
      lifetimeSec: 0.42,
      groundY: 0.055,
      segmentSpacing: 0.52,
      segmentLength: 0.58,
      trackWidth: 0.48,
      trackSpacing: 1.42,
      rearOffset: 0.12,
      normalColor: 0x0f1218,
      normalColorByMap: {
        'mat-trang': 0x0d1117,
        'rung-ram': 0x0e130c,
        'sa-mac': 0x4a331c,
      } as Record<MapId, number>,
      normalOpacity: 0.68,
      muddyColor: 0x1c1007,
      muddyOpacity: 0.85,
      muddyDurationSec: 2.5,
      muddyBlendTailSec: 0.65,
    },
    scorchMarks: {
      maxDecals: 14,
      lifetimeSec: 5.5,
      fadeOutDurationSec: 1.5,
      groundY: 0.062,
      coreColor: '#09090b',
      baseOpacity: 0.85,
      radiusMultiplier: 1.58,
    },
    obstacleDebris: {
      countMin: 5,
      countMax: 7,
      durationSec: 0.95,
      gravity: 21.0,
      speedMin: 4.6,
      speedMax: 8.8,
      upSpeedMin: 7.4,
      upSpeedMax: 11.4,
      bounceRestitution: 0.42,
      chunkSizeMin: 0.36,
      chunkSizeMax: 0.68,
      paletteByMap: {
        'mat-trang': [0x94a3b8, 0x64748b, 0x475569] as readonly number[],
        'rung-ram': [0x5c4033, 0x3f6212, 0x4d7c0f, 0x6b4f3a] as readonly number[],
        'sa-mac': [0xd4a35d, 0xc2955e, 0xe7c896] as readonly number[],
      } as Record<MapId, readonly number[]>,
    },
    headlights: HEADLIGHT_CONFIG,
    battleLighting: {
      /** Smooth 11% intensity dim (within 10%-12%) when 500-kill Red Zone starts shrinking */
      zoneDimRatio: 0.11,
      /** Subtle warm-red tint blended smoothly during Boss Phase 2 (< 25% HP) */
      phase2TintColor: 0xff9b8a,
      phase2TintStrength: 0.24,
      lerpSpeed: 2.2,
      phase2VignetteMinOpacity: 0.3,
      phase2VignetteMaxOpacity: 0.5,
    },
  },

  /**
   * Audio Engine configuration:
   * - Procedural Web Audio + MP3 SFX (`SfxManager`): combatBus + uiBus + auraBus + ambientBus -> masterGain -> DynamicsCompressor.
   * - Streaming BGM (`BgmManager`): dedicated music gain scaling from `public/assets/audio/*.m4a`.
   */
  audioEngine: {
    buses: {
      combatGain: 0.92,
      uiGain: 0.85,
      ambientGain: 0.42,
      /** Base BGM volume multiplier: actual volume = master * music * musicGain */
      musicGain: 0.42,
    },
    bgm: {
      fadeInSec: 0.8,
      fadeOutSec: 0.35,
      outcomeFadeOutSec: 0.3,
      duckTransitionSec: 0.25,
      upgradeDuckGainMult: 0.38,
      pauseDuckGainMult: 0.38,
      trackGains: {
        main: 1.0,
        'rung-ram': 1.0,
        'sa-mac': 1.0,
        'mat-trang': 1.0,
      },
    },
    compressor: {
      thresholdDb: -14,
      kneeDb: 12,
      ratio: 6,
      attackSec: 0.003,
      releaseSec: 0.15,
    },
    /** Master Punch Chain & Unified Tone Glue Chain DSP */
    dsp: {
      lowShelfFreqHz: 110,
      lowShelfGainDb: 2.5,
      combatHighpassHz: 45,
      combatLowpassHz: 7500,
      combatGlueDrive: 1.55,
      slapbackDurationSec: 0.18,
      slapbackWetGain: 0.12,
      slapbackDecayRate: 3.8,
      uiHighpassHz: 90,
      uiLowpassHz: 9500,
      uiPeakingHz: 2200,
      uiPeakingGainDb: 1.5,
      uiPeakingQ: 1.1,
      softClipDrive: 2.8,
      hardCrunchDrive: 11.5,
      noiseBufferDurationSec: 2.0,
    },
    /** Automatic AudioBuffer preprocessing right after decodeAudioData (runs ONCE per file on load) */
    preprocess: {
      trimStartThreshold: 0.015,
      trimEndThreshold: 0.008,
      trimFadeInSec: 0.002,
      targetRms: 0.2,
      peakLimit: 0.95,
      stretchRateMin: 0.85,
      stretchRateMax: 1.25,
    },
    /** 10 MP3 sample definitions served from `public/assets/audio/sfx/` */
    sfxManifest: {
      'shot-fire': {
        path: './assets/audio/sfx/shot-fire.mp3',
        bus: 'combat',
        gain: 0.62,
        maxDuration: 0.22,
        fadeOut: 0.05,
        fitMode: 'fit-fade',
        pitchJitter: 0.07,
        cooldownMs: 45,
        maxConcurrent: 5,
      },
      lazer: {
        path: './assets/audio/sfx/lazer.mp3',
        bus: 'combat',
        gain: 0.78,
        maxDuration: 0.95,
        fadeOut: 0.12,
        fitMode: 'fit-fade',
        pitchJitter: 0.04,
        cooldownMs: 90,
        maxConcurrent: 3,
      },
      explosion: {
        path: './assets/audio/sfx/explosion.mp3',
        bus: 'combat',
        gain: 0.9,
        maxDuration: 0.85,
        fadeOut: 0.18,
        fitMode: 'fit-fade',
        pitchJitter: 0.08,
        cooldownMs: 65,
        maxConcurrent: 4,
      },
      'enemy-destroy': {
        path: './assets/audio/sfx/enemy-destroy.mp3',
        bus: 'combat',
        gain: 0.58,
        maxDuration: 0.35,
        fadeOut: 0.06,
        fitMode: 'fit-fade',
        pitchJitter: 0.1,
        cooldownMs: 50,
        maxConcurrent: 5,
      },
      levelup: {
        path: './assets/audio/sfx/levelup.mp3',
        bus: 'aura',
        gain: 0.82,
        maxDuration: 1.2,
        fadeOut: 0.1,
        fitMode: 'fit-stretch',
        pitchJitter: 0,
        cooldownMs: 180,
        maxConcurrent: 2,
      },
      alert: {
        path: './assets/audio/sfx/alert.mp3',
        bus: 'aura',
        gain: 0.8,
        maxDuration: 1.4,
        fadeOut: 0.15,
        fitMode: 'fit-fade',
        pitchJitter: 0,
        cooldownMs: 800,
        maxConcurrent: 1,
      },
      button: {
        path: './assets/audio/sfx/button.mp3',
        bus: 'ui',
        gain: 0.65,
        maxDuration: 0.18,
        fadeOut: 0.04,
        fitMode: 'fit-fade',
        pitchJitter: 0.03,
        cooldownMs: 35,
        maxConcurrent: 3,
      },
      'closed-door': {
        path: './assets/audio/sfx/closed-door.mp3',
        bus: 'ui',
        gain: 0.72,
        maxDuration: 0.64,
        fadeOut: 0.12,
        fitMode: 'fit-stretch',
        pitchJitter: 0,
        cooldownMs: 120,
        maxConcurrent: 1,
      },
      victory: {
        path: './assets/audio/sfx/victory.mp3',
        bus: 'aura',
        gain: 0.88,
        maxDuration: 8.0,
        fadeOut: 0.25,
        fitMode: 'fit-fade',
        pitchJitter: 0,
        cooldownMs: 500,
        maxConcurrent: 1,
      },
      defeat: {
        path: './assets/audio/sfx/defeat.mp3',
        bus: 'aura',
        gain: 0.85,
        maxDuration: 8.0,
        fadeOut: 0.25,
        fitMode: 'fit-fade',
        pitchJitter: 0,
        cooldownMs: 500,
        maxConcurrent: 1,
      },
    } as const,
    /** Maximum simultaneous one-shot voices before low-priority sounds are dropped */
    maxSimultaneousVoices: 28,
    /** Natural pitch variation range (+/-6% default) to prevent machine-gun repetition */
    defaultPitchJitter: 0.06,
    /** Smooth fade duration (seconds) when silencing loops on Pause / Menu / Restart */
    ambientFadeOutSec: 0.25,
    /** Minimum per-category cooldowns in milliseconds (anti-spam throttling) */
    cooldownMs: {
      uiHover: 40,
      uiClick: 45,
      uiKeyTap: 28,
      cannonShot: 45,
      missileLaunch: 70,
      missileExplode: 65,
      laserFire: 90,
      shockwave: 150,
      electricZap: 85,
      dash: 110,
      expPickup: 35,
      shieldHit: 65,
      shieldShatter: 140,
      shieldRegen: 120,
      hullHit: 80,
      heal: 100,
      enemyRangedCharge: 120,
      enemyRangedShoot: 90,
      enemyChargerCharge: 160,
      enemyChargerDash: 140,
      enemyExplosion: 65,
      obstacleBreak: 90,
      bossTelegraph: 160,
      bossImpact: 75,
      bossDeathMini: 90,
      meteorTelegraph: 240,
      meteorImpact: 95,
      mudSquelch: 240,
      mudBubble: 420,
      lunarVent: 900,
      shootingStar: 1200,
      fireflyShimmer: 1100,
      dustDevil: 1400,
      garageFlicker: 350,
    },
    /** EXP combo streak pitch escalation (resets after 0.5s without pickup) */
    expCombo: {
      resetWindowSec: 0.5,
      maxStreakSteps: 14,
      semitoneStep: 0.65,
    },
    /** Subtle looping ambient & foley levels */
    loops: {
      tankEngineIdleGain: 0.015,
      tankEngineMoveGain: 0.095,
      tankEngineBaseFreq: 46,
      tankEngineMoveFreq: 76,
      garageHumGain: 0.045,
      garageFlickerMinSec: 4.0,
      garageFlickerMaxSec: 9.0,
      moonAmbientGain: 0.14,
      jungleAmbientGain: 0.18,
      desertAmbientGain: 0.17,
      desertStormMaxGain: 0.36,
      desertSandGrainMaxGain: 0.16,
      zoneBoundaryMaxGain: 0.22,
      zoneBoundaryTriggerDistM: 12.0,
      bossPhase2PulseGain: 0.14,
    },
  },

  /**
   * Main Menu 3D Static Turntable Showcase (`MainMenuVisual.ts`) matching `Main menu (1).jpg`:
   * - Pure `#000000` backdrop, right-bottom oval spotlight framing.
   * - Static locked turntable + preloaded black (`m-den`) base & full-module Player tanks.
   * - Infinite 4-phase fluorescent light cycle: 5.0s steady -> 2-blink flicker off -> 2.0s pitch blackout
   *   (hidden model swap) -> 1-2 blink flicker on (immediately revealing swapped model) -> 5.0s steady.
   */
  mainMenuShowcase: {
    backgroundColor: 0x000000,
    fogDensity: 0.052,
    /** Right-shifted optical-axis center & safe span leaving an even black margin along the right screen edge */
    centerXNorm: 0.665,
    showcaseWidthRatio: 0.56,
    /** Locked 3/4 rear-left angle preserved from original Main Menu (zero user rotation) */
    lockedYawRad: 2.18,
    tankColor: 'm-den' as TankColorId,
    /** Camera framing matched to Pause showcase with breathing room for the outer Garage hazard collar */
    cameraFov: 34,
    cameraDistance: 12.0,
    cameraElevationDeg: 16.5,
    lookAtY: 0.36,
    /** Full Garage turntable geometry (dark slate disc + dual luminous blue rings + beveled hazard collar + 4 underglow lights) */
    pedestalRadius: 3.15,
    pedestalHeight: 0.24,
    pedestalFitMargin: 0.65,
    pedestalColor: 0x262f3a,
    pedestalOuterColor: 0x151a22,
    pedestalRimColor: 0x5aa8f5,
    pedestalInnerRimColor: 0x60a5fa,
    floorShadowOpacity: 0.5,
    /** Pause-matched overhead spotlight + studio fill/rim (zero residual light during 2s blackout) */
    ambientIntensity: 0.26,
    spotLightColor: 0xdbeafe,
    spotLightIntensity: 140,
    spotLightDistance: 32,
    spotLightAngleRad: 0.45,
    spotLightPenumbra: 0.96,
    spotLightPosition: { x: 0, y: 11.4, z: 0.8 } as Vec3Tuple,
    spotLightTargetY: 0.5,
    fillLightIntensity: 0.42,
    rimLightIntensity: 1.0,
    shadowMapSize: 2048,
    /** Headlight opacity on Main Menu (scales with fluorescent flicker and drops to 0 during blackout) */
    headlightOpacity: 0.46,
    /** Single wide soft volumetric CSS overhead cone matching Pause screen & synced to 5s/2s light cycle */
    spotlightBeam: {
      centerXNorm: 0.665,
      topOffsetVh: -22,
      widthVh: 220,
      heightVh: 118,
      blurPx: 36,
      peakOpacity: 0.92,
    },
    /** Exact 5.0s lit / 2.0s pitch-black cycle with fluorescent flicker off & flicker on */
    lightCycle: {
      steadyDurationSec: 5.0,
      blackoutDurationSec: 2.0,
      /** 2-blink flicker-off sequence (~0.35s total): Off -> On -> Off -> On -> then pitch blackout */
      flickerOffSteps: [
        { durationSec: 0.075, factor: 0.06, triggerSfx: true },
        { durationSec: 0.085, factor: 0.95, triggerSfx: false },
        { durationSec: 0.085, factor: 0.04, triggerSfx: true },
        { durationSec: 0.105, factor: 0.88, triggerSfx: false },
      ] as ReadonlyArray<{ durationSec: number; factor: number; triggerSfx: boolean }>,
      /** 2-blink flicker-on sequence (~0.28s total): immediately reveals swapped model on first flash */
      flickerOnSteps: [
        { durationSec: 0.065, factor: 0.82, triggerSfx: true },
        { durationSec: 0.075, factor: 0.08, triggerSfx: false },
        { durationSec: 0.075, factor: 0.94, triggerSfx: true },
        { durationSec: 0.065, factor: 0.25, triggerSfx: false },
      ] as ReadonlyArray<{ durationSec: number; factor: number; triggerSfx: boolean }>,
    },
  },

  /**
   * Military Story & Tutorial Dialogue System (`DialogueLogic` + `DialogueUI`).
   */
  dialogue: {
    onboardingStorageKey: 'lts_onboarding_state',
    defaultSpeaker: 'TIẾN SĨ HOÀNG · NHÀ NGHIÊN CỨU',
    /** Typewriter reveal speed (characters per second) */
    charsPerSecond: 46,
    /** Label for primary advance button */
    nextLabel: 'TIẾP',
    /** Label for primary button on the final line of a sequence */
    completeLabel: 'HOÀN TẤT',
    /** Label for skip button */
    skipLabel: 'BỎ QUA',
    /** Duration (ms) of the red rim accent flash when switching to `tuc-gian` */
    angryFlashDurationMs: 350,
  },

  /**
   * Global Startup Boot Preloading Screen (`BootLoadingUI`):
   * Displayed immediately on page load before Main Menu to preload all 3D models,
   * textures, procedural canvases, SFX/BGM audio, and pre-compile GPU shaders.
   */
  bootLoading: {
    eyebrow: 'LT-07 // GIAO THỨC NẠP TRƯỚC TÀI NGUYÊN',
    title: 'KHỞI ĐỘNG HỆ THỐNG // ASTERION',
    badge: 'BOOT',
    segmentsCount: 28,
    lerpSpeed: 9.5,
    completeHoldMs: 250,
    fadeOutMs: 260,
    phases: {
      models: {
        start: 0.0,
        end: 0.35,
        message: 'Đang nạp mô hình 3D & đơn vị chiến đấu...',
      },
      textures: {
        start: 0.35,
        end: 0.6,
        message: 'Đang nạp bề mặt địa hình & tài nguyên hình ảnh...',
      },
      audio: {
        start: 0.6,
        end: 0.75,
        message: 'Đang đồng bộ kho âm thanh chiến thuật...',
      },
      warmup: {
        start: 0.75,
        end: 0.95,
        message: 'Đang biên dịch Shader & dựng trước giao diện 3D...',
      },
      ready: {
        start: 0.95,
        end: 1.0,
        message: 'Hệ thống LT-07 sẵn sàng!',
      },
    },
  },

  /**
   * Tactical Deployment Loading Screen (`LoadingScreenUI`).
   * Fast transition (~0.35s-0.5s) since assets are pre-cached & GPU-warmed at boot.
   */
  loadingScreen: {
    segmentsCount: 28,
    /** Fast smooth visual interpolation speed toward match assembly progress */
    lerpSpeed: 12.5,
    /** Brief crisp hold at 100% before smoothly revealing the arena */
    completeHoldMs: 140,
    fadeOutMs: 180,
    zoneTitles: {
      'mat-trang': 'KHU VỰC: BỀ MẶT MẶT TRĂNG',
      'rung-ram': 'KHU VỰC: RỪNG RẬM',
      'sa-mac': 'KHU VỰC: SA MẠC',
    } as Record<MapId, string>,
    statusMessages: {
      terrain: 'Đang dựng bố cục địa hình & vật cản...',
      assets: 'Đang triển khai đơn vị & hiệu ứng môi trường...',
      weapons: 'Đang hiệu chỉnh lõi vũ khí LT-07...',
      ready: 'Sẵn sàng triển khai LT-07!',
    },
  },

  /**
   * Impact Typography Overlay (`CHIẾN THẮNG` / `THẤT BẠI`) slammed onto screen
   * before opening the Match End Summary screen.
   */
  outcomeBanner: {
    totalDurationMs: 1700,
    slamImpactDelayMs: 180,
    inputLockMs: 600,
    fadeOutStartMs: 1450,
    victoryTitle: 'CHIẾN THẮNG',
    victorySubtitle: 'KHU VỰC ĐÃ ĐƯỢC KIỂM SOÁT // ASTERION',
    defeatTitle: 'THẤT BẠI',
    defeatSubtitle: 'MẤT TÍN HIỆU LT-07 // NHIỆM VỤ GIÁN ĐOẠN',
  },

  /**
   * Shared HUD tactical alert timing for 500-kill Red Zone Shrink warning.
   */
  zoneShrinkAlert: {
    durationSec: 4.0,
    title: 'CẢNH BÁO: VÒNG BO ĐANG THU HẸP',
    subtitle: 'Đạt mốc 500 tiêu diệt — Di chuyển vào vùng an toàn!',
  },
} as const;

/**
 * Data-driven configuration for the 3D Industrial Military Maintenance Hangar
 * (`GarageEnvironmentVisual.ts`) backing the Garage customization screen.
 * Keeps hangar architecture ~35-45% darker than the hero tank LT-07 while providing
 * depth fog, 3-point separation lighting, volumetric light shafts, animated exhaust fans,
 * floating dust motes, and smooth clamped camera parallax/orbit limits.
 */
export const GARAGE_ENV_CONFIG = {
  /** Atmospheric exponential depth fog separating dark background from hero tank */
  fogColor: 0x0a0f16,
  fogDensity: 0.044,

  /** Procedural CanvasTexture dimensions & industrial palette */
  textures: {
    concreteSize: 512,
    steelSize: 512,
    hazardSize: 256,
    gratingSize: 256,
    signWidth: 512,
    signHeight: 128,
    concreteBaseHex: '#1c222b',
    rivetedSteelBaseHex: '#262f3b',
    hazardYellowHex: '#d4a224',
    hazardBlackHex: '#181c22',
    accentBlueHex: '#5da9e9',
    signTitleText: 'BAY 07 // ASTERION',
    signSubText: 'MAINTENANCE BAY · SECTOR 04',
  },

  /** Material brightness multipliers keeping hangar 35-45% darker than LT-07 */
  materials: {
    floorTint: 0x9aa4b2,
    floorRoughness: 0.85,
    floorMetalness: 0.14,
    wallTint: 0x738091,
    wallRoughness: 0.78,
    wallMetalness: 0.36,
    blastDoorTint: 0x8694a6,
    blastDoorRoughness: 0.7,
    blastDoorMetalness: 0.44,
    steelBeamColor: 0x1d2530,
    steelBeamRoughness: 0.68,
    steelBeamMetalness: 0.48,
    darkTrimColor: 0x131922,
    cableColor: 0x12161d,
    crateOliveColor: 0x222c28,
    crateSlateColor: 0x202731,
    drumColor: 0x262d36,
    drumAccentColor: 0x6e4f21,
    hazardTint: 0xb6bec8,
    catwalkTint: 0x798697,
  },

  /** Spatial layout of the open U-shaped industrial hangar bay (meters, floor at y = -pedestalHeight) */
  layout: {
    floorWidth: 42,
    floorDepth: 32,
    floorCenterX: 3.5,
    floorCenterZ: -2.5,
    backWallZ: -9.4,
    backWallWidth: 38,
    backWallHeight: 7.4,
    backWallCenterX: 3.2,
    leftWallX: -8.6,
    rightWallX: 16.5,
    sideWallDepth: 16.0,
    sideWallCenterZ: -1.8,
    /** Heavy 2-leaf armored blast door centered behind turntable */
    blastDoorWidth: 5.5,
    blastDoorHeight: 3.25,
    blastDoorDepth: 0.56,
    /** Stencil signboard mounted above blast door */
    signWidth: 3.45,
    signHeight: 0.62,
    signY: 3.56,
    signZ: -8.78,
    /** Symmetrical I-beam column rows framing the open U-bay + outer right wing support */
    columnXPositions: [-6.4, 6.4, 12.2] as readonly number[],
    columnZPositions: [-8.5, -3.8, 0.9] as readonly number[],
    columnHeight: 5.4,
    /** Overhead truss girders & gantry crane rail */
    trussY: 4.55,
    gantryRailY: 4.28,
    gantryHoistX: -2.15,
    gantryHoistZ: -3.8,
    /** Mid-high perforated steel grating catwalk with slender handrails */
    catwalkY: 2.52,
    catwalkDepth: 1.05,
    catwalkRailHeight: 0.78,
    /** Turntable beveled hazard collar & 4 perimeter underglow fixtures */
    hazardCollarInnerRadius: 3.25,
    hazardCollarOuterRadius: 3.68,
    hazardCollarHeight: 0.21,
    underglowLightRadius: 3.64,
    underglowLightAnglesDeg: [42, 138, 222, 318] as readonly number[],
  },

  /** Animated recessed industrial ventilation exhaust fans on both sides of the blast door */
  fans: {
    positions: [
      { x: -4.45, y: 1.38, z: -9.28 },
      { x: 4.45, y: 1.38, z: -9.28 },
    ] as readonly Vec3Tuple[],
    radius: 1.04,
    bladeCount: 6,
    rotationSpeedRad: 1.15,
    backlightColor: 0x4b8fd1,
    backlightOpacity: 0.42,
    housingColor: 0x161d26,
    bladeColor: 0x1f2834,
  },

  /** 3-point industrial lighting & turntable underglow (tanks stay crisply separated on dark paint) */
  lights: {
    /** Cool blue rim/kick light from rear-left */
    leftRimColor: 0x5da9e9,
    leftRimIntensity: 1.55,
    leftRimPosition: { x: -6.8, y: 4.2, z: -6.4 } as Vec3Tuple,
    /** Subtle warm amber industrial kick light from rear-right */
    rightRimColor: 0xf59e0b,
    rightRimIntensity: 0.72,
    rightRimPosition: { x: 6.8, y: 3.3, z: -5.8 } as Vec3Tuple,
    /** 4 low perimeter underglow diodes illuminating tank underside & tracks */
    underglowColor: 0x5da9e9,
    underglowIntensity: 1.45,
    underglowDistance: 5.2,
    underglowDecay: 2.0,
    /** Subtle backlit exhaust-fan spill */
    fanSpillColor: 0x4d92d6,
    fanSpillIntensity: 1.1,
    fanSpillDistance: 7.5,
    /** Physical emissive light strips on ceiling & columns */
    ceilingTubeColor: 0xdbeafe,
    leftColumnStripColor: 0x5da9e9,
    rightColumnStripColor: 0xf59e0b,
  },

  /** 3D volumetric light shafts (soft additive GLSL ShaderMaterial cones/trapezoids) */
  volumetricShafts: {
    enabled: true,
    mainOpacity: 0.088,
    sideOpacity: 0.072,
    scrollSpeed: 0.045,
    shafts: [
      {
        /** Primary overhead shaft descending from ceiling gantry onto the turntable */
        color: 0xbfe0ff,
        opacityRole: 'main' as const,
        topRadius: 0.85,
        bottomRadius: 3.55,
        height: 7.6,
        position: { x: 0.0, y: 2.55, z: -0.35 } as Vec3Tuple,
        rotation: { x: 0.05, y: 0, z: 0 } as Vec3Tuple,
      },
      {
        /** Left slanted cool shaft from upper-left vent/skylight across midground */
        color: 0x5da9e9,
        opacityRole: 'side' as const,
        topRadius: 0.55,
        bottomRadius: 2.45,
        height: 7.4,
        position: { x: -4.25, y: 2.25, z: -5.4 } as Vec3Tuple,
        rotation: { x: 0.24, y: 0, z: -0.32 } as Vec3Tuple,
      },
      {
        /** Right slanted subtle shaft balancing depth on the right bay wing */
        color: 0x8bbde8,
        opacityRole: 'side' as const,
        topRadius: 0.52,
        bottomRadius: 2.35,
        height: 7.2,
        position: { x: 4.35, y: 2.2, z: -5.6 } as Vec3Tuple,
        rotation: { x: 0.22, y: 0, z: 0.3 } as Vec3Tuple,
      },
    ] as const,
  },

  /** Lightweight pooled ambient dust motes floating slowly inside hangar light beams */
  dustMotes: {
    enabled: true,
    count: 54,
    color: 0xcbe4ff,
    opacity: 0.42,
    minSizePx: 2.2,
    maxSizePx: 4.8,
    driftSpeed: 0.14,
    boundsMin: { x: -5.4, y: 0.08, z: -7.2 } as Vec3Tuple,
    boundsMax: { x: 5.6, y: 4.35, z: 3.6 } as Vec3Tuple,
  },

  /** Clamped vertical orbit limits (mouse-move parallax & idle breathing disabled by default) */
  cameraMotion: {
    /** Vertical drag pitch limits (keeps camera strictly above floor and below ceiling trusses) */
    minElevationDeg: 10.5,
    maxElevationDeg: 22.5,
    pitchDragSensitivity: 0.065,
    elevationFollowSpeed: 10.0,
    /** Camera stays strictly fixed on pointer hover — orbit only via active left-drag */
    parallaxEnabled: false,
    parallaxMaxOffsetX: 0,
    parallaxMaxOffsetY: 0,
    parallaxLookAtFactor: 0,
    parallaxFollowSpeed: 0,
    breathingAmpX: 0,
    breathingAmpY: 0,
    breathingFreqX: 0,
    breathingFreqY: 0,
  },
} as const;

/**
 * Data-driven styling & spacing config for crisp SVG military tank-tread connectors
 * linking maps (`MapSelectUI`) and campaign stages (`StageSelectUI`).
 */
export const TANK_TREAD_ROUTE_CONFIG = {
  /** Map Selection curved route connecting the 3 map cards (viewBox 1280x620) */
  mapSelect: {
    trackSeparationPx: 14.5,
    treadWidthPx: 10.5,
    treadPitchPx: 14.5,
    endFadeRatio: 0.16,
    activeColor: '#dbe8f8',
    activeAccentColor: '#7cc0ff',
    activeOpacity: 0.68,
    inactiveColor: '#cbd5e1',
    inactiveOpacity: 0.34,
    shadowColor: 'rgba(6, 10, 16, 0.58)',
  },
  /** Stage Selection straight route connecting the 3 hex nodes per map */
  stageSelect: {
    trackSeparationPx: 13.5,
    treadWidthPx: 9.5,
    treadPitchPx: 13.5,
    nodeEndTrimPx: 34,
    endFadeRatio: 0.18,
    selectedOpacity: 0.9,
    unlockedOpacity: 0.68,
    lockedOpacity: 0.25,
    lockedColor: '#94a3b8',
    shadowColor: 'rgba(6, 10, 16, 0.66)',
  },
} as const;

/**
 * Data-driven configuration for the upgraded 3D Pause Screen backdrop (`PauseMapBackdropVisual.ts`):
 * - Real circular map terrain disc (`rung-v02`, `samac-v2`, Moon regolith) with smooth radial alpha fade
 * - Per-map live ambient VFX running independently on `pauseDt` while gameplay remains frozen
 * - Synchronized headlights and biome-tuned surface brightness
 */
export const PAUSE_ENV_CONFIG = {
  /** Must match Pause overlay & scene fog color bit-for-bit so edges vanish seamlessly */
  backgroundColor: 0x070a0f,
  fogDensity: 0.058,

  /** Circular real-map terrain disc beneath the tank (top surface flush at y = 0) */
  ground: {
    radius: 5.4,
    radialSegments: 64,
    textureRepeat: 2.35,
    /** Radial alpha mask (0..1 normalized radius): opaque inside innerRadius, smoothstep to 0 at outerRadius */
    fadeInnerRadiusNorm: 0.44,
    fadeOuterRadiusNorm: 0.96,
    alphaMapSize: 256,
    /** Exact ground brightness per map (Jungle keeps 0.8 = 20% darker ground) */
    surfaceBrightnessByMap: {
      'rung-ram': 0.8,
      'sa-mac': 0.86,
      'mat-trang': 0.84,
    } as Record<MapId, number>,
    /** Fallback albedo tint if a map terrain GLB is unavailable */
    fallbackColorByMap: {
      'rung-ram': 0x2f3b28,
      'sa-mac': 0x9b7e56,
      'mat-trang': 0x5c636e,
    } as Record<MapId, number>,
  },

  /** Per-map ambient VFX kept gently animated during PAUSED state (60 FPS lightweight pools) */
  vfx: {
    /** Jungle (`rung-ram`): warm yellow-green fireflies drifting around the tank */
    jungle: {
      fireflyCount: 30,
      colorCore: 0xd9f99d,
      colorGlow: 0x84cc16,
      minSizePx: 4.5,
      maxSizePx: 9.0,
      opacity: 0.85,
      minRadius: 1.15,
      maxRadius: 4.35,
      minY: 0.25,
      maxY: 2.35,
      driftSpeed: 0.32,
      twinkleSpeed: 2.2,
    },
    /** Moon (`mat-trang`): silvery dust motes + micro-rock specks in zero-gravity float */
    moon: {
      dustCount: 40,
      dustColor: 0xe2e8f0,
      minSizePx: 2.8,
      maxSizePx: 6.0,
      dustOpacity: 0.62,
      rockCount: 12,
      rockColor: 0x9aa4b2,
      minRadius: 1.35,
      maxRadius: 4.45,
      minY: 0.22,
      maxY: 2.55,
      driftSpeed: 0.16,
      tumbleSpeed: 0.55,
    },
    /** Desert (`sa-mac`): delicate wispy sand-wind streaks + fine blowing sand motes */
    desert: {
      ribbonCount: 7,
      ribbonColor: 0xe6c896,
      ribbonOpacity: 0.2,
      ribbonSpeed: 2.4,
      sandMoteCount: 30,
      sandMoteColor: 0xedd3a6,
      minSizePx: 2.2,
      maxSizePx: 4.6,
      sandMoteOpacity: 0.45,
      sandSpeed: 2.1,
      areaHalfX: 4.8,
      minY: 0.15,
      maxY: 2.15,
      areaHalfZ: 4.2,
    },
  },
} as const;

/**
 * Data-driven configuration for Matte-Damp 2.5D Recessed Mud Pits on Jungle (`rung-ram`):
 * - Zero specular white glare (`MeshLambertMaterial`, matte damp earth)
 * - Warm natural forest earth-brown palette harmonized with darkened `rung-v02`
 * - High-res 512x512 4-layer Procedural CanvasTexture (FBM eroded feathered edge,
 *   directional 2.5D inner bank drop-shadow, fine earthy mud grain, sparse dark moss tufts)
 */
export const MUD_DEPTH_CONFIG = {
  /** High-resolution Procedural CanvasTexture size */
  textureSize: 512,
  /** Strictly above terrain peak (y = 0) and below tank tracks (0.055) / mud bubbles */
  mudGroundY: 0.024,
  mudRenderOrder: 1,
  /** Balanced warm earth-brown palette matched to `rung-v02` exposure (after ACES tone mapping) */
  edgeDirtColor: '#8d7552',
  bankLightColor: '#a6875e',
  bankMidColor: '#7e6140',
  bankShadowColor: '#5b4228',
  centerMudColor: '#684c2e',
  deepMireColor: '#553c22',
  /** Refined 2.5D inner drop-shadow strength (clear depth without crushing to black) */
  shadowStrength: 0.38,
  /** Outer organic FBM edge feather width (fraction of normalized SDF) */
  edgeFeather: 0.16,
  /** Sparse ultra-matte dark moss grass tufts along outer rim (zero bright green flash) */
  rimGrass: {
    enabled: true,
    countMin: 4,
    countMax: 6,
    scaleMin: 0.18,
    scaleMax: 0.3,
    baseColorHex: '#2c401a',
    tipColorHex: '#3a5422',
  },
} as const;

export interface MapObstacleDressingTheme {
  /** Multiplicative color tint applied on top of the auto-sampled `.glb` rock color */
  readonly colorTint: number;
  /** Brightness fine-tuning multiplier on top of sampled `.glb` rock color */
  readonly brightnessMultiplier: number;
  /** Per-instance subtle brightness variation (±6% = 0.06) */
  readonly instanceColorJitter: number;
  /** Fallback rock albedo if `.glb` material cannot be sampled */
  readonly fallbackRockColor: number;
  /** Low-poly rock vertex angularity (Moon sharper meteor facets) */
  readonly angularSharpness: number;
  /** Contact AO decal opacity hugging the rock Box3 base */
  readonly contactAoOpacity: number;
  readonly contactAoScalePadding: number;
  /** Embedded medium-small skirt rocks interlocking into the main rock's base */
  readonly skirtRocksMin: number;
  readonly skirtRocksMax: number;
  readonly skirtRadiusRatioMin: number;
  readonly skirtRadiusRatioMax: number;
  readonly skirtRadialMin: number;
  readonly skirtRadialMax: number;
  /** Small scattered pebbles transitioning smoothly onto the floor */
  readonly pebblesMin: number;
  readonly pebblesMax: number;
  readonly pebbleRadiusMin: number;
  readonly pebbleRadiusMax: number;
  readonly pebbleRadialMin: number;
  readonly pebbleRadialMax: number;
  /** Desert-only low wind-swept sand drifts hugging rock base */
  readonly sandDrifts?: {
    readonly countMin: number;
    readonly countMax: number;
    readonly colorTint: number;
    readonly brightnessMultiplier: number;
    readonly fallbackSandColor: number;
    readonly heightScale: number;
  };
  /** Jungle-only 3D low-poly grass & fern tufts tucked into rock base crevices */
  readonly grassTufts?: {
    readonly countMin: number;
    readonly countMax: number;
    readonly scaleMin: number;
    readonly scaleMax: number;
    readonly radialMin: number;
    readonly radialMax: number;
    readonly baseColorHex: string;
    readonly tipColorHex: string;
  };
}

/**
 * Data-driven configuration for `ObstacleDressingBuilder` across all 3 biomes:
 * - Automatically samples real rock `.glb` albedo & roughness/metalness so side rocks & pebbles
 *   blend 100% seamlessly with each obstacle asset (zero physics/hitbox changes, InstancedMesh batched).
 */
export const OBSTACLE_DRESSING_CONFIG = {
  /** Contact AO decal elevation strictly above terrain y = 0 and below track marks (0.055) */
  contactAoGroundY: 0.015,
  contactAoRenderOrder: 1,
  contactAoTextureSize: 128,
  /** Fraction of skirt rock & pebble height buried beneath y = 0 so nothing ever floats */
  skirtRockEmbedRatio: 0.32,
  pebbleEmbedRatio: 0.36,
  byMap: {
    'rung-ram': {
      colorTint: 0xffffff,
      brightnessMultiplier: 0.96,
      instanceColorJitter: 0.06,
      fallbackRockColor: 0x5c6158,
      angularSharpness: 0.2,
      contactAoOpacity: 0.72,
      contactAoScalePadding: 1.32,
      skirtRocksMin: 2,
      skirtRocksMax: 4,
      skirtRadiusRatioMin: 0.24,
      skirtRadiusRatioMax: 0.4,
      skirtRadialMin: 0.72,
      skirtRadialMax: 0.9,
      pebblesMin: 4,
      pebblesMax: 7,
      pebbleRadiusMin: 0.1,
      pebbleRadiusMax: 0.21,
      pebbleRadialMin: 1.0,
      pebbleRadialMax: 1.32,
      grassTufts: {
        countMin: 4,
        countMax: 7,
        scaleMin: 0.28,
        scaleMax: 0.52,
        radialMin: 0.84,
        radialMax: 1.18,
        baseColorHex: '#2c401a',
        tipColorHex: '#3a5422',
      },
    },
    'sa-mac': {
      colorTint: 0xffffff,
      brightnessMultiplier: 0.98,
      instanceColorJitter: 0.06,
      fallbackRockColor: 0x9b7a54,
      angularSharpness: 0.24,
      contactAoOpacity: 0.66,
      contactAoScalePadding: 1.3,
      skirtRocksMin: 2,
      skirtRocksMax: 4,
      skirtRadiusRatioMin: 0.24,
      skirtRadiusRatioMax: 0.4,
      skirtRadialMin: 0.72,
      skirtRadialMax: 0.9,
      pebblesMin: 4,
      pebblesMax: 7,
      pebbleRadiusMin: 0.1,
      pebbleRadiusMax: 0.2,
      pebbleRadialMin: 1.0,
      pebbleRadialMax: 1.32,
      sandDrifts: {
        countMin: 1,
        countMax: 2,
        colorTint: 0xffffff,
        brightnessMultiplier: 0.96,
        fallbackSandColor: 0xb7996b,
        heightScale: 0.24,
      },
    },
    'mat-trang': {
      colorTint: 0xffffff,
      brightnessMultiplier: 0.98,
      instanceColorJitter: 0.06,
      fallbackRockColor: 0x7b838f,
      angularSharpness: 0.3,
      contactAoOpacity: 0.7,
      contactAoScalePadding: 1.3,
      skirtRocksMin: 2,
      skirtRocksMax: 4,
      skirtRadiusRatioMin: 0.23,
      skirtRadiusRatioMax: 0.39,
      skirtRadialMin: 0.72,
      skirtRadialMax: 0.9,
      pebblesMin: 5,
      pebblesMax: 7,
      pebbleRadiusMin: 0.1,
      pebbleRadiusMax: 0.21,
      pebbleRadialMin: 1.0,
      pebbleRadialMax: 1.34,
    },
  } as Record<MapId, MapObstacleDressingTheme>,
} as const;

export interface MapDioramaAssetPlacement {
  readonly assetKey: MapObstacleAssetKey;
  readonly position: Vec3Tuple;
  readonly rotationY: number;
  readonly visualRadius: number;
  readonly castShadow: boolean;
}

export interface MapDioramaBiomeConfig {
  readonly camera: {
    readonly position: Vec3Tuple;
    readonly lookAt: Vec3Tuple;
    readonly fov: number;
  };
  readonly sky: {
    readonly topColor: number;
    readonly horizonColor: number;
    readonly fogNear: number;
    readonly fogFar: number;
    readonly sunHazeColor?: number;
    readonly sunHazeDir?: Vec3Tuple;
    readonly sunHazeStrength?: number;
  };
  readonly ground: {
    readonly size: number;
    readonly centerZ: number;
    readonly textureRepeat: number;
    readonly surfaceBrightness: number;
    readonly fallbackColor: number;
  };
  readonly lights: {
    readonly ambientColor: number;
    readonly ambientIntensity: number;
    readonly hemiSkyColor: number;
    readonly hemiGroundColor: number;
    readonly hemiIntensity: number;
    readonly dirColor: number;
    readonly dirIntensity: number;
    readonly dirPosition: Vec3Tuple;
    readonly rimColor?: number;
    readonly rimIntensity?: number;
    readonly rimPosition?: Vec3Tuple;
  };
  readonly assets: readonly MapDioramaAssetPlacement[];
}

/**
 * Data-driven photographic composition & VFX configuration for the 3 live 3D Map Preview
 * Dioramas (`MapPreviewDiorama.ts`) rendered inside the Map Selection cards via a single
 * shared offscreen `WebGLRenderer`.
 */
export const MAP_PREVIEW_DIORAMA_CONFIG = {
  /** Offscreen render target dimensions (16:10 matching `.map-thumb-frame`) */
  renderWidthCss: 448,
  renderHeightCss: 280,
  maxPixelRatio: 1.5,
  toneMappingExposure: 1.06,
  /** Capped VFX framerate for the 3 small map preview cards (smooth yet 50% lighter on GPU) */
  targetFps: 30,

  byMap: {
    'rung-ram': {
      camera: {
        position: { x: 0.0, y: 2.05, z: 7.5 },
        lookAt: { x: 0.2, y: 0.95, z: -8.5 },
        fov: 40,
      },
      sky: {
        topColor: 0x16241d,
        horizonColor: 0x2b4235,
        fogNear: 11.5,
        fogFar: 44.0,
      },
      ground: {
        size: 88,
        centerZ: -24,
        textureRepeat: 9,
        surfaceBrightness: 0.8,
        fallbackColor: 0x354728,
      },
      lights: {
        ambientColor: 0x8fb89d,
        ambientIntensity: 0.58,
        hemiSkyColor: 0x5c856f,
        hemiGroundColor: 0x26311d,
        hemiIntensity: 0.52,
        dirColor: 0xfff0d4,
        dirIntensity: 1.42,
        dirPosition: { x: 14, y: 18, z: 10 },
      },
      assets: [
        // Foreground-left rock cluster hugging the mud bog edge
        {
          assetKey: 'da-rung-1',
          position: { x: -2.85, y: 0, z: 1.85 },
          rotationY: 0.62,
          visualRadius: 1.65,
          castShadow: true,
        },
        {
          assetKey: 'da-rung-nho-01',
          position: { x: -1.65, y: 0, z: 2.75 },
          rotationY: 1.9,
          visualRadius: 0.82,
          castShadow: true,
        },
        // Midground flanking bushes/rocks framing the sightline to the station
        {
          assetKey: 'bui-cay',
          position: { x: -6.2, y: 0, z: -7.5 },
          rotationY: 0.4,
          visualRadius: 2.1,
          castShadow: false,
        },
        {
          assetKey: 'da-rung-04',
          position: { x: 5.8, y: 0, z: -5.4 },
          rotationY: 2.35,
          visualRadius: 1.75,
          castShadow: true,
        },
        // Distant background-right Asterion Jungle Research Station veiled in forest mist
        {
          assetKey: 'tram-rung',
          position: { x: 3.15, y: 0, z: -14.8 },
          rotationY: -0.58,
          visualRadius: 4.9,
          castShadow: true,
        },
      ],
    },
    'sa-mac': {
      camera: {
        position: { x: 0.0, y: 1.95, z: 7.6 },
        lookAt: { x: 0.25, y: 1.45, z: -8.8 },
        fov: 40,
      },
      sky: {
        topColor: 0x5e4024,
        horizonColor: 0xc99b59,
        fogNear: 13.0,
        fogFar: 52.0,
        sunHazeColor: 0xffdea3,
        sunHazeDir: { x: 0.48, y: 0.16, z: -0.86 },
        sunHazeStrength: 0.42,
      },
      ground: {
        size: 96,
        centerZ: -26,
        textureRepeat: 9,
        surfaceBrightness: 0.92,
        fallbackColor: 0xb08a58,
      },
      lights: {
        ambientColor: 0xe6c391,
        ambientIntensity: 0.56,
        hemiSkyColor: 0xebd1a4,
        hemiGroundColor: 0x6b4c2b,
        hemiIntensity: 0.48,
        dirColor: 0xffebd1,
        dirIntensity: 1.85,
        dirPosition: { x: 18, y: 15, z: 9 },
      },
      assets: [
        // Foreground-left desert boulder formation casting sharp angled shadow
        {
          assetKey: 'da-samac-01',
          position: { x: -2.8, y: 0, z: 2.15 },
          rotationY: 0.85,
          visualRadius: 1.72,
          castShadow: true,
        },
        {
          assetKey: 'da-samac-nho-01',
          position: { x: -1.45, y: 0, z: 2.95 },
          rotationY: 2.15,
          visualRadius: 0.78,
          castShadow: true,
        },
        // Midground flanking desert ridges
        {
          assetKey: 'da-samac-02',
          position: { x: -7.2, y: 0, z: -10.2 },
          rotationY: 1.35,
          visualRadius: 2.4,
          castShadow: false,
        },
        {
          assetKey: 'da-samac-nho-02',
          position: { x: 5.4, y: 0, z: -4.8 },
          rotationY: -0.7,
          visualRadius: 1.15,
          castShadow: true,
        },
        // Distant background-right Desert Tower rising boldly on the hazy horizon
        {
          assetKey: 'thap-samac',
          position: { x: 3.05, y: 0, z: -15.5 },
          rotationY: -0.42,
          visualRadius: 4.5,
          castShadow: true,
        },
      ],
    },
    'mat-trang': {
      camera: {
        position: { x: 0.0, y: 1.8, z: 7.4 },
        lookAt: { x: 0.2, y: 1.65, z: -8.5 },
        fov: 41,
      },
      sky: {
        topColor: 0x050811,
        horizonColor: 0x131d30,
        fogNear: 15.0,
        fogFar: 56.0,
      },
      ground: {
        size: 96,
        centerZ: -26,
        textureRepeat: 9,
        surfaceBrightness: 0.78,
        fallbackColor: 0x626b78,
      },
      lights: {
        ambientColor: 0x8ea4c8,
        ambientIntensity: 0.44,
        hemiSkyColor: 0x7c97c2,
        hemiGroundColor: 0x1b2230,
        hemiIntensity: 0.36,
        dirColor: 0xeef5ff,
        dirIntensity: 1.68,
        dirPosition: { x: 16, y: 20, z: 12 },
        rimColor: 0x7ec4ff,
        rimIntensity: 1.15,
        rimPosition: { x: -12, y: 9, z: -18 },
      },
      assets: [
        // Foreground-left Hero Lunar Rocket framed low-angle against starry cosmos
        {
          assetKey: 'ten-lua-map-mtrang',
          position: { x: -2.45, y: 0, z: 1.55 },
          rotationY: 0.48,
          visualRadius: 1.85,
          castShadow: true,
        },
        {
          assetKey: 'da-mtrang-nho-01',
          position: { x: -1.1, y: 0, z: 2.9 },
          rotationY: 1.2,
          visualRadius: 0.65,
          castShadow: true,
        },
        {
          assetKey: 'da-mtrang-nho-02',
          position: { x: -3.75, y: 0, z: 2.55 },
          rotationY: 2.6,
          visualRadius: 0.72,
          castShadow: true,
        },
        // Far-left lunar boulder balancing horizon depth
        {
          assetKey: 'da-mtrang-03',
          position: { x: -7.0, y: 0, z: -10.5 },
          rotationY: 0.9,
          visualRadius: 2.25,
          castShadow: false,
        },
        // Distant background-right Lunar Research Station catching silver-blue rim light
        {
          assetKey: 'tram-mtrang',
          position: { x: 3.35, y: 0, z: -15.5 },
          rotationY: -0.52,
          visualRadius: 4.8,
          castShadow: true,
        },
      ],
    },
  } as Record<MapId, MapDioramaBiomeConfig>,

  /** Jungle diorama mud pit placement (sweeping diagonally across foreground-to-midground) */
  jungleMudPatch: {
    x: -0.45,
    z: 0.45,
    spanX: 3.7,
    spanZ: 2.5,
    rotationY: -0.32,
  },

  /** Lightweight per-biome animated VFX counts (locked 60 FPS across all 3 cards) */
  vfx: {
    jungle: {
      fireflyCount: 30,
      leafCount: 14,
    },
    desert: {
      ribbonCount: 8,
      sandMoteCount: 40,
    },
    moon: {
      starCount: 130,
      dustCount: 44,
      shootingStarIntervalMin: 3.2,
      shootingStarIntervalMax: 5.8,
    },
  },
} as const;

/**
 * Polynomial EXP curve for leveling up (-30% reduced via `requiredExpMultiplier`, min 1):
 * EXP_required(level) = max(1, round((baseExp + a * level + b * level^2) * requiredExpMultiplier))
 */
export function getRequiredExpForLevel(level: number): number {
  const { baseExp, linearCoeff, quadraticCoeff, requiredExpMultiplier } =
    GAME_CONFIG.exp;
  const raw = baseExp + linearCoeff * level + quadraticCoeff * level * level;
  return Math.max(1, Math.round(raw * requiredExpMultiplier));
}
