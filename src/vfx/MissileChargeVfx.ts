import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import { StylizedElectricSpriteCluster } from './StylizedElectricVfx';

const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GLOW_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uInnerColor;
  uniform vec3 uOuterColor;
  varying vec2 vUv;

  void main() {
    float d = length(vUv - vec2(0.5)) * 2.0;
    float glow = pow(clamp(1.0 - d, 0.0, 1.0), 2.4);
    float core = pow(clamp(1.0 - d * 2.0, 0.0, 1.0), 2.5);
    vec3 col = mix(uOuterColor, uInnerColor, core);
    gl_FragColor = vec4(col * 1.35, glow * uOpacity);
  }
`;

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (250.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.1) * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * 1.55, a);
  }
`;

/**
 * Firepower 2 (`atk-02`) Top-Barrel Converging-Particle Charge-Up VFX:
 * Inspired by `atk-01`'s charge feel (bright growing core + slender crackling mini arcs)
 * with ALL rings completely removed — instead surrounded by energy particles that gather
 * from the surrounding space and accelerate inward into the launcher focal point.
 */
export class MissileChargeVfx {
  public readonly root = new THREE.Group();

  private readonly coreOrb: THREE.Mesh;
  private readonly coreOrbMat: THREE.MeshBasicMaterial;
  private readonly glowPlane: THREE.Mesh;
  private readonly glowMat: THREE.ShaderMaterial;

  private readonly arcCluster: StylizedElectricSpriteCluster;
  private arcRefreshTimer = 0;

  private readonly particles: THREE.Points;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.ShaderMaterial;
  private readonly particlePositions: Float32Array;
  private readonly particleAlphas: Float32Array;
  private readonly particleDirs: Float32Array;
  private readonly particleRadii: Float32Array;
  private readonly particlePhases: Float32Array;
  private readonly particleSwirl: Float32Array;
  private readonly particleCount: number;

  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private elapsed = 0;

  constructor() {
    const cfg = GAME_CONFIG.upgrades.firepower2.chargeVfx;
    this.particleCount = cfg.particleCount;

    // 1. Growing hot white-gold core point
    const orbGeo = new THREE.SphereGeometry(cfg.coreBaseRadius, 12, 10);
    this.disposableGeos.push(orbGeo);
    this.coreOrbMat = new THREE.MeshBasicMaterial({
      color: cfg.coreColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.coreOrbMat);
    this.coreOrb = new THREE.Mesh(orbGeo, this.coreOrbMat);
    this.root.add(this.coreOrb);

    // Soft warm focal bloom around core point (no hard ring border)
    const glowGeo = new THREE.PlaneGeometry(1.5, 1.5);
    this.disposableGeos.push(glowGeo);
    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: {
        uOpacity: { value: 0 },
        uInnerColor: { value: new THREE.Color(cfg.coreColor) },
        uOuterColor: { value: new THREE.Color(cfg.glowColor) },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMats.push(this.glowMat);
    this.glowPlane = new THREE.Mesh(glowGeo, this.glowMat);
    this.glowPlane.rotation.x = -Math.PI / 4;
    this.root.add(this.glowPlane);

    // 2. Stylized orange-gold crackling anime electric arcs around the focal point
    this.arcCluster = new StylizedElectricSpriteCluster({
      count: Math.max(2, Math.min(4, cfg.arcCount)),
      glowColor: cfg.glowColor,
      coreColor: 0xffffff,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      renderOrder: 6,
    });
    this.root.add(this.arcCluster.root);

    // 3. Converging energy particles drawn inward from surrounding space toward launcher center
    this.particlePositions = new Float32Array(this.particleCount * 3);
    this.particleAlphas = new Float32Array(this.particleCount);
    this.particleDirs = new Float32Array(this.particleCount * 3);
    this.particleRadii = new Float32Array(this.particleCount);
    this.particlePhases = new Float32Array(this.particleCount);
    this.particleSwirl = new Float32Array(this.particleCount);

    const sizes = new Float32Array(this.particleCount);
    const colors = new Float32Array(this.particleCount * 3);
    const colA = new THREE.Color(cfg.particleColor);
    const colB = new THREE.Color(cfg.particleSecondaryColor);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < this.particleCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.72;
      this.particleDirs[i * 3] = Math.cos(theta) * Math.cos(phi);
      this.particleDirs[i * 3 + 1] = Math.sin(phi);
      this.particleDirs[i * 3 + 2] = Math.sin(theta) * Math.cos(phi);

      this.particleRadii[i] = cfg.particleStartRadius * (0.72 + Math.random() * 0.45);
      this.particlePhases[i] = Math.random();
      this.particleSwirl[i] = (i % 2 === 0 ? 1 : -1) * (0.5 + Math.random() * 0.8);
      sizes[i] = 0.22 + Math.random() * 0.24;

      tmpCol.copy(colA).lerp(colB, Math.random() * 0.7);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.particlePositions, 3)
    );
    this.particleGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.particleAlphas, 1)
    );
    this.particleGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.particleGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.disposableGeos.push(this.particleGeo);

    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uOpacity: { value: 0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.particleMat);

    this.particles = new THREE.Points(this.particleGeo, this.particleMat);
    this.root.add(this.particles);

    this.root.visible = false;
  }

  private refreshMiniArcs(progress: number): void {
    this.arcCluster.randomizeFrames();
    const slots = this.arcCluster.slots;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const theta = (i / slots.length) * Math.PI * 2 + Math.random() * 1.4;
      const phi = (Math.random() - 0.5) * 0.9;
      const r = 0.24 + 0.24 * progress + Math.random() * 0.14;
      const sz = 0.52 + 0.42 * progress + Math.random() * 0.18;
      const flipX = Math.random() < 0.5 ? -1 : 1;
      slot.mesh.position.set(
        Math.cos(theta) * Math.cos(phi) * r,
        Math.sin(phi) * r,
        Math.sin(theta) * Math.cos(phi) * r
      );
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 1.1,
        -theta + Math.PI * 0.5,
        Math.random() * Math.PI * 2
      );
      slot.mesh.scale.set(sz * flipX, sz, 1);
    }
  }

  public sync(isCharging: boolean, progress: number, dt: number): void {
    this.root.visible = isCharging;
    if (!isCharging) {
      this.elapsed = 0;
      this.arcRefreshTimer = 0;
      return;
    }

    this.elapsed += dt;
    const p = Math.max(0, Math.min(1, progress));
    const pulse = 1 + Math.sin(this.elapsed * 34) * 0.08 * p;

    // 1. Growing hot focal core + soft radial bloom
    this.coreOrb.scale.setScalar((0.2 + 0.9 * p) * pulse);
    this.coreOrbMat.opacity = 0.3 + 0.7 * p;

    this.glowPlane.scale.setScalar(0.45 + 0.68 * p);
    this.glowMat.uniforms.uOpacity.value = 0.2 + 0.65 * p;

    // 2. Stylized crackling electric arc sprites around the focal point
    this.arcCluster.setOpacityMultiplier(0.45 + 0.55 * p);
    this.arcRefreshTimer -= dt;
    if (this.arcRefreshTimer <= 0) {
      this.arcRefreshTimer = 0.068;
      this.refreshMiniArcs(p);
    }

    // 3. Converging energy particles drawn smoothly inward toward (0, 0, 0)
    const posAttr = this.particleGeo.attributes.position as THREE.BufferAttribute;
    const alphaAttr = this.particleGeo.attributes.aAlpha as THREE.BufferAttribute;
    const pullSpeed = 1.55 + 1.55 * p;

    for (let i = 0; i < this.particleCount; i++) {
      const phase = (this.particlePhases[i] + dt * pullSpeed) % 1;
      this.particlePhases[i] = phase;

      // Accelerate inward toward the focal point with a subtle swirl curve
      const radialFactor = Math.pow(1 - phase, 1.4);
      const dist = this.particleRadii[i] * (1 - 0.25 * p) * radialFactor;
      const swirlAngle = phase * this.particleSwirl[i] * 0.9;
      const cosS = Math.cos(swirlAngle);
      const sinS = Math.sin(swirlAngle);

      const dx = this.particleDirs[i * 3];
      const dy = this.particleDirs[i * 3 + 1];
      const dz = this.particleDirs[i * 3 + 2];

      const rx = dx * cosS - dz * sinS;
      const rz = dx * sinS + dz * cosS;

      this.particlePositions[i * 3] = rx * dist;
      this.particlePositions[i * 3 + 1] = dy * dist;
      this.particlePositions[i * 3 + 2] = rz * dist;

      // Soft fade-in on spawn, bright as it converges into core
      const fadeIn = Math.min(1, phase / 0.18);
      const fadeEnd = phase > 0.92 ? (1 - phase) / 0.08 : 1;
      this.particleAlphas[i] = fadeIn * fadeEnd;
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    this.particleMat.uniforms.uOpacity.value = 0.4 + 0.6 * p;
  }

  public dispose(): void {
    this.arcCluster.dispose();
    for (const geo of this.disposableGeos) {
      geo.dispose();
    }
    for (const mat of this.disposableMats) {
      mat.dispose();
    }
  }
}
