import * as THREE from 'three';
import type { MapId, MapObstacleAssetKey } from '../config/assetsManifest';
import {
  MAP_GROUND_TILING_CONFIG,
  OBSTACLE_DRESSING_CONFIG,
} from '../config/gameConfig';
import type { MapObstacleLogic } from '../core/MapObstacleSystem';
import { AssetManager, safeDisposeResource } from '../core/AssetManager';
import type { AssetLoader } from '../utils/AssetLoader';

interface SampledRockProfile {
  readonly color: THREE.Color;
  readonly roughness: number;
  readonly metalness: number;
  /** Real measured normalized XZ half-extents of the `.glb` rock footprint (unit-radius space) */
  readonly halfX: number;
  readonly halfZ: number;
}

interface ObstacleInstanceRefs {
  readonly aoIndices: number[];
  readonly skirtIndices: number[];
  readonly pebbleIndices: number[];
  readonly grassIndices: number[];
  readonly sandIndices: number[];
}

function seededHash(x: number, z: number, salt: number): number {
  let h =
    Math.imul(Math.round(x * 100), 374761393) ^
    Math.imul(Math.round(z * 100), 668265263) ^
    Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Samples the real average sRGB albedo color of a Three.js `Texture` by drawing it onto a
 * tiny `16x16` offscreen canvas, returning a linear `THREE.Color` (or null if unreadable).
 */
export function sampleTextureAverageColor(
  texture: THREE.Texture | null | undefined
): THREE.Color | null {
  const image = texture?.image as CanvasImageSource | undefined;
  if (!image) {
    return null;
  }

  try {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }

    ctx.drawImage(image, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 128) {
        continue;
      }
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count += 1;
    }

    if (count === 0) {
      return null;
    }

    const r = rSum / (count * 255);
    const g = gSum / (count * 255);
    const b = bSum / (count * 255);
    return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  } catch {
    return null;
  }
}

/**
 * Extracts the real average terrain ground color (including `surfaceBrightness`) from a loaded map `.glb`.
 */
export function sampleTerrainSurfaceColor(
  mapId: MapId,
  terrainTemplate: THREE.Object3D | null,
  fallbackHex: number
): THREE.Color {
  const brightness = MAP_GROUND_TILING_CONFIG[mapId]?.surfaceBrightness ?? 1.0;
  const brightCol = new THREE.Color().setRGB(
    brightness,
    brightness,
    brightness,
    THREE.SRGBColorSpace
  );

  let foundMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
  if (terrainTemplate) {
    terrainTemplate.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.material) {
        return;
      }
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (
          m instanceof THREE.MeshStandardMaterial ||
          m instanceof THREE.MeshPhysicalMaterial
        ) {
          if (!foundMat || (!foundMat.map && m.map)) {
            foundMat = m;
          }
        }
      }
    });
  }

  if (foundMat) {
    const src = foundMat as THREE.MeshStandardMaterial;
    if (src.map) {
      const sampledTex = sampleTextureAverageColor(src.map);
      if (sampledTex) {
        return sampledTex.multiply(src.color).multiply(brightCol);
      }
      return new THREE.Color(fallbackHex);
    }
    // Untextured material: avoid falling back to bare #ffffff white
    if (src.color.r > 0.96 && src.color.g > 0.96 && src.color.b > 0.96) {
      return new THREE.Color(fallbackHex);
    }
    return src.color.clone().multiply(brightCol);
  }

  return new THREE.Color(fallbackHex);
}

/**
 * Creates an asymmetric, flat-shaded low-poly rock geometry with crisp chiseled facets
 * and a slightly flattened underside so rocks bed naturally into the terrain.
 */
export function createLowPolyRockGeometry(
  seed: number,
  angularSharpness: number,
  flatBottomFactor = 0.62
): THREE.BufferGeometry {
  const baseGeo = new THREE.DodecahedronGeometry(1, 0);
  const posAttr = baseGeo.attributes.position as THREE.BufferAttribute;

  // Deterministic vertex displacement keyed strictly by quantized vertex position so shared seams stay watertight
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);

    const qx = Math.round(vx * 100);
    const qy = Math.round(vy * 100);
    const qz = Math.round(vz * 100);
    const n1 = seededHash(qx * 0.03 + qy * 0.07, qz * 0.05 - qy * 0.04, seed);
    const n2 = seededHash(qz * 0.04 + 1.3, qx * 0.06 + qy * 0.02, seed + 19);

    const radialScale = 1 + (n1 - 0.5) * 2 * angularSharpness;
    const stretchX = 1 + (n2 - 0.5) * 0.28;
    const stretchZ = 1 - (n2 - 0.5) * 0.24;

    let ny = vy * radialScale;
    if (ny < 0) {
      ny *= flatBottomFactor;
    }

    posAttr.setXYZ(i, vx * radialScale * stretchX, ny, vz * radialScale * stretchZ);
  }

  posAttr.needsUpdate = true;
  const nonIndexed = baseGeo.toNonIndexed();
  baseGeo.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

/**
 * Creates a true 3D multi-blade low-poly grass & fern tuft geometry (`5-6` arched,
 * tapered 3D blades radiating in varied directions — NEVER flat 2D crossed quads)
 * with vertex colors smoothly darkened at the root and muted forest-green at the tip.
 */
export function createLowPolyGrassTuftGeometry(
  baseColorHex: string,
  tipColorHex: string,
  seed = 41
): THREE.BufferGeometry {
  const baseCol = new THREE.Color(baseColorHex);
  const midCol = baseCol.clone().lerp(new THREE.Color(tipColorHex), 0.55);
  const tipCol = new THREE.Color(tipColorHex);

  const positions: number[] = [];
  const colors: number[] = [];

  const pushVert = (v: THREE.Vector3, c: THREE.Color): void => {
    positions.push(v.x, v.y, v.z);
    colors.push(c.r, c.g, c.b);
  };

  const bladeCount = 6;
  const tmpRot = new THREE.Matrix4();
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const v3 = new THREE.Vector3();
  const v4 = new THREE.Vector3();

  for (let b = 0; b < bladeCount; b++) {
    const yaw =
      (b / bladeCount) * Math.PI * 2 +
      (seededHash(b, 1, seed) - 0.5) * 0.52;
    const height = 0.58 + seededHash(b, 2, seed) * 0.42;
    const baseWidth = 0.12 + seededHash(b, 3, seed) * 0.05;
    const midWidth = baseWidth * 0.64;
    const leanMid = 0.14 + seededHash(b, 4, seed) * 0.14;
    const leanTip = leanMid + 0.18 + seededHash(b, 5, seed) * 0.2;
    const rootOffset = 0.04 + seededHash(b, 6, seed) * 0.09;

    tmpRot.makeRotationY(yaw);

    // Sculpted 2-segment arched blade with slight V-crease along centerline for 3D volume
    v0.set(-baseWidth * 0.5, -0.02, rootOffset).applyMatrix4(tmpRot);
    v1.set(baseWidth * 0.5, -0.02, rootOffset).applyMatrix4(tmpRot);
    v2.set(-midWidth * 0.5, height * 0.54, rootOffset + leanMid).applyMatrix4(tmpRot);
    v3.set(midWidth * 0.5, height * 0.54, rootOffset + leanMid).applyMatrix4(tmpRot);
    v4.set(0, height, rootOffset + leanTip).applyMatrix4(tmpRot);

    // Lower quad (2 triangles)
    pushVert(v0, baseCol);
    pushVert(v1, baseCol);
    pushVert(v2, midCol);

    pushVert(v1, baseCol);
    pushVert(v3, midCol);
    pushVert(v2, midCol);

    // Tapered upper tip triangle
    pushVert(v2, midCol);
    pushVert(v3, midCol);
    pushVert(v4, tipCol);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a low asymmetric wind-swept sand drift mound geometry for Desert rocks.
 */
function createSandDriftGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Asymmetric elongated dune drift tapering softly along +X (downwind tail)
    const tail = x > 0 ? 1.45 : 0.85;
    const ridgeY = Math.max(0, y) * (1 - Math.abs(z) * 0.25);
    pos.setXYZ(i, x * tail, ridgeY - 0.04, z * 0.78);
  }
  pos.needsUpdate = true;
  const nonIndexed = geo.toNonIndexed();
  geo.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

export function createContactAoTexture(
  size: number = OBSTACLE_DRESSING_CONFIG.contactAoTextureSize
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(6, 9, 12, 0.96)');
  grad.addColorStop(0.46, 'rgba(6, 9, 12, 0.84)');
  grad.addColorStop(0.7, 'rgba(6, 9, 12, 0.42)');
  grad.addColorStop(0.88, 'rgba(6, 9, 12, 0.1)');
  grad.addColorStop(1.0, 'rgba(6, 9, 12, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Grounds all playable rock obstacles (`da-*`) across Jungle, Desert, and Moon with
 * 3 color-synchronized InstancedMesh visual layers (zero hitbox/physics modification):
 *   - Layer A: Contact AO grounding decal hugging each rock's real `Box3` base footprint.
 *   - Layer B: 2-4 interlocking embedded low-poly skirt rocks + 4-7 scattered pebbles
 *              auto-sampled directly from each original `.glb` rock's albedo texture & color
 *              (plus 1-2 low sand drifts on Desert).
 *   - Layer C (Jungle only): 4-7 3D multi-blade low-poly grass & fern tufts tucked into crevices.
 */
export class ObstacleDressingBuilder {
  public readonly root = new THREE.Group();

  private contactAoMesh: THREE.InstancedMesh | null = null;
  private skirtRocksMesh: THREE.InstancedMesh | null = null;
  private pebblesMesh: THREE.InstancedMesh | null = null;
  private grassTuftsMesh: THREE.InstancedMesh | null = null;
  private sandDriftsMesh: THREE.InstancedMesh | null = null;

  private readonly refsByObstacleId = new Map<number, ObstacleInstanceRefs>();
  private readonly disposables: (
    | THREE.BufferGeometry
    | THREE.Material
    | THREE.Texture
    | THREE.InstancedMesh
  )[] = [];

  private readonly zeroMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(0, -20, 0),
    new THREE.Quaternion(),
    new THREE.Vector3(0.0001, 0.0001, 0.0001)
  );
  private disposed = false;

  constructor(
    mapId: MapId,
    obstacles: readonly MapObstacleLogic[],
    assetLoader: AssetLoader | null,
    terrainTemplate: THREE.Object3D | null
  ) {
    this.root.name = `ObstacleDressing_${mapId}`;

    const rockObstacles = obstacles.filter((obs) => this.isRockObstacleKey(obs.assetKey));
    if (rockObstacles.length === 0) {
      return;
    }

    const theme = OBSTACLE_DRESSING_CONFIG.byMap[mapId];
    const profiles = this.sampleAllRockProfiles(rockObstacles, assetLoader, mapId);

    // Compute average roughness & metalness across sampled rock assets for shared InstancedMesh material
    let avgRoughness = 0.85;
    let avgMetalness = 0.06;
    if (profiles.size > 0) {
      let rSum = 0;
      let mSum = 0;
      profiles.forEach((p) => {
        rSum += p.roughness;
        mSum += p.metalness;
      });
      avgRoughness = rSum / profiles.size;
      avgMetalness = mSum / profiles.size;
    }

    // Collect transform + color records for each instanced layer
    const aoMatrices: THREE.Matrix4[] = [];
    const skirtMatrices: THREE.Matrix4[] = [];
    const skirtColors: THREE.Color[] = [];
    const pebbleMatrices: THREE.Matrix4[] = [];
    const pebbleColors: THREE.Color[] = [];
    const grassMatrices: THREE.Matrix4[] = [];
    const grassColors: THREE.Color[] = [];
    const sandMatrices: THREE.Matrix4[] = [];
    const sandColors: THREE.Color[] = [];

    const sampledSandColor = theme.sandDrifts
      ? sampleTerrainSurfaceColor(
          mapId,
          terrainTemplate,
          theme.sandDrifts.fallbackSandColor
        )
          .multiply(new THREE.Color(theme.sandDrifts.colorTint))
          .multiplyScalar(theme.sandDrifts.brightnessMultiplier)
      : null;

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const cfgGlobal = OBSTACLE_DRESSING_CONFIG;

    for (let i = 0; i < rockObstacles.length; i++) {
      const obs = rockObstacles[i];
      const profile = profiles.get(obs.assetKey) ?? {
        color: new THREE.Color(theme.fallbackRockColor),
        roughness: 0.86,
        metalness: 0.06,
        halfX: 0.9,
        halfZ: 0.9,
      };

      const refs: ObstacleInstanceRefs = {
        aoIndices: [],
        skirtIndices: [],
        pebbleIndices: [],
        grassIndices: [],
        sandIndices: [],
      };
      this.refsByObstacleId.set(obs.id, refs);

      const footX = Math.max(0.45, profile.halfX * obs.visualRadius);
      const footZ = Math.max(0.45, profile.halfZ * obs.visualRadius);
      const cosR = Math.cos(obs.rotationY);
      const sinR = Math.sin(obs.rotationY);

      const localToWorldXZ = (lx: number, lz: number): [number, number] => [
        obs.x + lx * cosR + lz * sinR,
        obs.z - lx * sinR + lz * cosR,
      ];

      // ---- LAYER A: Contact AO Grounding Decal hugging real Box3 base footprint ----
      dummy.position.set(
        obs.x,
        cfgGlobal.contactAoGroundY + (i % 5) * 0.0004,
        obs.z
      );
      dummy.rotation.set(0, obs.rotationY, 0);
      dummy.scale.set(
        footX * theme.contactAoScalePadding,
        1,
        footZ * theme.contactAoScalePadding
      );
      dummy.updateMatrix();
      refs.aoIndices.push(aoMatrices.length);
      aoMatrices.push(dummy.matrix.clone());

      // ---- LAYER B1: 2-4 Embedded Skirt Rocks interlocking directly into rock base ----
      const skirtCount =
        theme.skirtRocksMin +
        Math.floor(
          seededHash(obs.x, obs.z, obs.id * 17 + 3) *
            (theme.skirtRocksMax - theme.skirtRocksMin + 1)
        );
      const baseAngleOffset = seededHash(obs.x, obs.z, obs.id * 17 + 7) * Math.PI * 2;

      for (let s = 0; s < skirtCount; s++) {
        const salt = obs.id * 97 + s * 13 + 11;
        const sectorAngle =
          baseAngleOffset +
          (s / skirtCount) * Math.PI * 2 +
          (seededHash(obs.x, obs.z, salt) - 0.5) * 0.9;
        const radRatio =
          theme.skirtRadialMin +
          seededHash(obs.x, obs.z, salt + 1) * (theme.skirtRadialMax - theme.skirtRadialMin);

        const lx = Math.cos(sectorAngle) * footX * radRatio;
        const lz = Math.sin(sectorAngle) * footZ * radRatio;
        const [wx, wz] = localToWorldXZ(lx, lz);

        const baseSize =
          obs.visualRadius *
          (theme.skirtRadiusRatioMin +
            seededHash(obs.x, obs.z, salt + 2) *
              (theme.skirtRadiusRatioMax - theme.skirtRadiusRatioMin));
        const sx = baseSize * (0.85 + seededHash(obs.x, obs.z, salt + 3) * 0.35);
        const sy = baseSize * (0.56 + seededHash(obs.x, obs.z, salt + 4) * 0.28);
        const sz = baseSize * (0.82 + seededHash(obs.x, obs.z, salt + 5) * 0.35);

        // Bury bottom ~32% cleanly below y = 0 so skirt rock is rooted solidly into ground
        const posY = sy * (0.48 - cfgGlobal.skirtRockEmbedRatio);
        dummy.position.set(wx, posY, wz);
        dummy.rotation.set(
          (seededHash(obs.x, obs.z, salt + 6) - 0.5) * 0.36,
          seededHash(obs.x, obs.z, salt + 7) * Math.PI * 2,
          (seededHash(obs.x, obs.z, salt + 8) - 0.5) * 0.36
        );
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();

        const jitter =
          1 + (seededHash(obs.x, obs.z, salt + 9) * 2 - 1) * theme.instanceColorJitter;
        tmpCol.copy(profile.color).multiplyScalar(jitter);

        refs.skirtIndices.push(skirtMatrices.length);
        skirtMatrices.push(dummy.matrix.clone());
        skirtColors.push(tmpCol.clone());
      }

      // ---- LAYER B2: 4-7 Scattered Small Pebbles around rock perimeter ----
      const pebbleCount =
        theme.pebblesMin +
        Math.floor(
          seededHash(obs.x, obs.z, obs.id * 31 + 5) *
            (theme.pebblesMax - theme.pebblesMin + 1)
        );
      for (let p = 0; p < pebbleCount; p++) {
        const salt = obs.id * 131 + p * 19 + 23;
        const ang = seededHash(obs.x, obs.z, salt) * Math.PI * 2;
        const radRatio =
          theme.pebbleRadialMin +
          seededHash(obs.x, obs.z, salt + 1) *
            (theme.pebbleRadialMax - theme.pebbleRadialMin);

        const lx = Math.cos(ang) * footX * radRatio;
        const lz = Math.sin(ang) * footZ * radRatio;
        const [wx, wz] = localToWorldXZ(lx, lz);

        const pr =
          theme.pebbleRadiusMin +
          seededHash(obs.x, obs.z, salt + 2) *
            (theme.pebbleRadiusMax - theme.pebbleRadiusMin);
        const sx = pr * (0.85 + seededHash(obs.x, obs.z, salt + 3) * 0.4);
        const sy = pr * (0.45 + seededHash(obs.x, obs.z, salt + 4) * 0.25);
        const sz = pr * (0.85 + seededHash(obs.x, obs.z, salt + 5) * 0.35);

        dummy.position.set(wx, sy * (0.42 - cfgGlobal.pebbleEmbedRatio), wz);
        dummy.rotation.set(
          (seededHash(obs.x, obs.z, salt + 6) - 0.5) * 0.45,
          seededHash(obs.x, obs.z, salt + 7) * Math.PI * 2,
          (seededHash(obs.x, obs.z, salt + 8) - 0.5) * 0.45
        );
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();

        const jitter =
          1 + (seededHash(obs.x, obs.z, salt + 9) * 2 - 1) * theme.instanceColorJitter;
        tmpCol.copy(profile.color).multiplyScalar(jitter);

        refs.pebbleIndices.push(pebbleMatrices.length);
        pebbleMatrices.push(dummy.matrix.clone());
        pebbleColors.push(tmpCol.clone());
      }

      // ---- DESERT EXTRA: 1-2 Low Wind-Swept Sand Drifts hugging rock base ----
      if (theme.sandDrifts && sampledSandColor) {
        const sCfg = theme.sandDrifts;
        const driftCount =
          sCfg.countMin +
          Math.floor(
            seededHash(obs.x, obs.z, obs.id * 43 + 9) *
              (sCfg.countMax - sCfg.countMin + 1)
          );
        for (let d = 0; d < driftCount; d++) {
          const salt = obs.id * 163 + d * 23 + 37;
          // Align sand drifts roughly with prevailing wind axis (+X / +Z) on leeward/windward sides
          const side = d % 2 === 0 ? 0.35 : Math.PI + 0.35;
          const ang = side + (seededHash(obs.x, obs.z, salt) - 0.5) * 0.65;
          const lx = Math.cos(ang) * footX * 0.78;
          const lz = Math.sin(ang) * footZ * 0.78;
          const [wx, wz] = localToWorldXZ(lx, lz);

          const driftR = obs.visualRadius * (0.45 + seededHash(obs.x, obs.z, salt + 1) * 0.22);
          dummy.position.set(wx, 0.0, wz);
          dummy.rotation.set(0, -0.35 + (seededHash(obs.x, obs.z, salt + 2) - 0.5) * 0.35, 0);
          dummy.scale.set(driftR, driftR * sCfg.heightScale, driftR * 0.85);
          dummy.updateMatrix();

          const jitter = 0.96 + seededHash(obs.x, obs.z, salt + 3) * 0.08;
          tmpCol.copy(sampledSandColor).multiplyScalar(jitter);

          refs.sandIndices.push(sandMatrices.length);
          sandMatrices.push(dummy.matrix.clone());
          sandColors.push(tmpCol.clone());
        }
      }

      // ---- LAYER C (JUNGLE ONLY): 4-7 Low-Poly 3D Grass & Fern Tufts in rock crevices ----
      if (theme.grassTufts) {
        const gCfg = theme.grassTufts;
        const tuftCount =
          gCfg.countMin +
          Math.floor(
            seededHash(obs.x, obs.z, obs.id * 59 + 13) *
              (gCfg.countMax - gCfg.countMin + 1)
          );
        for (let g = 0; g < tuftCount; g++) {
          const salt = obs.id * 197 + g * 29 + 51;
          const ang =
            (g / tuftCount) * Math.PI * 2 +
            (seededHash(obs.x, obs.z, salt) - 0.5) * 0.8;
          const radRatio =
            gCfg.radialMin +
            seededHash(obs.x, obs.z, salt + 1) * (gCfg.radialMax - gCfg.radialMin);

          const lx = Math.cos(ang) * footX * radRatio;
          const lz = Math.sin(ang) * footZ * radRatio;
          const [wx, wz] = localToWorldXZ(lx, lz);

          const sc =
            gCfg.scaleMin +
            seededHash(obs.x, obs.z, salt + 2) * (gCfg.scaleMax - gCfg.scaleMin);
          dummy.position.set(wx, 0.0, wz);
          dummy.rotation.set(
            (seededHash(obs.x, obs.z, salt + 3) - 0.5) * 0.14,
            seededHash(obs.x, obs.z, salt + 4) * Math.PI * 2,
            (seededHash(obs.x, obs.z, salt + 5) - 0.5) * 0.14
          );
          dummy.scale.set(sc * 1.15, sc, sc * 1.15);
          dummy.updateMatrix();

          const shade = 0.88 + seededHash(obs.x, obs.z, salt + 6) * 0.22;
          tmpCol.setRGB(shade, shade, shade);

          refs.grassIndices.push(grassMatrices.length);
          grassMatrices.push(dummy.matrix.clone());
          grassColors.push(tmpCol.clone());
        }
      }
    }

    // ---- EMIT GPU-BATCHED INSTANCED MESHES (3-4 DRAW CALLS TOTAL FOR ENTIRE MAP) ----

    // 1. Contact AO Decals
    if (aoMatrices.length > 0) {
      const aoGeo = new THREE.PlaneGeometry(2, 2);
      aoGeo.rotateX(-Math.PI / 2);
      const aoTex = AssetManager.getInstance().getOrCreateProceduralTexture(
        'contact:ao',
        () => createContactAoTexture(cfgGlobal.contactAoTextureSize)
      );
      const aoMat = new THREE.MeshBasicMaterial({
        map: aoTex,
        transparent: true,
        opacity: theme.contactAoOpacity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const mesh = new THREE.InstancedMesh(aoGeo, aoMat, aoMatrices.length);
      for (let i = 0; i < aoMatrices.length; i++) {
        mesh.setMatrixAt(i, aoMatrices[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = cfgGlobal.contactAoRenderOrder;
      this.contactAoMesh = mesh;
      this.disposables.push(aoGeo, aoTex, aoMat, mesh);
      this.root.add(mesh);
    }

    // 2. Embedded Skirt Rocks
    if (skirtMatrices.length > 0) {
      const skirtGeo = createLowPolyRockGeometry(17, theme.angularSharpness, 0.58);
      const skirtMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: avgRoughness,
        metalness: avgMetalness,
        flatShading: true,
      });
      const mesh = new THREE.InstancedMesh(skirtGeo, skirtMat, skirtMatrices.length);
      for (let i = 0; i < skirtMatrices.length; i++) {
        mesh.setMatrixAt(i, skirtMatrices[i]);
        mesh.setColorAt(i, skirtColors[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.skirtRocksMesh = mesh;
      this.disposables.push(skirtGeo, skirtMat, mesh);
      this.root.add(mesh);
    }

    // 3. Scattered Small Pebbles
    if (pebbleMatrices.length > 0) {
      const pebbleGeo = createLowPolyRockGeometry(83, theme.angularSharpness * 1.1, 0.52);
      const pebbleMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: Math.min(0.95, avgRoughness + 0.04),
        metalness: avgMetalness,
        flatShading: true,
      });
      const mesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleMatrices.length);
      for (let i = 0; i < pebbleMatrices.length; i++) {
        mesh.setMatrixAt(i, pebbleMatrices[i]);
        mesh.setColorAt(i, pebbleColors[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.pebblesMesh = mesh;
      this.disposables.push(pebbleGeo, pebbleMat, mesh);
      this.root.add(mesh);
    }

    // 4A. Desert Sand Drifts (`sa-mac` only)
    if (sandMatrices.length > 0) {
      const sandGeo = createSandDriftGeometry();
      const sandMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.02,
        flatShading: true,
      });
      const mesh = new THREE.InstancedMesh(sandGeo, sandMat, sandMatrices.length);
      for (let i = 0; i < sandMatrices.length; i++) {
        mesh.setMatrixAt(i, sandMatrices[i]);
        mesh.setColorAt(i, sandColors[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.sandDriftsMesh = mesh;
      this.disposables.push(sandGeo, sandMat, mesh);
      this.root.add(mesh);
    }

    // 4B. Jungle Low-Poly 3D Grass & Fern Tufts (`rung-ram` only, matte Lambert — zero bright specular flash)
    if (grassMatrices.length > 0 && theme.grassTufts) {
      const grassGeo = createLowPolyGrassTuftGeometry(
        theme.grassTufts.baseColorHex,
        theme.grassTufts.tipColorHex,
        41
      );
      const grassMat = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        vertexColors: true,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.InstancedMesh(grassGeo, grassMat, grassMatrices.length);
      for (let i = 0; i < grassMatrices.length; i++) {
        mesh.setMatrixAt(i, grassMatrices[i]);
        mesh.setColorAt(i, grassColors[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.grassTuftsMesh = mesh;
      this.disposables.push(grassGeo, grassMat, mesh);
      this.root.add(mesh);
    }
  }

  private isRockObstacleKey(assetKey: MapObstacleAssetKey): boolean {
    return assetKey.startsWith('da-');
  }

  private sampleAllRockProfiles(
    rockObstacles: readonly MapObstacleLogic[],
    assetLoader: AssetLoader | null,
    mapId: MapId
  ): Map<MapObstacleAssetKey, SampledRockProfile> {
    const theme = OBSTACLE_DRESSING_CONFIG.byMap[mapId];
    const tintCol = new THREE.Color(theme.colorTint);
    const profiles = new Map<MapObstacleAssetKey, SampledRockProfile>();
    const tmpBox = new THREE.Box3();
    const unionBox = new THREE.Box3();

    for (let i = 0; i < rockObstacles.length; i++) {
      const key = rockObstacles[i].assetKey;
      if (profiles.has(key)) {
        continue;
      }

      const parts = assetLoader?.getNormalizedObstacleParts(key) ?? null;
      if (!parts || parts.length === 0) {
        profiles.set(key, {
          color: new THREE.Color(theme.fallbackRockColor)
            .multiply(tintCol)
            .multiplyScalar(theme.brightnessMultiplier),
          roughness: 0.86,
          metalness: 0.06,
          halfX: 0.9,
          halfZ: 0.9,
        });
        continue;
      }

      unionBox.makeEmpty();
      let bestMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
      let bestColor: THREE.Color | null = null;

      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part.geometry.boundingBox) {
          part.geometry.computeBoundingBox();
        }
        if (part.geometry.boundingBox) {
          tmpBox
            .copy(part.geometry.boundingBox)
            .applyMatrix4(part.normalizedLocalMatrix);
          unionBox.union(tmpBox);
        }

        const matList = Array.isArray(part.material) ? part.material : [part.material];
        for (const m of matList) {
          if (
            m instanceof THREE.MeshStandardMaterial ||
            m instanceof THREE.MeshPhysicalMaterial
          ) {
            if (!bestMat || (!bestMat.map && m.map)) {
              bestMat = m;
            }
          }
        }
      }

      let roughness = 0.86;
      let metalness = 0.06;
      if (bestMat) {
        roughness = Math.max(0.55, Math.min(0.95, bestMat.roughness));
        metalness = Math.max(0.0, Math.min(0.35, bestMat.metalness));
        const sampledTex = sampleTextureAverageColor(bestMat.map);
        bestColor = sampledTex
          ? sampledTex.multiply(bestMat.color)
          : bestMat.color.clone();
      }

      const finalColor = (bestColor ?? new THREE.Color(theme.fallbackRockColor))
        .multiply(tintCol)
        .multiplyScalar(theme.brightnessMultiplier);

      let halfX = 0.9;
      let halfZ = 0.9;
      if (!unionBox.isEmpty()) {
        const size = new THREE.Vector3();
        unionBox.getSize(size);
        halfX = Math.max(0.42, Math.min(1.1, size.x * 0.5));
        halfZ = Math.max(0.42, Math.min(1.1, size.z * 0.5));
      }

      profiles.set(key, {
        color: finalColor,
        roughness,
        metalness,
        halfX,
        halfZ,
      });
    }

    return profiles;
  }

  /**
   * Immediately hides all dressing instances belonging to a destroyed obstacle so
   * zero floating contact shadows, skirt rocks, or grass tufts remain behind.
   */
  public hideForObstacle(obstacleId: number): void {
    if (this.disposed) {
      return;
    }
    const refs = this.refsByObstacleId.get(obstacleId);
    if (!refs) {
      return;
    }
    this.refsByObstacleId.delete(obstacleId);

    const collapse = (
      mesh: THREE.InstancedMesh | null,
      indices: readonly number[]
    ): void => {
      if (!mesh || indices.length === 0) {
        return;
      }
      for (let i = 0; i < indices.length; i++) {
        mesh.setMatrixAt(indices[i], this.zeroMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    collapse(this.contactAoMesh, refs.aoIndices);
    collapse(this.skirtRocksMesh, refs.skirtIndices);
    collapse(this.pebblesMesh, refs.pebbleIndices);
    collapse(this.grassTuftsMesh, refs.grassIndices);
    collapse(this.sandDriftsMesh, refs.sandIndices);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.refsByObstacleId.clear();

    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    for (let i = 0; i < this.disposables.length; i++) {
      safeDisposeResource(this.disposables[i]);
    }
    this.disposables.length = 0;

    this.contactAoMesh = null;
    this.skirtRocksMesh = null;
    this.pebblesMesh = null;
    this.grassTuftsMesh = null;
    this.sandDriftsMesh = null;
  }
}
