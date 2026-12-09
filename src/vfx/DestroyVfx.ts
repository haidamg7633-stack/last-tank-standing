import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

const HALO_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HALO_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - vec2(0.5)) * 2.0;
    float r = length(p);
    float blueGlow = pow(clamp(1.0 - r, 0.0, 1.0), 1.9);
    float whiteCore = pow(clamp(1.0 - r * 2.1, 0.0, 1.0), 2.4);
    vec3 col = mix(vec3(0.18, 0.52, 1.0), vec3(1.0, 1.0, 1.0), whiteCore);
    gl_FragColor = vec4(col * 1.4, blueGlow * uOpacity);
  }
`;

const SPARK_VERT = /* glsl */ `
  attribute float aSize;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (220.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const SPARK_FRAG = /* glsl */ `
  uniform float uOpacity;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.0) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.75, 0.92, 1.0) * 1.6, a);
  }
`;

// Shared static geometries for high-volume enemy kills (zero geometry leak)
const sharedHaloGeo = new THREE.PlaneGeometry(3.2, 3.2);
const sharedVertSpikeGeo = new THREE.OctahedronGeometry(0.45, 0);
sharedVertSpikeGeo.scale(0.42, 2.35, 0.42);
const sharedHorizSpikeGeo = new THREE.OctahedronGeometry(0.45, 0);
sharedHorizSpikeGeo.scale(1.65, 0.34, 0.34);
const sharedSlashGeo = new THREE.PlaneGeometry(4.2, 0.14);

/**
 * Enemy death destruction VFX modeled after the `destroy` reference image:
 * - Radiant electric cobalt-blue glow halo
 * - Sharp pure-white & cyan asymmetric 4-point starburst cross
 * - High-contrast dark horizontal slash accents
 * - Scattering blue-white electric sparks
 */
export class DestroyVfx {
  public readonly root = new THREE.Group();

  private readonly duration: number;
  private elapsed = 0;

  private readonly haloMesh: THREE.Mesh;
  private readonly haloMat: THREE.ShaderMaterial;
  private readonly starGroup = new THREE.Group();
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly slashMesh: THREE.Mesh;
  private readonly slashMat: THREE.MeshBasicMaterial;

  private readonly sparks: THREE.Points;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkPos: Float32Array;
  private readonly sparkVel: Float32Array;
  private readonly sparkCount = 12;

  constructor(x: number, z: number) {
    this.duration = GAME_CONFIG.enemy.destroyVfxDuration;
    this.root.position.set(x, 0.85, z);

    // 1. Vibrant cobalt-blue soft radial glow facing isometric camera
    this.haloMat = new THREE.ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      uniforms: { uOpacity: { value: 1 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.haloMesh = new THREE.Mesh(sharedHaloGeo, this.haloMat);
    // Orient toward isometric camera direction (15, 20, 15)
    this.haloMesh.lookAt(
      GAME_CONFIG.camera.offset.x,
      GAME_CONFIG.camera.offset.y,
      GAME_CONFIG.camera.offset.z
    );
    this.root.add(this.haloMesh);

    // 2. Sharp pure-white asymmetric 4-point starburst cross (destroy ref)
    this.coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const vertStar = new THREE.Mesh(sharedVertSpikeGeo, this.coreMat);
    const horizStar = new THREE.Mesh(sharedHorizSpikeGeo, this.coreMat);
    const diagStar = new THREE.Mesh(sharedHorizSpikeGeo, this.coreMat);
    diagStar.rotation.z = Math.PI / 3;
    diagStar.scale.setScalar(0.65);

    this.starGroup.add(vertStar, horizStar, diagStar);
    this.starGroup.rotation.y = Math.PI / 4;
    this.root.add(this.starGroup);

    // 3. Crisp dark horizontal contrast slash accent (destroy ref left/right black spikes)
    this.slashMat = new THREE.MeshBasicMaterial({
      color: 0x0b1120,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.slashMesh = new THREE.Mesh(sharedSlashGeo, this.slashMat);
    this.slashMesh.lookAt(
      GAME_CONFIG.camera.offset.x,
      GAME_CONFIG.camera.offset.y,
      GAME_CONFIG.camera.offset.z
    );
    this.root.add(this.slashMesh);

    // 4. Scattering electric blue-white sparks
    this.sparkPos = new Float32Array(this.sparkCount * 3);
    this.sparkVel = new Float32Array(this.sparkCount * 3);
    const sizes = new Float32Array(this.sparkCount);

    for (let i = 0; i < this.sparkCount; i++) {
      const a = (i / this.sparkCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = 2.6 + Math.random() * 4.2;
      this.sparkPos[i * 3] = 0;
      this.sparkPos[i * 3 + 1] = 0;
      this.sparkPos[i * 3 + 2] = 0;

      this.sparkVel[i * 3] = Math.cos(a) * spd;
      this.sparkVel[i * 3 + 1] = (Math.random() - 0.25) * 3.8;
      this.sparkVel[i * 3 + 2] = Math.sin(a) * spd;
      sizes[i] = 0.22 + Math.random() * 0.22;
    }

    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      uniforms: { uOpacity: { value: 1 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparks = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.root.add(this.sparks);
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.duration;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);

    // Fast explosive snap-in then sharp collapse
    const snap = t < 0.22 ? t / 0.22 : 1 - (t - 0.22) / 0.78;
    const scale = 0.35 + 0.95 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5);

    this.haloMesh.scale.setScalar(0.6 + 0.75 * t);
    this.haloMat.uniforms.uOpacity.value = Math.max(0, 1 - t);

    this.starGroup.scale.set(
      Math.max(0.05, scale * snap),
      Math.max(0.05, scale * (0.4 + 0.6 * snap)),
      Math.max(0.05, scale * snap)
    );
    this.starGroup.rotation.z += dt * 1.4;
    this.coreMat.opacity = Math.max(0, snap);

    this.slashMesh.scale.set(0.5 + 0.95 * t, Math.max(0.05, 1 - t), 1);
    this.slashMat.opacity = Math.max(0, (1 - t) * 0.85);

    const posAttr = this.sparkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
      this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
      this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
      this.sparkVel[i * 3] *= 0.92;
      this.sparkVel[i * 3 + 1] *= 0.92;
      this.sparkVel[i * 3 + 2] *= 0.92;
    }
    posAttr.needsUpdate = true;
    this.sparkMat.uniforms.uOpacity.value = Math.max(0, 1 - t);
  }

  public dispose(): void {
    this.haloMat.dispose();
    this.coreMat.dispose();
    this.slashMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
  }
}
