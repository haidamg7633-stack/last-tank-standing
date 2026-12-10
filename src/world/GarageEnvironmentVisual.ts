import * as THREE from 'three';
import { GAME_CONFIG, GARAGE_ENV_CONFIG } from '../config/gameConfig';
import { AssetManager, safeDisposeResource } from '../core/AssetManager';

const VOLUMETRIC_SHAFT_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const VOLUMETRIC_SHAFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uFlicker;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  // Smooth vertical attenuation: fade gently into ceiling fixture at top and softly melt into floor at bottom
  float topFade = smoothstep(1.0, 0.78, vUv.y);
  float bottomFade = smoothstep(0.0, 0.42, vUv.y);
  float verticalMask = topFade * bottomFade * mix(0.45, 1.0, vUv.y);

  // Soft Fresnel edge attenuation so cone/trapezoid edges never look like hard polygon silhouettes
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndotv = abs(dot(normalize(vWorldNormal), viewDir));
  float edgeMask = pow(smoothstep(0.06, 0.92, ndotv), 1.65);

  // Subtle drifting dust density modulation along the shaft
  float streakA = 0.88 + 0.12 * sin(vUv.x * 18.84955 + uTime * 0.7 + vUv.y * 4.5);
  float streakB = 0.92 + 0.08 * sin(vUv.y * 11.0 - uTime * 1.15 + vUv.x * 6.28318);

  float alpha = uOpacity * uFlicker * verticalMask * edgeMask * streakA * streakB;
  if (alpha < 0.001) {
    discard;
  }
  gl_FragColor = vec4(uColor, alpha);
}
`;

const DUST_MOTE_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;

uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float depthScale = clamp(12.0 / max(1.5, -mvPosition.z), 0.45, 1.65);
  gl_PointSize = aSize * uPixelRatio * depthScale;

  // Soft breathing twinkle & distance fade
  float twinkle = 0.55 + 0.45 * sin(uTime * 0.95 + aPhase);
  float distFade = smoothstep(22.0, 6.0, -mvPosition.z);
  vAlpha = twinkle * distFade;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const DUST_MOTE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uFlicker;

varying float vAlpha;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float dist = length(centered);
  if (dist > 0.5) {
    discard;
  }
  float softDisc = smoothstep(0.5, 0.06, dist);
  float alpha = softDisc * softDisc * vAlpha * uOpacity * (0.55 + 0.45 * uFlicker);
  gl_FragColor = vec4(uColor, alpha);
}
`;

interface DustMoteData {
  vx: number;
  vy: number;
  vz: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
}

/**
 * Self-contained 3D Industrial Military Maintenance Hangar (`BAY 07 // ASTERION`)
 * mounted strictly inside the Garage scene (`garageEnvGroup`).
 *
 * - 100% procedural low-poly geometry + cached `CanvasTexture`s (zero external files).
 * - Keeps hangar architecture ~35-45% darker than hero tank LT-07 with exponential depth fog.
 * - Includes concrete slab floor, beveled hazard turntable collar, 4 underglow diodes, floor cables,
 *   2-leaf armored blast door, `BAY 07 // ASTERION` stencil signboard, I-beam columns, overhead trusses
 *   & gantry crane rail, steel grating catwalk, stacked military props, 2 animated exhaust fans,
 *   3-point rim/kick lights, custom GLSL volumetric light shafts, and pooled ambient dust motes.
 */
export class GarageEnvironmentVisual {
  public readonly garageEnvGroup = new THREE.Group();

  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];

  private readonly fanRotors: THREE.Group[] = [];
  private readonly volumetricMats: {
    mat: THREE.ShaderMaterial;
    syncWithFlicker: boolean;
  }[] = [];
  private readonly statusLedMats: {
    mat: THREE.MeshBasicMaterial;
    phase: number;
    baseHex: number;
  }[] = [];

  private leftRimLight!: THREE.DirectionalLight;
  private rightRimLight!: THREE.DirectionalLight;
  private readonly underglowLights: THREE.PointLight[] = [];
  private readonly ceilingTubeMats: THREE.MeshBasicMaterial[] = [];

  private dustPoints: THREE.Points | null = null;
  private dustPositions: Float32Array | null = null;
  private dustPosAttr: THREE.BufferAttribute | null = null;
  private dustMat: THREE.ShaderMaterial | null = null;
  private readonly dustData: DustMoteData[] = [];

  private elapsedSec = 0;
  private flickerFactor = 1;
  private disposed = false;

  // Shared cached materials & textures created once per GarageEnvironmentVisual lifecycle
  private concreteMap!: THREE.CanvasTexture;
  private concreteRoughnessMap!: THREE.CanvasTexture;
  private steelMap!: THREE.CanvasTexture;
  private hazardMap!: THREE.CanvasTexture;
  private gratingMap!: THREE.CanvasTexture;
  private signMap!: THREE.CanvasTexture;

  private steelBeamMat!: THREE.MeshStandardMaterial;
  private darkTrimMat!: THREE.MeshStandardMaterial;
  private rivetedWallMat!: THREE.MeshStandardMaterial;
  private blastDoorMat!: THREE.MeshStandardMaterial;
  private hazardMat!: THREE.MeshStandardMaterial;
  private cableMat!: THREE.MeshStandardMaterial;
  private crateOliveMat!: THREE.MeshStandardMaterial;
  private crateSlateMat!: THREE.MeshStandardMaterial;
  private drumMat!: THREE.MeshStandardMaterial;
  private drumAccentMat!: THREE.MeshStandardMaterial;

  constructor() {
    this.garageEnvGroup.name = 'GarageEnvironmentGroup';

    this.initProceduralTextures();
    this.initSharedMaterials();

    const floorY = -GAME_CONFIG.garage.pedestalHeight;
    this.buildConcreteFloorAndTurntableUpgrades(floorY);
    this.buildBackWallAndBlastDoor(floorY);
    this.buildStructuralColumnsTrussesAndCatwalk(floorY);
    this.buildIndustrialPropsAndExhaustFans(floorY);
    this.buildThreePointRimLightsAndFixtures(floorY);
    this.buildVolumetricLightShafts();
    this.buildAmbientDustMotes();
  }

  public setVisible(visible: boolean): void {
    this.garageEnvGroup.visible = visible;
  }

  /**
   * Synchronizes subtle flicker response on volumetric shafts, rim lights,
   * overhead tubes, and dust motes with GarageVisual's 5-second double-flicker cycle.
   */
  public setSpotlightFlicker(factor: number): void {
    const f = Math.max(0, Math.min(1, factor));
    this.flickerFactor = f;

    const lCfg = GARAGE_ENV_CONFIG.lights;
    if (this.leftRimLight) {
      this.leftRimLight.intensity = lCfg.leftRimIntensity * (0.58 + 0.42 * f);
    }
    if (this.rightRimLight) {
      this.rightRimLight.intensity = lCfg.rightRimIntensity * (0.65 + 0.35 * f);
    }
    for (let i = 0; i < this.underglowLights.length; i++) {
      this.underglowLights[i].intensity = lCfg.underglowIntensity * (0.6 + 0.4 * f);
    }
    for (let i = 0; i < this.ceilingTubeMats.length; i++) {
      this.ceilingTubeMats[i].opacity = 0.35 + 0.65 * f;
    }
    for (let i = 0; i < this.volumetricMats.length; i++) {
      const entry = this.volumetricMats[i];
      entry.mat.uniforms.uFlicker.value = entry.syncWithFlicker
        ? 0.28 + 0.72 * f
        : 0.78 + 0.22 * f;
    }
    if (this.dustMat) {
      this.dustMat.uniforms.uFlicker.value = f;
    }
  }

  public update(dt: number): void {
    if (this.disposed || !this.garageEnvGroup.visible) {
      return;
    }

    const clampedDt = Math.min(0.05, Math.max(0, dt));
    this.elapsedSec += clampedDt;

    // 1. Slowly rotate both recessed industrial exhaust fan rotors
    const fanSpeed = GARAGE_ENV_CONFIG.fans.rotationSpeedRad;
    for (let i = 0; i < this.fanRotors.length; i++) {
      const dir = i % 2 === 0 ? -1 : 1;
      this.fanRotors[i].rotation.z += dir * fanSpeed * clampedDt;
    }

    // 2. Advance subtle dust-stream shader uniform on volumetric light shafts
    const scrollTime = this.elapsedSec * GARAGE_ENV_CONFIG.volumetricShafts.scrollSpeed * 12;
    for (let i = 0; i < this.volumetricMats.length; i++) {
      this.volumetricMats[i].mat.uniforms.uTime.value = scrollTime;
    }

    // 3. Gentle industrial telemetry LED pulse on electrical control cabinet
    for (let i = 0; i < this.statusLedMats.length; i++) {
      const led = this.statusLedMats[i];
      const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(this.elapsedSec * 2.4 + led.phase));
      led.mat.opacity = pulse;
    }

    // 4. Drift pooled ambient dust motes slowly in-place (zero allocations)
    if (this.dustPositions && this.dustPosAttr && this.dustMat) {
      const dCfg = GARAGE_ENV_CONFIG.dustMotes;
      const minB = dCfg.boundsMin;
      const maxB = dCfg.boundsMax;
      const count = this.dustData.length;

      for (let i = 0; i < count; i++) {
        const m = this.dustData[i];
        const idx = i * 3;
        let x =
          this.dustPositions[idx] +
          (m.vx + Math.sin(this.elapsedSec * m.swayFreq + m.phase) * m.swayAmp) * clampedDt;
        let y = this.dustPositions[idx + 1] + m.vy * clampedDt;
        let z =
          this.dustPositions[idx + 2] +
          (m.vz + Math.cos(this.elapsedSec * m.swayFreq * 0.8 + m.phase) * m.swayAmp * 0.7) *
            clampedDt;

        if (x < minB.x) x = maxB.x;
        else if (x > maxB.x) x = minB.x;
        if (y < minB.y) y = maxB.y;
        else if (y > maxB.y) y = minB.y;
        if (z < minB.z) z = maxB.z;
        else if (z > maxB.z) z = minB.z;

        this.dustPositions[idx] = x;
        this.dustPositions[idx + 1] = y;
        this.dustPositions[idx + 2] = z;
      }

      this.dustPosAttr.needsUpdate = true;
      this.dustMat.uniforms.uTime.value = this.elapsedSec;
    }
  }

  public handleResize(): void {
    if (this.dustMat) {
      this.dustMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    }
  }

  // ============================================================================
  // PROCEDURAL CANVAS TEXTURES (Cached once, disposed on destroy)
  // ============================================================================

  private initProceduralTextures(): void {
    const am = AssetManager.getInstance();
    const cachedConcreteMap = am.getProceduralTexture('garage:concrete-map');
    const cachedConcreteRough = am.getProceduralTexture('garage:concrete-roughness');
    if (cachedConcreteMap && cachedConcreteRough) {
      this.concreteMap = cachedConcreteMap;
      this.concreteRoughnessMap = cachedConcreteRough;
    } else {
      const concrete = this.createConcreteFloorTextures();
      this.concreteMap = am.getOrCreateProceduralTexture(
        'garage:concrete-map',
        () => concrete.map
      );
      this.concreteRoughnessMap = am.getOrCreateProceduralTexture(
        'garage:concrete-roughness',
        () => concrete.roughnessMap
      );
    }

    this.steelMap = am.getOrCreateProceduralTexture('garage:steel-map', () =>
      this.createRivetedSteelTexture()
    );
    this.hazardMap = am.getOrCreateProceduralTexture('garage:hazard-map', () =>
      this.createHazardStripeTexture()
    );
    this.gratingMap = am.getOrCreateProceduralTexture('garage:grating-map', () =>
      this.createCatwalkGratingTexture()
    );
    this.signMap = am.getOrCreateProceduralTexture('garage:sign-map', () =>
      this.createBaySignTexture()
    );
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMats.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.disposableTextures.push(tex);
    return tex;
  }

  private deterministicHash(n: number): number {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  private createConcreteFloorTextures(): {
    map: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const tCfg = GARAGE_ENV_CONFIG.textures;
    const size = tCfg.concreteSize;

    // 1. Albedo concrete slab texture
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = tCfg.concreteBaseHex;
    ctx.fillRect(0, 0, size, size);

    // Subtle aggregate mottled concrete patches
    for (let i = 0; i < 420; i++) {
      const rx = this.deterministicHash(i * 3.1 + 1) * size;
      const ry = this.deterministicHash(i * 3.1 + 2) * size;
      const rad = 8 + this.deterministicHash(i * 3.1 + 3) * 34;
      const light = this.deterministicHash(i * 3.1 + 4) > 0.5;
      ctx.fillStyle = light ? 'rgba(54, 65, 80, 0.09)' : 'rgba(9, 13, 19, 0.14)';
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine mineral grit speckle
    for (let i = 0; i < 1600; i++) {
      const rx = this.deterministicHash(i * 7.3 + 11) * size;
      const ry = this.deterministicHash(i * 7.3 + 17) * size;
      const bright = this.deterministicHash(i * 7.3 + 23) > 0.55;
      ctx.fillStyle = bright ? 'rgba(130, 148, 170, 0.06)' : 'rgba(6, 9, 14, 0.12)';
      ctx.fillRect(rx, ry, 2, 2);
    }

    // Subtle heavy-machinery skid scratches
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 24; i++) {
      const x0 = this.deterministicHash(i * 11.7 + 5) * size;
      const y0 = this.deterministicHash(i * 11.7 + 9) * size;
      const len = 28 + this.deterministicHash(i * 11.7 + 13) * 84;
      const ang = (this.deterministicHash(i * 11.7 + 19) - 0.5) * 0.7;
      ctx.strokeStyle =
        i % 3 === 0 ? 'rgba(140, 160, 185, 0.055)' : 'rgba(8, 11, 16, 0.16)';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
      ctx.stroke();
    }

    // Concrete slab expansion joints (4x4 tile grid)
    const cells = 4;
    const step = size / cells;
    for (let i = 0; i < cells; i++) {
      const p = Math.round(i * step);
      // Dark recessed groove
      ctx.fillStyle = 'rgba(7, 10, 15, 0.72)';
      ctx.fillRect(p, 0, 3, size);
      ctx.fillRect(0, p, size, 3);
      // Faint worn concrete edge catchlight
      ctx.fillStyle = 'rgba(120, 138, 160, 0.09)';
      ctx.fillRect(p + 3, 0, 1, size);
      ctx.fillRect(0, p + 3, size, 1);
    }

    // Faint corner drainage/alignment cross ticks on slabs
    ctx.fillStyle = 'rgba(93, 169, 233, 0.08)';
    for (let gx = 0; gx < cells; gx++) {
      for (let gy = 0; gy < cells; gy++) {
        const cx = gx * step + 12;
        const cy = gy * step + 12;
        ctx.fillRect(cx, cy, 8, 2);
        ctx.fillRect(cx, cy, 2, 8);
      }
    }

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(9, 7);
    map.anisotropy = 4;

    // 2. Companion roughness map (base high matte ~0.85 with worn smoother patches ~0.55)
    const rCanvas = document.createElement('canvas');
    rCanvas.width = size;
    rCanvas.height = size;
    const rCtx = rCanvas.getContext('2d')!;
    rCtx.fillStyle = 'rgb(220, 220, 220)';
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 120; i++) {
      const rx = this.deterministicHash(i * 5.9 + 31) * size;
      const ry = this.deterministicHash(i * 5.9 + 37) * size;
      const rad = 14 + this.deterministicHash(i * 5.9 + 41) * 44;
      const shade = Math.round(138 + this.deterministicHash(i * 5.9 + 43) * 58);
      rCtx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.28)`;
      rCtx.beginPath();
      rCtx.arc(rx, ry, rad, 0, Math.PI * 2);
      rCtx.fill();
    }

    // Rougher grooves inside expansion joints
    rCtx.fillStyle = 'rgb(245, 245, 245)';
    for (let i = 0; i < cells; i++) {
      const p = Math.round(i * step);
      rCtx.fillRect(p, 0, 4, size);
      rCtx.fillRect(0, p, size, 4);
    }

    const roughnessMap = new THREE.CanvasTexture(rCanvas);
    roughnessMap.colorSpace = THREE.NoColorSpace;
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(9, 7);

    return {
      map: this.trackTex(map),
      roughnessMap: this.trackTex(roughnessMap),
    };
  }

  private createRivetedSteelTexture(): THREE.CanvasTexture {
    const tCfg = GARAGE_ENV_CONFIG.textures;
    const size = tCfg.steelSize;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = tCfg.rivetedSteelBaseHex;
    ctx.fillRect(0, 0, size, size);

    // Subtle brushed horizontal & vertical metal grain
    for (let i = 0; i < 240; i++) {
      const y = this.deterministicHash(i * 4.3 + 2) * size;
      const alpha = 0.025 + this.deterministicHash(i * 4.3 + 5) * 0.035;
      ctx.fillStyle = i % 2 === 0 ? `rgba(180, 200, 224, ${alpha})` : `rgba(8, 12, 18, ${alpha})`;
      ctx.fillRect(0, y, size, 1.5);
    }

    // Staggered industrial steel plate grid (2 cols x 4 rows)
    const rows = 4;
    const cols = 2;
    const rowH = size / rows;
    const colW = size / cols;

    for (let r = 0; r < rows; r++) {
      const y = Math.round(r * rowH);
      const offsetX = r % 2 === 0 ? 0 : colW * 0.5;

      // Subtle tonal variation per panel
      for (let c = -1; c <= cols; c++) {
        const x = Math.round(c * colW + offsetX);
        const shadeDelta = (this.deterministicHash(r * 13 + c * 7 + 3) - 0.5) * 14;
        ctx.fillStyle =
          shadeDelta > 0
            ? `rgba(165, 185, 210, ${(shadeDelta / 255).toFixed(3)})`
            : `rgba(6, 10, 16, ${(-shadeDelta / 255).toFixed(3)})`;
        ctx.fillRect(x, y, colW, rowH);

        // Panel seams
        ctx.fillStyle = 'rgba(7, 10, 15, 0.78)';
        ctx.fillRect(x, y, colW, 3);
        ctx.fillRect(x, y, 3, rowH);
        ctx.fillStyle = 'rgba(148, 170, 198, 0.14)';
        ctx.fillRect(x + 3, y + 3, colW - 4, 1);
        ctx.fillRect(x + 3, y + 3, 1, rowH - 4);

        // Corner & mid-edge rivets
        const rivetCoords = [
          [x + 12, y + 12],
          [x + colW - 12, y + 12],
          [x + 12, y + rowH - 12],
          [x + colW - 12, y + rowH - 12],
          [x + colW * 0.5, y + 12],
          [x + colW * 0.5, y + rowH - 12],
        ];
        for (let k = 0; k < rivetCoords.length; k++) {
          const [rx, ry] = rivetCoords[k];
          ctx.fillStyle = 'rgba(6, 9, 14, 0.75)';
          ctx.beginPath();
          ctx.arc(rx + 1, ry + 1, 3.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(130, 148, 172, 0.34)';
          ctx.beginPath();
          ctx.arc(rx, ry, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Soft vertical water/oil grime streaks beneath horizontal seam
      for (let g = 0; g < 6; g++) {
        const gx = this.deterministicHash(r * 29 + g * 11 + 1) * size;
        const gh = 16 + this.deterministicHash(r * 29 + g * 11 + 2) * 44;
        const grad = ctx.createLinearGradient(0, y + 3, 0, y + 3 + gh);
        grad.addColorStop(0, 'rgba(6, 9, 14, 0.28)');
        grad.addColorStop(1, 'rgba(6, 9, 14, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(gx, y + 3, 6 + (g % 3) * 4, gh);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 2);
    tex.anisotropy = 4;
    return this.trackTex(tex);
  }

  private createHazardStripeTexture(): THREE.CanvasTexture {
    const tCfg = GARAGE_ENV_CONFIG.textures;
    const size = tCfg.hazardSize;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = tCfg.hazardBlackHex;
    ctx.fillRect(0, 0, size, size);

    // Muted mustard-yellow 45-degree diagonal stripes (seamless repeat)
    ctx.fillStyle = tCfg.hazardYellowHex;
    const stripeW = size / 8;
    for (let i = -size; i < size * 2; i += stripeW * 2) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + stripeW, 0);
      ctx.lineTo(i + stripeW - size, size);
      ctx.lineTo(i - size, size);
      ctx.closePath();
      ctx.fill();
    }

    // Industrial weathering / scuffing so stripes look worn & authentic, never neon
    for (let i = 0; i < 360; i++) {
      const rx = this.deterministicHash(i * 6.7 + 4) * size;
      const ry = this.deterministicHash(i * 6.7 + 9) * size;
      const rw = 2 + this.deterministicHash(i * 6.7 + 13) * 9;
      const rh = 1 + this.deterministicHash(i * 6.7 + 17) * 4;
      ctx.fillStyle =
        i % 4 === 0 ? 'rgba(18, 22, 28, 0.34)' : 'rgba(28, 34, 42, 0.18)';
      ctx.fillRect(rx, ry, rw, rh);
    }

    // Subtle dark border trim along top and bottom edges
    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    ctx.fillRect(0, 0, size, 8);
    ctx.fillRect(0, size - 8, size, 8);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return this.trackTex(tex);
  }

  private createCatwalkGratingTexture(): THREE.CanvasTexture {
    const size = GARAGE_ENV_CONFIG.textures.gratingSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0d1218';
    ctx.fillRect(0, 0, size, size);

    // Industrial steel mesh bars
    const cell = 16;
    ctx.strokeStyle = '#384658';
    ctx.lineWidth = 3;
    for (let i = 0; i <= size; i += cell) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }

    // Subtle metallic cross-bar catchlight
    ctx.strokeStyle = 'rgba(140, 164, 192, 0.24)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= size; i += cell) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 1.5);
    return this.trackTex(tex);
  }

  private createBaySignTexture(): THREE.CanvasTexture {
    const tCfg = GARAGE_ENV_CONFIG.textures;
    const w = tCfg.signWidth;
    const h = tCfg.signHeight;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Dark steel signboard plate
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#1e2632');
    bgGrad.addColorStop(0.5, '#171e28');
    bgGrad.addColorStop(1, '#121821');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle brushed steel horizontal lines
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, y, w, 1);
    }

    // Outer recessed steel frame
    ctx.strokeStyle = '#3b4a5e';
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    // Left vertical tactical blue accent bar (`#5da9e9`)
    ctx.fillStyle = tCfg.accentBlueHex;
    ctx.fillRect(16, 18, 7, h - 36);

    // Right subtle micro-bars
    ctx.fillStyle = 'rgba(93, 169, 233, 0.55)';
    ctx.fillRect(w - 28, 22, 10, 4);
    ctx.fillRect(w - 28, 32, 10, 4);
    ctx.fillStyle = 'rgba(212, 162, 36, 0.55)';
    ctx.fillRect(w - 28, h - 28, 10, 6);

    // Corner rivets
    const rivets = [
      [14, 14],
      [w - 14, 14],
      [14, h - 14],
      [w - 14, h - 14],
    ];
    for (let i = 0; i < rivets.length; i++) {
      ctx.fillStyle = '#0a0e14';
      ctx.beginPath();
      ctx.arc(rivets[i][0], rivets[i][1], 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4e5f76';
      ctx.beginPath();
      ctx.arc(rivets[i][0] - 0.5, rivets[i][1] - 0.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Main military stencil title: `BAY 07 // ASTERION`
    ctx.fillStyle = '#cfdbe8';
    ctx.font = '800 44px "Big Shoulders Stencil", "Arial Narrow", Impact, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(tCfg.signTitleText, 38, h * 0.44);

    // Thin blue tactical underline divider
    const ruleGrad = ctx.createLinearGradient(38, 0, w - 50, 0);
    ruleGrad.addColorStop(0, tCfg.accentBlueHex);
    ruleGrad.addColorStop(0.62, 'rgba(93, 169, 233, 0.35)');
    ruleGrad.addColorStop(1, 'rgba(93, 169, 233, 0)');
    ctx.fillStyle = ruleGrad;
    ctx.fillRect(38, h * 0.69, w - 90, 2);

    // Secondary technical caption
    ctx.fillStyle = '#7b8fa8';
    ctx.font = '700 13px "Be Vietnam Pro", Arial, sans-serif';
    ctx.fillText(tCfg.signSubText, 38, h * 0.84);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return this.trackTex(tex);
  }

  // ============================================================================
  // SHARED LOW-POLY MATERIALS (Keeping hangar 35-45% darker than tank LT-07)
  // ============================================================================

  private initSharedMaterials(): void {
    const mCfg = GARAGE_ENV_CONFIG.materials;

    this.steelBeamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.steelBeamColor,
        roughness: mCfg.steelBeamRoughness,
        metalness: mCfg.steelBeamMetalness,
      })
    );

    this.darkTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.darkTrimColor,
        roughness: 0.76,
        metalness: 0.42,
      })
    );

    this.rivetedWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.steelMap,
        color: mCfg.wallTint,
        roughness: mCfg.wallRoughness,
        metalness: mCfg.wallMetalness,
      })
    );

    const doorSteelMap = this.trackTex(this.steelMap.clone());
    doorSteelMap.repeat.set(2, 1.6);
    doorSteelMap.needsUpdate = true;
    this.blastDoorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: doorSteelMap,
        color: mCfg.blastDoorTint,
        roughness: mCfg.blastDoorRoughness,
        metalness: mCfg.blastDoorMetalness,
      })
    );

    this.hazardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.hazardMap,
        color: mCfg.hazardTint,
        roughness: 0.72,
        metalness: 0.22,
      })
    );

    this.cableMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.cableColor,
        roughness: 0.62,
        metalness: 0.16,
      })
    );

    this.crateOliveMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.crateOliveColor,
        roughness: 0.78,
        metalness: 0.22,
      })
    );

    this.crateSlateMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.crateSlateColor,
        roughness: 0.74,
        metalness: 0.28,
      })
    );

    this.drumMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.drumColor,
        roughness: 0.68,
        metalness: 0.36,
      })
    );

    this.drumAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: mCfg.drumAccentColor,
        roughness: 0.72,
        metalness: 0.24,
      })
    );
  }

  // ============================================================================
  // 1. CONCRETE HANGAR FLOOR, BEVELED HAZARD COLLAR, UNDERGLOW & FLOOR CABLES
  // ============================================================================

  private buildConcreteFloorAndTurntableUpgrades(floorY: number): void {
    const lCfg = GARAGE_ENV_CONFIG.layout;
    const mCfg = GARAGE_ENV_CONFIG.materials;
    const lightCfg = GARAGE_ENV_CONFIG.lights;

    // 1. Extended concrete slab hangar floor
    const floorGeo = this.trackGeo(new THREE.PlaneGeometry(lCfg.floorWidth, lCfg.floorDepth));
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.concreteMap,
        roughnessMap: this.concreteRoughnessMap,
        color: mCfg.floorTint,
        roughness: mCfg.floorRoughness,
        metalness: mCfg.floorMetalness,
      })
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.set(lCfg.floorCenterX, floorY, lCfg.floorCenterZ);
    floorMesh.receiveShadow = true;
    this.garageEnvGroup.add(floorMesh);

    // 2. Beveled steel collar around turntable with weathered yellow-black hazard stripes
    const collarHazardTex = this.trackTex(this.hazardMap.clone());
    collarHazardTex.repeat.set(14, 1);
    collarHazardTex.needsUpdate = true;
    const collarHazardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: collarHazardTex,
        color: mCfg.hazardTint,
        roughness: 0.72,
        metalness: 0.24,
      })
    );

    const collarGeo = this.trackGeo(
      new THREE.CylinderGeometry(
        lCfg.hazardCollarInnerRadius,
        lCfg.hazardCollarOuterRadius,
        lCfg.hazardCollarHeight,
        56,
        1,
        true
      )
    );
    const collarMesh = new THREE.Mesh(collarGeo, collarHazardMat);
    collarMesh.position.set(0, floorY + lCfg.hazardCollarHeight * 0.5, 0);
    collarMesh.receiveShadow = true;
    this.garageEnvGroup.add(collarMesh);

    // Dark steel outer locking lip ring framing the bottom of the hazard bevel
    const lipGeo = this.trackGeo(
      new THREE.RingGeometry(
        lCfg.hazardCollarOuterRadius - 0.04,
        lCfg.hazardCollarOuterRadius + 0.16,
        56
      )
    );
    lipGeo.rotateX(-Math.PI / 2);
    const lipMesh = new THREE.Mesh(lipGeo, this.darkTrimMat);
    lipMesh.position.set(0, floorY + 0.006, 0);
    lipMesh.receiveShadow = true;
    this.garageEnvGroup.add(lipMesh);

    // 8 bolted anchor clamps around the outer hazard collar
    const clampGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.11, 0.22));
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const clamp = new THREE.Mesh(clampGeo, this.steelBeamMat);
      const r = lCfg.hazardCollarOuterRadius + 0.03;
      clamp.position.set(Math.sin(angle) * r, floorY + 0.055, Math.cos(angle) * r);
      clamp.rotation.y = angle;
      this.garageEnvGroup.add(clamp);
    }

    // 3. Four low perimeter guidance lights casting cool blue (#5da9e9) underglow onto chassis
    const housingGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.12, 0.2));
    const lensGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.05, 0.04));
    const lensMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: lightCfg.underglowColor,
      })
    );

    for (let i = 0; i < lCfg.underglowLightAnglesDeg.length; i++) {
      const rad = THREE.MathUtils.degToRad(lCfg.underglowLightAnglesDeg[i]);
      const gx = Math.sin(rad) * lCfg.underglowLightRadius;
      const gz = Math.cos(rad) * lCfg.underglowLightRadius;

      const fixture = new THREE.Group();
      fixture.position.set(gx, floorY + 0.06, gz);
      fixture.lookAt(0, floorY + 0.28, 0);

      const housing = new THREE.Mesh(housingGeo, this.darkTrimMat);
      fixture.add(housing);

      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.set(0, 0.015, 0.095);
      fixture.add(lens);

      this.garageEnvGroup.add(fixture);

      // Soft localized underglow point light aimed inward beneath the tank hull
      const pt = new THREE.PointLight(
        lightCfg.underglowColor,
        lightCfg.underglowIntensity,
        lightCfg.underglowDistance,
        lightCfg.underglowDecay
      );
      pt.position.set(Math.sin(rad) * 3.1, floorY + 0.34, Math.cos(rad) * 3.1);
      this.garageEnvGroup.add(pt);
      this.underglowLights.push(pt);
    }

    // 4. Three heavy black power cables hugging the concrete floor toward rear wall junctions
    const cableDefinitions: { radius: number; points: [number, number][] }[] = [
      {
        radius: 0.055,
        points: [
          [-1.55, -3.28],
          [-2.05, -4.6],
          [-3.15, -6.1],
          [-3.45, -7.8],
          [-3.15, lCfg.backWallZ + 0.25],
        ],
      },
      {
        radius: 0.044,
        points: [
          [-1.85, -3.12],
          [-2.42, -4.45],
          [-3.42, -6.05],
          [-3.72, -7.75],
          [-3.52, lCfg.backWallZ + 0.25],
        ],
      },
      {
        radius: 0.056,
        points: [
          [1.65, -3.22],
          [2.35, -4.75],
          [3.35, -6.2],
          [4.2, -7.7],
          [4.9, lCfg.backWallZ + 0.35],
        ],
      },
    ];

    const floorClampGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.04, 0.14));
    for (let i = 0; i < cableDefinitions.length; i++) {
      const def = cableDefinitions[i];
      const curvePts = def.points.map(
        ([px, pz]) => new THREE.Vector3(px, floorY + def.radius * 0.85, pz)
      );
      const curve = new THREE.CatmullRomCurve3(curvePts);
      const tubeGeo = this.trackGeo(new THREE.TubeGeometry(curve, 22, def.radius, 7, false));
      const tubeMesh = new THREE.Mesh(tubeGeo, this.cableMat);
      tubeMesh.receiveShadow = true;
      this.garageEnvGroup.add(tubeMesh);

      // Floor cable hold-down clamp mid-run
      const midPt = curve.getPoint(0.45);
      const midTan = curve.getTangent(0.45);
      const clamp = new THREE.Mesh(floorClampGeo, this.steelBeamMat);
      clamp.position.set(midPt.x, floorY + 0.02, midPt.z);
      clamp.rotation.y = Math.atan2(midTan.x, midTan.z);
      this.garageEnvGroup.add(clamp);
    }
  }

  // ============================================================================
  // 2. BACK WALL, SIDE WING WALLS, 2-LEAF ARMORED BLAST DOOR & BAY 07 SIGNBOARD
  // ============================================================================

  private buildBackWallAndBlastDoor(floorY: number): void {
    const lCfg = GARAGE_ENV_CONFIG.layout;
    const mCfg = GARAGE_ENV_CONFIG.materials;

    // Main rear riveted steel bulkhead wall
    const backWallGeo = this.trackGeo(
      new THREE.PlaneGeometry(lCfg.backWallWidth, lCfg.backWallHeight)
    );
    const backWall = new THREE.Mesh(backWallGeo, this.rivetedWallMat);
    backWall.position.set(
      lCfg.backWallCenterX,
      floorY + lCfg.backWallHeight * 0.5,
      lCfg.backWallZ
    );
    backWall.receiveShadow = true;
    this.garageEnvGroup.add(backWall);

    // Lower heavy concrete/steel wall plinth along floor-wall seam
    const plinthGeo = this.trackGeo(new THREE.BoxGeometry(lCfg.backWallWidth, 0.42, 0.36));
    const plinth = new THREE.Mesh(plinthGeo, this.darkTrimMat);
    plinth.position.set(lCfg.backWallCenterX, floorY + 0.21, lCfg.backWallZ + 0.16);
    this.garageEnvGroup.add(plinth);

    // Left & right side walls closing the open U-shaped hangar bay
    const sideWallGeo = this.trackGeo(
      new THREE.PlaneGeometry(lCfg.sideWallDepth, lCfg.backWallHeight)
    );
    const leftWall = new THREE.Mesh(sideWallGeo, this.rivetedWallMat);
    leftWall.rotation.y = Math.PI * 0.5;
    leftWall.position.set(
      lCfg.leftWallX,
      floorY + lCfg.backWallHeight * 0.5,
      lCfg.sideWallCenterZ
    );
    this.garageEnvGroup.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, this.rivetedWallMat);
    rightWall.rotation.y = -Math.PI * 0.5;
    rightWall.position.set(
      lCfg.rightWallX,
      floorY + lCfg.backWallHeight * 0.5,
      lCfg.sideWallCenterZ
    );
    this.garageEnvGroup.add(rightWall);

    // Horizontal steel structural wall ribs along left & rear walls
    const backRibGeo = this.trackGeo(new THREE.BoxGeometry(lCfg.backWallWidth, 0.22, 0.2));
    for (const ry of [1.15, 3.95]) {
      const rib = new THREE.Mesh(backRibGeo, this.steelBeamMat);
      rib.position.set(lCfg.backWallCenterX, floorY + ry, lCfg.backWallZ + 0.08);
      this.garageEnvGroup.add(rib);
    }

    // ---- HEAVY 2-LEAF ARMORED BLAST DOOR (centered behind turntable at x = 0) ----
    const doorW = lCfg.blastDoorWidth;
    const doorH = lCfg.blastDoorHeight;
    const doorD = lCfg.blastDoorDepth;
    const doorBaseY = floorY;
    const doorZ = lCfg.backWallZ + 0.26;

    const blastGroup = new THREE.Group();
    blastGroup.position.set(0, doorBaseY, doorZ);
    this.garageEnvGroup.add(blastGroup);

    // Heavy armored portal frame (side jambs, top lintel, and 45-degree chamfered upper corners)
    const jambW = 0.42;
    const jambGeo = this.trackGeo(new THREE.BoxGeometry(jambW, doorH + 0.34, doorD));
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(jambGeo, this.steelBeamMat);
      jamb.position.set(side * (doorW * 0.5 + jambW * 0.5 - 0.06), (doorH + 0.34) * 0.5, 0);
      blastGroup.add(jamb);
    }

    const headerGeo = this.trackGeo(new THREE.BoxGeometry(doorW + jambW * 2, 0.38, doorD + 0.08));
    const header = new THREE.Mesh(headerGeo, this.steelBeamMat);
    header.position.set(0, doorH + 0.2, 0.02);
    blastGroup.add(header);

    // 45-degree chamfered upper armored corner gussets inside portal opening
    const chamferGeo = this.trackGeo(new THREE.BoxGeometry(1.12, 0.36, doorD + 0.02));
    for (const side of [-1, 1]) {
      const gusset = new THREE.Mesh(chamferGeo, this.darkTrimMat);
      gusset.position.set(side * (doorW * 0.5 - 0.36), doorH - 0.28, 0.02);
      gusset.rotation.z = side * -Math.PI * 0.25;
      blastGroup.add(gusset);
    }

    // Two heavy armored door leaves meeting at vertical center seal
    const leafW = doorW * 0.5 - 0.05;
    const leafGeo = this.trackGeo(new THREE.BoxGeometry(leafW, doorH, 0.28));
    const braceGeo = this.trackGeo(new THREE.BoxGeometry(leafW * 0.92, 0.14, 0.12));
    const midBarGeo = this.trackGeo(new THREE.BoxGeometry(leafW - 0.18, 0.16, 0.1));
    const recessedPanelGeo = this.trackGeo(new THREE.BoxGeometry(leafW - 0.48, doorH * 0.36, 0.06));

    for (const side of [-1, 1]) {
      const leafX = side * (leafW * 0.5 + 0.035);
      const leaf = new THREE.Mesh(leafGeo, this.blastDoorMat);
      leaf.position.set(leafX, doorH * 0.5, -0.06);
      blastGroup.add(leaf);

      // Upper & lower recessed armor relief plates
      for (const py of [doorH * 0.3, doorH * 0.72]) {
        const panel = new THREE.Mesh(recessedPanelGeo, this.darkTrimMat);
        panel.position.set(leafX, py, 0.08);
        blastGroup.add(panel);
      }

      // Horizontal center structural beam across each leaf
      const midBar = new THREE.Mesh(midBarGeo, this.steelBeamMat);
      midBar.position.set(leafX, doorH * 0.51, 0.1);
      blastGroup.add(midBar);

      // Diagonal heavy steel cross-bracing struts
      const braceA = new THREE.Mesh(braceGeo, this.steelBeamMat);
      braceA.position.set(leafX, doorH * 0.32, 0.11);
      braceA.rotation.z = side * 0.52;
      blastGroup.add(braceA);

      const braceB = new THREE.Mesh(braceGeo, this.steelBeamMat);
      braceB.position.set(leafX, doorH * 0.7, 0.11);
      braceB.rotation.z = -side * 0.52;
      blastGroup.add(braceB);
    }

    // Center hydraulic lock housing & vertical gasket seam
    const seamGeo = this.trackGeo(new THREE.BoxGeometry(0.07, doorH, 0.32));
    const seam = new THREE.Mesh(seamGeo, this.darkTrimMat);
    seam.position.set(0, doorH * 0.5, -0.03);
    blastGroup.add(seam);

    const lockBoxGeo = this.trackGeo(new THREE.BoxGeometry(0.54, 0.42, 0.2));
    const lockBox = new THREE.Mesh(lockBoxGeo, this.steelBeamMat);
    lockBox.position.set(0, doorH * 0.51, 0.12);
    blastGroup.add(lockBox);

    // Subtle amber lock indicator dot on the blast door center bolt
    const lockLedGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.04));
    const lockLedMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xd98a2b, transparent: true, opacity: 0.75 })
    );
    const lockLed = new THREE.Mesh(lockLedGeo, lockLedMat);
    lockLed.position.set(0, doorH * 0.51, 0.22);
    blastGroup.add(lockLed);

    // Weathered yellow-black hazard stripe strip along bottom edge of blast door
    const doorHazardTex = this.trackTex(this.hazardMap.clone());
    doorHazardTex.repeat.set(7, 0.7);
    doorHazardTex.needsUpdate = true;
    const doorHazardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: doorHazardTex,
        color: mCfg.hazardTint,
        roughness: 0.74,
        metalness: 0.22,
      })
    );
    const doorHazardGeo = this.trackGeo(new THREE.BoxGeometry(doorW - 0.08, 0.26, 0.14));
    const doorHazard = new THREE.Mesh(doorHazardGeo, doorHazardMat);
    doorHazard.position.set(0, 0.14, 0.11);
    blastGroup.add(doorHazard);

    // ---- STENCIL SIGNBOARD: `BAY 07 // ASTERION` ABOVE BLAST DOOR ----
    const signFrameGeo = this.trackGeo(
      new THREE.BoxGeometry(lCfg.signWidth + 0.16, lCfg.signHeight + 0.14, 0.14)
    );
    const signFrame = new THREE.Mesh(signFrameGeo, this.darkTrimMat);
    signFrame.position.set(0, lCfg.signY, lCfg.signZ - 0.06);
    this.garageEnvGroup.add(signFrame);

    const signFaceGeo = this.trackGeo(new THREE.PlaneGeometry(lCfg.signWidth, lCfg.signHeight));
    const signFaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.signMap,
        emissiveMap: this.signMap,
        emissive: new THREE.Color(0x6b84a3),
        emissiveIntensity: 0.42,
        roughness: 0.65,
        metalness: 0.25,
      })
    );
    const signFace = new THREE.Mesh(signFaceGeo, signFaceMat);
    signFace.position.set(0, lCfg.signY, lCfg.signZ + 0.015);
    this.garageEnvGroup.add(signFace);

    // Top steel visor hood over signboard
    const signHoodGeo = this.trackGeo(new THREE.BoxGeometry(lCfg.signWidth + 0.22, 0.06, 0.26));
    const signHood = new THREE.Mesh(signHoodGeo, this.steelBeamMat);
    signHood.position.set(0, lCfg.signY + lCfg.signHeight * 0.5 + 0.08, lCfg.signZ + 0.04);
    this.garageEnvGroup.add(signHood);
  }

  // ============================================================================
  // 3. I-BEAM COLUMNS, OVERHEAD TRUSS GIRDERS, GANTRY RAIL & STEEL CATWALK
  // ============================================================================

  private buildStructuralColumnsTrussesAndCatwalk(floorY: number): void {
    const lCfg = GARAGE_ENV_CONFIG.layout;
    const mCfg = GARAGE_ENV_CONFIG.materials;
    const lightCfg = GARAGE_ENV_CONFIG.lights;

    // Shared geometries for heavy I-Beam structural steel columns
    const colH = lCfg.columnHeight;
    const flangeGeo = this.trackGeo(new THREE.BoxGeometry(0.46, colH, 0.1));
    const webGeo = this.trackGeo(new THREE.BoxGeometry(0.14, colH, 0.34));
    const basePlinthGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.36, 0.68));
    const gussetGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.9, 0.22));
    const colStripGeo = this.trackGeo(new THREE.BoxGeometry(0.05, 1.85, 0.05));

    const leftStripMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: lightCfg.leftColumnStripColor,
        transparent: true,
        opacity: 0.72,
      })
    );
    const rightStripMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: lightCfg.rightColumnStripColor,
        transparent: true,
        opacity: 0.48,
      })
    );

    for (let xi = 0; xi < lCfg.columnXPositions.length; xi++) {
      const cx = lCfg.columnXPositions[xi];
      for (let zi = 0; zi < lCfg.columnZPositions.length; zi++) {
        const cz = lCfg.columnZPositions[zi];
        const colGroup = new THREE.Group();
        colGroup.position.set(cx, floorY, cz);

        // Front & rear flanges + recessed center web forming a true I-beam profile
        const frontFlange = new THREE.Mesh(flangeGeo, this.steelBeamMat);
        frontFlange.position.set(0, colH * 0.5, 0.18);
        colGroup.add(frontFlange);

        const rearFlange = new THREE.Mesh(flangeGeo, this.steelBeamMat);
        rearFlange.position.set(0, colH * 0.5, -0.18);
        colGroup.add(rearFlange);

        const web = new THREE.Mesh(webGeo, this.darkTrimMat);
        web.position.set(0, colH * 0.5, 0);
        colGroup.add(web);

        const base = new THREE.Mesh(basePlinthGeo, this.darkTrimMat);
        base.position.set(0, 0.18, 0);
        colGroup.add(base);

        // Angled upper knee-brace gusset toward bay interior
        const inwardSign = cx < 0 ? 1 : -1;
        const gusset = new THREE.Mesh(gussetGeo, this.steelBeamMat);
        gusset.position.set(inwardSign * 0.42, colH - 0.85, 0);
        gusset.rotation.z = inwardSign * -0.55;
        colGroup.add(gusset);

        // Vertical accent LED bar on inner face of the midground primary bay columns
        if (xi <= 1 && zi <= 1) {
          const strip = new THREE.Mesh(
            colStripGeo,
            cx < 0 ? leftStripMat : rightStripMat
          );
          strip.position.set(inwardSign * 0.25, 2.05, 0.2);
          colGroup.add(strip);
        }

        this.garageEnvGroup.add(colGroup);
      }
    }

    // ---- OVERHEAD STEEL TRUSS GIRDERS & GANTRY CRANE RAIL ----
    const spanWidth = lCfg.rightWallX - lCfg.leftWallX;
    const spanCenterX = (lCfg.leftWallX + lCfg.rightWallX) * 0.5;
    const chordGeo = this.trackGeo(new THREE.BoxGeometry(spanWidth, 0.14, 0.22));
    const strutGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.78, 0.1));

    for (let zi = 0; zi < lCfg.columnZPositions.length; zi++) {
      const tz = lCfg.columnZPositions[zi];
      const trussGroup = new THREE.Group();
      trussGroup.position.set(spanCenterX, lCfg.trussY, tz);

      const lowerChord = new THREE.Mesh(chordGeo, this.steelBeamMat);
      lowerChord.position.y = -0.26;
      trussGroup.add(lowerChord);

      const upperChord = new THREE.Mesh(chordGeo, this.steelBeamMat);
      upperChord.position.y = 0.26;
      trussGroup.add(upperChord);

      // Zig-zag diagonal truss webbing across the girder span
      const stepX = 1.15;
      const halfSpan = spanWidth * 0.5 - 0.8;
      let toggle = 1;
      for (let x = -halfSpan; x <= halfSpan; x += stepX) {
        const strut = new THREE.Mesh(strutGeo, this.darkTrimMat);
        strut.position.set(x, 0, 0);
        strut.rotation.z = toggle * 0.62;
        trussGroup.add(strut);
        toggle *= -1;
      }

      this.garageEnvGroup.add(trussGroup);
    }

    // Longitudinal gantry crane rails along left & right bay columns
    const railDepth = lCfg.sideWallDepth;
    const railGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.24, railDepth));
    for (const rx of [-6.05, 6.05]) {
      const rail = new THREE.Mesh(railGeo, this.steelBeamMat);
      rail.position.set(rx, lCfg.gantryRailY, lCfg.sideWallCenterZ);
      this.garageEnvGroup.add(rail);
    }

    // Cross-bay yellow-accented industrial gantry crane bridge + suspended hoist trolley
    const bridgeGeo = this.trackGeo(new THREE.BoxGeometry(12.3, 0.26, 0.34));
    const bridge = new THREE.Mesh(bridgeGeo, this.steelBeamMat);
    bridge.position.set(0, lCfg.gantryRailY - 0.04, lCfg.gantryHoistZ);
    this.garageEnvGroup.add(bridge);

    const hoistBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.92, 0.36, 0.56));
    const hoistBody = new THREE.Mesh(hoistBodyGeo, this.darkTrimMat);
    hoistBody.position.set(lCfg.gantryHoistX, lCfg.gantryRailY - 0.28, lCfg.gantryHoistZ);
    this.garageEnvGroup.add(hoistBody);

    const hoistStripeGeo = this.trackGeo(new THREE.BoxGeometry(0.94, 0.09, 0.58));
    const hoistStripe = new THREE.Mesh(hoistStripeGeo, this.hazardMat);
    hoistStripe.position.set(lCfg.gantryHoistX, lCfg.gantryRailY - 0.14, lCfg.gantryHoistZ);
    this.garageEnvGroup.add(hoistStripe);

    const cableLineGeo = this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 6));
    const hoistCable = new THREE.Mesh(cableLineGeo, this.darkTrimMat);
    hoistCable.position.set(lCfg.gantryHoistX, lCfg.gantryRailY - 0.8, lCfg.gantryHoistZ);
    this.garageEnvGroup.add(hoistCable);

    const hookBlockGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.22, 0.14));
    const hookBlock = new THREE.Mesh(hookBlockGeo, this.steelBeamMat);
    hookBlock.position.set(lCfg.gantryHoistX, lCfg.gantryRailY - 1.18, lCfg.gantryHoistZ);
    this.garageEnvGroup.add(hookBlock);

    // ---- MID-HIGH STEEL GRATING CATWALK + SLENDER SAFETY HANDRAILS ----
    const catwalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.gratingMap,
        color: mCfg.catwalkTint,
        roughness: 0.75,
        metalness: 0.45,
      })
    );

    const catwalkSections: { xStart: number; xEnd: number }[] = [
      { xStart: lCfg.leftWallX + 0.1, xEnd: -3.2 },
      { xStart: 3.2, xEnd: lCfg.rightWallX - 0.1 },
    ];
    const cwZ = lCfg.backWallZ + lCfg.catwalkDepth * 0.5 + 0.08;
    const cwFrontZ = lCfg.backWallZ + lCfg.catwalkDepth + 0.06;
    const stanchionGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.022, 0.022, lCfg.catwalkRailHeight, 6)
    );
    const bracketGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 0.09, 1.18));

    for (let s = 0; s < catwalkSections.length; s++) {
      const sec = catwalkSections[s];
      const secW = sec.xEnd - sec.xStart;
      const secCenterX = (sec.xStart + sec.xEnd) * 0.5;

      // Perforated steel grating deck
      const deckGeo = this.trackGeo(new THREE.BoxGeometry(secW, 0.08, lCfg.catwalkDepth));
      const deck = new THREE.Mesh(deckGeo, catwalkMat);
      deck.position.set(secCenterX, lCfg.catwalkY, cwZ);
      this.garageEnvGroup.add(deck);

      // Front fascia girder & toe kickplate
      const fasciaGeo = this.trackGeo(new THREE.BoxGeometry(secW, 0.14, 0.06));
      const fascia = new THREE.Mesh(fasciaGeo, this.steelBeamMat);
      fascia.position.set(secCenterX, lCfg.catwalkY + 0.03, cwFrontZ);
      this.garageEnvGroup.add(fascia);

      // Dual slender horizontal safety handrails
      const topRailGeo = this.trackGeo(new THREE.CylinderGeometry(0.024, 0.024, secW, 6));
      topRailGeo.rotateZ(Math.PI * 0.5);
      for (const railRatio of [0.52, 1.0]) {
        const rail = new THREE.Mesh(topRailGeo, this.steelBeamMat);
        rail.position.set(
          secCenterX,
          lCfg.catwalkY + lCfg.catwalkRailHeight * railRatio,
          cwFrontZ
        );
        this.garageEnvGroup.add(rail);
      }

      // Vertical handrail posts & diagonal under-deck wall brackets
      const postCount = Math.max(3, Math.round(secW / 1.45));
      for (let p = 0; p <= postCount; p++) {
        const px = sec.xStart + (p / postCount) * secW;
        const post = new THREE.Mesh(stanchionGeo, this.steelBeamMat);
        post.position.set(px, lCfg.catwalkY + lCfg.catwalkRailHeight * 0.5, cwFrontZ);
        this.garageEnvGroup.add(post);

        if (p % 2 === 0) {
          const bracket = new THREE.Mesh(bracketGeo, this.darkTrimMat);
          bracket.position.set(px, lCfg.catwalkY - 0.36, cwZ - 0.06);
          bracket.rotation.x = 0.58;
          this.garageEnvGroup.add(bracket);
        }
      }
    }
  }

  // ============================================================================
  // 4. INDUSTRIAL PROPS (CRATES, FUEL DRUMS, CONTROL CABINET) & 2 EXHAUST FANS
  // ============================================================================

  private buildIndustrialPropsAndExhaustFans(floorY: number): void {
    // ---- LEFT MID-BACKGROUND: STACKED AMMO CRATES & LOW FUEL DRUMS ----
    this.addMilitaryCrate(floorY, -5.05, -4.65, 1.25, 0.72, 0.82, 0.24, this.crateOliveMat);
    this.addMilitaryCrate(floorY, -5.75, -5.75, 1.15, 0.68, 0.78, -0.14, this.crateSlateMat);
    this.addMilitaryCrate(
      floorY + 0.72,
      -5.12,
      -4.74,
      0.92,
      0.52,
      0.64,
      0.48,
      this.crateSlateMat
    );

    this.addFuelDrum(floorY, -4.15, -6.15, 0.33, 0.94);
    this.addFuelDrum(floorY, -4.78, -6.58, 0.33, 0.94);
    this.addFuelDrum(floorY, -3.72, -6.78, 0.31, 0.88);

    // ---- RIGHT MID-BACKGROUND: TOOL RACK / ELECTRICAL CABINET + CRATES & DRUMS ----
    this.addElectricalControlCabinet(floorY, 5.42, -5.35, -0.26);
    this.addMilitaryCrate(floorY, 4.92, -6.95, 1.18, 0.66, 0.76, -0.22, this.crateOliveMat);
    this.addMilitaryCrate(floorY + 0.66, 4.98, -7.0, 0.86, 0.48, 0.58, 0.14, this.crateSlateMat);
    this.addFuelDrum(floorY, 4.12, -6.45, 0.32, 0.9);
    this.addFuelDrum(floorY, 6.22, -6.55, 0.33, 0.94);

    // ---- TWO LARGE ANIMATED RECESSED EXHAUST FANS ON BOTH SIDES OF BLAST DOOR ----
    const fCfg = GARAGE_ENV_CONFIG.fans;
    const lCfg = GARAGE_ENV_CONFIG.lights;

    const ringGeo = this.trackGeo(
      new THREE.TorusGeometry(fCfg.radius, 0.13, 10, 24)
    );
    const shroudGeo = this.trackGeo(
      new THREE.CylinderGeometry(fCfg.radius + 0.04, fCfg.radius + 0.04, 0.44, 24, 1, true)
    );
    shroudGeo.rotateX(Math.PI * 0.5);

    const backGlowGeo = this.trackGeo(new THREE.CircleGeometry(fCfg.radius * 0.94, 24));
    const backGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: fCfg.backlightColor,
        transparent: true,
        opacity: fCfg.backlightOpacity,
      })
    );

    const hubGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.14, 14));
    hubGeo.rotateX(Math.PI * 0.5);
    const bladeGeo = this.trackGeo(new THREE.BoxGeometry(fCfg.radius * 0.78, 0.26, 0.04));
    const housingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: fCfg.housingColor,
        roughness: 0.72,
        metalness: 0.46,
      })
    );
    const bladeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: fCfg.bladeColor,
        roughness: 0.64,
        metalness: 0.52,
      })
    );
    const grilleBarGeo = this.trackGeo(new THREE.BoxGeometry(fCfg.radius * 1.98, 0.036, 0.04));

    for (let i = 0; i < fCfg.positions.length; i++) {
      const pos = fCfg.positions[i];
      const fanGroup = new THREE.Group();
      fanGroup.position.set(pos.x, pos.y, pos.z);

      // Circular armored vent shroud & outer trim ring
      const shroud = new THREE.Mesh(shroudGeo, housingMat);
      shroud.position.z = 0.06;
      fanGroup.add(shroud);

      const bezel = new THREE.Mesh(ringGeo, this.steelBeamMat);
      bezel.position.z = 0.24;
      fanGroup.add(bezel);

      // Cool backlit vent glow disc behind turbine blades
      const glowDisc = new THREE.Mesh(backGlowGeo, backGlowMat);
      glowDisc.position.z = -0.08;
      fanGroup.add(glowDisc);

      // Rotating 6-blade industrial turbine rotor
      const rotor = new THREE.Group();
      rotor.position.z = 0.07;
      rotor.rotation.z = i * 0.65;

      const hub = new THREE.Mesh(hubGeo, this.darkTrimMat);
      rotor.add(hub);

      for (let b = 0; b < fCfg.bladeCount; b++) {
        const angle = (b / fCfg.bladeCount) * Math.PI * 2;
        const bladeHolder = new THREE.Group();
        bladeHolder.rotation.z = angle;

        const blade = new THREE.Mesh(bladeGeo, bladeMat);
        blade.position.x = fCfg.radius * 0.48;
        blade.rotation.x = 0.34;
        bladeHolder.add(blade);
        rotor.add(bladeHolder);
      }
      fanGroup.add(rotor);
      this.fanRotors.push(rotor);

      // Protective front horizontal louver slats + vertical center bar
      for (const offsetY of [-0.58, -0.2, 0.2, 0.58]) {
        const bar = new THREE.Mesh(grilleBarGeo, this.darkTrimMat);
        bar.position.set(0, offsetY, 0.26);
        fanGroup.add(bar);
      }
      const vBar = new THREE.Mesh(grilleBarGeo, this.darkTrimMat);
      vBar.rotation.z = Math.PI * 0.5;
      vBar.position.set(0, 0, 0.26);
      fanGroup.add(vBar);

      // Subtle cool backlight spill from vent into the rear hangar space
      const spill = new THREE.PointLight(
        lCfg.fanSpillColor,
        lCfg.fanSpillIntensity,
        lCfg.fanSpillDistance,
        2.0
      );
      spill.position.set(pos.x, pos.y, pos.z + 0.95);
      this.garageEnvGroup.add(spill);

      this.garageEnvGroup.add(fanGroup);
    }
  }

  private addMilitaryCrate(
    baseY: number,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotY: number,
    bodyMat: THREE.MeshStandardMaterial
  ): void {
    const group = new THREE.Group();
    group.position.set(x, baseY, z);
    group.rotation.y = rotY;

    const bodyGeo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = h * 0.5;
    body.receiveShadow = true;
    group.add(body);

    // Reinforced dark steel lid overhang + corner straps
    const lidGeo = this.trackGeo(new THREE.BoxGeometry(w + 0.05, h * 0.16, d + 0.05));
    const lid = new THREE.Mesh(lidGeo, this.darkTrimMat);
    lid.position.y = h * 0.92;
    group.add(lid);

    const strapGeo = this.trackGeo(new THREE.BoxGeometry(0.07, h + 0.02, d + 0.06));
    for (const sx of [-w * 0.34, w * 0.34]) {
      const strap = new THREE.Mesh(strapGeo, this.steelBeamMat);
      strap.position.set(sx, h * 0.5, 0);
      group.add(strap);
    }

    this.garageEnvGroup.add(group);
  }

  private addFuelDrum(
    baseY: number,
    x: number,
    z: number,
    radius: number,
    height: number
  ): void {
    const group = new THREE.Group();
    group.position.set(x, baseY, z);

    const bodyGeo = this.trackGeo(new THREE.CylinderGeometry(radius, radius, height, 14));
    const body = new THREE.Mesh(bodyGeo, this.drumMat);
    body.position.y = height * 0.5;
    body.receiveShadow = true;
    group.add(body);

    // Middle identification band
    const bandGeo = this.trackGeo(
      new THREE.CylinderGeometry(radius + 0.008, radius + 0.008, height * 0.24, 14)
    );
    const band = new THREE.Mesh(bandGeo, this.drumAccentMat);
    band.position.y = height * 0.55;
    group.add(band);

    // Rolled steel structural ribs
    const ribGeo = this.trackGeo(new THREE.TorusGeometry(radius + 0.01, 0.014, 6, 14));
    ribGeo.rotateX(Math.PI * 0.5);
    for (const ry of [height * 0.04, height * 0.35, height * 0.7, height * 0.97]) {
      const rib = new THREE.Mesh(ribGeo, this.darkTrimMat);
      rib.position.y = ry;
      group.add(rib);
    }

    this.garageEnvGroup.add(group);
  }

  private addElectricalControlCabinet(
    floorY: number,
    x: number,
    z: number,
    rotY: number
  ): void {
    const group = new THREE.Group();
    group.position.set(x, floorY, z);
    group.rotation.y = rotY;

    const w = 1.08;
    const h = 1.92;
    const d = 0.62;

    const bodyGeo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const body = new THREE.Mesh(bodyGeo, this.steelBeamMat);
    body.position.y = h * 0.5;
    body.receiveShadow = true;
    group.add(body);

    // Recessed front control panel bay
    const insetGeo = this.trackGeo(new THREE.BoxGeometry(w * 0.82, h * 0.44, 0.06));
    const inset = new THREE.Mesh(insetGeo, this.darkTrimMat);
    inset.position.set(0, h * 0.68, d * 0.5 - 0.01);
    group.add(inset);

    // Lower ventilation louver slats
    const slatGeo = this.trackGeo(new THREE.BoxGeometry(w * 0.72, 0.04, 0.04));
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(slatGeo, this.darkTrimMat);
      slat.position.set(0, 0.28 + i * 0.11, d * 0.5 + 0.01);
      group.add(slat);
    }

    // Two small industrial telemetry status LEDs (emerald & warm amber)
    const ledGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.045, 0.04));
    const ledSpecs = [
      { hex: 0x34d399, ox: -0.24, oy: h * 0.76, phase: 0.0 },
      { hex: 0xf59e0b, ox: -0.1, oy: h * 0.76, phase: 2.3 },
    ];
    for (let i = 0; i < ledSpecs.length; i++) {
      const spec = ledSpecs[i];
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: spec.hex,
          transparent: true,
          opacity: 0.9,
        })
      );
      const led = new THREE.Mesh(ledGeo, mat);
      led.position.set(spec.ox, spec.oy, d * 0.5 + 0.03);
      group.add(led);
      this.statusLedMats.push({ mat, phase: spec.phase, baseHex: spec.hex });
    }

    this.garageEnvGroup.add(group);
  }

  // ============================================================================
  // 5. 3-POINT SEPARATION RIM/KICK LIGHTS & PHYSICAL CEILING FIXTURES
  // ============================================================================

  private buildThreePointRimLightsAndFixtures(_floorY: number): void {
    const lCfg = GARAGE_ENV_CONFIG.lights;
    const layout = GARAGE_ENV_CONFIG.layout;

    // 1. Left cool cyan-blue rim/kick directional light separating dark hulls from back wall
    this.leftRimLight = new THREE.DirectionalLight(
      lCfg.leftRimColor,
      lCfg.leftRimIntensity
    );
    this.leftRimLight.position.set(
      lCfg.leftRimPosition.x,
      lCfg.leftRimPosition.y,
      lCfg.leftRimPosition.z
    );
    this.garageEnvGroup.add(this.leftRimLight);

    // 2. Right subtle warm amber industrial kick light adding crisp opposing edge contrast
    this.rightRimLight = new THREE.DirectionalLight(
      lCfg.rightRimColor,
      lCfg.rightRimIntensity
    );
    this.rightRimLight.position.set(
      lCfg.rightRimPosition.x,
      lCfg.rightRimPosition.y,
      lCfg.rightRimPosition.z
    );
    this.garageEnvGroup.add(this.rightRimLight);

    // 3. Physical overhead industrial ceiling light hoods with emissive LED tubes
    const hoodGeo = this.trackGeo(new THREE.BoxGeometry(2.6, 0.16, 0.52));
    const tubeGeo = this.trackGeo(new THREE.BoxGeometry(2.35, 0.05, 0.22));
    const fixturePositions: [number, number, number][] = [
      [0, layout.trussY - 0.36, -0.55],
      [0, layout.trussY - 0.36, -4.4],
      [-4.2, layout.trussY - 0.36, -5.8],
      [4.2, layout.trussY - 0.36, -5.8],
    ];

    for (let i = 0; i < fixturePositions.length; i++) {
      const [fx, fy, fz] = fixturePositions[i];
      const hood = new THREE.Mesh(hoodGeo, this.darkTrimMat);
      hood.position.set(fx, fy, fz);
      this.garageEnvGroup.add(hood);

      const tubeMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: lCfg.ceilingTubeColor,
          transparent: true,
          opacity: 0.92,
        })
      );
      this.ceilingTubeMats.push(tubeMat);

      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.position.set(fx, fy - 0.08, fz);
      this.garageEnvGroup.add(tube);
    }
  }

  // ============================================================================
  // 6. VOLUMETRIC LIGHT SHAFTS (Soft Additive GLSL ShaderMaterial)
  // ============================================================================

  private buildVolumetricLightShafts(): void {
    const vCfg = GARAGE_ENV_CONFIG.volumetricShafts;
    if (!vCfg.enabled) {
      return;
    }

    for (let i = 0; i < vCfg.shafts.length; i++) {
      const def = vCfg.shafts[i];
      const geo = this.trackGeo(
        new THREE.CylinderGeometry(def.topRadius, def.bottomRadius, def.height, 28, 1, true)
      );
      const baseOpacity =
        def.opacityRole === 'main' ? vCfg.mainOpacity : vCfg.sideOpacity;

      const mat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: VOLUMETRIC_SHAFT_VERT,
          fragmentShader: VOLUMETRIC_SHAFT_FRAG,
          uniforms: {
            uColor: { value: new THREE.Color(def.color) },
            uOpacity: { value: baseOpacity },
            uTime: { value: i * 1.9 },
            uFlicker: { value: 1.0 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(def.position.x, def.position.y, def.position.z);
      mesh.rotation.set(def.rotation.x, def.rotation.y, def.rotation.z);
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;

      this.garageEnvGroup.add(mesh);
      this.volumetricMats.push({
        mat,
        syncWithFlicker: def.opacityRole === 'main',
      });
    }
  }

  // ============================================================================
  // 7. AMBIENT DUST MOTES (Single Lightweight THREE.Points Pool)
  // ============================================================================

  private buildAmbientDustMotes(): void {
    const dCfg = GARAGE_ENV_CONFIG.dustMotes;
    if (!dCfg.enabled || dCfg.count <= 0) {
      return;
    }

    const count = dCfg.count;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const minB = dCfg.boundsMin;
    const maxB = dCfg.boundsMax;
    const spanX = maxB.x - minB.x;
    const spanY = maxB.y - minB.y;
    const spanZ = maxB.z - minB.z;

    for (let i = 0; i < count; i++) {
      const rx = this.deterministicHash(i * 19.3 + 1);
      const ry = this.deterministicHash(i * 19.3 + 2);
      const rz = this.deterministicHash(i * 19.3 + 3);
      const rs = this.deterministicHash(i * 19.3 + 4);
      const rp = this.deterministicHash(i * 19.3 + 5);

      positions[i * 3] = minB.x + rx * spanX;
      positions[i * 3 + 1] = minB.y + ry * spanY;
      positions[i * 3 + 2] = minB.z + rz * spanZ;

      sizes[i] = dCfg.minSizePx + rs * (dCfg.maxSizePx - dCfg.minSizePx);
      phases[i] = rp * Math.PI * 2;

      const dirX = (this.deterministicHash(i * 19.3 + 6) - 0.5) * 2;
      const dirY = 0.2 + this.deterministicHash(i * 19.3 + 7) * 0.8;
      const dirZ = (this.deterministicHash(i * 19.3 + 8) - 0.5) * 2;
      this.dustData.push({
        vx: dirX * dCfg.driftSpeed * 0.55,
        vy: dirY * dCfg.driftSpeed * 0.45,
        vz: dirZ * dCfg.driftSpeed * 0.45,
        swayAmp: 0.04 + this.deterministicHash(i * 19.3 + 9) * 0.06,
        swayFreq: 0.4 + this.deterministicHash(i * 19.3 + 10) * 0.5,
        phase: phases[i],
      });
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    this.dustPosAttr = new THREE.BufferAttribute(positions, 3);
    this.dustPosAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.dustPosAttr);
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.dustMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: DUST_MOTE_VERT,
        fragmentShader: DUST_MOTE_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(dCfg.color) },
          uOpacity: { value: dCfg.opacity },
          uTime: { value: 0 },
          uFlicker: { value: this.flickerFactor },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );

    this.dustPositions = positions;
    this.dustPoints = new THREE.Points(geo, this.dustMat);
    this.dustPoints.renderOrder = 3;
    this.dustPoints.frustumCulled = false;
    this.garageEnvGroup.add(this.dustPoints);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.garageEnvGroup.visible = false;

    for (const geo of this.disposableGeos) {
      safeDisposeResource(geo);
    }
    for (const mat of this.disposableMats) {
      safeDisposeResource(mat);
    }
    for (const tex of this.disposableTextures) {
      safeDisposeResource(tex);
    }

    this.disposableGeos.length = 0;
    this.disposableMats.length = 0;
    this.disposableTextures.length = 0;
    this.fanRotors.length = 0;
    this.volumetricMats.length = 0;
    this.statusLedMats.length = 0;
    this.underglowLights.length = 0;
    this.ceilingTubeMats.length = 0;
    this.dustData.length = 0;
  }
}
