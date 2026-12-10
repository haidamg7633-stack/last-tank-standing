import * as THREE from 'three';
import {
  ASSETS_MANIFEST,
  BGM_ASSETS_MANIFEST,
  DIALOGUE_PORTRAIT_MANIFEST,
  MAP_OBSTACLES_MANIFEST,
  UI_ASSETS_MANIFEST,
  UPGRADE_ICONS_MANIFEST,
  type BgmTrackKey,
  type CharacterExpression,
  type EntityAssetKey,
  type MapId,
  type MapObstacleAssetKey,
} from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';
import type { BgmManager } from '../audio/BgmManager';
import type { SfxManager, SfxSampleKey } from '../audio/SfxManager';
import { AssetLoader } from '../utils/AssetLoader';

export type ProceduralTextureKey =
  | 'garage:concrete-map'
  | 'garage:concrete-roughness'
  | 'garage:steel-map'
  | 'garage:hazard-map'
  | 'garage:grating-map'
  | 'garage:sign-map'
  | 'mud:organic_pool'
  | 'mud:elongated_trench'
  | 'mud:kidney_bog'
  | 'mud:twin_lobe'
  | 'mud:diorama'
  | 'dust:plume-atlas'
  | 'dust:grit-atlas'
  | 'pause:radial-alpha'
  | 'contact:ao';

export interface ProceduralWarmupEntry {
  readonly key: ProceduralTextureKey;
  readonly build: () => THREE.CanvasTexture;
}

export interface DisposableWithUserData {
  dispose: () => void;
  userData?: Record<string, unknown>;
}

/**
 * Yields one browser animation frame so heavy CPU/GPU boot steps (CanvasTexture
 * generation, shader compilation, diorama pre-render) never freeze the loading bar.
 */
export function yieldAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'undefined') {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/**
 * Marks a Three.js `Texture` as owned by the global `AssetManager` cache so
 * scene/map cleanup passes will NEVER dispose its underlying GPU texture.
 */
export function markCachedTexture<T extends THREE.Texture>(tex: T): T {
  tex.userData = { ...(tex.userData ?? {}), isCachedAsset: true };
  return tex;
}

/**
 * Marks a Three.js `BufferGeometry` as owned by the global `AssetManager` cache.
 */
export function markCachedGeometry<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData = { ...(geo.userData ?? {}), isCachedAsset: true };
  return geo;
}

/**
 * Traverses a loaded `.glb` template `Object3D` and marks every shared `BufferGeometry`
 * and `THREE.Texture` with `userData.isCachedAsset = true` to guarantee zero black-screen
 * texture loss across map switches, restarts, and Pause/Garage transitions.
 */
export function markCachedAssetTree(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return;
    }
    if (child.geometry) {
      markCachedGeometry(child.geometry);
    }
    const mats = Array.isArray(child.material)
      ? child.material
      : child.material
        ? [child.material]
        : [];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m) continue;
      if (
        m instanceof THREE.MeshStandardMaterial ||
        m instanceof THREE.MeshPhysicalMaterial
      ) {
        if (m.map) markCachedTexture(m.map);
        if (m.normalMap) markCachedTexture(m.normalMap);
        if (m.roughnessMap) markCachedTexture(m.roughnessMap);
        if (m.metalnessMap) markCachedTexture(m.metalnessMap);
        if (m.aoMap) markCachedTexture(m.aoMap);
        if (m.emissiveMap) markCachedTexture(m.emissiveMap);
        if (m.alphaMap) markCachedTexture(m.alphaMap);
      } else if (m instanceof THREE.MeshBasicMaterial || m instanceof THREE.MeshLambertMaterial) {
        if (m.map) markCachedTexture(m.map);
        if (m.alphaMap) markCachedTexture(m.alphaMap);
      }
    }
  });
}

/**
 * Cache-safe disposal helper:
 * - Disposes local match/preview resources (`InstancedMesh`, cloned materials, dynamic buffers).
 * - NEVER disposes shared `BufferGeometry` or `THREE.Texture` instances tagged `userData.isCachedAsset = true`.
 */
export function safeDisposeResource(
  resource: DisposableWithUserData | null | undefined
): void {
  if (!resource) {
    return;
  }
  if (resource.userData && resource.userData.isCachedAsset === true) {
    return;
  }
  resource.dispose();
}

function collectObjectTextures(root: THREE.Object3D, out: Set<THREE.Texture>): void {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.material) {
      return;
    }
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (
        m instanceof THREE.MeshStandardMaterial ||
        m instanceof THREE.MeshPhysicalMaterial
      ) {
        if (m.map) out.add(m.map);
        if (m.normalMap) out.add(m.normalMap);
        if (m.roughnessMap) out.add(m.roughnessMap);
        if (m.metalnessMap) out.add(m.metalnessMap);
        if (m.aoMap) out.add(m.aoMap);
        if (m.emissiveMap) out.add(m.emissiveMap);
        if (m.alphaMap) out.add(m.alphaMap);
      } else if (
        m instanceof THREE.MeshBasicMaterial ||
        m instanceof THREE.MeshLambertMaterial
      ) {
        if (m.map) out.add(m.map);
        if (m.alphaMap) out.add(m.alphaMap);
      }
    }
  });
}

function preloadImageElement(url: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => resolve(img))
          .catch(() => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Centralized Singleton Asset Cache (`AssetManager`):
 * - Loads every `.glb` model, terrain surface, 2D portrait/UI image, procedural `CanvasTexture`,
 *   and SFX/BGM audio buffer ONCE during Boot Loading.
 * - Tags all shared `BufferGeometry` and `THREE.Texture` instances with `userData.isCachedAsset = true`
 *   so switching maps, pausing, or restarting NEVER disposes cached GPU assets or re-fetches over the network.
 */
export class AssetManager {
  private static instance: AssetManager | null = null;

  public readonly loader = new AssetLoader();

  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly proceduralCache = new Map<ProceduralTextureKey, THREE.CanvasTexture>();
  private readonly portraitCache = new Map<CharacterExpression, HTMLImageElement>();
  private readonly uiImageCache = new Map<string, HTMLImageElement>();
  private readonly audioBufferCache = new Map<SfxSampleKey, ArrayBuffer>();

  private modelsPreloaded = false;
  private texturesPreloaded = false;
  private audioPreloaded = false;

  private constructor() {}

  public static getInstance(): AssetManager {
    if (!AssetManager.instance) {
      AssetManager.instance = new AssetManager();
    }
    return AssetManager.instance;
  }

  public get isFullyPreloaded(): boolean {
    return this.modelsPreloaded && this.texturesPreloaded && this.audioPreloaded;
  }

  // ============================================================================
  // PHASE 1 (0% -> 35%): PRELOAD ALL 3D `.glb` MODELS (ENTITIES + MAPS + PROPS)
  // ============================================================================

  public async preloadAll3DModels(
    onProgress?: (progress01: number) => void
  ): Promise<void> {
    if (this.modelsPreloaded) {
      onProgress?.(1);
      return;
    }

    const entityKeys = Object.keys(ASSETS_MANIFEST) as EntityAssetKey[];
    const obstacleKeys = Object.keys(MAP_OBSTACLES_MANIFEST) as MapObstacleAssetKey[];
    const terrainMapIds: readonly MapId[] = ['rung-ram', 'sa-mac', 'mat-trang'];

    // Weight distribution: entities (30%), obstacles (40%), heavy terrain GLBs (30%)
    const entityWeight = 0.3;
    const obsWeight = 0.4;
    const terrainWeight = 0.3;
    let progress = 0;

    onProgress?.(0.02);

    // 1. Preload all entity models (Player, Enemies, Bosses 1..3)
    await this.loader.preloadAll();
    for (let i = 0; i < entityKeys.length; i++) {
      const tpl = this.loader.getEntityTemplate(entityKeys[i]);
      if (tpl) {
        markCachedAssetTree(tpl);
      }
    }
    progress = entityWeight;
    onProgress?.(progress);
    await yieldAnimationFrame();

    // 2. Preload all 18 obstacle `.glb` models in gentle batches of 4 so the progress bar glides smoothly
    const batchSize = 4;
    const obsStep = obstacleKeys.length > 0 ? obsWeight / obstacleKeys.length : 0;
    for (let i = 0; i < obstacleKeys.length; i += batchSize) {
      const slice = obstacleKeys.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (key) => {
          await this.loader.ensureMapObstacleLoaded(key);
          const tpl = this.loader.getMapObstacleTemplate(key);
          if (tpl) {
            markCachedAssetTree(tpl);
          }
          progress = Math.min(entityWeight + obsWeight, progress + obsStep);
          onProgress?.(progress);
        })
      );
      await yieldAnimationFrame();
    }

    // 3. Preload the 3 heavy terrain `.glb` models sequentially (keeps peak memory smooth)
    const terrainStep = terrainWeight / terrainMapIds.length;
    for (let i = 0; i < terrainMapIds.length; i++) {
      const mapId = terrainMapIds[i];
      const tpl = await this.loader.ensureMapTerrainLoaded(mapId);
      if (tpl) {
        markCachedAssetTree(tpl);
        // Index primary terrain albedo into textureCache for instant lookups
        tpl.traverse((ch) => {
          if (ch instanceof THREE.Mesh && ch.material) {
            const mats = Array.isArray(ch.material) ? ch.material : [ch.material];
            for (let m = 0; m < mats.length; m++) {
              const mat = mats[m];
              if (
                (mat instanceof THREE.MeshStandardMaterial ||
                  mat instanceof THREE.MeshPhysicalMaterial) &&
                mat.map &&
                !this.textureCache.has(`terrain:${mapId}`)
              ) {
                this.textureCache.set(`terrain:${mapId}`, markCachedTexture(mat.map));
              }
            }
          }
        });
      }
      progress = Math.min(1, progress + terrainStep);
      onProgress?.(progress);
      await yieldAnimationFrame();
    }

    this.modelsPreloaded = true;
    onProgress?.(1);
  }

  // ============================================================================
  // PHASE 2 (35% -> 60%): PRELOAD 2D PORTRAITS/UI IMAGES & PROCEDURAL CANVASES
  // ============================================================================

  public async preloadTexturesAndProceduralAssets(
    proceduralEntries: readonly ProceduralWarmupEntry[],
    onProgress?: (progress01: number) => void
  ): Promise<void> {
    if (this.texturesPreloaded) {
      onProgress?.(1);
      return;
    }

    const expressions = Object.keys(DIALOGUE_PORTRAIT_MANIFEST) as CharacterExpression[];
    const uiUrls: string[] = [];
    const uiManifestValues = Object.values(UI_ASSETS_MANIFEST);
    for (let i = 0; i < uiManifestValues.length; i++) {
      uiUrls.push(uiManifestValues[i]);
    }
    const iconValues = Object.values(UPGRADE_ICONS_MANIFEST);
    for (let i = 0; i < iconValues.length; i++) {
      const u = iconValues[i];
      if (u) uiUrls.push(u);
    }

    const totalUnits =
      expressions.length + uiUrls.length + proceduralEntries.length;
    let doneUnits = 0;
    const bump = (): void => {
      doneUnits += 1;
      onProgress?.(Math.min(1, doneUnits / Math.max(1, totalUnits)));
    };

    // 1. Preload all 4 character expression portraits into RAM
    await Promise.all(
      expressions.map(async (expr) => {
        if (!this.portraitCache.has(expr)) {
          const img = await preloadImageElement(DIALOGUE_PORTRAIT_MANIFEST[expr]);
          if (img) {
            this.portraitCache.set(expr, img);
          }
        }
        bump();
      })
    );
    await yieldAnimationFrame();

    // 2. Preload UI textures, title logo & upgrade icons
    await Promise.all(
      uiUrls.map(async (url) => {
        if (!this.uiImageCache.has(url)) {
          const img = await preloadImageElement(url);
          if (img) {
            this.uiImageCache.set(url, img);
          }
        }
        bump();
      })
    );
    await yieldAnimationFrame();

    // 3. Build & cache every Procedural CanvasTexture one-by-one with animation-frame yields
    for (let i = 0; i < proceduralEntries.length; i++) {
      const entry = proceduralEntries[i];
      if (!this.proceduralCache.has(entry.key)) {
        const tex = markCachedTexture(entry.build());
        this.proceduralCache.set(entry.key, tex);
        this.textureCache.set(entry.key, tex);
      }
      bump();
      // Yield every 2 procedural canvases (or immediately after heavy 512px mud/concrete textures)
      if (i % 2 === 1 || entry.key.startsWith('mud:') || entry.key.startsWith('garage:')) {
        await yieldAnimationFrame();
      }
    }

    this.texturesPreloaded = true;
    onProgress?.(1);
  }

  // ============================================================================
  // PHASE 3 (60% -> 75%): PRELOAD ALL 10+ SFX ARRAYBUFFERS & 4 BGM TRACKS
  // ============================================================================

  public async preloadAudioAssets(
    sfx: SfxManager,
    bgm: BgmManager,
    onProgress?: (progress01: number) => void
  ): Promise<void> {
    if (this.audioPreloaded) {
      onProgress?.(1);
      return;
    }

    const sfxManifest = GAME_CONFIG.audioEngine.sfxManifest;
    const sfxKeys = Object.keys(sfxManifest) as SfxSampleKey[];
    const bgmKeys = Object.keys(BGM_ASSETS_MANIFEST) as BgmTrackKey[];
    const totalUnits = sfxKeys.length + bgmKeys.length;
    let doneUnits = 0;

    const bump = (): void => {
      doneUnits += 1;
      onProgress?.(Math.min(1, doneUnits / Math.max(1, totalUnits)));
    };

    // 1. Fetch binary ArrayBuffers for all SFX samples in parallel (respecting Autoplay Policy:
    //    AudioContext decoding happens lazily on first user gesture with zero network wait)
    if (typeof fetch !== 'undefined') {
      await Promise.allSettled(
        sfxKeys.map(async (key) => {
          if (!this.audioBufferCache.has(key)) {
            try {
              const resp = await fetch(sfxManifest[key].path);
              if (resp.ok) {
                const bytes = await resp.arrayBuffer();
                this.audioBufferCache.set(key, bytes);
              }
            } catch {
              // Graceful fallback to procedural SFX
            }
          }
          bump();
        })
      );
    } else {
      doneUnits += sfxKeys.length;
      onProgress?.(doneUnits / Math.max(1, totalUnits));
    }

    sfx.hydratePreloadedSamples(this.audioBufferCache);
    await yieldAnimationFrame();

    // 2. Initiate non-blocking metadata/buffer preload for all BGM tracks
    for (let i = 0; i < bgmKeys.length; i++) {
      bgm.preloadTrack(bgmKeys[i]);
      bump();
    }
    await yieldAnimationFrame();

    this.audioPreloaded = true;
    onProgress?.(1);
  }

  // ============================================================================
  // INSTANT IN-RAM ASSET ACCESSORS (ZERO NETWORK REQUESTS AFTER BOOT)
  // ============================================================================

  /**
   * Returns a fresh cloned `THREE.Group` for an entity or map obstacle directly from RAM.
   * For obstacles, pass `targetRadius` to apply Logic-synced footprint scaling.
   */
  public getModelClone(
    key: EntityAssetKey | MapObstacleAssetKey,
    targetRadius?: number
  ): THREE.Group | null {
    if (key in MAP_OBSTACLES_MANIFEST) {
      const obsKey = key as MapObstacleAssetKey;
      if (targetRadius !== undefined) {
        return this.loader.createMapObstacleSync(obsKey, targetRadius);
      }
      const tpl = this.loader.getMapObstacleTemplate(obsKey);
      return tpl ? tpl.clone(true) : null;
    }

    const entityKey = key as EntityAssetKey;
    const tpl = this.loader.getEntityTemplate(entityKey);
    return tpl ? tpl.clone(true) : null;
  }

  public getTerrainTemplate(mapId: MapId): THREE.Group | null {
    return this.loader.getMapTerrainTemplate(mapId);
  }

  public getTexture(key: string): THREE.Texture | null {
    return this.textureCache.get(key) ?? null;
  }

  public getProceduralTexture(key: ProceduralTextureKey): THREE.CanvasTexture | null {
    return this.proceduralCache.get(key) ?? null;
  }

  public getOrCreateProceduralTexture(
    key: ProceduralTextureKey,
    factory: () => THREE.CanvasTexture
  ): THREE.CanvasTexture {
    const existing = this.proceduralCache.get(key);
    if (existing) {
      return existing;
    }
    const created = markCachedTexture(factory());
    this.proceduralCache.set(key, created);
    this.textureCache.set(key, created);
    return created;
  }

  public getPortrait(expression: CharacterExpression): HTMLImageElement | null {
    return this.portraitCache.get(expression) ?? null;
  }

  public getAudioBuffer(key: SfxSampleKey): ArrayBuffer | null {
    return this.audioBufferCache.get(key) ?? null;
  }

  /**
   * Collects priority shared textures (all procedural canvases, Player chassis textures,
   * and all 3 map terrain surfaces) for non-blocking `renderer.initTexture(tex)` VRAM upload
   * during Boot Phase 4 without stalling slower GPUs on 4K boss maps.
   */
  public getAllCachedTexturesForGpuWarmup(): THREE.Texture[] {
    const unique = new Set<THREE.Texture>();

    this.proceduralCache.forEach((tex) => unique.add(tex));
    this.textureCache.forEach((tex) => unique.add(tex));

    const playerTpl = this.loader.getEntityTemplate('player');
    if (playerTpl) collectObjectTextures(playerTpl, unique);

    const mapIds: readonly MapId[] = ['rung-ram', 'sa-mac', 'mat-trang'];
    for (let i = 0; i < mapIds.length; i++) {
      const tpl = this.loader.getMapTerrainTemplate(mapIds[i]);
      if (tpl) collectObjectTextures(tpl, unique);
    }

    return Array.from(unique);
  }
}
