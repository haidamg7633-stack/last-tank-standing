import * as THREE from 'three';
import { GAME_CONFIG } from '../../config/gameConfig';

interface TravelingRibbon {
  group: THREE.Group;
  darkMat: THREE.MeshBasicMaterial;
  rimMat: THREE.MeshBasicMaterial;
  speed: number;
  startZ: number;
  spinSpeed: number;
  baseScale: number;
}

interface LightningBolt {
  line: THREE.Line;
  geometry: THREE.BufferGeometry;
  material: THREE.LineBasicMaterial;
  positions: Float32Array;
  segments: number;
  baseRadius: number;
  twistTurns: number;
  phaseOffset: number;
}

interface MuzzleArc {
  line: THREE.Line;
  geometry: THREE.BufferGeometry;
  material: THREE.LineBasicMaterial;
  positions: Float32Array;
  baseAngle: number;
  maxReach: number;
}

const BEAM_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying float vFacing;

  void main() {
    vUv = uv;
    vec3 viewNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 viewDir = normalize(-mvPosition.xyz);
    vFacing = abs(dot(viewNormal, viewDir));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const BEAM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uEdgePower;
  uniform float uScrollSpeed;
  uniform vec3 uColorInner;
  uniform vec3 uColorOuter;

  varying vec2 vUv;
  varying float vFacing;

  void main() {
    // Cylindrical volumetric falloff: bright center, soft glow edge
    float radial = pow(clamp(vFacing, 0.0, 1.0), uEdgePower);

    // High-speed longitudinal plasma surge along the beam (vUv.y runs along cylinder length)
    float flow1 = sin(vUv.y * 26.0 - uTime * uScrollSpeed + vUv.x * 6.28318) * 0.5 + 0.5;
    float flow2 = sin(vUv.y * 54.0 - uTime * (uScrollSpeed * 1.65) - vUv.x * 12.566) * 0.5 + 0.5;
    float plasma = 0.72 + 0.28 * (flow1 * 0.65 + flow2 * 0.35);

    // Gentle fade at the very tip of the beam so it doesn't end abruptly
    float tipFade = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.88, vUv.y);

    vec3 color = mix(uColorOuter, uColorInner, pow(radial, 0.7));
    float alpha = radial * plasma * tipFade * uIntensity;

    gl_FragColor = vec4(color * (1.15 + 0.4 * plasma), alpha);
  }
`;

const MUZZLE_AURA_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MUZZLE_AURA_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uCoreColor;
  uniform vec3 uOuterColor;
  varying vec2 vUv;

  void main() {
    float dist = length(vUv - vec2(0.5)) * 2.0;
    float glow = pow(clamp(1.0 - dist, 0.0, 1.0), 2.1);
    float core = pow(clamp(1.0 - dist * 1.65, 0.0, 1.0), 2.4);
    vec3 color = mix(uOuterColor, uCoreColor, core);
    gl_FragColor = vec4(color * 1.4, glow * uOpacity);
  }
`;

const EMBER_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;

  void main() {
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (280.0 / max(1.0, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const EMBER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float alpha = pow(clamp(1.0 - dist, 0.0, 1.0), 2.2) * uOpacity;
    if (alpha <= 0.01) discard;
    gl_FragColor = vec4(vColor * 1.6, alpha);
  }
`;

/**
 * Isolated Experimental 3D Laser VFX for Firepower 1 (controlled by
 * GAME_CONFIG.USE_EXPERIMENTAL_LASER_VFX).
 *
 * Recreates the stylized high-contrast beam from the reference video:
 * - Magenta-purple radial muzzle bloom + golden-white energy core orb
 * - Multi-layer GLSL volumetric plasma beam (white-yellow core, fiery orange sheath,
 *   magenta-purple outer halo calibrated to match Firepower 1's hitbox width)
 * - Stylized dark-violet/indigo muzzle shock ring & spinning crescent ribbons traveling down the beam
 * - Jagged crackling golden-white lightning arcs along the beam & muzzle
 * - Lingering glowing ember sparks drifting outward after beam collapse
 */
const LASER_VFX_RENDER_ORDER = 7;

export class ExperimentalLaserVisual {
  public readonly root = new THREE.Group();

  private readonly totalDuration = 0.68;
  private readonly beamEndTime = 0.48;
  private readonly beamLength: number;
  private readonly hitboxHalfWidth: number;
  private elapsed = 0;
  private lightningRefreshTimer = 0;

  // Volumetric beam shader layers
  private readonly beamContainer = new THREE.Group();
  private readonly coreMat: THREE.ShaderMaterial;
  private readonly sheathMat: THREE.ShaderMaterial;
  private readonly haloMat: THREE.ShaderMaterial;

  // Muzzle charge orb, magenta bloom & stylized dark-gold shock ring
  private readonly muzzleOrb: THREE.Mesh;
  private readonly muzzleOrbMat: THREE.MeshBasicMaterial;
  private readonly muzzleAuraMesh: THREE.Mesh;
  private readonly muzzleAuraMat: THREE.ShaderMaterial;
  private readonly muzzleRingGroup = new THREE.Group();
  private readonly muzzleDarkRingMat: THREE.MeshBasicMaterial;
  private readonly muzzleRimRingMat: THREE.MeshBasicMaterial;

  // Traveling dark-purple shock ribbons wrapping around the beam
  private readonly travelingRibbons: TravelingRibbon[] = [];

  // Overheat Breakthrough (`Laser Quá Nhiệt`): 2 spinning helical TubeGeometry coils 180deg apart
  private readonly overheatHelixGroup: THREE.Group | null = null;
  private readonly overheatHelixMat: THREE.MeshBasicMaterial | null = null;

  // Ghost Gunner Awakening (`Pháo Thủ Bóng Ma`): 2 perpendicular cyan compression shock rings
  private readonly ghostShockRings: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    delay: number;
  }> = [];

  // Crackling golden-white lightning arcs
  private readonly lightningBolts: LightningBolt[] = [];
  private readonly muzzleArcs: MuzzleArc[] = [];

  // Lingering ember sparks
  private readonly emberPoints: THREE.Points;
  private readonly emberGeometry: THREE.BufferGeometry;
  private readonly emberMat: THREE.ShaderMaterial;
  private readonly emberPositions: Float32Array;
  private readonly emberVelocities: Float32Array;
  private readonly emberCount = 42;

  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];

  constructor(
    startX: number,
    startZ: number,
    dirX: number,
    dirZ: number,
    length: number,
    beamHalfWidthOverride?: number,
    isGhostEnhanced = false,
    hasOverheat = false
  ) {
    const cfg = GAME_CONFIG.upgrades.firepower1;
    const evoCfg = GAME_CONFIG.vfxEvolution.laser;
    this.beamLength = length;
    this.hitboxHalfWidth = beamHalfWidthOverride ?? cfg.beamHalfWidth;

    this.root.position.set(startX, cfg.laserMuzzleOffset.heightOffset, startZ);
    this.root.rotation.y = Math.atan2(dirX, dirZ);

    // 1. Multi-layer volumetric plasma beam:
    //    - Ghost Gunner: full Cyan Plasma (#22d3ee) outer + blazing pure-white (#ffffff) core
    //    - Overheat Breakthrough: pure white core + intense red-orange (#ff4500) outer cylinder
    this.coreMat = this.createBeamShaderMaterial(
      0xffffff,
      isGhostEnhanced
        ? evoCfg.ghostCoreColor
        : hasOverheat
          ? evoCfg.overheatCoreColor
          : 0xfef08a,
      isGhostEnhanced ? 1.0 : 1.35,
      36.0
    );
    this.sheathMat = this.createBeamShaderMaterial(
      isGhostEnhanced
        ? evoCfg.ghostOuterColor
        : hasOverheat
          ? evoCfg.overheatShellColor
          : 0xffb347,
      isGhostEnhanced
        ? evoCfg.ghostHaloColor
        : hasOverheat
          ? evoCfg.overheatShellColor
          : 0xff3b0f,
      1.85,
      26.0
    );
    this.haloMat = this.createBeamShaderMaterial(
      isGhostEnhanced
        ? evoCfg.ghostOuterColor
        : hasOverheat
          ? evoCfg.overheatShellColor
          : 0xd946ef,
      isGhostEnhanced
        ? evoCfg.ghostHaloColor
        : hasOverheat
          ? 0xdc2626
          : 0x7e22ce,
      2.6,
      18.0
    );

    const coreMesh = this.createBeamCylinder(
      this.hitboxHalfWidth * 0.28,
      this.beamLength,
      this.coreMat
    );
    const sheathMesh = this.createBeamCylinder(
      this.hitboxHalfWidth * 0.62,
      this.beamLength,
      this.sheathMat
    );
    const haloMesh = this.createBeamCylinder(
      this.hitboxHalfWidth * 1.0,
      this.beamLength,
      this.haloMat
    );

    this.beamContainer.add(haloMesh, sheathMesh, coreMesh);

    // Overheat Breakthrough: 2 helical spring TubeGeometry coils 180° out of phase spinning down the beam
    if (hasOverheat) {
      const helixGroup = new THREE.Group();
      const helixColor = isGhostEnhanced
        ? evoCfg.ghostOuterColor
        : evoCfg.overheatHelixColor;
      const helixMat = new THREE.MeshBasicMaterial({
        color: helixColor,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.disposableMaterials.push(helixMat);
      this.overheatHelixMat = helixMat;

      const coilRadius = this.hitboxHalfWidth * 0.66;
      const tubeRadius = Math.max(0.05, this.hitboxHalfWidth * 0.058);
      const turns = evoCfg.overheatHelixTurns;
      const samples = 44;
      const startZ = tubeRadius + 0.06;
      const coilLen = Math.max(1, this.beamLength - startZ);

      for (let strand = 0; strand < 2; strand++) {
        const phaseOffset = strand * Math.PI;
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= samples; s++) {
          const t = s / samples;
          // Ramp cleanly from radius 0 at z = startZ so coils never bulge backward into the barrel
          const ramp = Math.min(1, t / 0.06);
          const angle = t * Math.PI * 2 * turns + phaseOffset;
          pts.push(
            new THREE.Vector3(
              Math.cos(angle) * coilRadius * ramp,
              Math.sin(angle) * coilRadius * ramp,
              startZ + t * coilLen
            )
          );
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, 52, tubeRadius, 6, false);
        this.disposableGeometries.push(tubeGeo);
        helixGroup.add(new THREE.Mesh(tubeGeo, helixMat));
      }

      this.overheatHelixGroup = helixGroup;
      this.beamContainer.add(helixGroup);
    }

    this.root.add(this.beamContainer);

    // 2. Muzzle core orb (positioned forward of z = 0 so its rear hemisphere never enters the barrel)
    const orbRadius = Math.min(0.46, this.hitboxHalfWidth * 0.28);
    const orbGeo = new THREE.SphereGeometry(orbRadius, 16, 12);
    this.disposableGeometries.push(orbGeo);
    this.muzzleOrbMat = new THREE.MeshBasicMaterial({
      color: isGhostEnhanced ? 0xe0f2fe : 0xfffbeb,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMaterials.push(this.muzzleOrbMat);
    this.muzzleOrb = new THREE.Mesh(orbGeo, this.muzzleOrbMat);
    this.muzzleOrb.position.z = orbRadius + 0.06;
    this.root.add(this.muzzleOrb);

    // 3. Muzzle radial glow plane (shifted slightly forward of muzzle tip)
    const auraSize = Math.min(4.2, this.hitboxHalfWidth * 2.5);
    const auraGeo = new THREE.PlaneGeometry(auraSize, auraSize);
    this.disposableGeometries.push(auraGeo);
    this.muzzleAuraMat = new THREE.ShaderMaterial({
      vertexShader: MUZZLE_AURA_VERTEX_SHADER,
      fragmentShader: MUZZLE_AURA_FRAGMENT_SHADER,
      uniforms: {
        uOpacity: { value: 0.95 },
        uCoreColor: {
          value: new THREE.Color(isGhostEnhanced ? 0xffffff : 0xfef08a),
        },
        uOuterColor: {
          value: new THREE.Color(
            isGhostEnhanced
              ? evoCfg.ghostOuterColor
              : hasOverheat
                ? evoCfg.overheatShellColor
                : 0xc026d3
          ),
        },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMaterials.push(this.muzzleAuraMat);
    this.muzzleAuraMesh = new THREE.Mesh(auraGeo, this.muzzleAuraMat);
    this.muzzleAuraMesh.rotation.x = -Math.PI / 4;
    this.muzzleAuraMesh.position.z = 0.28;
    this.root.add(this.muzzleAuraMesh);

    // 4. Stylized muzzle shockwave ring perpendicular to beam (+Z), strictly ahead of barrel
    const darkRingGeo = new THREE.TorusGeometry(
      this.hitboxHalfWidth * 0.65,
      0.14,
      10,
      36
    );
    const rimRingGeo = new THREE.TorusGeometry(
      this.hitboxHalfWidth * 0.69,
      0.04,
      8,
      36
    );
    this.disposableGeometries.push(darkRingGeo, rimRingGeo);

    this.muzzleDarkRingMat = new THREE.MeshBasicMaterial({
      color: isGhostEnhanced ? 0x083344 : 0x1a0d38,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.muzzleRimRingMat = new THREE.MeshBasicMaterial({
      color: isGhostEnhanced ? evoCfg.ghostOuterColor : 0xf59e0b,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMaterials.push(this.muzzleDarkRingMat, this.muzzleRimRingMat);

    this.muzzleRingGroup.add(
      new THREE.Mesh(darkRingGeo, this.muzzleDarkRingMat),
      new THREE.Mesh(rimRingGeo, this.muzzleRimRingMat)
    );
    this.muzzleRingGroup.position.z = 0.24;
    this.root.add(this.muzzleRingGroup);

    // Ghost Gunner Awakening: 2 perpendicular cyan compression shock rings ahead of muzzle (0.22m & 0.62m)
    if (isGhostEnhanced) {
      const shockRingGeo = new THREE.RingGeometry(
        this.hitboxHalfWidth * 0.34,
        this.hitboxHalfWidth * 0.52,
        36
      );
      this.disposableGeometries.push(shockRingGeo);

      for (let r = 0; r < 2; r++) {
        const ringMat = new THREE.MeshBasicMaterial({
          color: r === 0 ? evoCfg.ghostOuterColor : 0xe0f2fe,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        this.disposableMaterials.push(ringMat);
        const ringMesh = new THREE.Mesh(shockRingGeo, ringMat);
        ringMesh.position.z = evoCfg.ghostRingFirstOffset + r * evoCfg.ghostRingSpacing;
        ringMesh.scale.setScalar(0.35);
        this.root.add(ringMesh);
        this.ghostShockRings.push({
          mesh: ringMesh,
          mat: ringMat,
          delay: r * 0.035,
        });
      }
    }

    // 5. Traveling shock ribbons wrapping down the beam
    this.buildTravelingRibbons(isGhostEnhanced);

    // 6. Crackling lightning arcs along the beam & muzzle
    this.buildLightningBolts(isGhostEnhanced);
    this.buildMuzzleArcs(isGhostEnhanced);
    this.regenerateLightningGeometry();

    // 7. Lingering glowing ember spark particles along the beam corridor
    const emberSetup = this.buildEmbers(isGhostEnhanced);
    this.emberPoints = emberSetup.points;
    this.emberGeometry = emberSetup.geometry;
    this.emberMat = emberSetup.material;
    this.emberPositions = emberSetup.positions;
    this.emberVelocities = emberSetup.velocities;
    this.root.add(this.emberPoints);

    // Ensure all transparent laser VFX meshes/lines/points render strictly above
    // ground-level transparent decals (e.g. Jungle mud pits at renderOrder 1,
    // dappled light / track marks at 3, mud bubbles at 4, dust plumes at 5).
    this.root.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh ||
        obj instanceof THREE.Line ||
        obj instanceof THREE.Points
      ) {
        obj.renderOrder = LASER_VFX_RENDER_ORDER;
      }
    });
  }

  private createBeamShaderMaterial(
    innerHex: number,
    outerHex: number,
    edgePower: number,
    scrollSpeed: number
  ): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERTEX_SHADER,
      fragmentShader: BEAM_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uEdgePower: { value: edgePower },
        uScrollSpeed: { value: scrollSpeed },
        uColorInner: { value: new THREE.Color(innerHex) },
        uColorOuter: { value: new THREE.Color(outerHex) },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMaterials.push(mat);
    return mat;
  }

  private createBeamCylinder(
    radius: number,
    length: number,
    material: THREE.ShaderMaterial
  ): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(radius, radius, length, 16, 1, true);
    // Align cylinder axis along +Z from z = 0 to z = length
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, length / 2);
    this.disposableGeometries.push(geo);
    return new THREE.Mesh(geo, material);
  }

  private buildTravelingRibbons(isGhostEnhanced: boolean): void {
    const ribbonCount = 4;
    const darkRibbonGeo = new THREE.TorusGeometry(
      this.hitboxHalfWidth * 0.78,
      0.14,
      8,
      20,
      Math.PI * 1.15
    );
    const rimRibbonGeo = new THREE.TorusGeometry(
      this.hitboxHalfWidth * 0.81,
      0.04,
      6,
      20,
      Math.PI * 1.15
    );
    this.disposableGeometries.push(darkRibbonGeo, rimRibbonGeo);

    for (let i = 0; i < ribbonCount; i++) {
      const darkMat = new THREE.MeshBasicMaterial({
        color: isGhostEnhanced ? 0x083344 : 0x1c0f3d,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const rimMat = new THREE.MeshBasicMaterial({
        color: isGhostEnhanced
          ? i % 2 === 0
            ? 0x22d3ee
            : 0xffffff
          : i % 2 === 0
            ? 0xf97316
            : 0xc026d3,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.disposableMaterials.push(darkMat, rimMat);

      const group = new THREE.Group();
      const darkMesh = new THREE.Mesh(darkRibbonGeo, darkMat);
      const rimMesh = new THREE.Mesh(rimRibbonGeo, rimMat);
      // Tilt slightly to give dynamic sweeping ribbon feel
      darkMesh.rotation.y = 0.32;
      rimMesh.rotation.y = 0.32;
      group.add(darkMesh, rimMesh);

      const startZ = 0.65 + (i / ribbonCount) * (this.beamLength * 0.42);
      group.position.z = startZ;
      group.rotation.z = (i * Math.PI * 2) / ribbonCount;
      this.root.add(group);

      this.travelingRibbons.push({
        group,
        darkMat,
        rimMat,
        speed: 36 + i * 7,
        startZ,
        spinSpeed: (i % 2 === 0 ? 1 : -1) * (9 + i * 2),
        baseScale: 0.85 + (i % 2) * 0.25,
      });
    }
  }

  private buildLightningBolts(isGhostEnhanced: boolean): void {
    const boltConfigs = [
      {
        color: isGhostEnhanced ? 0xffffff : 0xfffbeb,
        radius: this.hitboxHalfWidth * 0.65,
        turns: 1.8,
        phase: 0,
      },
      {
        color: isGhostEnhanced ? 0x22d3ee : 0xfbbf24,
        radius: this.hitboxHalfWidth * 0.92,
        turns: -1.4,
        phase: Math.PI,
      },
    ];

    for (const bCfg of boltConfigs) {
      const segments = 26;
      const positions = new Float32Array((segments + 1) * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      this.disposableGeometries.push(geometry);

      const material = new THREE.LineBasicMaterial({
        color: bCfg.color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.disposableMaterials.push(material);

      const line = new THREE.Line(geometry, material);
      this.root.add(line);

      this.lightningBolts.push({
        line,
        geometry,
        material,
        positions,
        segments,
        baseRadius: bCfg.radius,
        twistTurns: bCfg.turns,
        phaseOffset: bCfg.phase,
      });
    }
  }

  private buildMuzzleArcs(isGhostEnhanced: boolean): void {
    const arcCount = 4;
    for (let i = 0; i < arcCount; i++) {
      const positions = new Float32Array(7 * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      this.disposableGeometries.push(geometry);

      const material = new THREE.LineBasicMaterial({
        color: isGhostEnhanced
          ? i % 2 === 0
            ? 0xffffff
            : 0x22d3ee
          : i % 2 === 0
            ? 0xfffbeb
            : 0xfde047,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.disposableMaterials.push(material);

      const line = new THREE.Line(geometry, material);
      this.root.add(line);

      this.muzzleArcs.push({
        line,
        geometry,
        material,
        positions,
        baseAngle: (i / arcCount) * Math.PI * 2 + Math.random() * 0.5,
        maxReach: this.hitboxHalfWidth * (1.2 + Math.random() * 0.7),
      });
    }
  }

  private buildEmbers(isGhostEnhanced: boolean): {
    points: THREE.Points;
    geometry: THREE.BufferGeometry;
    material: THREE.ShaderMaterial;
    positions: Float32Array;
    velocities: Float32Array;
  } {
    const positions = new Float32Array(this.emberCount * 3);
    const velocities = new Float32Array(this.emberCount * 3);
    const sizes = new Float32Array(this.emberCount);
    const colors = new Float32Array(this.emberCount * 3);

    const palette = isGhostEnhanced
      ? [
          new THREE.Color(0xffffff),
          new THREE.Color(0xe0f2fe),
          new THREE.Color(0x22d3ee),
          new THREE.Color(0x06b6d4),
          new THREE.Color(0x67e8f9),
        ]
      : [
          new THREE.Color(0xfffbeb),
          new THREE.Color(0xfef08a),
          new THREE.Color(0xf97316),
          new THREE.Color(0xef4444),
          new THREE.Color(0xe879f9),
        ];

    for (let i = 0; i < this.emberCount; i++) {
      const z = 0.25 + Math.random() * Math.max(1, this.beamLength - 0.25);
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * this.hitboxHalfWidth * 0.75;

      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = Math.sin(angle) * r * 0.5;
      positions[i * 3 + 2] = z;

      const outSpeed = 1.6 + Math.random() * 3.8;
      velocities[i * 3] = Math.cos(angle) * outSpeed;
      velocities[i * 3 + 1] = (Math.random() - 0.35) * 2.4;
      velocities[i * 3 + 2] = 2.0 + Math.random() * 5.5;

      sizes[i] = 0.22 + Math.random() * 0.36;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    this.disposableGeometries.push(geometry);

    const material = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERTEX_SHADER,
      fragmentShader: EMBER_FRAGMENT_SHADER,
      uniforms: {
        uOpacity: { value: 1.0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMaterials.push(material);

    const points = new THREE.Points(geometry, material);
    return { points, geometry, material, positions, velocities };
  }

  private regenerateLightningGeometry(): void {
    // 1. Helical crackling arcs coiling down the beam
    for (const bolt of this.lightningBolts) {
      const pts = bolt.positions;
      for (let i = 0; i <= bolt.segments; i++) {
        const t = i / bolt.segments;
        const z = t * this.beamLength;
        const envelope = Math.sin(t * Math.PI);
        const angle =
          t * Math.PI * 2 * bolt.twistTurns +
          bolt.phaseOffset +
          this.elapsed * 18.0;
        const jitter = (Math.random() - 0.5) * this.hitboxHalfWidth * 0.65;
        const r = Math.max(0.1, (bolt.baseRadius + jitter) * (0.35 + 0.65 * envelope));

        pts[i * 3] = Math.cos(angle) * r;
        pts[i * 3 + 1] = Math.sin(angle) * r * 0.65;
        pts[i * 3 + 2] = z;
      }
      bolt.geometry.attributes.position.needsUpdate = true;
    }

    // 2. Jagged radial arcs snapping forward from the muzzle orb (never dipping behind z = 0)
    for (const arc of this.muzzleArcs) {
      const pts = arc.positions;
      const steps = 6;
      const angle = arc.baseAngle + (Math.random() - 0.5) * 0.7;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const reach = t * arc.maxReach;
        const perpJitter = (Math.random() - 0.5) * 0.45 * t;
        pts[i * 3] = Math.cos(angle) * reach - Math.sin(angle) * perpJitter;
        pts[i * 3 + 1] = Math.sin(angle) * reach * 0.65 + (Math.random() - 0.5) * 0.35 * t;
        pts[i * 3 + 2] = Math.max(0.08, 0.14 + t * 1.45 + (Math.random() - 0.5) * 0.26);
      }
      arc.geometry.attributes.position.needsUpdate = true;
    }
  }

  public get isFinished(): boolean {
    return this.elapsed >= this.totalDuration;
  }

  public update(dt: number): void {
    this.elapsed += dt;

    const beamProgress = Math.min(1, this.elapsed / this.beamEndTime);
    const totalProgress = Math.min(1, this.elapsed / this.totalDuration);

    // Phase envelope: instant ignition punch -> sustained peak -> razor-thin collapse
    let beamWidthScale: number;
    let beamIntensity: number;
    if (this.elapsed < 0.06) {
      const p = this.elapsed / 0.06;
      beamWidthScale = 0.45 + 0.8 * p;
      beamIntensity = 0.75 + 0.45 * p;
    } else if (this.elapsed < 0.28) {
      const flicker = 1 + Math.sin(this.elapsed * 75) * 0.08;
      beamWidthScale = 1.08 * flicker;
      beamIntensity = 1.05;
    } else if (this.elapsed < this.beamEndTime) {
      const collapse = 1 - (this.elapsed - 0.28) / (this.beamEndTime - 0.28);
      const eased = collapse * collapse;
      beamWidthScale = Math.max(0.04, eased * 1.05);
      beamIntensity = Math.max(0, eased * 1.1);
    } else {
      beamWidthScale = 0.001;
      beamIntensity = 0;
    }

    // Shoot beam forward rapidly in the first 0.05s
    const lengthExtension = Math.min(1, this.elapsed / 0.05);
    this.beamContainer.visible = beamIntensity > 0.005;
    this.beamContainer.scale.set(beamWidthScale, beamWidthScale, lengthExtension);

    // Overheat Breakthrough: spin the twin helical coils rapidly around the beam axis
    if (this.overheatHelixGroup && this.overheatHelixMat) {
      this.overheatHelixGroup.rotation.z +=
        dt * GAME_CONFIG.vfxEvolution.laser.overheatHelixSpinSpeed;
      this.overheatHelixMat.opacity = Math.min(1, beamIntensity * 0.92);
    }

    // Ghost Gunner Awakening: expand 2 perpendicular cyan compression rings over 0.25s
    if (this.ghostShockRings.length > 0) {
      const evoCfg = GAME_CONFIG.vfxEvolution.laser;
      for (let i = 0; i < this.ghostShockRings.length; i++) {
        const ring = this.ghostShockRings[i];
        const age = this.elapsed - ring.delay;
        if (age <= 0 || age >= evoCfg.ghostRingDuration) {
          ring.mesh.visible = false;
        } else {
          ring.mesh.visible = true;
          const rt = age / evoCfg.ghostRingDuration;
          const easeOut = 1 - Math.pow(1 - rt, 3);
          ring.mesh.scale.setScalar(0.35 + evoCfg.ghostRingMaxScale * easeOut);
          ring.mat.opacity = (1 - rt) * 0.96;
        }
      }
    }

    this.coreMat.uniforms.uTime.value = this.elapsed;
    this.sheathMat.uniforms.uTime.value = this.elapsed;
    this.haloMat.uniforms.uTime.value = this.elapsed;
    this.coreMat.uniforms.uIntensity.value = beamIntensity * 1.15;
    this.sheathMat.uniforms.uIntensity.value = beamIntensity * 0.95;
    this.haloMat.uniforms.uIntensity.value = beamIntensity * 0.58;

    // Muzzle flash orb & magenta bloom
    const muzzleFade = Math.max(0, 1 - beamProgress);
    const orbScale = 0.75 + Math.sin(Math.min(1, this.elapsed / 0.1) * Math.PI) * 0.75;
    this.muzzleOrb.visible = muzzleFade > 0.02;
    this.muzzleOrb.scale.setScalar(orbScale * Math.max(0.15, muzzleFade));
    this.muzzleOrbMat.opacity = muzzleFade;

    this.muzzleAuraMesh.visible = muzzleFade > 0.02;
    const auraScale = 0.8 + beamProgress * 0.65;
    this.muzzleAuraMesh.scale.setScalar(auraScale);
    this.muzzleAuraMat.uniforms.uOpacity.value = muzzleFade * 0.95;

    // Expanding dark-violet/gold muzzle ring
    this.muzzleRingGroup.visible = muzzleFade > 0.02;
    const ringScale = 0.6 + beamProgress * 1.35;
    this.muzzleRingGroup.scale.setScalar(ringScale);
    this.muzzleRingGroup.rotation.z += dt * 4.2;
    this.muzzleDarkRingMat.opacity = muzzleFade * 0.9;
    this.muzzleRimRingMat.opacity = muzzleFade * 0.95;

    // Traveling dark-purple shock crescent ribbons racing down the beam
    for (const ribbon of this.travelingRibbons) {
      const z = ribbon.startZ + this.elapsed * ribbon.speed;
      const inRange = z <= this.beamLength && beamIntensity > 0.05;
      ribbon.group.visible = inRange;
      if (inRange) {
        ribbon.group.position.z = z;
        ribbon.group.rotation.z += ribbon.spinSpeed * dt;
        const zFade = 1 - z / this.beamLength;
        const s = ribbon.baseScale * (0.7 + 0.45 * beamWidthScale);
        ribbon.group.scale.setScalar(s);
        ribbon.darkMat.opacity = 0.88 * Math.min(1, beamIntensity) * (0.4 + 0.6 * zFade);
        ribbon.rimMat.opacity = 0.9 * Math.min(1, beamIntensity) * zFade;
      }
    }

    // Re-jitter jagged lightning arcs every ~0.032s
    this.lightningRefreshTimer -= dt;
    if (this.lightningRefreshTimer <= 0 && beamIntensity > 0.05) {
      this.regenerateLightningGeometry();
      this.lightningRefreshTimer = 0.032;
    }

    for (const bolt of this.lightningBolts) {
      bolt.line.visible = beamIntensity > 0.08;
      bolt.material.opacity = Math.min(1, beamIntensity * 1.1);
    }

    const muzzleArcAlpha = Math.max(0, 1 - this.elapsed / 0.34);
    for (const arc of this.muzzleArcs) {
      arc.line.visible = muzzleArcAlpha > 0.05;
      arc.material.opacity = muzzleArcAlpha;
    }

    // Drift glowing embers outward and linger gently after beam collapses
    const posAttr = this.emberGeometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.emberCount; i++) {
      this.emberPositions[i * 3] += this.emberVelocities[i * 3] * dt;
      this.emberPositions[i * 3 + 1] += this.emberVelocities[i * 3 + 1] * dt;
      this.emberPositions[i * 3 + 2] += this.emberVelocities[i * 3 + 2] * dt;
      // Gentle drag so sparks hang visibly like embers in the final frame
      this.emberVelocities[i * 3] *= 0.96;
      this.emberVelocities[i * 3 + 1] *= 0.96;
      this.emberVelocities[i * 3 + 2] *= 0.95;
    }
    posAttr.needsUpdate = true;

    const emberOpacity =
      totalProgress < 0.4
        ? Math.min(1, this.elapsed / 0.08)
        : Math.max(0, 1 - (totalProgress - 0.4) / 0.6);
    this.emberMat.uniforms.uOpacity.value = emberOpacity;
  }

  public dispose(): void {
    for (const geo of this.disposableGeometries) {
      geo.dispose();
    }
    for (const mat of this.disposableMaterials) {
      mat.dispose();
    }
  }
}
