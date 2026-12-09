import type { MapId, MapObstacleAssetKey } from '../config/assetsManifest';
import {
  GAME_CONFIG,
  type MapObstacleGenerationConfig,
  type MapObstaclePresetConfig,
} from '../config/gameConfig';
import type { CircleCollider } from './PhysicsSystem';

/**
 * Pure Logic representation of a static map obstacle on the XZ ground plane.
 * Zero Three.js dependencies — `LevelVisual` reads this list to instantiate meshes.
 */
export interface MapObstacleLogic extends CircleCollider {
  readonly id: number;
  readonly assetKey: MapObstacleAssetKey;
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
  readonly scale: number;
  /** Physical XZ collision radius (includes `obstacleColliderPadding` so hull never clips into rock edges) */
  readonly radius: number;
  /** Visual model footprint radius passed to `LevelVisual` / `AssetLoader` */
  readonly visualRadius: number;
  readonly clusterId: number;
}

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randomInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function pickWeightedPreset(
  presets: readonly MapObstaclePresetConfig[],
  usageCounts: Map<MapObstacleAssetKey, number>
): MapObstaclePresetConfig | null {
  let totalWeight = 0;
  const eligible: MapObstaclePresetConfig[] = [];

  for (let i = 0; i < presets.length; i++) {
    const preset = presets[i];
    const used = usageCounts.get(preset.assetKey) ?? 0;
    if (preset.maxCount !== undefined && used >= preset.maxCount) {
      continue;
    }
    eligible.push(preset);
    totalWeight += preset.spawnWeight;
  }

  if (eligible.length === 0 || totalWeight <= 0) {
    return null;
  }

  let roll = Math.random() * totalWeight;
  for (let i = 0; i < eligible.length; i++) {
    roll -= eligible[i].spawnWeight;
    if (roll <= 0) {
      return eligible[i];
    }
  }
  return eligible[eligible.length - 1];
}

function resolveObstacleRadii(
  preset: MapObstaclePresetConfig,
  scale: number,
  playerReferenceSize: number,
  padding: number
): { visualRadius: number; radius: number } {
  const baseVisualRadius =
    preset.playerSizeMultiplier !== undefined
      ? playerReferenceSize * preset.playerSizeMultiplier * 0.5
      : preset.baseRadius;
  const visualRadius = baseVisualRadius * scale;
  const colliderRatio = preset.colliderRadiusRatio ?? 1.0;
  return {
    visualRadius,
    radius: visualRadius * colliderRatio + padding,
  };
}

function canPlaceObstacle(
  x: number,
  z: number,
  radius: number,
  clusterId: number,
  existing: readonly MapObstacleLogic[],
  cfg: MapObstacleGenerationConfig,
  arenaLimit: number,
  minGroupClearance: number
): boolean {
  // 1. Keep strictly inside playable arena bounds with edge margin
  const maxCoord = arenaLimit - radius;
  if (Math.abs(x) > maxCoord || Math.abs(z) > maxCoord) {
    return false;
  }

  // 2. Preserve generous spawn safe zone around (0, 0) (strictly >= 4m minimum)
  const safeSpawnRadius = Math.max(4.0, cfg.spawnSafeRadius);
  const spawnClear = safeSpawnRadius + radius;
  if (x * x + z * z < spawnClear * spawnClear) {
    return false;
  }

  // 3. Enforce spacing vs all previously placed obstacles
  for (let i = 0; i < existing.length; i++) {
    const other = existing[i];
    const dx = x - other.x;
    const dz = z - other.z;
    const distSq = dx * dx + dz * dz;

    const requiredGap =
      other.clusterId === clusterId
        ? cfg.clusterMemberGapMin
        : minGroupClearance;
    const minDist = radius + other.radius + requiredGap;
    if (distSq < minDist * minDist) {
      return false;
    }
  }

  return true;
}

/**
 * Generates a balanced, traversable layout of static obstacles on the XZ plane
 * combining small natural rock clusters and scattered solo landmarks.
 * All parameters are read from `GAME_CONFIG.mapObstacles.byMap[mapId]`.
 */
export function generateMapObstacles(
  mapId: MapId,
  playerReferenceSize = 3.245
): MapObstacleLogic[] {
  const cfg = GAME_CONFIG.mapObstacles.byMap[mapId];
  if (!cfg || cfg.presets.length === 0) {
    return [];
  }

  const arenaLimit = Math.max(
    cfg.spawnSafeRadius + 4,
    GAME_CONFIG.world.arenaHalfSize - cfg.arenaEdgeMargin
  );
  const targetTotal = randomInt(cfg.totalCountMin, cfg.totalCountMax);
  const targetClusterObstacles = Math.round(targetTotal * cfg.clusterRatio);

  const placed: MapObstacleLogic[] = [];
  const usageCounts = new Map<MapObstacleAssetKey, number>();
  let nextId = 1;
  let nextClusterId = 1;

  const padding = GAME_CONFIG.mapObstacles.obstacleColliderPadding;
  // Enforce >= 2.8x Player hull width corridor clearance between obstacle clusters
  const minGroupClearance = Math.max(
    cfg.minClearanceBetweenGroups,
    playerReferenceSize * GAME_CONFIG.mapObstacles.minCorridorPlayerWidthMultiplier
  );
  const layoutStyle = cfg.layoutStyle ?? 'island_clusters';
  const bandAngle = cfg.bandAngleRad ?? 0.52;

  // Phase 1: Biome-specific grouped structures:
  // - `island_clusters` (Jungle): natural 2-3 obstacle islands with tactical corners
  // - `diagonal_bands` (Desert): 2-3 sandstone obstacles aligned along parallel diagonal wind lanes
  // - `scattered` (Moon): targetClusterObstacles === 0 -> skips straight to wide open solos
  let clusteredPlaced = 0;
  let clusterGuard = 0;
  while (clusteredPlaced < targetClusterObstacles && clusterGuard < 40) {
    clusterGuard += 1;
    const clusterId = nextClusterId++;
    const desiredSize = Math.min(
      randomInt(cfg.clusterSizeMin, cfg.clusterSizeMax),
      targetClusterObstacles - clusteredPlaced
    );
    if (desiredSize <= 0) {
      break;
    }

    const anchorPreset = pickWeightedPreset(cfg.presets, usageCounts);
    if (!anchorPreset) {
      break;
    }
    const anchorScale = randomRange(anchorPreset.scaleMin, anchorPreset.scaleMax);
    const { visualRadius: anchorVisualRadius, radius: anchorRadius } =
      resolveObstacleRadii(anchorPreset, anchorScale, playerReferenceSize, padding);

    let anchorObstacle: MapObstacleLogic | null = null;
    for (let attempt = 0; attempt < cfg.maxPlacementAttempts; attempt++) {
      const x = randomRange(-arenaLimit, arenaLimit);
      const z = randomRange(-arenaLimit, arenaLimit);
      if (
        canPlaceObstacle(
          x,
          z,
          anchorRadius,
          clusterId,
          placed,
          cfg,
          arenaLimit,
          minGroupClearance
        )
      ) {
        anchorObstacle = {
          id: nextId++,
          assetKey: anchorPreset.assetKey,
          x,
          z,
          rotationY: Math.random() * Math.PI * 2,
          scale: anchorScale,
          radius: anchorRadius,
          visualRadius: anchorVisualRadius,
          clusterId,
        };
        placed.push(anchorObstacle);
        usageCounts.set(
          anchorPreset.assetKey,
          (usageCounts.get(anchorPreset.assetKey) ?? 0) + 1
        );
        clusteredPlaced += 1;
        break;
      }
    }

    if (!anchorObstacle) {
      continue;
    }

    // Place 1-2 companion obstacles along a diagonal wind ridge (Desert) or organic island cluster (Jungle)
    let chainAnchor = anchorObstacle;
    const bandSign = Math.random() < 0.5 ? 1 : -1;
    for (let memberIdx = 1; memberIdx < desiredSize; memberIdx++) {
      const memberPreset = pickWeightedPreset(cfg.presets, usageCounts);
      if (!memberPreset) {
        break;
      }
      const memberScale = randomRange(memberPreset.scaleMin, memberPreset.scaleMax);
      const { visualRadius: memberVisualRadius, radius: memberRadius } =
        resolveObstacleRadii(memberPreset, memberScale, playerReferenceSize, padding);

      for (let attempt = 0; attempt < cfg.maxPlacementAttempts; attempt++) {
        const angle =
          layoutStyle === 'diagonal_bands'
            ? bandAngle +
              (bandSign < 0 ? Math.PI : 0) +
              (Math.random() - 0.5) * 0.24
            : Math.random() * Math.PI * 2;
        const gap = randomRange(cfg.clusterMemberGapMin, cfg.clusterMemberGapMax);
        const dist = chainAnchor.radius + memberRadius + gap;
        const mx = chainAnchor.x + Math.cos(angle) * dist;
        const mz = chainAnchor.z + Math.sin(angle) * dist;

        if (
          canPlaceObstacle(
            mx,
            mz,
            memberRadius,
            clusterId,
            placed,
            cfg,
            arenaLimit,
            minGroupClearance
          )
        ) {
          const placedMember: MapObstacleLogic = {
            id: nextId++,
            assetKey: memberPreset.assetKey,
            x: mx,
            z: mz,
            rotationY: Math.random() * Math.PI * 2,
            scale: memberScale,
            radius: memberRadius,
            visualRadius: memberVisualRadius,
            clusterId,
          };
          placed.push(placedMember);
          if (layoutStyle === 'diagonal_bands') {
            chainAnchor = placedMember;
          }
          usageCounts.set(
            memberPreset.assetKey,
            (usageCounts.get(memberPreset.assetKey) ?? 0) + 1
          );
          clusteredPlaced += 1;
          break;
        }
      }
    }
  }

  // Phase 2: Scattered solo obstacles filling out remaining arena density
  while (placed.length < targetTotal) {
    const preset = pickWeightedPreset(cfg.presets, usageCounts);
    if (!preset) {
      break;
    }
    const scale = randomRange(preset.scaleMin, preset.scaleMax);
    const { visualRadius, radius } = resolveObstacleRadii(
      preset,
      scale,
      playerReferenceSize,
      padding
    );
    const soloClusterId = nextClusterId++;
    let placedOne = false;

    for (let attempt = 0; attempt < cfg.maxPlacementAttempts; attempt++) {
      const x = randomRange(-arenaLimit, arenaLimit);
      const z = randomRange(-arenaLimit, arenaLimit);
      if (
        canPlaceObstacle(
          x,
          z,
          radius,
          soloClusterId,
          placed,
          cfg,
          arenaLimit,
          minGroupClearance
        )
      ) {
        placed.push({
          id: nextId++,
          assetKey: preset.assetKey,
          x,
          z,
          rotationY: Math.random() * Math.PI * 2,
          scale,
          radius,
          visualRadius,
          clusterId: soloClusterId,
        });
        usageCounts.set(preset.assetKey, (usageCounts.get(preset.assetKey) ?? 0) + 1);
        placedOne = true;
        break;
      }
    }

    if (!placedOne) {
      break;
    }
  }

  return placed;
}
