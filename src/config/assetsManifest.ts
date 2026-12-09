export type EntityAssetKey =
  | 'player'
  | 'enemy'
  | 'rangedEnemy'
  | 'chargerEnemy'
  | 'boss'
  | 'boss2'
  | 'boss3'
  | 'projectile'
  | 'enemyProjectile'
  | 'missile'
  | 'expOrb';

export interface AssetManifestEntry {
  /** Path under public/, e.g. './assets/models/player_full.glb', or null while using procedural mesh */
  path: string | null;
  /** Uniform or per-axis scale [x, y, z] applied after loading the .glb */
  scale: [number, number, number];
  /** Euler rotation offset in radians [x, y, z] to align model forward with +Z */
  rotationOffset: [number, number, number];
  /** Position offset in meters [x, y, z] to align pivot to bottom-center (y = 0) */
  positionOffset: [number, number, number];
}

/**
 * Dictionary mapping entity keys to their .glb asset path and transform offsets.
 * Drop a real .glb file at the configured path under public/assets/models/ and
 * AssetLoader will automatically swap out the greybox placeholder without
 * changing any gameplay logic.
 */
export const ASSETS_MANIFEST: Record<EntityAssetKey, AssetManifestEntry> = {
  player: {
    path: './assets/models/player_full.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  enemy: {
    path: './assets/models/quai-01.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  rangedEnemy: {
    path: './assets/models/quai-02.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  chargerEnemy: {
    path: './assets/models/quai-03.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  boss: {
    path: './assets/models/boss-01.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  boss2: {
    path: './assets/models/boss-02.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  boss3: {
    path: './assets/models/boss-03.glb',
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  projectile: {
    // Set to './assets/models/projectile.glb' once the .glb asset is added
    path: null,
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  enemyProjectile: {
    // Set to './assets/models/enemy_projectile.glb' once the .glb asset is added
    path: null,
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  missile: {
    // Set to './assets/models/missile.glb' once the .glb asset is added
    path: null,
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
  expOrb: {
    // Set to './assets/models/exp_orb.glb' once the .glb asset is added
    path: null,
    scale: [1, 1, 1],
    rotationOffset: [0, 0, 0],
    positionOffset: [0, 0, 0],
  },
};

export type MapId = 'rung-ram' | 'sa-mac' | 'mat-trang';
export type MapBiomeKey = 'forest' | 'desert' | 'moon';

/**
 * 3D map obstacle asset keys scanned from `public/assets/models/maps/`.
 * Naming convention (see RULES.md §7):
 * - Terrain files: `rung-v02.glb`, `samac-v2.glb`, `map-mat-trang.glb`.
 * - Obstacles are grouped by biome keyword: Forest (`rung` + `bui-cay`), Desert (`samac`/`sa-mac`), Moon (`mtrang`/`mat-trang`).
 */
export type MapObstacleAssetKey =
  // Biome 01: Forest (`rung-ram`)
  | 'da-rung-1'
  | 'da-rung-02'
  | 'da-rung-04'
  | 'da-rung-nho-01'
  | 'da-rung-nho-02'
  | 'bui-cay'
  | 'tram-rung'
  // Biome 02: Desert (`sa-mac`)
  | 'da-samac-01'
  | 'da-samac-02'
  | 'da-samac-03'
  | 'da-samac-nho-01'
  | 'da-samac-nho-02'
  | 'thap-samac'
  // Biome 03: Moon (`mat-trang`)
  | 'da-mtrang-03'
  | 'da-mtrang-nho-01'
  | 'da-mtrang-nho-02'
  | 'ten-lua-map-mtrang'
  | 'tram-mtrang';

export interface MapTerrainAssetEntry {
  /** Path under public/, e.g. './assets/models/maps/samac-v2.glb', or null for default floor fallback */
  readonly path: string | null;
  /** Target world XZ span (meters), or 0 to auto-derive `(arenaHalfSize + visualPadding) * 2` */
  readonly targetExtentXZ: number;
  /** Vertical relief scale factor so terrain ripples look sculpted without burying y = 0 tracks/VFX */
  readonly heightScaleY: number;
  /** Normalized height ratio (0 = minY, 1 = maxY) aligned to `y = surfaceOffsetY` so tank & props never float */
  readonly surfaceAlignRatio: number;
  /** Y offset applied after grounding dominant terrain surface to y = 0 */
  readonly surfaceOffsetY: number;
  readonly rotationOffset: [number, number, number];
}

export interface MapObstacleAssetEntry {
  /** Path under public/assets/models/maps/, or null for fallback placeholder */
  readonly path: string | null;
  readonly mapId: MapId;
  /** Visual footprint multiplier relative to Logic collider radius (< 1 prevents hull clipping) */
  readonly visualRadiusMultiplier: number;
  /** Slight downward embed (meters) so obstacle bases stay anchored cleanly into ground */
  readonly groundEmbedY: number;
  /** Cap vertical height-to-diameter ratio so tall pillars/rocks never block isometric camera view */
  readonly maxHeightToDiameterRatio: number;
  readonly rotationOffset: [number, number, number];
}

export interface MapBiomeAssetGroup {
  readonly mapId: MapId;
  readonly terrain: MapTerrainAssetEntry;
  readonly obstacleKeys: readonly MapObstacleAssetKey[];
}

/**
 * Biome-grouped 3D map asset directory (`forest`, `desert`, `moon`).
 */
export const MAP_BIOME_ASSETS: Record<MapBiomeKey, MapBiomeAssetGroup> = {
  forest: {
    mapId: 'rung-ram',
    terrain: {
      path: './assets/models/maps/rung-v02.glb',
      targetExtentXZ: 0,
      heightScaleY: 0.11,
      surfaceAlignRatio: 0.72,
      surfaceOffsetY: -0.02,
      rotationOffset: [0, 0, 0],
    },
    obstacleKeys: [
      'da-rung-1',
      'da-rung-02',
      'da-rung-04',
      'da-rung-nho-01',
      'da-rung-nho-02',
      'bui-cay',
      'tram-rung',
    ],
  },
  desert: {
    mapId: 'sa-mac',
    terrain: {
      path: './assets/models/maps/samac-v2.glb',
      targetExtentXZ: 0,
      heightScaleY: 0.14,
      surfaceAlignRatio: 0.55,
      surfaceOffsetY: -0.02,
      rotationOffset: [0, 0, 0],
    },
    obstacleKeys: [
      'da-samac-01',
      'da-samac-02',
      'da-samac-03',
      'da-samac-nho-01',
      'da-samac-nho-02',
      'thap-samac',
    ],
  },
  moon: {
    mapId: 'mat-trang',
    terrain: {
      path: './assets/models/maps/map-mat-trang.glb',
      targetExtentXZ: 0,
      heightScaleY: 0.14,
      surfaceAlignRatio: 0.68,
      surfaceOffsetY: -0.02,
      rotationOffset: [0, 0, 0],
    },
    obstacleKeys: [
      'da-mtrang-03',
      'da-mtrang-nho-01',
      'da-mtrang-nho-02',
      'ten-lua-map-mtrang',
      'tram-mtrang',
    ],
  },
};

/**
 * 3D terrain manifest per campaign map (`map-...` naming convention).
 */
export const MAP_TERRAIN_MANIFEST: Record<MapId, MapTerrainAssetEntry> = {
  'rung-ram': MAP_BIOME_ASSETS.forest.terrain,
  'sa-mac': MAP_BIOME_ASSETS.desert.terrain,
  'mat-trang': MAP_BIOME_ASSETS.moon.terrain,
};

/**
 * 3D obstacle manifest scanned from `public/assets/models/maps/` across all 3 biomes
 * (`forest` / `rung-ram`, `desert` / `sa-mac`, `moon` / `mat-trang`).
 * Visual footprint sits slightly inside the Logic collider radius (`visualRadiusMultiplier < 1`)
 * so tank chassis edges stop flush against obstacle surfaces without ever sinking inside.
 */
export const MAP_OBSTACLES_MANIFEST: Record<MapObstacleAssetKey, MapObstacleAssetEntry> = {
  // ---- FOREST (`rung-ram`) ----
  'da-rung-1': {
    path: './assets/models/maps/da-rung-1.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.35,
    rotationOffset: [0, 0, 0],
  },
  'da-rung-02': {
    path: './assets/models/maps/da-rung-02.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.25,
    rotationOffset: [0, 0, 0],
  },
  'da-rung-04': {
    path: './assets/models/maps/da-rung-04.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.32,
    rotationOffset: [0, 0, 0],
  },
  'da-rung-nho-01': {
    path: './assets/models/maps/da-rung-nho-01.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.95,
    groundEmbedY: 0.06,
    maxHeightToDiameterRatio: 1.1,
    rotationOffset: [0, 0, 0],
  },
  'da-rung-nho-02': {
    path: './assets/models/maps/da-rung-nho-02.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.95,
    groundEmbedY: 0.05,
    maxHeightToDiameterRatio: 0.95,
    rotationOffset: [0, 0, 0],
  },
  'bui-cay': {
    path: './assets/models/maps/bui-cay.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.06,
    maxHeightToDiameterRatio: 0.85,
    rotationOffset: [0, 0, 0],
  },
  'tram-rung': {
    path: './assets/models/maps/tram-rung.glb',
    mapId: 'rung-ram',
    visualRadiusMultiplier: 0.94,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 0.95,
    rotationOffset: [0, 0, 0],
  },

  // ---- DESERT (`sa-mac`) ----
  'da-samac-01': {
    path: './assets/models/maps/da-samac-01.glb',
    mapId: 'sa-mac',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.35,
    rotationOffset: [0, 0, 0],
  },
  'da-samac-02': {
    path: './assets/models/maps/da-samac-02.glb',
    mapId: 'sa-mac',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.25,
    rotationOffset: [0, 0, 0],
  },
  'da-samac-03': {
    path: './assets/models/maps/da-samac-03.glb',
    mapId: 'sa-mac',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.3,
    rotationOffset: [0, 0, 0],
  },
  'da-samac-nho-01': {
    path: './assets/models/maps/da-samac-nho-01.glb',
    mapId: 'sa-mac',
    visualRadiusMultiplier: 0.95,
    groundEmbedY: 0.06,
    maxHeightToDiameterRatio: 1.1,
    rotationOffset: [0, 0, 0],
  },
  'da-samac-nho-02': {
    path: './assets/models/maps/da-samac-nho-02.glb',
    mapId: 'sa-mac',
    visualRadiusMultiplier: 0.95,
    groundEmbedY: 0.05,
    maxHeightToDiameterRatio: 0.95,
    rotationOffset: [0, 0, 0],
  },
  'thap-samac': {
    path: './assets/models/maps/thap-samac.glb',
    mapId: 'sa-mac',
    visualRadiusMultiplier: 0.94,
    groundEmbedY: 0.12,
    maxHeightToDiameterRatio: 1.45,
    rotationOffset: [0, 0, 0],
  },

  // ---- MOON (`mat-trang`) ----
  'da-mtrang-03': {
    path: './assets/models/maps/da-mtrang-03.glb',
    mapId: 'mat-trang',
    visualRadiusMultiplier: 0.96,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.3,
    rotationOffset: [0, 0, 0],
  },
  'da-mtrang-nho-01': {
    path: './assets/models/maps/da-mtrang-nho-01.glb',
    mapId: 'mat-trang',
    visualRadiusMultiplier: 0.95,
    groundEmbedY: 0.06,
    maxHeightToDiameterRatio: 1.1,
    rotationOffset: [0, 0, 0],
  },
  'da-mtrang-nho-02': {
    path: './assets/models/maps/da-mtrang-nho-02.glb',
    mapId: 'mat-trang',
    visualRadiusMultiplier: 0.95,
    groundEmbedY: 0.05,
    maxHeightToDiameterRatio: 0.95,
    rotationOffset: [0, 0, 0],
  },
  'ten-lua-map-mtrang': {
    path: './assets/models/maps/ten-lua-map-mtrang.glb',
    mapId: 'mat-trang',
    visualRadiusMultiplier: 0.94,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 1.65,
    rotationOffset: [0, 0, 0],
  },
  'tram-mtrang': {
    path: './assets/models/maps/tram-mtrang.glb',
    mapId: 'mat-trang',
    visualRadiusMultiplier: 0.94,
    groundEmbedY: 0.08,
    maxHeightToDiameterRatio: 0.95,
    rotationOffset: [0, 0, 0],
  },
};

/**
 * Thumbnail image paths for the 3 selectable maps in `MAP_SELECT`.
 * Drop map art under `public/assets/textures/maps/` and set its path here
 * (e.g. `'./assets/textures/maps/rung-ram.png'`); `null` renders the built-in
 * tactical top-down SVG terrain preview cleanly without 404 requests.
 */
export const MAP_THUMBNAILS_MANIFEST: Record<MapId, string | null> = {
  'rung-ram': null,
  'sa-mac': null,
  'mat-trang': null,
};

/**
 * UI / 2D texture asset paths under `public/`.
 * Visual components automatically fall back gracefully if an image is missing.
 */
export const UI_ASSETS_MANIFEST = {
  titleLogo: './assets/textures/logo.png',
  // Uploaded UI design assets saved under public/assets/textures/ui/
  btnBasicRef: './assets/textures/ui/btn-basic-ref.png',
  btnBasicHoverRef: './assets/textures/ui/btn-basic-hover-ref.png',
  btnSpecialRef: './assets/textures/ui/btn-special-ref.png',
  btnSpecialHoverRef: './assets/textures/ui/btn-special-hover-ref.png',
  upgradeCardRef: './assets/textures/ui/upgrade-card-ref.png',
  // Clean resolution-independent UI elements derived from the design assets
  btnChevron: './assets/textures/ui/btn-chevron.svg',
  cardReticle: './assets/textures/ui/card-reticle.svg',
  cardTape: './assets/textures/ui/card-tape.svg',
  statArrowUp: './assets/textures/ui/stat-arrow-up.svg',
} as const;

/**
 * Core upgrade icon keys covering all 3 Module branches (`atk-01..03`, `def-01..03`, `spd-01..03`)
 * and all 8 Stat upgrade lines.
 */
export type UpgradeIconAssetKey =
  | 'branch-atk'
  | 'branch-def'
  | 'branch-spd'
  | 'stat-damage'
  | 'stat-multishot'
  | 'stat-range'
  | 'stat-hp'
  | 'stat-shield'
  | 'stat-shield-cd'
  | 'stat-speed'
  | 'stat-pickup';

/**
 * Single source of truth for upgrade icon texture files under `public/assets/textures/icons/`.
 * Set an entry to `null` if its texture file has not been added yet so the UI falls back
 * directly to its inline vector icon without issuing a 404 network request.
 */
export const UPGRADE_ICONS_MANIFEST: Record<UpgradeIconAssetKey, string | null> = {
  // 3 main Module branches (reused across Tier I, II, III: atk-01..03, def-01..03, spd-01..03)
  'branch-atk': './assets/textures/icons/hoa-luc.png',
  'branch-def': './assets/textures/icons/thiet-giap.png',
  'branch-spd': './assets/textures/icons/xung-kich.png',

  // 8 secondary Stat upgrade lines
  'stat-damage': './assets/textures/icons/tang-sat-thuong.png',
  'stat-multishot': './assets/textures/icons/them-duong-dan.png',
  'stat-range': './assets/textures/icons/tang-tam-ban.png',
  'stat-hp': './assets/textures/icons/them-mau.png',
  // Fallback SVG until a dedicated PNG for Virtual Shield is placed in public/assets/textures/icons/
  'stat-shield': null,
  'stat-shield-cd': './assets/textures/icons/hoi-giap-nhanh.png',
  'stat-speed': './assets/textures/icons/toc-do-chay.png',
  'stat-pickup': './assets/textures/icons/tang-tam-nhat.png',
};

/**
 * BGM track keys:
 * - `'main'`: plays exclusively in Garage, Map Select, and Stage Select screens.
 * - `MapId` (`'rung-ram' | 'sa-mac' | 'mat-trang'`): plays during matches on the corresponding map.
 */
export type BgmTrackKey = 'main' | MapId;

/**
 * Single source of truth for BGM audio files under `public/assets/audio/` (relative `./assets/...` paths
 * compatible with Vite dev server and itch.io / relative-base static web builds).
 */
export const BGM_ASSETS_MANIFEST: Record<BgmTrackKey, string> = {
  main: './assets/audio/main-bgm.m4a',
  'rung-ram': './assets/audio/bgm-rung.m4a',
  'sa-mac': './assets/audio/bgm-samac.m4a',
  'mat-trang': './assets/audio/bgm-mtrang.m4a',
};

/**
 * Character expression keys for DialogueUI portrait switching (`Tiến sĩ Hoàng`).
 */
export type CharacterExpression = 'vui-1' | 'vui-2' | 'nghiem-tuc' | 'tuc-gian';

/**
 * Relative-path manifest (`./assets/...`) for character portrait textures under `public/assets/textures/`,
 * compatible with both Vite dev server and relative-base static web builds.
 */
export const DIALOGUE_PORTRAIT_MANIFEST: Record<CharacterExpression, string> = {
  'vui-1': './assets/textures/vui-1.png',
  'vui-2': './assets/textures/vui-2.png',
  'nghiem-tuc': './assets/textures/nghiem-tuc.png',
  'tuc-gian': './assets/textures/tuc-gian.png',
};

export const DIALOGUE_UI_ASSETS = {
  btnChevron: './assets/textures/ui/btn-chevron.svg',
} as const;
