import * as THREE from 'three';
import { StylizedElectricSpriteCluster } from './StylizedElectricVfx';

const AURA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURA_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uInnerColor;
  uniform vec3 uOuterColor;
  varying vec2 vUv;

  void main() {
    float d = length(vUv - vec2(0.5)) * 2.0;
    float glow = pow(clamp(1.0 - d, 0.0, 1.0), 2.0);
    float core = pow(clamp(1.0 - d * 1.8, 0.0, 1.0), 2.5);
    vec3 col = mix(uOuterColor, uInnerColor, core);
    gl_FragColor = vec4(col * 1.4, glow * uOpacity);
  }
`;

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (240.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.0) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor * 1.6, a);
  }
`;

const CHARGE_ARC_COUNT = 3;

/**
 * 1-second Laser charge-up VFX anchored to the tank's muzzle:
 * - Contracting energy rings pulling inward
 * - Growing & intensifying white-yellow core orb + magenta-purple aura
 * - Glowing energy particles sucked radially inward into the barrel tip
 * - Brief crackling mini lightning arcs flickering around the charge point
 *   (accelerating gently toward the end of the 1s charge, stopping immediately on fire)
 */
export class LaserChargeVfx {
  public readonly root = new THREE.Group();

  private readonly coreOrb: THREE.Mesh;
  private readonly coreOrbMat: THREE.MeshBasicMaterial;
  private readonly outerRing: THREE.Mesh;
  private readonly outerRingMat: THREE.MeshBasicMaterial;
  private readonly innerRing: THREE.Mesh;
  private readonly innerRingMat: THREE.MeshBasicMaterial;
  private readonly auraPlane: THREE.Mesh;
  private readonly auraMat: THREE.ShaderMaterial;

  private readonly arcCluster: StylizedElectricSpriteCluster;
  private arcRefreshTimer = 0;

  private readonly particles: THREE.Points;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.ShaderMaterial;
  private readonly particlePositions: Float32Array;
  private readonly particleDirs: Float32Array;
  private readonly particlePhases: Float32Array;
  private readonly particleCount = 16;

  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private elapsed = 0;

  constructor() {
    // Core growing white-yellow orb
    const orbGeo = new THREE.SphereGeometry(0.42, 14, 10);
    this.disposableGeos.push(orbGeo);
    this.coreOrbMat = new THREE.MeshBasicMaterial({
      color: 0xfffbeb,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.coreOrbMat);
    this.coreOrb = new THREE.Mesh(orbGeo, this.coreOrbMat);
    this.coreOrb.renderOrder = 7;
    this.root.add(this.coreOrb);

    // Contracting outer magenta-orange ring
    const ringGeo = new THREE.TorusGeometry(0.7, 0.055, 8, 28);
    this.disposableGeos.push(ringGeo);
    this.outerRingMat = new THREE.MeshBasicMaterial({
      color: 0xd946ef,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.outerRingMat);
    this.outerRing = new THREE.Mesh(ringGeo, this.outerRingMat);
    this.outerRing.renderOrder = 7;
    this.root.add(this.outerRing);

    // Secondary fast-spinning golden ring
    const innerRingGeo = new THREE.TorusGeometry(0.48, 0.04, 8, 24);
    this.disposableGeos.push(innerRingGeo);
    this.innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.innerRingMat);
    this.innerRing = new THREE.Mesh(innerRingGeo, this.innerRingMat);
    this.innerRing.renderOrder = 7;
    this.root.add(this.innerRing);

    // Soft magenta-yellow bloom halo
    const auraGeo = new THREE.PlaneGeometry(2.4, 2.4);
    this.disposableGeos.push(auraGeo);
    this.auraMat = new THREE.ShaderMaterial({
      vertexShader: AURA_VERT,
      fragmentShader: AURA_FRAG,
      uniforms: {
        uOpacity: { value: 0 },
        uInnerColor: { value: new THREE.Color(0xfef08a) },
        uOuterColor: { value: new THREE.Color(0xc026d3) },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMats.push(this.auraMat);
    this.auraPlane = new THREE.Mesh(auraGeo, this.auraMat);
    this.auraPlane.rotation.x = -Math.PI / 4;
    this.auraPlane.renderOrder = 6;
    this.root.add(this.auraPlane);

    // Stylized anime electric arcs snapping around the laser muzzle charge point
    this.arcCluster = new StylizedElectricSpriteCluster({
      count: CHARGE_ARC_COUNT,
      glowColor: 0xfacc15,
      coreColor: 0xffffff,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      renderOrder: 7,
    });
    this.root.add(this.arcCluster.root);

    // Inward-sucked energy particles
    this.particlePositions = new Float32Array(this.particleCount * 3);
    this.particleDirs = new Float32Array(this.particleCount * 3);
    this.particlePhases = new Float32Array(this.particleCount);
    const sizes = new Float32Array(this.particleCount);

    for (let i = 0; i < this.particleCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI * 0.7;
      this.particleDirs[i * 3] = Math.cos(theta) * Math.cos(phi);
      this.particleDirs[i * 3 + 1] = Math.sin(phi);
      this.particleDirs[i * 3 + 2] = Math.sin(theta) * Math.cos(phi);
      this.particlePhases[i] = Math.random();
      sizes[i] = 0.22 + Math.random() * 0.24;
    }

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.particlePositions, 3)
    );
    this.particleGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.disposableGeos.push(this.particleGeo);

    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uOpacity: { value: 0 },
        uColor: { value: new THREE.Color(0xfef08a) },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.particleMat);

    this.particles = new THREE.Points(this.particleGeo, this.particleMat);
    this.particles.renderOrder = 7;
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
      const r = 0.26 + 0.34 * progress + Math.random() * 0.16;
      const sz = 0.62 + 0.55 * progress + Math.random() * 0.22;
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
    const pulse = 1 + Math.sin(this.elapsed * 32) * 0.08 * p;

    // Core orb grows & intensifies toward ignition
    const orbScale = (0.18 + 0.92 * p) * pulse;
    this.coreOrb.scale.setScalar(orbScale);
    this.coreOrbMat.opacity = 0.25 + 0.75 * p;

    // Outer ring contracts smoothly inward (2.1 -> 0.35)
    const outerScale = Math.max(0.32, 2.1 - 1.75 * p);
    this.outerRing.scale.setScalar(outerScale);
    this.outerRing.rotation.z += dt * (4 + 8 * p);
    this.outerRingMat.opacity = 0.3 + 0.65 * Math.sin(p * Math.PI * 0.85);

    // Inner ring pulses & contracts in secondary wave
    const wave = (this.elapsed * 1.8) % 1;
    this.innerRing.scale.setScalar(1.65 - 1.3 * wave);
    this.innerRing.rotation.z -= dt * 7;
    this.innerRingMat.opacity = (1 - wave) * (0.4 + 0.6 * p);

    // Bloom aura swells & brightens
    this.auraPlane.scale.setScalar(0.55 + 0.75 * p);
    this.auraMat.uniforms.uOpacity.value = 0.2 + 0.75 * p;

    // Stylized electric arcs flickering rapidly around the muzzle charge point
    this.arcCluster.setOpacityMultiplier(0.45 + 0.55 * p);
    this.arcRefreshTimer -= dt;
    if (this.arcRefreshTimer <= 0) {
      this.arcRefreshTimer = 0.068;
      this.refreshMiniArcs(p);
    }

    // Particles pulled rapidly inward from r = 1.7m into the muzzle center
    const posAttr = this.particleGeo.attributes.position as THREE.BufferAttribute;
    const pullSpeed = 1.6 + 1.4 * p;
    for (let i = 0; i < this.particleCount; i++) {
      this.particlePhases[i] = (this.particlePhases[i] + dt * pullSpeed) % 1;
      const dist = (1 - this.particlePhases[i]) * (1.75 - 0.35 * p);
      this.particlePositions[i * 3] = this.particleDirs[i * 3] * dist;
      this.particlePositions[i * 3 + 1] = this.particleDirs[i * 3 + 1] * dist;
      this.particlePositions[i * 3 + 2] = this.particleDirs[i * 3 + 2] * dist;
    }
    posAttr.needsUpdate = true;
    this.particleMat.uniforms.uOpacity.value = 0.35 + 0.65 * p;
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
