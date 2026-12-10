import * as THREE from 'three';
import {
  GLTFLoader,
  type GLTFLoaderPlugin,
  type GLTFParser,
} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  ASSETS_MANIFEST,
  MAP_OBSTACLES_MANIFEST,
  MAP_TERRAIN_MANIFEST,
  type AssetManifestEntry,
  type EntityAssetKey,
  type MapId,
  type MapObstacleAssetKey,
} from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';

export interface NormalizedModelMetrics {
  readonly uniformScale: number;
  readonly offset: readonly [number, number, number];
  readonly width: number;
  readonly height: number;
  readonly length: number;
}

export interface InstancedObstaclePart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material | THREE.Material[];
  /** Baked matrix placing this sub-mesh in unit-radius space (radius = 1m, bottom at y = 0, centered on XZ) */
  readonly normalizedLocalMatrix: THREE.Matrix4;
}

interface RawBoxMetrics {
  readonly centerX: number;
  readonly centerZ: number;
  readonly minY: number;
  readonly maxY: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

const MODULE_PREFIX_RE = /^(atk|def|spd)-0[123]/i;
const COLOR_PREFIX_RE = /^m-/i;

const GLTF_MAG_FILTERS: Record<number, THREE.MagnificationTextureFilter> = {
  9728: THREE.NearestFilter,
  9729: THREE.LinearFilter,
};

const GLTF_MIN_FILTERS: Record<number, THREE.MinificationTextureFilter> = {
  9728: THREE.NearestFilter,
  9729: THREE.LinearFilter,
  9984: THREE.NearestMipmapNearestFilter,
  9985: THREE.LinearMipmapNearestFilter,
  9986: THREE.NearestMipmapLinearFilter,
  9987: THREE.LinearMipmapLinearFilter,
};

const GLTF_WRAPPINGS: Record<number, THREE.Wrapping> = {
  33071: THREE.ClampToEdgeWrapping,
  33648: THREE.MirroredRepeatWrapping,
  10497: THREE.RepeatWrapping,
};

async function decodeEmbeddedImageBlob(
  blob: Blob
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
    } catch {
      // Fall through to HTMLImageElement decoder below
    }
  }

  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

/**
 * Custom GLTFLoader plugin that decodes embedded binary GLB image bufferViews directly via
 * `createImageBitmap(blob)` (with `HTMLImageElement` fallback), completely bypassing Three.js
 * `ImageBitmapLoader`'s redundant `URL.createObjectURL` -> `fetch(blob:...)` roundtrip which
 * intermittently fails with `TypeError: Failed to fetch` in Chromium on large (>10MB) PNGs
 * such as `samac-v2.glb` (`Image_0` 11.6MB, `Normal` 24.4MB).
 */
function createDirectBufferImagePlugin(parser: GLTFParser): GLTFLoaderPlugin {
  const sourceTextureCache = new Map<number, Promise<THREE.Texture>>();

  return {
    name: 'DIRECT_BUFFER_IMAGE_DECODER',
    loadTexture(textureIndex: number): Promise<THREE.Texture> | null {
      const json = parser.json;
      const textureDef = json.textures?.[textureIndex];
      if (!textureDef || textureDef.source === undefined) {
        return null;
      }
      if (
        textureDef.extensions &&
        (textureDef.extensions.KHR_texture_basisu ||
          textureDef.extensions.EXT_texture_webp ||
          textureDef.extensions.EXT_texture_avif)
      ) {
        return null;
      }

      const sourceIndex: number = textureDef.source;
      const sourceDef = json.images?.[sourceIndex];
      if (!sourceDef || sourceDef.bufferView === undefined) {
        return null;
      }

      let basePromise = sourceTextureCache.get(sourceIndex);
      if (!basePromise) {
        basePromise = (
          parser.getDependency('bufferView', sourceDef.bufferView) as Promise<ArrayBuffer>
        ).then(async (bufferView) => {
          const blob = new Blob([bufferView], {
            type: sourceDef.mimeType || 'image/png',
          });
          const decoded = await decodeEmbeddedImageBlob(blob);
          const tex = new THREE.Texture(decoded);
          tex.needsUpdate = true;
          tex.userData.mimeType = sourceDef.mimeType || 'image/png';
          return tex;
        });
        sourceTextureCache.set(sourceIndex, basePromise);
      }

      return basePromise.then((baseTex) => {
        const texture = baseTex.clone();
        texture.flipY = false;
        texture.name = textureDef.name || sourceDef.name || '';

        const sampler =
          textureDef.sampler !== undefined
            ? json.samplers?.[textureDef.sampler]
            : undefined;
        texture.magFilter =
          (sampler?.magFilter !== undefined
            ? GLTF_MAG_FILTERS[sampler.magFilter]
            : undefined) ?? THREE.LinearFilter;
        texture.minFilter =
          (sampler?.minFilter !== undefined
            ? GLTF_MIN_FILTERS[sampler.minFilter]
            : undefined) ?? THREE.LinearMipmapLinearFilter;
        texture.wrapS =
          (sampler?.wrapS !== undefined ? GLTF_WRAPPINGS[sampler.wrapS] : undefined) ??
          THREE.RepeatWrapping;
        texture.wrapT =
          (sampler?.wrapT !== undefined ? GLTF_WRAPPINGS[sampler.wrapT] : undefined) ??
          THREE.RepeatWrapping;
        texture.generateMipmaps =
          texture.minFilter !== THREE.NearestFilter &&
          texture.minFilter !== THREE.LinearFilter;
        texture.needsUpdate = true;

        parser.associations.set(texture, { textures: textureIndex });
        return texture;
      });
    },
  };
}

/**
 * Loads .glb models defined in assetsManifest.ts using Three.js GLTFLoader.
 * Preloads each .glb once, normalizes enemy models against the real Player
 * base hull bounding box (0.5x / 0.6x / 0.75x) with bottom strictly at y = 0,
 * and efficiently clones instances for every spawned entity.
 */
export class AssetLoader {
  private readonly gltfLoader = new GLTFLoader();

  constructor() {
    this.gltfLoader.register(createDirectBufferImagePlugin);
  }
  /** Cached parsed model templates; null indicates the file is not present yet */
  private readonly templateCache = new Map<EntityAssetKey, THREE.Group | null>();
  /** Precomputed Player-relative scale & grounded pivot offsets for enemy & boss models */
  private readonly normalizedMetrics = new Map<EntityAssetKey, NormalizedModelMetrics>();
  /** Measured visible base bounding-box max dimension of `player_full.glb` (1.0 reference) */
  private playerReferenceSize = 3.245;
  /** In-flight loading promises so repeated requests share a single fetch */
  private readonly pendingLoads = new Map<EntityAssetKey, Promise<THREE.Group | null>>();

  /** On-demand cached 3D terrain & obstacle templates + measured bounding boxes per map */
  private readonly mapTerrainCache = new Map<MapId, THREE.Group | null>();
  private readonly mapTerrainMetrics = new Map<MapId, RawBoxMetrics>();
  private readonly pendingTerrainLoads = new Map<MapId, Promise<THREE.Group | null>>();

  private readonly mapObstacleCache = new Map<MapObstacleAssetKey, THREE.Group | null>();
  private readonly mapObstacleMetrics = new Map<MapObstacleAssetKey, RawBoxMetrics>();
  private readonly mapObstacleInstancedParts = new Map<
    MapObstacleAssetKey,
    readonly InstancedObstaclePart[]
  >();
  private readonly pendingObstacleLoads = new Map<
    MapObstacleAssetKey,
    Promise<THREE.Group | null>
  >();

  /**
   * Pre-checks and caches every entry in ASSETS_MANIFEST once at startup,
   * then computes Player-relative scale & ground alignment for all enemy models.
   */
  public async preloadAll(): Promise<void> {
    const keys = Object.keys(ASSETS_MANIFEST) as EntityAssetKey[];
    await Promise.all(keys.map((key) => this.loadTemplate(key)));
    this.computeEnemyNormalization();
  }

  /**
   * Loads the configured .glb model for `key`, or returns the fallback placeholder
   * mesh if the asset is not available yet.
   */
  public async loadModel(
    key: EntityAssetKey,
    createPlaceholder: () => THREE.Object3D
  ): Promise<THREE.Object3D> {
    const template = await this.loadTemplate(key);
    if (template) {
      return this.instantiateFromTemplate(template, ASSETS_MANIFEST[key]);
    }
    return createPlaceholder();
  }

  /**
   * Synchronous helper for mid-frame spawns (e.g. player, projectiles):
   * uses the preloaded .glb template if available, otherwise returns the placeholder.
   */
  public createModelSync(
    key: EntityAssetKey,
    createPlaceholder: () => THREE.Object3D
  ): THREE.Object3D {
    const cached = this.templateCache.get(key);
    if (cached) {
      return this.instantiateFromTemplate(cached, ASSETS_MANIFEST[key]);
    }
    return createPlaceholder();
  }

  /**
   * Instantiates a preloaded .glb model using its Player-normalized scale & grounded
   * bottom-center pivot (`y = 0`), with zero primitive placeholder geometry.
   */
  public createNormalizedModelSync(key: EntityAssetKey): THREE.Group {
    const wrapper = new THREE.Group();
    const cached = this.templateCache.get(key);
    if (!cached) {
      console.warn(`[AssetLoader] Preloaded 3D model missing for "${key}".`);
      return wrapper;
    }

    const entry = ASSETS_MANIFEST[key];
    const metrics = this.normalizedMetrics.get(key);
    const clone = cached.clone(true);

    clone.rotation.set(
      entry.rotationOffset[0],
      entry.rotationOffset[1],
      entry.rotationOffset[2]
    );

    if (metrics) {
      clone.scale.setScalar(metrics.uniformScale);
      clone.position.set(
        metrics.offset[0] + entry.positionOffset[0],
        metrics.offset[1] + entry.positionOffset[1],
        metrics.offset[2] + entry.positionOffset[2]
      );
    } else {
      clone.scale.set(entry.scale[0], entry.scale[1], entry.scale[2]);
      clone.position.set(
        entry.positionOffset[0],
        entry.positionOffset[1],
        entry.positionOffset[2]
      );
    }

    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    wrapper.add(clone);
    return wrapper;
  }

  /**
   * Returns exact post-normalization world dimensions (meters) for an enemy or boss asset.
   */
  public getNormalizedMetrics(key: EntityAssetKey): NormalizedModelMetrics | null {
    return this.normalizedMetrics.get(key) ?? null;
  }

  /**
   * Returns the measured visible base bounding-box max dimension of `player_full.glb` (1.0x reference).
   */
  public getPlayerReferenceSize(): number {
    return this.playerReferenceSize;
  }

  /**
   * Preloads & caches the 3D terrain model, all obstacle `.glb` models, and the map's Boss `.glb`
   * in parallel, emitting normalized progress (`0..1`) via optional `onProgress` callback.
   * Never rejects — missing or invalid files fall back cleanly to `null`.
   */
  public async preloadMapAssets(
    mapId: MapId,
    onProgress?: (progress01: number, phase: 'terrain' | 'assets' | 'weapons') => void
  ): Promise<void> {
    const obstacleKeys = (
      Object.keys(MAP_OBSTACLES_MANIFEST) as MapObstacleAssetKey[]
    ).filter((key) => MAP_OBSTACLES_MANIFEST[key].mapId === mapId);
    const bossAssetKey = GAME_CONFIG.boss.variantsByMap[mapId]?.assetKey ?? 'boss';

    // Weighted progress: terrain GLB (45%), obstacle GLBs (40%), boss GLB (15%)
    const terrainWeight = 0.45;
    const obsTotalWeight = 0.4;
    const bossWeight = 0.15;
    const singleObsWeight =
      obstacleKeys.length > 0 ? obsTotalWeight / obstacleKeys.length : 0;

    let completed = 0;
    let terrainDone = false;
    const emit = (): void => {
      const clamped = Math.max(0, Math.min(0.95, completed));
      const phase: 'terrain' | 'assets' | 'weapons' = !terrainDone
        ? 'terrain'
        : clamped < 0.82
          ? 'assets'
          : 'weapons';
      onProgress?.(clamped, phase);
    };

    emit();

    const terrainPromise = this.loadMapTerrainTemplate(mapId).finally(() => {
      terrainDone = true;
      completed += terrainWeight;
      emit();
    });

    const obstaclePromises = obstacleKeys.map((key) =>
      this.loadMapObstacleTemplate(key).finally(() => {
        completed += singleObsWeight;
        emit();
      })
    );

    const bossPromise = this.loadTemplate(bossAssetKey).finally(() => {
      completed += bossWeight;
      emit();
    });

    await Promise.all([terrainPromise, ...obstaclePromises, bossPromise]);

    if (!this.normalizedMetrics.has(bossAssetKey)) {
      this.computeEnemyNormalization();
    }
    onProgress?.(0.96, 'weapons');
  }

  /** Returns the preloaded raw entity `.glb` template group for `key`, or `null` if unavailable */
  public getEntityTemplate(key: EntityAssetKey): THREE.Group | null {
    return this.templateCache.get(key) ?? null;
  }

  /** Returns the preloaded raw map obstacle `.glb` template group for `key`, or `null` if unavailable */
  public getMapObstacleTemplate(key: MapObstacleAssetKey): THREE.Group | null {
    return this.mapObstacleCache.get(key) ?? null;
  }

  /** Returns the preloaded raw 3D terrain `.glb` template group for `mapId`, or `null` if unavailable */
  public getMapTerrainTemplate(mapId: MapId): THREE.Group | null {
    return this.mapTerrainCache.get(mapId) ?? null;
  }

  /** Lazily loads & caches a single map terrain `.glb` (deduplicated with `preloadMapAssets`) */
  public async ensureMapTerrainLoaded(mapId: MapId): Promise<THREE.Group | null> {
    if (!this.mapTerrainCache.has(mapId)) {
      await this.loadMapTerrainTemplate(mapId);
    }
    return this.mapTerrainCache.get(mapId) ?? null;
  }

  /** Lazily loads & caches a single map obstacle `.glb` (deduplicated with `preloadMapAssets`) */
  public async ensureMapObstacleLoaded(key: MapObstacleAssetKey): Promise<boolean> {
    if (!this.mapObstacleCache.has(key)) {
      await this.loadMapObstacleTemplate(key);
    }
    return this.mapObstacleCache.has(key);
  }

  /**
   * Instantiates the preloaded 3D terrain for `mapId`, scaled cleanly across the arena
   * and grounded so its upper surface aligns with `surfaceOffsetY` (near `y = 0`).
   * Returns `null` if no terrain model is configured or loading failed.
   */
  public createMapTerrainSync(mapId: MapId): THREE.Group | null {
    const template = this.mapTerrainCache.get(mapId);
    const metrics = this.mapTerrainMetrics.get(mapId);
    if (!template || !metrics) {
      return null;
    }

    const entry = MAP_TERRAIN_MANIFEST[mapId];
    const wrapper = new THREE.Group();
    const clone = template.clone(true);

    const rawSpanXZ = Math.max(metrics.sizeX, metrics.sizeZ, 0.001);
    const biomePadding =
      GAME_CONFIG.world.mapThemes[mapId]?.visualPadding ??
      GAME_CONFIG.world.visualPadding;
    const targetExtentXZ =
      entry.targetExtentXZ > 0
        ? entry.targetExtentXZ
        : (GAME_CONFIG.world.arenaHalfSize + biomePadding) * 2;
    const scaleXZ = targetExtentXZ / rawSpanXZ;
    const scaleY = entry.heightScaleY;

    clone.rotation.set(
      entry.rotationOffset[0],
      entry.rotationOffset[1],
      entry.rotationOffset[2]
    );
    clone.scale.set(scaleXZ, scaleY, scaleXZ);
    const alignY =
      metrics.minY + (metrics.maxY - metrics.minY) * entry.surfaceAlignRatio;
    clone.position.set(
      -metrics.centerX * scaleXZ,
      -alignY * scaleY + entry.surfaceOffsetY,
      -metrics.centerZ * scaleXZ
    );

    const texTuning = GAME_CONFIG.world.mapThemes[mapId]?.terrainTexture;
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = false;
        child.receiveShadow = true;

        const configureMaterial = (sourceMat: THREE.Material): THREE.Material => {
          const mat = sourceMat.clone();
          if (
            mat instanceof THREE.MeshStandardMaterial ||
            mat instanceof THREE.MeshPhysicalMaterial
          ) {
            const pbrMaps: Array<{ tex: THREE.Texture | null; isColor: boolean }> = [
              { tex: mat.map, isColor: true },
              { tex: mat.normalMap, isColor: false },
              { tex: mat.roughnessMap, isColor: false },
              { tex: mat.metalnessMap, isColor: false },
              { tex: mat.aoMap, isColor: false },
            ];
            for (let i = 0; i < pbrMaps.length; i++) {
              const { tex, isColor } = pbrMaps[i];
              if (!tex) {
                continue;
              }
              if (isColor) {
                tex.colorSpace = THREE.SRGBColorSpace;
              }
              if (texTuning) {
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
                tex.repeat.set(texTuning.repeat[0], texTuning.repeat[1]);
                tex.anisotropy = texTuning.anisotropy;
              }
              tex.needsUpdate = true;
            }
          }
          return mat;
        };

        if (Array.isArray(child.material)) {
          child.material = child.material.map(configureMaterial);
        } else if (child.material) {
          child.material = configureMaterial(child.material);
        }
      }
    });

    wrapper.add(clone);
    return wrapper;
  }

  /**
   * Instantiates a preloaded map obstacle scaled so its horizontal footprint matches
   * `targetRadius` from Logic, with its bottom strictly grounded at `y = -groundEmbedY`.
   * Returns `null` if the model is unavailable (caller uses fallback placeholder).
   */
  public createMapObstacleSync(
    key: MapObstacleAssetKey,
    targetRadius: number
  ): THREE.Group | null {
    const template = this.mapObstacleCache.get(key);
    const metrics = this.mapObstacleMetrics.get(key);
    if (!template || !metrics) {
      return null;
    }

    const entry = MAP_OBSTACLES_MANIFEST[key];
    const wrapper = new THREE.Group();
    const clone = template.clone(true);

    const rawFootprintRadius = Math.max(metrics.sizeX, metrics.sizeZ, 0.001) * 0.5;
    const desiredVisualRadius = targetRadius * entry.visualRadiusMultiplier;
    const scaleXZ = desiredVisualRadius / rawFootprintRadius;

    // Cap vertical scale gently so ultra-tall rocks/pillars stay balanced in isometric view
    const maxAllowedHeight =
      desiredVisualRadius * 2 * entry.maxHeightToDiameterRatio;
    const rawHeight = Math.max(metrics.sizeY, 0.001);
    const scaleY = Math.min(scaleXZ, maxAllowedHeight / rawHeight);

    clone.rotation.set(
      entry.rotationOffset[0],
      entry.rotationOffset[1],
      entry.rotationOffset[2]
    );
    clone.scale.set(scaleXZ, scaleY, scaleXZ);
    clone.position.set(
      -metrics.centerX * scaleXZ,
      -metrics.minY * scaleY - entry.groundEmbedY,
      -metrics.centerZ * scaleXZ
    );

    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    wrapper.add(clone);
    return wrapper;
  }

  /**
   * Extracts cached sub-mesh `(geometry, material, normalizedLocalMatrix)` parts in unit-radius
   * grounded space (`radius = 1m`, `bottom = y 0`, XZ centered) so `LevelVisual` can batch
   * hundreds of perimeter border obstacles into minimal `THREE.InstancedMesh` draw calls.
   */
  public getNormalizedObstacleParts(
    key: MapObstacleAssetKey
  ): readonly InstancedObstaclePart[] | null {
    const cachedParts = this.mapObstacleInstancedParts.get(key);
    if (cachedParts) {
      return cachedParts;
    }

    const template = this.mapObstacleCache.get(key);
    const metrics = this.mapObstacleMetrics.get(key);
    if (!template || !metrics) {
      return null;
    }

    const entry = MAP_OBSTACLES_MANIFEST[key];
    const probeRoot = new THREE.Group();
    const clone = template.clone(true);

    const rawFootprintRadius = Math.max(metrics.sizeX, metrics.sizeZ, 0.001) * 0.5;
    const scaleXZ = 1 / rawFootprintRadius;
    const maxAllowedHeight = 2 * entry.maxHeightToDiameterRatio;
    const rawHeight = Math.max(metrics.sizeY, 0.001);
    const scaleY = Math.min(scaleXZ, maxAllowedHeight / rawHeight);

    clone.rotation.set(
      entry.rotationOffset[0],
      entry.rotationOffset[1],
      entry.rotationOffset[2]
    );
    clone.scale.set(scaleXZ, scaleY, scaleXZ);
    clone.position.set(
      -metrics.centerX * scaleXZ,
      -metrics.minY * scaleY,
      -metrics.centerZ * scaleXZ
    );

    probeRoot.add(clone);
    probeRoot.updateMatrixWorld(true);

    const parts: InstancedObstaclePart[] = [];
    probeRoot.traverse((child) => {
      if (child instanceof THREE.Mesh && child.geometry && child.material) {
        parts.push({
          geometry: child.geometry,
          material: child.material,
          normalizedLocalMatrix: child.matrixWorld.clone(),
        });
      }
    });

    if (parts.length === 0) {
      return null;
    }

    this.mapObstacleInstancedParts.set(key, parts);
    return parts;
  }

  private measureGroupBox(
    template: THREE.Group,
    rotationOffset: readonly [number, number, number]
  ): RawBoxMetrics | null {
    const probe = template.clone(true);
    probe.rotation.set(rotationOffset[0], rotationOffset[1], rotationOffset[2]);
    probe.scale.set(1, 1, 1);
    probe.position.set(0, 0, 0);
    probe.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(probe);
    if (box.isEmpty()) {
      return null;
    }

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    return {
      centerX: center.x,
      centerZ: center.z,
      minY: box.min.y,
      maxY: box.max.y,
      sizeX: size.x,
      sizeY: size.y,
      sizeZ: size.z,
    };
  }

  private async loadMapTerrainTemplate(mapId: MapId): Promise<THREE.Group | null> {
    if (this.mapTerrainCache.has(mapId)) {
      return this.mapTerrainCache.get(mapId) ?? null;
    }
    const existing = this.pendingTerrainLoads.get(mapId);
    if (existing) {
      return existing;
    }

    const entry = MAP_TERRAIN_MANIFEST[mapId];
    const loadPromise = this.fetchAndParseGlbPath(entry.path)
      .then((group) => {
        if (group) {
          const metrics = this.measureGroupBox(group, entry.rotationOffset);
          if (metrics) {
            this.mapTerrainMetrics.set(mapId, metrics);
            this.mapTerrainCache.set(mapId, group);
          } else {
            this.mapTerrainCache.set(mapId, null);
          }
        } else {
          this.mapTerrainCache.set(mapId, null);
        }
        this.pendingTerrainLoads.delete(mapId);
        return this.mapTerrainCache.get(mapId) ?? null;
      })
      .catch((err) => {
        console.warn(`[AssetLoader] Failed to load map terrain "${mapId}":`, err);
        this.mapTerrainCache.set(mapId, null);
        this.pendingTerrainLoads.delete(mapId);
        return null;
      });

    this.pendingTerrainLoads.set(mapId, loadPromise);
    return loadPromise;
  }

  private async loadMapObstacleTemplate(
    key: MapObstacleAssetKey
  ): Promise<THREE.Group | null> {
    if (this.mapObstacleCache.has(key)) {
      return this.mapObstacleCache.get(key) ?? null;
    }
    const existing = this.pendingObstacleLoads.get(key);
    if (existing) {
      return existing;
    }

    const entry = MAP_OBSTACLES_MANIFEST[key];
    const loadPromise = this.fetchAndParseGlbPath(entry.path)
      .then((group) => {
        if (group) {
          const metrics = this.measureGroupBox(group, entry.rotationOffset);
          if (metrics) {
            this.mapObstacleMetrics.set(key, metrics);
            this.mapObstacleCache.set(key, group);
          } else {
            this.mapObstacleCache.set(key, null);
          }
        } else {
          this.mapObstacleCache.set(key, null);
        }
        this.pendingObstacleLoads.delete(key);
        return this.mapObstacleCache.get(key) ?? null;
      })
      .catch((err) => {
        console.warn(`[AssetLoader] Failed to load map obstacle "${key}":`, err);
        this.mapObstacleCache.set(key, null);
        this.pendingObstacleLoads.delete(key);
        return null;
      });

    this.pendingObstacleLoads.set(key, loadPromise);
    return loadPromise;
  }

  private computeEnemyNormalization(): void {
    const playerRefSize = this.measurePlayerReferenceSize();
    this.playerReferenceSize = playerRefSize;

    const targets: ReadonlyArray<{ key: EntityAssetKey; ratio: number }> = [
      { key: 'enemy', ratio: GAME_CONFIG.enemy.scaleRatioToPlayer },
      { key: 'rangedEnemy', ratio: GAME_CONFIG.rangedEnemy.scaleRatioToPlayer },
      { key: 'chargerEnemy', ratio: GAME_CONFIG.chargerEnemy.scaleRatioToPlayer },
      { key: 'boss', ratio: GAME_CONFIG.boss.scaleRatioToPlayer },
      { key: 'boss2', ratio: GAME_CONFIG.boss.scaleRatioToPlayer },
      { key: 'boss3', ratio: GAME_CONFIG.boss.scaleRatioToPlayer },
    ];

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();

    for (const { key, ratio } of targets) {
      const template = this.templateCache.get(key);
      if (!template) {
        continue;
      }

      const entry = ASSETS_MANIFEST[key];
      const probe = template.clone(true);
      probe.rotation.set(
        entry.rotationOffset[0],
        entry.rotationOffset[1],
        entry.rotationOffset[2]
      );
      probe.scale.set(1, 1, 1);
      probe.position.set(0, 0, 0);
      probe.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(probe);
      if (box.isEmpty()) {
        continue;
      }

      box.getSize(size);
      box.getCenter(center);

      const rawMaxDim = Math.max(size.x, size.y, size.z, 0.001);
      const uniformScale = (playerRefSize * ratio) / rawMaxDim;

      this.normalizedMetrics.set(key, {
        uniformScale,
        offset: [
          -center.x * uniformScale,
          -box.min.y * uniformScale,
          -center.z * uniformScale,
        ],
        width: size.x * uniformScale,
        height: size.y * uniformScale,
        length: size.z * uniformScale,
      });
    }
  }

  /**
   * Measures the visible default base chassis of `player_full.glb` (excluding hidden
   * upgrade modules `atk/def/spd` and inactive paint color variants) as the 1.0 reference scale.
   */
  private measurePlayerReferenceSize(): number {
    const playerTemplate = this.templateCache.get('player');
    if (!playerTemplate) {
      return 3.245;
    }

    const defaultColor = GAME_CONFIG.defaultSettings.tankColor.toLowerCase();
    const probe = playerTemplate.clone(true);
    probe.updateMatrixWorld(true);

    const box = new THREE.Box3();
    const meshBox = new THREE.Box3();

    const visit = (node: THREE.Object3D, hiddenByAncestor: boolean): void => {
      const lower = (node.name || '').toLowerCase();
      const isHiddenBranch =
        hiddenByAncestor ||
        MODULE_PREFIX_RE.test(lower) ||
        (COLOR_PREFIX_RE.test(lower) && !lower.startsWith(defaultColor));
      if (isHiddenBranch) {
        return;
      }

      if (node instanceof THREE.Mesh && node.geometry) {
        node.geometry.computeBoundingBox();
        if (node.geometry.boundingBox) {
          meshBox.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
          box.union(meshBox);
        }
      }

      for (let i = 0; i < node.children.length; i++) {
        visit(node.children[i], false);
      }
    };

    visit(probe, false);
    if (box.isEmpty()) {
      return 3.245;
    }

    const size = new THREE.Vector3();
    box.getSize(size);
    return Math.max(size.x, size.y, size.z, 1);
  }

  private async loadTemplate(key: EntityAssetKey): Promise<THREE.Group | null> {
    if (this.templateCache.has(key)) {
      return this.templateCache.get(key) ?? null;
    }

    const existingPromise = this.pendingLoads.get(key);
    if (existingPromise) {
      return existingPromise;
    }

    const entry = ASSETS_MANIFEST[key];
    const loadPromise = this.fetchAndParseGlb(entry)
      .then((group) => {
        this.templateCache.set(key, group);
        this.pendingLoads.delete(key);
        return group;
      })
      .catch(() => {
        this.templateCache.set(key, null);
        this.pendingLoads.delete(key);
        return null;
      });

    this.pendingLoads.set(key, loadPromise);
    return loadPromise;
  }

  private async fetchAndParseGlb(entry: AssetManifestEntry): Promise<THREE.Group | null> {
    return this.fetchAndParseGlbPath(entry.path);
  }

  private async fetchAndParseGlbPath(path: string | null): Promise<THREE.Group | null> {
    if (!path) {
      return null;
    }

    const response = await fetch(path);
    if (!response.ok) {
      return null;
    }

    // Guard against Vite SPA HTML fallback returning 200 OK for missing static files
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      return null;
    }

    const buffer = await response.arrayBuffer();
    if (!this.isValidGltfBuffer(buffer)) {
      return null;
    }

    const gltf = await this.gltfLoader.parseAsync(buffer, '');
    return gltf.scene;
  }

  private isValidGltfBuffer(buffer: ArrayBuffer): boolean {
    if (buffer.byteLength < 4) {
      return false;
    }
    const header = new Uint8Array(buffer, 0, 4);
    // Binary GLB magic header: 'g', 'l', 'T', 'F' (0x67, 0x6C, 0x54, 0x46)
    const isGlb =
      header[0] === 0x67 &&
      header[1] === 0x6c &&
      header[2] === 0x54 &&
      header[3] === 0x46;

    // JSON .gltf starts with '{' (0x7B) or whitespace before '{'
    const isGltfJson = header[0] === 0x7b;
    return isGlb || isGltfJson;
  }

  private instantiateFromTemplate(
    template: THREE.Group,
    entry: AssetManifestEntry
  ): THREE.Group {
    const wrapper = new THREE.Group();
    const clone = template.clone(true);

    clone.scale.set(entry.scale[0], entry.scale[1], entry.scale[2]);
    clone.rotation.set(
      entry.rotationOffset[0],
      entry.rotationOffset[1],
      entry.rotationOffset[2]
    );
    clone.position.set(
      entry.positionOffset[0],
      entry.positionOffset[1],
      entry.positionOffset[2]
    );

    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    wrapper.add(clone);
    return wrapper;
  }
}
