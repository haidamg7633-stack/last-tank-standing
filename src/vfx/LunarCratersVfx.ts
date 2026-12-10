import * as THREE from 'three';
import { GAME_CONFIG, MAP_GROUND_TILING_CONFIG } from '../config/gameConfig';
import type { MapObstacleLogic } from '../core/MapObstacleSystem';

interface CraterVariantSpec {
  readonly seed: number;
  readonly hasCentralPeak: boolean;
  readonly rimHeight: number;
  readonly bowlDepth: number;
  readonly terraceStrength: number;
  readonly microCraterCount: number;
}

interface MicroCrater {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly depth: number;
}

interface ExtractedTerrainSurface {
  readonly albedoImage: CanvasImageSource | null;
  readonly baseColor: THREE.Color;
  readonly roughness: number;
  readonly metalness: number;
}

const CRATER_VARIANTS: readonly CraterVariantSpec[] = [
  // Variant 0: Large shallow Tycho-style decorative crater with gentle central rebound bump & subtle terraced rim
  {
    seed: 107,
    hasCentralPeak: true,
    rimHeight: 0.085,
    bowlDepth: 0.125,
    terraceStrength: 0.01,
    microCraterCount: 10,
  },
  // Variant 1: Medium smooth lunar crater with crisp circular rim & subtle concentric ledges
  {
    seed: 313,
    hasCentralPeak: false,
    rimHeight: 0.075,
    bowlDepth: 0.11,
    terraceStrength: 0.008,
    microCraterCount: 7,
  },
  // Variant 2: Small shallow decorative lunar pit
  {
    seed: 619,
    hasCentralPeak: false,
    rimHeight: 0.068,
    bowlDepth: 0.095,
    terraceStrength: 0.005,
    microCraterCount: 4,
  },
];

function hash2D(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 37) * amp;
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / Math.max(0.001, norm);
}

/**
 * Purely decorative, color-matched Lunar Surface Craters (`mat-trang`):
 * - Synthesizes 3 soft-relief circular crater variants (subtle scalloped rim, gentle
 *   terraced inner slope, delicate pockmarked basin floor, optional low central peak)
 *   composited directly onto the live `map-mat-trang.glb` regolith texture & `surfaceBrightness`.
 * - Uses smooth directional slope shading (zero harsh black shadow blobs or dark outer halos)
 *   so craters enrich the lunar surface naturally while maintaining uniform Moon ground color.
 * - Batched into 3 `THREE.InstancedMesh` draw calls for locked 60 FPS.
 */
export class LunarCratersVfx {
  public readonly root = new THREE.Group();

  private readonly sharedPlaneGeo: THREE.PlaneGeometry;
  private readonly variantMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly disposables: (
    | THREE.BufferGeometry
    | THREE.Material
    | THREE.Texture
    | THREE.InstancedMesh
  )[] = [];

  private disposed = false;

  constructor(
    obstacles: readonly MapObstacleLogic[],
    terrainTemplate: THREE.Object3D | null,
    maxAnisotropy: number
  ) {
    this.root.name = 'LunarCratersVfxGroup';

    const cfg = GAME_CONFIG.mapEnvironment['mat-trang'].craters;
    const clampedAniso = Math.min(8, Math.max(1, maxAnisotropy));

    this.sharedPlaneGeo = new THREE.PlaneGeometry(2, 2);
    this.sharedPlaneGeo.rotateX(-Math.PI / 2);
    this.disposables.push(this.sharedPlaneGeo);

    // 1. Extract real Moon regolith material & texture from loaded `map-mat-trang.glb`
    const surface = this.extractTerrainSurface(terrainTemplate);

    // 2. Build 3 soft-relief color-matched decorative crater materials
    for (let i = 0; i < CRATER_VARIANTS.length; i++) {
      const mat = this.createCraterVariantMaterial(
        CRATER_VARIANTS[i],
        surface,
        clampedAniso,
        cfg.surfaceCraters.opacity
      );
      this.variantMaterials.push(mat);
      this.disposables.push(mat);
    }

    // 3. Populate static decorative craters across the Moon surface (3 draw calls total)
    this.buildStaticSurfaceCraters(obstacles);
  }

  private extractTerrainSurface(
    terrainTemplate: THREE.Object3D | null
  ): ExtractedTerrainSurface {
    const brightness = MAP_GROUND_TILING_CONFIG['mat-trang'].surfaceBrightness;
    const brightnessColor = new THREE.Color().setRGB(
      brightness,
      brightness,
      brightness,
      THREE.SRGBColorSpace
    );

    let sourceMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | null = null;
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
            if (!sourceMat || (!sourceMat.map && m.map)) {
              sourceMat = m;
            }
          }
        }
      });
    }

    if (sourceMat) {
      const src = sourceMat as THREE.MeshStandardMaterial;
      const img = src.map?.image as CanvasImageSource | undefined;
      return {
        albedoImage: img ?? null,
        baseColor: src.color.clone().multiply(brightnessColor),
        roughness: Math.max(0.82, src.roughness),
        metalness: Math.min(0.12, src.metalness),
      };
    }

    return {
      albedoImage: null,
      baseColor: new THREE.Color(0xffffff).multiply(brightnessColor),
      roughness: 0.9,
      metalness: 0.05,
    };
  }

  private createCraterVariantMaterial(
    spec: CraterVariantSpec,
    surface: ExtractedTerrainSurface,
    anisotropy: number,
    baseOpacity: number
  ): THREE.MeshStandardMaterial {
    const cfg = GAME_CONFIG.mapEnvironment['mat-trang'].craters;
    const size = cfg.textureSize;
    const rel = cfg.relief;

    // 1. Deterministic miniature surface pockmarks inside the basin floor
    const microCraters: MicroCrater[] = [];
    for (let i = 0; i < spec.microCraterCount; i++) {
      const ang = hash2D(i, 1, spec.seed + 71) * Math.PI * 2;
      const dist = 0.1 + Math.sqrt(hash2D(i, 2, spec.seed + 71)) * 0.42;
      const r = 0.015 + hash2D(i, 3, spec.seed + 71) * 0.024;
      const depth = 0.008 + hash2D(i, 4, spec.seed + 71) * 0.01;
      microCraters.push({
        x: Math.cos(ang) * dist,
        y: Math.sin(ang) * dist,
        r,
        depth,
      });
    }

    // 2. Build clean circular shallow-dish lunar heightfield with subtle natural rim cragginess
    const heightField = new Float32Array(size * size);
    const rnField = new Float32Array(size * size);
    const ejectaMaskField = new Float32Array(size * size);

    const p1 = hash2D(1, 2, spec.seed) * Math.PI * 2;
    const p2 = hash2D(3, 4, spec.seed) * Math.PI * 2;
    const p3 = hash2D(5, 6, spec.seed) * Math.PI * 2;
    const rimBase = 0.62;

    for (let cy = 0; cy < size; cy++) {
      const ny = (cy / (size - 1)) * 2 - 1;
      for (let cx = 0; cx < size; cx++) {
        const nx = (cx / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const theta = Math.atan2(ny, nx);

        // Clean circular rim with subtle organic geological cragginess (~3.5% max deviation)
        const fineEdgeNoise =
          (fbm2D(nx * 5.2 + 4.2, ny * 5.2 + 7.6, spec.seed + 13, 3) - 0.5) * 0.026;
        const angularWarp =
          0.012 * Math.sin(3 * theta + p1) +
          0.009 * Math.cos(6 * theta + p2) +
          0.006 * Math.sin(11 * theta + p3) +
          fineEdgeNoise;
        const localRimR = rimBase + angularWarp;
        const rn = r / Math.max(0.3, localRimR);
        const idx = cy * size + cx;
        rnField[idx] = rn;

        const fineRock =
          fbm2D(nx * 14.0 + 11.3, ny * 14.0 - 5.1, spec.seed + 41, 3) - 0.5;
        const medRock =
          fbm2D(nx * 6.0 - 3.7, ny * 6.0 + 8.4, spec.seed + 29, 3) - 0.5;
        const radialNoise = valueNoise2D(
          Math.cos(theta) * 5.5 + 9.0,
          Math.sin(theta) * 5.5 + 9.0,
          spec.seed + 97
        );
        ejectaMaskField[idx] = radialNoise;

        let h = 0;
        if (rn < 0.64) {
          // Smooth shallow lunar basin floor
          const u = rn / 0.64;
          h = -spec.bowlDepth + 0.025 * u * u + fineRock * 0.008 + medRock * 0.007;

          // Subtle low-profile central rebound cluster on large craters
          if (spec.hasCentralPeak && rn < 0.22) {
            const peakA = Math.exp(
              -((nx - 0.012) * (nx - 0.012) + (ny + 0.008) * (ny + 0.008)) / 0.0046
            );
            const peakB = Math.exp(
              -((nx + 0.038) * (nx + 0.038) + (ny - 0.022) * (ny - 0.022)) / 0.0028
            );
            const crag = 0.72 + 0.45 * Math.max(0, fbm2D(nx * 18, ny * 18, spec.seed + 151, 3));
            h += (peakA * 0.095 + peakB * 0.062) * crag;
          }
        } else if (rn < 1.0) {
          // Gentle terraced inner crater slope climbing smoothly to rim crest
          const t = (rn - 0.64) / 0.36;
          const smoothRise = t * t * (3 - 2 * t);
          const floorEdgeH = -spec.bowlDepth + 0.025;
          h = floorEdgeH + (spec.rimHeight - floorEdgeH) * smoothRise;

          const terraceWave = Math.sin(t * Math.PI * 4.0 + medRock * 1.6);
          const terraceEnv = Math.sin(t * Math.PI);
          h += terraceWave * spec.terraceStrength * terraceEnv;
          h += (medRock * 0.016 + fineRock * 0.011) * (0.4 + 0.6 * terraceEnv);
        } else {
          // Soft outer rim slope melting seamlessly into flat lunar plain
          const outT = Math.min(1, (rn - 1.0) / 0.5);
          const rimFalloff = Math.pow(1 - outT, 2.5);
          const ejectaRidges = (radialNoise - 0.45) * 0.012 * (1 - outT);
          h = (spec.rimHeight + ejectaRidges + medRock * 0.01 + fineRock * 0.007) * rimFalloff;
        }

        // Subtle miniature basin floor pockmarks
        for (let m = 0; m < microCraters.length; m++) {
          const mc = microCraters[m];
          const md = Math.hypot(nx - mc.x, ny - mc.y) / mc.r;
          if (md < 1.25) {
            if (md < 0.85) {
              const u = md / 0.85;
              h -= mc.depth * (1 - u * u);
            } else {
              const u = (md - 0.85) / 0.4;
              h += mc.depth * 0.25 * (1 - u) * (1 - u);
            }
          }
        }

        heightField[idx] = h;
      }
    }

    // 3. Scene sun direction from GAME_CONFIG.world.directionalLightOffset
    const sunOff = GAME_CONFIG.world.directionalLightOffset;
    const sunHorizLen = Math.hypot(sunOff.x, sunOff.z) || 1;
    const sunDirX = sunOff.x / sunHorizLen;
    const sunDirY = sunOff.z / sunHorizLen;
    const sunElevRad = THREE.MathUtils.degToRad(rel.sunElevationDeg);
    const sunVec3X = sunDirX * Math.cos(sunElevRad);
    const sunVec3Y = sunDirY * Math.cos(sunElevRad);
    const sunVec3Z = Math.sin(sunElevRad);

    // 4. Composite directly onto real `map-mat-trang.glb` regolith texture for 100% color uniformity
    const albedoCanvas = document.createElement('canvas');
    albedoCanvas.width = size;
    albedoCanvas.height = size;
    const aCtx = albedoCanvas.getContext('2d')!;

    if (surface.albedoImage) {
      const half = size * 0.5;
      aCtx.drawImage(surface.albedoImage, 0, 0, half, half);
      aCtx.save();
      aCtx.translate(size, 0);
      aCtx.scale(-1, 1);
      aCtx.drawImage(surface.albedoImage, 0, 0, half, half);
      aCtx.restore();
      aCtx.save();
      aCtx.translate(0, size);
      aCtx.scale(1, -1);
      aCtx.drawImage(surface.albedoImage, 0, 0, half, half);
      aCtx.restore();
      aCtx.save();
      aCtx.translate(size, size);
      aCtx.scale(-1, -1);
      aCtx.drawImage(surface.albedoImage, 0, 0, half, half);
      aCtx.restore();
    } else {
      aCtx.fillStyle = rel.fallbackRegolithHex;
      aCtx.fillRect(0, 0, size, size);
    }

    const albedoImgData = aCtx.getImageData(0, 0, size, size);
    const aPixels = albedoImgData.data;

    // 5. Companion gentle tangent-space normal map
    const normalCanvas = document.createElement('canvas');
    normalCanvas.width = size;
    normalCanvas.height = size;
    const nCtx = normalCanvas.getContext('2d')!;
    const normalImgData = nCtx.createImageData(size, size);
    const nPixels = normalImgData.data;

    const worldStep = 2.0 / (size - 1);
    const flatNdotl = Math.max(0.15, sunVec3Z);

    for (let cy = 0; cy < size; cy++) {
      const yPrev = Math.max(0, cy - 1);
      const yNext = Math.min(size - 1, cy + 1);
      for (let cx = 0; cx < size; cx++) {
        const xPrev = Math.max(0, cx - 1);
        const xNext = Math.min(size - 1, cx + 1);
        const idx = cy * size + cx;
        const rn = rnField[idx];

        // Smooth radial edge feathering (with subtle radial ejecta feather)
        const ejectaExtend = (ejectaMaskField[idx] - 0.45) * 0.09;
        const alphaStart = 1.06 + ejectaExtend;
        const alphaEnd = 1.44 + ejectaExtend * 0.5;
        let edgeAlpha = 1;
        if (rn >= alphaEnd) {
          edgeAlpha = 0;
        } else if (rn > alphaStart) {
          const t = (rn - alphaStart) / Math.max(0.05, alphaEnd - alphaStart);
          const smooth = t * t * (3 - 2 * t);
          edgeAlpha = Math.pow(1 - smooth, 1.45);
        }

        const reliefFade = rn <= 1.08 ? 1 : Math.max(0, 1 - (rn - 1.08) / 0.34);

        // Compute smooth surface normal from shallow heightfield
        const dHdx =
          ((heightField[cy * size + xNext] - heightField[cy * size + xPrev]) /
            (2 * worldStep)) *
          reliefFade;
        const dHdy =
          ((heightField[yNext * size + cx] - heightField[yPrev * size + cx]) /
            (2 * worldStep)) *
          reliefFade;

        const nLen = Math.hypot(-dHdx, -dHdy, 1) || 1;
        const nx = -dHdx / nLen;
        const ny = -dHdy / nLen;
        const nz = 1 / nLen;

        // Soft, realistic Lambertian slope relief (strictly bounded — zero black ink blotches!)
        const ndotl = Math.max(0, nx * sunVec3X + ny * sunVec3Y + nz * sunVec3Z);
        const slopeDelta = (ndotl - flatNdotl) / (1 - flatNdotl + 0.35);

        // Gentle bowl ambient depth inside crater, zero darkening outside the rim (rn >= 1.0)
        const bowlAo =
          rn < 0.96
            ? 1 - rel.bowlAoDepth * (1 - Math.pow(Math.min(1, rn / 0.96), 2))
            : 1;

        let shade = 1.0;
        if (slopeDelta >= 0) {
          shade = 1.0 + Math.min(1, slopeDelta) * (rel.maxRimHighlight - 1.0);
        } else {
          // Soft shadow strictly confined to inner crater wall; outer skirt never darkens harshly
          const outerSoften = rn >= 0.98 ? 0.22 : 1.0;
          const darkRange = (1.0 - rel.minInnerShade) * outerSoften;
          shade = 1.0 + Math.max(-1, slopeDelta) * darkRange;
        }

        // Subtle bright lunar dust accent along the raised rim crest (`rn ~ 1.0`)
        const crestDist = Math.abs(rn - 1.0);
        if (crestDist < 0.12) {
          const crestGlow = (1 - crestDist / 0.12) * 0.055;
          shade += crestGlow;
        }

        shade *= bowlAo;
        shade = Math.max(rel.minInnerShade, Math.min(rel.maxRimHighlight, shade));
        // Guarantee seamless neutral 1.0 right across the feathered outer edge
        shade = 1.0 + (shade - 1.0) * reliefFade;

        const pIdx = idx * 4;
        aPixels[pIdx] = Math.max(0, Math.min(255, Math.round(aPixels[pIdx] * shade)));
        aPixels[pIdx + 1] = Math.max(0, Math.min(255, Math.round(aPixels[pIdx + 1] * shade)));
        aPixels[pIdx + 2] = Math.max(0, Math.min(255, Math.round(aPixels[pIdx + 2] * shade)));
        aPixels[pIdx + 3] = Math.max(0, Math.min(255, Math.round(edgeAlpha * 255)));

        // Gentle tangent-space normal map (attenuated outside rim so outer ground stays flat)
        const normBlend = rn >= 1.02 ? reliefFade * 0.45 : reliefFade;
        const bnx = nx * normBlend;
        const bny = ny * normBlend;
        const bnz = Math.sqrt(Math.max(0.01, 1 - bnx * bnx - bny * bny));

        nPixels[pIdx] = Math.max(0, Math.min(255, Math.round((bnx * 0.5 + 0.5) * 255)));
        nPixels[pIdx + 1] = Math.max(0, Math.min(255, Math.round((-bny * 0.5 + 0.5) * 255)));
        nPixels[pIdx + 2] = Math.max(0, Math.min(255, Math.round((bnz * 0.5 + 0.5) * 255)));
        nPixels[pIdx + 3] = 255;
      }
    }

    aCtx.putImageData(albedoImgData, 0, 0);
    nCtx.putImageData(normalImgData, 0, 0);

    const albedoTex = new THREE.CanvasTexture(albedoCanvas);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.anisotropy = anisotropy;
    albedoTex.needsUpdate = true;

    const normalTex = new THREE.CanvasTexture(normalCanvas);
    normalTex.colorSpace = THREE.NoColorSpace;
    normalTex.anisotropy = anisotropy;
    normalTex.needsUpdate = true;

    this.disposables.push(albedoTex, normalTex);

    return new THREE.MeshStandardMaterial({
      map: albedoTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(rel.normalStrength, rel.normalStrength),
      color: surface.baseColor.clone(),
      roughness: surface.roughness,
      metalness: surface.metalness,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
  }

  private buildStaticSurfaceCraters(obstacles: readonly MapObstacleLogic[]): void {
    const cfg = GAME_CONFIG.mapEnvironment['mat-trang'].craters;
    const sCfg = cfg.surfaceCraters;
    const spanHalf = GAME_CONFIG.world.arenaHalfSize + sCfg.outerArenaPadding;

    interface PlacedCrater {
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly variantIdx: number;
    }

    const placed: PlacedCrater[] = [];
    const perVariant: PlacedCrater[][] = [[], [], []];
    const largeCutoff = Math.round(sCfg.count * sCfg.largeRatio);
    const medCutoff = largeCutoff + Math.round(sCfg.count * sCfg.mediumRatio);

    let seedCursor = 1;
    const nextRand = (): number => {
      seedCursor += 1;
      return hash2D(seedCursor, seedCursor * 3 + 7, 9011);
    };

    for (let i = 0; i < sCfg.count; i++) {
      let variantIdx = 2;
      let rMin: number = sCfg.radiusSmallMin;
      let rMax: number = sCfg.radiusSmallMax;

      if (i < largeCutoff) {
        variantIdx = 0;
        rMin = sCfg.radiusLargeMin;
        rMax = sCfg.radiusLargeMax;
      } else if (i < medCutoff) {
        variantIdx = 1;
        rMin = sCfg.radiusMediumMin;
        rMax = sCfg.radiusMediumMax;
      }

      const radius = rMin + nextRand() * (rMax - rMin);

      for (let attempt = 0; attempt < 36; attempt++) {
        const x = (nextRand() * 2 - 1) * spanHalf;
        const z = (nextRand() * 2 - 1) * spanHalf;

        if (variantIdx === 0 && Math.hypot(x, z) < sCfg.spawnClearRadius + radius) {
          continue;
        }

        let blockedByObstacle = false;
        for (let o = 0; o < obstacles.length; o++) {
          const obs = obstacles[o];
          const minObsDist = obs.visualRadius + radius * 0.62 + sCfg.obstacleClearance;
          const dx = x - obs.x;
          const dz = z - obs.z;
          if (dx * dx + dz * dz < minObsDist * minObsDist) {
            blockedByObstacle = true;
            break;
          }
        }
        if (blockedByObstacle) {
          continue;
        }

        let overlapsCrater = false;
        for (let c = 0; c < placed.length; c++) {
          const other = placed[c];
          const minDist = Math.max(sCfg.minSpacing, (radius + other.radius) * 0.92);
          const dx = x - other.x;
          const dz = z - other.z;
          if (dx * dx + dz * dz < minDist * minDist) {
            overlapsCrater = true;
            break;
          }
        }
        if (overlapsCrater) {
          continue;
        }

        const item: PlacedCrater = { x, z, radius, variantIdx };
        placed.push(item);
        perVariant[variantIdx].push(item);
        break;
      }
    }

    const dummy = new THREE.Object3D();
    for (let v = 0; v < perVariant.length; v++) {
      const list = perVariant[v];
      if (list.length === 0) {
        continue;
      }
      const instanced = new THREE.InstancedMesh(
        this.sharedPlaneGeo,
        this.variantMaterials[v],
        list.length
      );
      instanced.receiveShadow = true;
      instanced.castShadow = false;
      instanced.renderOrder = cfg.renderOrder;
      instanced.frustumCulled = false;

      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        dummy.position.set(c.x, cfg.groundY + v * 0.0012, c.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(c.radius, 1, c.radius);
        dummy.updateMatrix();
        instanced.setMatrixAt(i, dummy.matrix);
      }
      instanced.instanceMatrix.needsUpdate = true;
      this.disposables.push(instanced);
      this.root.add(instanced);
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    while (this.root.children.length > 0) {
      this.root.remove(this.root.children[0]);
    }
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables.length = 0;
    this.variantMaterials.length = 0;
  }
}
