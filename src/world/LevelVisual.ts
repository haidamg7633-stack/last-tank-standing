import * as THREE from 'three';
import type { MapId, MapObstacleAssetKey } from '../config/assetsManifest';
import {
  GAME_CONFIG,
  type MapBorderAssetWeight,
  type MapBorderLayerConfig,
} from '../config/gameConfig';
import type { MapObstacleLogic } from '../core/MapObstacleSystem';
import type { AssetLoader } from '../utils/AssetLoader';

interface BorderPlacement {
  readonly assetKey: MapObstacleAssetKey;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotationY: number;
  readonly visualRadius: number;
}

interface InstancedBatchBucket {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material | THREE.Material[];
  readonly matrices: THREE.Matrix4[];
}

function pickWeightedBorderAsset(
  assets: readonly MapBorderAssetWeight[]
): MapBorderAssetWeight | null {
  let total = 0;
  for (let i = 0; i < assets.length; i++) {
    total += assets[i].weight;
  }
  if (total <= 0 || assets.length === 0) {
    return null;
  }
  let roll = Math.random() * total;
  for (let i = 0; i < assets.length; i++) {
    roll -= assets[i].weight;
    if (roll <= 0) {
      return assets[i];
    }
  }
  return assets[assets.length - 1];
}

function getMaterialBatchKey(mat: THREE.Material | THREE.Material[]): string {
  if (Array.isArray(mat)) {
    return mat.map((m) => m.uuid).join(',');
  }
  return mat.uuid;
}

/**
 * Renders the 3D arena environment & read-only map visual layer:
 * - Extended ground plane + seamless under-skirt stretching `visualPadding` beyond
 *   playable bounds on every side so the isometric camera never sees black void at map edges.
 * - Zero perimeter border lines.
 * - Visual-only 2-layer staggered natural map perimeter rendered via `THREE.InstancedMesh`
 *   (grouped by `(geometry, material)` for minimal draw calls and zero physics overhead).
 * - Dynamic 3D map terrain (`samac-v2.glb`, `rung-v02.glb`, `map-mat-trang.glb`) and playable obstacle meshes synchronized
 *   strictly from Logic `MapObstacleLogic[]` coordinates, rotations, and visual radii.
 * - Cleanly disposes all `InstancedMesh` GPU buffers & fallback geometry when exiting or changing maps.
 */
export class LevelVisual {
  public readonly root = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly defaultFloorGroup = new THREE.Group();
  private readonly mapTerrainGroup = new THREE.Group();
  private readonly mapObstaclesGroup = new THREE.Group();
  private readonly obstacleMeshesById = new Map<number, THREE.Object3D>();
  private readonly mapBorderGroup = new THREE.Group();
  private readonly borderInstancedMeshes: THREE.InstancedMesh[] = [];
  private readonly fallbackDisposables: Array<{ dispose: () => void }> = [];

  private readonly underSkirtMaterial: THREE.MeshStandardMaterial;
  private readonly ambientLight: THREE.AmbientLight;
  private readonly directionalLight: THREE.DirectionalLight;
  private readonly lightTarget = new THREE.Object3D();

  // Dynamic Boss Zone dim (-11%) & Boss Phase 2 warm-red tint lerping state
  private readonly baseAmbientColor = new THREE.Color();
  private readonly baseDirColor = new THREE.Color();
  private readonly phase2TintColor = new THREE.Color(
    GAME_CONFIG.visualPolish.battleLighting.phase2TintColor
  );
  private baseAmbientIntensity: number = GAME_CONFIG.world.ambientLightIntensity;
  private baseDirIntensity: number = GAME_CONFIG.world.directionalLightIntensity;
  private zoneDimBlend = 0;
  private sandstormDimBlend = 0;
  private phase2TintBlend = 0;

  // Reusable scratch objects for zero-GC matrix composition
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpWorldMatrix = new THREE.Matrix4();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const { world } = GAME_CONFIG;
    const extendedExtent = (world.arenaHalfSize + world.visualPadding) * 2;

    // 1. Wide matte under-skirt plane well beyond visualPadding so extreme aspect ratios never see void
    const skirtGeometry = new THREE.PlaneGeometry(
      world.underSkirtSize,
      world.underSkirtSize
    );
    this.underSkirtMaterial = new THREE.MeshStandardMaterial({
      color: world.groundColor,
      roughness: 0.96,
      metalness: 0.02,
    });
    const skirtMesh = new THREE.Mesh(skirtGeometry, this.underSkirtMaterial);
    skirtMesh.rotation.x = -Math.PI / 2;
    skirtMesh.position.y = -0.38;
    skirtMesh.receiveShadow = true;
    this.root.add(skirtMesh);

    // 2. Default extended flat ground plane resting precisely at y = 0 (fallback when no 3D terrain)
    const groundGeometry = new THREE.PlaneGeometry(extendedExtent, extendedExtent);
    const groundMaterial = new THREE.MeshStandardMaterial({
      color: world.groundColor,
      roughness: 0.92,
      metalness: 0.05,
    });
    const groundMesh = new THREE.Mesh(groundGeometry, groundMaterial);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = 0;
    groundMesh.receiveShadow = true;
    this.defaultFloorGroup.add(groundMesh);

    // Subtle grid overlay across extended fallback floor
    const gridHelper = new THREE.GridHelper(
      extendedExtent,
      world.gridDivisions,
      world.gridCenterColor,
      world.gridColor
    );
    gridHelper.position.y = 0.006;
    this.defaultFloorGroup.add(gridHelper);
    this.root.add(this.defaultFloorGroup);

    // 3. Dynamic 3D map terrain, playable obstacles, and instanced visual border containers
    this.root.add(this.mapTerrainGroup);
    this.root.add(this.mapObstaclesGroup);
    this.root.add(this.mapBorderGroup);

    // 4. Ambient fill light
    this.ambientLight = new THREE.AmbientLight(
      world.ambientLightColor,
      world.ambientLightIntensity
    );
    this.root.add(this.ambientLight);

    // 5. Soft shadow-casting directional light
    this.directionalLight = new THREE.DirectionalLight(
      world.directionalLightColor,
      world.directionalLightIntensity
    );
    this.directionalLight.position.set(
      world.directionalLightOffset.x,
      world.directionalLightOffset.y,
      world.directionalLightOffset.z
    );
    this.directionalLight.castShadow = true;
    this.directionalLight.shadow.mapSize.set(world.shadowMapSize, world.shadowMapSize);
    this.directionalLight.shadow.bias = -0.0005;

    const bounds = world.shadowCameraBounds;
    this.directionalLight.shadow.camera.left = -bounds;
    this.directionalLight.shadow.camera.right = bounds;
    this.directionalLight.shadow.camera.top = bounds;
    this.directionalLight.shadow.camera.bottom = -bounds;
    this.directionalLight.shadow.camera.near = 2;
    this.directionalLight.shadow.camera.far = 90;

    this.directionalLight.target = this.lightTarget;
    this.root.add(this.directionalLight);
    this.root.add(this.lightTarget);

    scene.add(this.root);
  }

  /**
   * Builds the 3D terrain model (if available for `mapId`), instantiates playable obstacles
   * strictly from Logic, and batches the 2-layer natural perimeter border into `THREE.InstancedMesh`.
   */
  public loadMapVisual(
    mapId: MapId,
    obstacles: readonly MapObstacleLogic[],
    assetLoader: AssetLoader
  ): void {
    this.clearMapVisual();
    this.applyWorldTheme(mapId);

    // 1. Hide flat fallback floor whenever 3D tiled ground (`MapEnvironmentVisual`) has a terrain `.glb`
    this.defaultFloorGroup.visible = !assetLoader.getMapTerrainTemplate(mapId);

    // 2. Instantiate every static playable obstacle from Logic coordinates, rotationY, and visualRadius
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const obstacleVisual =
        assetLoader.createMapObstacleSync(obs.assetKey, obs.visualRadius) ??
        this.createPlaceholderObstacleMesh(obs);
      obstacleVisual.position.set(obs.x, 0, obs.z);
      obstacleVisual.rotation.y = obs.rotationY;
      this.mapObstaclesGroup.add(obstacleVisual);
      this.obstacleMeshesById.set(obs.id, obstacleVisual);
    }

    // 3. Build visual-only 2-layer staggered natural map perimeter using `THREE.InstancedMesh`
    this.buildInstancedBorder(mapId, assetLoader);
  }

  /**
   * Generates organic 2-layer staggered border placements around all 4 edges & 4 corners
   * strictly outside `playableBounds` (`arenaHalfSize`), then batches all instances per
   * `(geometry, material)` pair into `THREE.InstancedMesh` for peak 60 FPS GPU performance.
   */
  private buildInstancedBorder(mapId: MapId, assetLoader: AssetLoader): void {
    const borderCfg = GAME_CONFIG.mapBorder.byMap[mapId];
    if (!borderCfg) {
      return;
    }

    const arenaHalf = GAME_CONFIG.world.arenaHalfSize;
    this.buildBorderLayerInstanced(borderCfg.innerLayer, arenaHalf, assetLoader);
    this.buildBorderLayerInstanced(borderCfg.outerLayer, arenaHalf, assetLoader);
  }

  private buildBorderLayerInstanced(
    layer: MapBorderLayerConfig,
    arenaHalf: number,
    assetLoader: AssetLoader
  ): void {
    if (layer.assets.length === 0 || layer.spacing <= 0) {
      return;
    }

    const placements = this.generateBorderLayerPlacements(layer, arenaHalf);
    if (placements.length === 0) {
      return;
    }

    // Group all border instances by unique `(geometry, material)` pair
    const buckets = new Map<string, InstancedBatchBucket>();

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      const parts = assetLoader.getNormalizedObstacleParts(p.assetKey);
      if (!parts) {
        continue;
      }

      this.tmpPos.set(p.x, p.y, p.z);
      this.tmpQuat.setFromAxisAngle(this.tmpUp, p.rotationY);
      this.tmpScale.setScalar(p.visualRadius);
      this.tmpWorldMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

      for (let j = 0; j < parts.length; j++) {
        const part = parts[j];
        const bucketKey = `${part.geometry.uuid}|${getMaterialBatchKey(part.material)}`;
        let bucket = buckets.get(bucketKey);
        if (!bucket) {
          bucket = {
            geometry: part.geometry,
            material: part.material,
            matrices: [],
          };
          buckets.set(bucketKey, bucket);
        }

        const finalMatrix = new THREE.Matrix4().multiplyMatrices(
          this.tmpWorldMatrix,
          part.normalizedLocalMatrix
        );
        bucket.matrices.push(finalMatrix);
      }
    }

    // Emit one `THREE.InstancedMesh` per unique `(geometry, material)` bucket
    for (const bucket of buckets.values()) {
      const count = bucket.matrices.length;
      if (count === 0) {
        continue;
      }
      const instancedMesh = new THREE.InstancedMesh(
        bucket.geometry,
        bucket.material,
        count
      );
      for (let i = 0; i < count; i++) {
        instancedMesh.setMatrixAt(i, bucket.matrices[i]);
      }
      instancedMesh.instanceMatrix.needsUpdate = true;
      instancedMesh.computeBoundingSphere();
      // Keep full 4-edge ring rendered reliably from every isometric corner
      instancedMesh.frustumCulled = false;
      instancedMesh.castShadow = layer.castShadow;
      instancedMesh.receiveShadow = layer.receiveShadow;

      this.borderInstancedMeshes.push(instancedMesh);
      this.mapBorderGroup.add(instancedMesh);
    }
  }

  private generateBorderLayerPlacements(
    layer: MapBorderLayerConfig,
    arenaHalf: number
  ): BorderPlacement[] {
    const placements: BorderPlacement[] = [];
    const halfLine = arenaHalf + layer.outwardOffset;
    const step = layer.spacing;
    const phaseOffset = layer.staggerPhase * step;
    // Keep inner edge of every border rock safely outside player hull boundary
    const minOuterEdgeClearance = arenaHalf + 1.45;

    const pushPlacement = (
      rawX: number,
      rawZ: number,
      sideX: -1 | 0 | 1,
      sideZ: -1 | 0 | 1
    ): void => {
      const asset = pickWeightedBorderAsset(layer.assets);
      if (!asset) {
        return;
      }
      const scale =
        layer.minScale + Math.random() * (layer.maxScale - layer.minScale);
      const visualRadius = asset.baseRadius * scale;

      let x = rawX;
      let z = rawZ;

      // Guarantee rock footprint never intrudes into the tank's playable zone
      if (sideX !== 0) {
        const minAbsX = minOuterEdgeClearance + visualRadius;
        if (Math.abs(x) < minAbsX) {
          x = sideX * minAbsX;
        }
      }
      if (sideZ !== 0) {
        const minAbsZ = minOuterEdgeClearance + visualRadius;
        if (Math.abs(z) < minAbsZ) {
          z = sideZ * minAbsZ;
        }
      }

      placements.push({
        assetKey: asset.assetKey,
        x,
        y: -layer.groundEmbedY,
        z,
        rotationY: Math.random() * Math.PI * 2,
        visualRadius,
      });
    };

    // North (-Z) and South (+Z) edges spanning corner-to-corner
    const horizontalStart = -halfLine + phaseOffset;
    for (let t = horizontalStart; t <= halfLine + step * 0.15; t += step) {
      const clampedT = Math.max(-halfLine, Math.min(halfLine, t));

      const nx = clampedT + (Math.random() * 2 - 1) * layer.tangentJitter;
      const nz = -halfLine + (Math.random() * 2 - 1) * layer.radialJitter;
      pushPlacement(nx, nz, 0, -1);

      const sx = clampedT + (Math.random() * 2 - 1) * layer.tangentJitter;
      const sz = halfLine + (Math.random() * 2 - 1) * layer.radialJitter;
      pushPlacement(sx, sz, 0, 1);
    }

    // West (-X) and East (+X) edges between corners
    const verticalStart = -halfLine + step * 0.5 + phaseOffset;
    const verticalEnd = halfLine - step * 0.35;
    for (let t = verticalStart; t <= verticalEnd; t += step) {
      const wx = -halfLine + (Math.random() * 2 - 1) * layer.radialJitter;
      const wz = t + (Math.random() * 2 - 1) * layer.tangentJitter;
      pushPlacement(wx, wz, -1, 0);

      const ex = halfLine + (Math.random() * 2 - 1) * layer.radialJitter;
      const ez = t + (Math.random() * 2 - 1) * layer.tangentJitter;
      pushPlacement(ex, ez, 1, 0);
    }

    // Reinforce all 4 corners so staggered outer & inner rings wrap seamlessly with zero corner gap
    const corners: ReadonlyArray<readonly [-1 | 1, -1 | 1]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [cx, cz] = corners[i];
      pushPlacement(
        cx * (halfLine + (Math.random() * 0.8 - 0.2)),
        cz * (halfLine + (Math.random() * 0.8 - 0.2)),
        cx,
        cz
      );
    }

    return placements;
  }

  /**
   * Immediately removes a single destroyed playable obstacle mesh by its Logic ID.
   * Never affects the outer `InstancedMesh` perimeter border (`mapBorderGroup`).
   */
  public removeObstacleById(obstacleId: number): boolean {
    const mesh = this.obstacleMeshesById.get(obstacleId);
    if (!mesh) {
      return false;
    }
    this.mapObstaclesGroup.remove(mesh);
    this.obstacleMeshesById.delete(obstacleId);
    return true;
  }

  /**
   * Removes all active 3D map terrain, playable obstacle meshes, and disposes every
   * `InstancedMesh` GPU instance buffer cleanly (without touching `AssetLoader` shared caches).
   */
  public clearMapVisual(): void {
    while (this.mapTerrainGroup.children.length > 0) {
      this.mapTerrainGroup.remove(this.mapTerrainGroup.children[0]);
    }
    while (this.mapObstaclesGroup.children.length > 0) {
      this.mapObstaclesGroup.remove(this.mapObstaclesGroup.children[0]);
    }
    this.obstacleMeshesById.clear();
    for (let i = 0; i < this.borderInstancedMeshes.length; i++) {
      this.borderInstancedMeshes[i].dispose();
    }
    this.borderInstancedMeshes.length = 0;
    while (this.mapBorderGroup.children.length > 0) {
      this.mapBorderGroup.remove(this.mapBorderGroup.children[0]);
    }
    for (let i = 0; i < this.fallbackDisposables.length; i++) {
      this.fallbackDisposables[i].dispose();
    }
    this.fallbackDisposables.length = 0;
    this.defaultFloorGroup.visible = true;
    this.applyDefaultWorldTheme();
  }

  private applyWorldTheme(mapId: MapId): void {
    const theme = GAME_CONFIG.world.mapThemes[mapId];
    if (!theme) {
      this.applyDefaultWorldTheme();
      return;
    }
    this.scene.background = new THREE.Color(theme.backgroundColor);
    this.underSkirtMaterial.color.setHex(theme.skirtFloorColor);
    this.baseAmbientColor.setHex(theme.ambientLightColor);
    this.baseAmbientIntensity = theme.ambientLightIntensity;
    this.baseDirColor.setHex(theme.directionalLightColor);
    this.baseDirIntensity = theme.directionalLightIntensity;
    this.resetAtmosphereLighting();
  }

  private applyDefaultWorldTheme(): void {
    const { world } = GAME_CONFIG;
    this.scene.background = new THREE.Color(world.backgroundColor);
    this.scene.fog = null;
    this.underSkirtMaterial.color.setHex(world.groundColor);
    this.baseAmbientColor.setHex(world.ambientLightColor);
    this.baseAmbientIntensity = world.ambientLightIntensity;
    this.baseDirColor.setHex(world.directionalLightColor);
    this.baseDirIntensity = world.directionalLightIntensity;
    this.resetAtmosphereLighting();
  }

  /**
   * Immediately restores the active map's clean baseline ambient & directional lighting
   * (called on Restart, Map change, Return to Menu, or map load).
   */
  public resetAtmosphereLighting(): void {
    this.zoneDimBlend = 0;
    this.sandstormDimBlend = 0;
    this.phase2TintBlend = 0;
    this.ambientLight.color.copy(this.baseAmbientColor);
    this.ambientLight.intensity = this.baseAmbientIntensity;
    this.directionalLight.color.copy(this.baseDirColor);
    this.directionalLight.intensity = this.baseDirIntensity;
  }

  /**
   * Smoothly lerps arena lighting across combat & weather phases:
   * - Desert Sandstorm active: dims lights smoothly by ~18% (15%-20%) for overcast sand-choked mood.
   * - 500-kill Red Zone shrink / Boss encounter: dims lights gently by ~11% so the red zone & boss aura pop.
   * - Boss Phase 2 (< 25% HP): shifts ambient/directional tint subtly toward warm red without darkening readability.
   */
  public updateAtmosphereLighting(
    dt: number,
    isZoneActive: boolean,
    isBossPhase2: boolean,
    sandstormIntensity = 0
  ): void {
    const cfg = GAME_CONFIG.visualPolish.battleLighting;
    const stormDimRatio = GAME_CONFIG.visualPolish.desert.screenStormOverlay.stormDimRatio;
    const targetDim = isZoneActive ? 1 : 0;
    const targetStorm = Math.max(0, Math.min(1, sandstormIntensity));
    const targetTint = isBossPhase2 ? 1 : 0;
    const alpha = dt > 0 ? 1 - Math.exp(-cfg.lerpSpeed * dt) : 1;

    const prevDim = this.zoneDimBlend;
    const prevStorm = this.sandstormDimBlend;
    const prevTint = this.phase2TintBlend;
    this.zoneDimBlend += (targetDim - this.zoneDimBlend) * alpha;
    this.sandstormDimBlend += (targetStorm - this.sandstormDimBlend) * alpha;
    this.phase2TintBlend += (targetTint - this.phase2TintBlend) * alpha;
    if (Math.abs(this.zoneDimBlend - targetDim) < 0.001) {
      this.zoneDimBlend = targetDim;
    }
    if (Math.abs(this.sandstormDimBlend - targetStorm) < 0.001) {
      this.sandstormDimBlend = targetStorm;
    }
    if (Math.abs(this.phase2TintBlend - targetTint) < 0.001) {
      this.phase2TintBlend = targetTint;
    }
    if (
      Math.abs(this.zoneDimBlend - prevDim) < 0.0001 &&
      Math.abs(this.sandstormDimBlend - prevStorm) < 0.0001 &&
      Math.abs(this.phase2TintBlend - prevTint) < 0.0001
    ) {
      return;
    }

    const intensityMul =
      (1 - cfg.zoneDimRatio * this.zoneDimBlend) *
      (1 - stormDimRatio * this.sandstormDimBlend);
    this.ambientLight.intensity = this.baseAmbientIntensity * intensityMul;
    this.directionalLight.intensity = this.baseDirIntensity * intensityMul;

    const tintAmt = cfg.phase2TintStrength * this.phase2TintBlend;
    this.ambientLight.color
      .copy(this.baseAmbientColor)
      .lerp(this.phase2TintColor, tintAmt);
    this.directionalLight.color
      .copy(this.baseDirColor)
      .lerp(this.phase2TintColor, tintAmt * 0.72);
  }

  /**
   * Greybox fallback obstacle mesh with pivot strictly at bottom-center (y = 0)
   * if an obstacle `.glb` file fails to load.
   */
  private createPlaceholderObstacleMesh(obs: MapObstacleLogic): THREE.Group {
    const group = new THREE.Group();
    const radius = obs.visualRadius;
    const height = radius * 1.45;
    const geo = new THREE.DodecahedronGeometry(radius, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: GAME_CONFIG.mapObstacles.fallbackColor,
      roughness: 0.88,
      metalness: 0.06,
      flatShading: true,
    });
    this.fallbackDisposables.push(geo, mat);

    const rock = new THREE.Mesh(geo, mat);
    rock.scale.set(1, height / (radius * 2), 1);
    rock.position.y = height * 0.42;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);

    return group;
  }

  /**
   * Keeps the directional shadow frustum centered around the player
   * so shadows remain crisp everywhere on the arena.
   */
  public followTarget(x: number, z: number): void {
    const offset = GAME_CONFIG.world.directionalLightOffset;
    this.lightTarget.position.set(x, 0, z);
    this.directionalLight.position.set(x + offset.x, offset.y, z + offset.z);
  }
}
