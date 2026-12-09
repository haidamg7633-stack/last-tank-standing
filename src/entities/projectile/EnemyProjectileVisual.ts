import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';
import type { AssetLoader } from '../../utils/AssetLoader';
import type { EnemyProjectileLogic } from './EnemyProjectileLogic';

const visCfg = GAME_CONFIG.enemyProjectile.placeholder;

// ============================================================================
// Dark Purple-Black Void Shell Fresnel Shader (Shared Material, Zero White BG)
// ============================================================================
const VOID_SHELL_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = normalize(position);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const VOID_SHELL_FRAG = /* glsl */ `
  uniform vec3 uVoidColor;
  uniform vec3 uPurpleColor;
  uniform vec3 uMagentaColor;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
    float rim = pow(1.0 - ndotv, 1.35);

    // Subtle organic dark violet energy veins wrapping around the outer void shell
    float swirl = sin(vLocalPos.x * 8.0 + vLocalPos.y * 6.0) * cos(vLocalPos.z * 7.0 - vLocalPos.y * 5.0);
    float vein = smoothstep(0.15, 0.78, swirl);

    vec3 col = mix(uPurpleColor, uVoidColor, clamp(rim * 1.15, 0.0, 1.0));
    col = mix(col, uMagentaColor * 0.65, vein * (1.0 - rim) * 0.45);

    // Deep opaque dark-purple rim with semi-translucent center so white-pink starburst shines through
    float alpha = mix(0.46, 0.96, clamp(rim * 1.25, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Pre-renders the internal blazing white-pink starburst + jagged pink lightning
 * core (`#ffffff` -> `#f0abfc` -> `#d946ef`) on a strictly transparent canvas.
 */
function createVoidStarCoreTexture(): THREE.CanvasTexture {
  const size = 256;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // 1. Radiant magenta-pink inner aura glow
    const bgGrad = ctx.createRadialGradient(half, half, 4, half, half, half * 0.92);
    bgGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    bgGrad.addColorStop(0.24, 'rgba(240, 171, 252, 0.95)');
    bgGrad.addColorStop(0.56, 'rgba(217, 70, 239, 0.62)');
    bgGrad.addColorStop(0.84, 'rgba(134, 25, 143, 0.22)');
    bgGrad.addColorStop(1.0, 'rgba(46, 2, 73, 0.0)');
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // 2. Crisp multi-pointed white-pink starburst rays radiating from center
    const rayCount = 12;
    for (let i = 0; i < rayCount; i++) {
      const a = (i / rayCount) * Math.PI * 2;
      const len = i % 2 === 0 ? half * 0.84 : half * 0.56;
      const hw = i % 2 === 0 ? 11 : 7;
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(a);
      const rGrad = ctx.createLinearGradient(0, 0, len, 0);
      rGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      rGrad.addColorStop(0.45, 'rgba(240, 171, 252, 0.88)');
      rGrad.addColorStop(1.0, 'rgba(217, 70, 239, 0.0)');
      ctx.fillStyle = rGrad;
      ctx.beginPath();
      ctx.moveTo(0, -hw);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, hw);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 3. Sharp jagged pink-white lightning arcs crackling inside the orb
    const boltAngles = [0.25, 1.35, 2.55, 3.85, 5.1];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    for (let b = 0; b < boltAngles.length; b++) {
      const baseA = boltAngles[b];
      ctx.beginPath();
      ctx.moveTo(half, half);
      for (let s = 1; s <= 4; s++) {
        const frac = s / 4;
        const r = frac * half * 0.86;
        const jitter = (s % 2 === 0 ? 1 : -1) * 0.24 * (1 - frac * 0.3);
        const px = half + Math.cos(baseA + jitter) * r;
        const py = half + Math.sin(baseA + jitter) * r;
        ctx.lineTo(px, py);
      }
      ctx.shadowColor = '#d946ef';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 5.5;
      ctx.stroke();

      ctx.shadowBlur = 4;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // 4. Blinding pure white pinpoint star heart
    const coreGrad = ctx.createRadialGradient(half, half, 0, half, half, half * 0.28);
    coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    coreGrad.addColorStop(0.55, 'rgba(255, 240, 255, 0.92)');
    coreGrad.addColorStop(1.0, 'rgba(240, 171, 252, 0.0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a slender organic wavy closed 3D orbital tendril loop wrapping around
 * the void orb (reproduces the jagged ink-black/purple energy rings in the ref).
 */
function createOrbitTendrilGeometry(
  baseRadius: number,
  tubeRadius: number,
  wobbleAmp: number,
  waveCount: number,
  phase: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 36;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = baseRadius + Math.sin(a * waveCount + phase) * wobbleAmp;
    const y = Math.cos(a * (waveCount - 1) - phase) * wobbleAmp * 1.15;
    pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  return new THREE.TubeGeometry(curve, 44, tubeRadius, 6, true);
}

// ============================================================================
// Shared Static Geometries & Materials (Zero per-shot GPU allocations)
// ============================================================================
const R = visCfg.radius;
const sharedShellGeo = new THREE.SphereGeometry(R, 22, 16);
const sharedCorePlaneGeo = new THREE.PlaneGeometry(R * 1.88, R * 1.88);
const sharedInnerStarSphereGeo = new THREE.SphereGeometry(R * 0.36, 12, 10);

const sharedTendrilGeoA = createOrbitTendrilGeometry(R * 1.34, R * 0.068, R * 0.14, 5, 0.2);
const sharedTendrilGeoB = createOrbitTendrilGeometry(R * 1.48, R * 0.056, R * 0.17, 4, 1.9);
const sharedTendrilGeoC = createOrbitTendrilGeometry(R * 1.24, R * 0.052, R * 0.11, 6, 3.7);
const sharedVoidHaloRingGeo = new THREE.RingGeometry(R * 1.18, R * 1.56, 36);

const sharedShellMat = new THREE.ShaderMaterial({
  vertexShader: VOID_SHELL_VERT,
  fragmentShader: VOID_SHELL_FRAG,
  uniforms: {
    uVoidColor: { value: new THREE.Color(visCfg.shellVoidColor) },
    uPurpleColor: { value: new THREE.Color(visCfg.shellDarkColor) },
    uMagentaColor: { value: new THREE.Color(visCfg.lightningColor) },
  },
  transparent: true,
  blending: THREE.NormalBlending,
  depthWrite: false,
});

const sharedStarCoreMat = new THREE.MeshBasicMaterial({
  map: createVoidStarCoreTexture(),
  color: 0xffffff,
  transparent: true,
  opacity: 0.98,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  depthWrite: false,
});

const sharedInnerStarMat = new THREE.MeshBasicMaterial({
  color: visCfg.coreWhiteColor,
  transparent: true,
  opacity: 0.95,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

const sharedTendrilMatDark = new THREE.MeshBasicMaterial({
  color: visCfg.tendrilColor,
  transparent: true,
  opacity: 0.92,
  blending: THREE.NormalBlending,
  depthWrite: false,
});

const sharedTendrilMatPurple = new THREE.MeshBasicMaterial({
  color: visCfg.tendrilHighlightColor,
  transparent: true,
  opacity: 0.84,
  blending: THREE.NormalBlending,
  depthWrite: false,
});

const sharedVoidHaloRingMat = new THREE.MeshBasicMaterial({
  color: visCfg.shellDarkColor,
  transparent: true,
  opacity: 0.42,
  blending: THREE.NormalBlending,
  side: THREE.DoubleSide,
  depthWrite: false,
});

/**
 * Pure visual representation of a `quai-02` Enemy Projectile (modeled after Ref Image):
 * Dark purple-black void energy orb (`#2e0249` / `#120024`) housing a blazing white-pink
 * starburst & jagged pink lightning core (`#ffffff` -> `#f0abfc` / `#d946ef`), orbited by
 * 3 slender spinning dark void-purple energy rings/tendrils in flight.
 */
export class EnemyProjectileVisual {
  public readonly root = new THREE.Group();
  private readonly starCoreGroup = new THREE.Group();
  private readonly orbitRingA = new THREE.Group();
  private readonly orbitRingB = new THREE.Group();
  private readonly orbitRingC = new THREE.Group();
  private elapsed = 0;

  constructor(assetLoader: AssetLoader) {
    const model = assetLoader.createModelSync('enemyProjectile', () =>
      this.createPlaceholderMesh()
    );
    this.root.add(model);
  }

  public createPlaceholderMesh(): THREE.Object3D {
    const group = new THREE.Group();

    // 1. Blinding white-pink starburst + jagged pink lightning core (3 crossed planes + inner star)
    const planeXY = new THREE.Mesh(sharedCorePlaneGeo, sharedStarCoreMat);
    const planeXZ = new THREE.Mesh(sharedCorePlaneGeo, sharedStarCoreMat);
    planeXZ.rotation.x = Math.PI * 0.5;
    const planeYZ = new THREE.Mesh(sharedCorePlaneGeo, sharedStarCoreMat);
    planeYZ.rotation.y = Math.PI * 0.5;
    const innerHeart = new THREE.Mesh(sharedInnerStarSphereGeo, sharedInnerStarMat);

    planeXY.renderOrder = 4;
    planeXZ.renderOrder = 4;
    planeYZ.renderOrder = 4;
    innerHeart.renderOrder = 5;
    this.starCoreGroup.add(planeXY, planeXZ, planeYZ, innerHeart);
    group.add(this.starCoreGroup);

    // 2. Deep dark purple-black void outer sphere shell (#2e0249 / #120024)
    const shell = new THREE.Mesh(sharedShellGeo, sharedShellMat);
    shell.renderOrder = 3;
    group.add(shell);

    // 3. 3 Slender dark void-purple energy rings/tendrils orbiting around the orb
    const tendrilA = new THREE.Mesh(sharedTendrilGeoA, sharedTendrilMatDark);
    const haloA = new THREE.Mesh(sharedVoidHaloRingGeo, sharedVoidHaloRingMat);
    haloA.rotation.x = Math.PI * 0.5;
    tendrilA.renderOrder = 6;
    haloA.renderOrder = 5;
    this.orbitRingA.add(tendrilA, haloA);
    this.orbitRingA.rotation.set(0.55, 0.2, 0.38);

    const tendrilB = new THREE.Mesh(sharedTendrilGeoB, sharedTendrilMatPurple);
    tendrilB.renderOrder = 6;
    this.orbitRingB.add(tendrilB);
    this.orbitRingB.rotation.set(-0.78, 0.65, -0.45);

    const tendrilC = new THREE.Mesh(sharedTendrilGeoC, sharedTendrilMatDark);
    tendrilC.renderOrder = 6;
    this.orbitRingC.add(tendrilC);
    this.orbitRingC.rotation.set(1.18, -0.4, 0.92);

    group.add(this.orbitRingA, this.orbitRingB, this.orbitRingC);

    return group;
  }

  public syncFromLogic(logic: EnemyProjectileLogic, dt: number): void {
    this.elapsed += dt;
    this.root.position.set(
      logic.x,
      GAME_CONFIG.enemyProjectile.flightHeight,
      logic.z
    );
    this.root.rotation.y = logic.rotationY;

    // Spin inner starburst & 3 dark void-purple orbital rings on skewed 3D axes during flight
    this.starCoreGroup.rotation.y += dt * 4.2;
    this.starCoreGroup.rotation.z -= dt * 3.1;

    this.orbitRingA.rotation.y += dt * 5.8;
    this.orbitRingA.rotation.x += dt * 2.2;

    this.orbitRingB.rotation.z -= dt * 6.4;
    this.orbitRingB.rotation.y -= dt * 2.8;

    this.orbitRingC.rotation.x += dt * 5.1;
    this.orbitRingC.rotation.z += dt * 3.4;

    const pulse = 1 + Math.sin(this.elapsed * 14) * 0.08;
    this.root.scale.setScalar(pulse);
  }

  public dispose(): void {
    // Shared static geometries & materials stay cached across projectile lifetimes
  }
}
