import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

export interface StylizedExplosionPosition {
  x: number;
  y?: number;
  z: number;
}

export interface StylizedExplosionHandle {
  readonly root: THREE.Group;
  readonly isFinished: boolean;
  update(dt: number): void;
  dispose(): void;
}

// ============================================================================
// Procedural Shaders (Phase 1 Flame Tongues & Phase 2 Translucent Fresnel Dome)
// ============================================================================
const FLAME_TONGUE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_TONGUE_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    // Tapered jagged flame silhouette: wide hot base -> sharp pointed multi-flicker tip
    float y = vUv.y;
    float cx = abs(vUv.x - 0.5) * 2.0;
    float edgeWave = sin(y * 16.0 - uProgress * 9.0) * 0.14 * (1.0 - y * 0.45);
    float widthMask = (1.0 - pow(y, 0.85)) * 0.92 + edgeWave;
    float shape = 1.0 - smoothstep(max(0.02, widthMask - 0.18), max(0.04, widthMask), cx);

    // Subtle internal vertical streaks matching stylized painterly fire
    float streak = 0.78 + 0.22 * sin(vUv.x * 18.0 + y * 5.0);
    float baseFade = smoothstep(0.0, 0.12, y);
    float tipFade = 1.0 - smoothstep(0.72, 1.0, y);
    float alpha = shape * streak * baseFade * tipFade * uOpacity;
    if (alpha < 0.02) discard;

    // Color ramp: hot white-yellow at base -> bright yellow -> deep orange-red at tip
    // Shifts redder as Phase 1 progresses (Frames 2 -> 3)
    float heatShift = clamp(y + uProgress * 0.55, 0.0, 1.0);
    vec3 whiteHot = vec3(1.0, 0.99, 0.88);
    vec3 brightYellow = vec3(1.0, 0.86, 0.22);
    vec3 vividOrange = vec3(1.0, 0.44, 0.08);
    vec3 deepCrimson = vec3(0.86, 0.16, 0.04);

    vec3 col = mix(whiteHot, brightYellow, smoothstep(0.0, 0.3, heatShift));
    col = mix(col, vividOrange, smoothstep(0.28, 0.65, heatShift));
    col = mix(col, deepCrimson, smoothstep(0.62, 1.0, heatShift));

    gl_FragColor = vec4(col * 1.25, alpha);
  }
`;

const HEAT_DOME_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying float vElev;
  void main() {
    vElev = clamp(position.y, 0.0, 1.0);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HEAT_DOME_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uCool;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying float vElev;

  void main() {
    float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
    // Crisp bright Fresnel rim + soft translucent interior (Frames 3 & 4)
    float rim = pow(1.0 - ndotv, 2.25);
    float innerFill = 0.13 * (1.0 - uCool * 0.45);
    float rimGlow = rim * 0.92;

    // Golden-yellow dome early (Frame 3) cooling into translucent orange rim bubble (Frame 4)
    vec3 rimHot = vec3(1.0, 0.95, 0.52);
    vec3 rimCool = vec3(1.0, 0.52, 0.16);
    vec3 fillHot = vec3(1.0, 0.78, 0.22);
    vec3 fillCool = vec3(0.92, 0.36, 0.1);

    vec3 rimCol = mix(rimHot, rimCool, uCool);
    vec3 fillCol = mix(fillHot, fillCool, uCool);
    vec3 col = mix(fillCol, rimCol * 1.35, clamp(rim * 1.2, 0.0, 1.0));

    float baseSoft = smoothstep(0.0, 0.08, vElev);
    float alpha = (innerFill + rimGlow) * (0.45 + 0.55 * baseSoft) * uOpacity;
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

// ============================================================================
// Shared Static Geometries & Procedural Radial Glow Texture (Allocated Once)
// ============================================================================
function createGroundGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.28, 'rgba(253, 224, 71, 0.72)');
    grad.addColorStop(0.62, 'rgba(249, 115, 22, 0.24)');
    grad.addColorStop(1.0, 'rgba(249, 115, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crossed pair of vertical tapered flame quads (base at y = 0, pointed tip at y = 1)
 * so every Phase 1 flame tongue reads crisply from the 3/4 isometric camera.
 */
function createCrossedFlameBladeGeo(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const planes = [
    { ax: 1, az: 0 },
    { ax: 0, az: 1 },
  ];
  const hw = 0.42;

  for (let p = 0; p < planes.length; p++) {
    const { ax, az } = planes[p];
    const baseVert = p * 4;
    positions.push(
      -ax * hw, 0, -az * hw,
      ax * hw, 0, az * hw,
      ax * hw, 1, az * hw,
      -ax * hw, 1, -az * hw
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(
      baseVert, baseVert + 1, baseVert + 2,
      baseVert, baseVert + 2, baseVert + 3
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const CFG = GAME_CONFIG.stylizedExplosion;
const sharedGroundGlowTex = createGroundGlowTexture();
const sharedCoreSphereGeo = new THREE.SphereGeometry(1, 20, 14);
const sharedGroundGlowGeo = new THREE.CircleGeometry(1, 32);
sharedGroundGlowGeo.rotateX(-Math.PI / 2);
const sharedFlameBladeGeo = createCrossedFlameBladeGeo();
const sharedHeatDomeGeo = new THREE.SphereGeometry(
  1,
  28,
  18,
  0,
  Math.PI * 2,
  0,
  Math.PI * 0.54
);
const sharedFloorRingGeo = new THREE.RingGeometry(
  CFG.phase2.ringInnerRatio,
  CFG.phase2.ringOuterRatio,
  64
);
sharedFloorRingGeo.rotateX(-Math.PI / 2);
const sharedStreakFireGeo = new THREE.IcosahedronGeometry(0.24, 1);
const sharedSmokeSphereGeo = new THREE.IcosahedronGeometry(1, 1);

// ============================================================================
// Pooled Stylized Explosion Slot
// ============================================================================
interface FlameBladeEntry {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  azimuth: number;
  tilt: number;
  lengthMul: number;
  widthMul: number;
}

interface DiagonalStreakEntry {
  headMesh: THREE.Mesh;
  midMesh: THREE.Mesh;
  trailSmokes: THREE.Mesh[];
  dirX: number;
  dirY: number;
  dirZ: number;
  speed: number;
  sizeMul: number;
  delay: number;
}

interface BaseSmokeEntry {
  mesh: THREE.Mesh;
  dirX: number;
  dirZ: number;
  baseRadius: number;
  startDist: number;
  driftDist: number;
  startY: number;
  riseY: number;
  popDelay: number;
  endTime: number;
}

const FLAME_COUNT = CFG.phase1.flameCount;
const STREAK_COUNT = CFG.phase3.streakCount;
const TRAIL_SMOKES_PER_STREAK = CFG.phase3.trailSmokePerStreak;
const BASE_SMOKE_COUNT = CFG.phase4.smokeCount;

const colorCoreWhite = new THREE.Color(CFG.phase1.coreWhiteColor);
const colorCoreYellow = new THREE.Color(CFG.phase1.coreYellowColor);
const colorRingStart = new THREE.Color(CFG.phase2.ringStartColor);
const colorRingEnd = new THREE.Color(CFG.phase2.ringEndColor);
const colorFireHot = new THREE.Color(CFG.phase3.fireHotColor);
const colorFireMid = new THREE.Color(CFG.phase3.fireMidColor);
const colorFireEmber = new THREE.Color(CFG.phase3.fireEmberColor);
const scratchDir = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();
const UP_AXIS = new THREE.Vector3(0, 1, 0);

class StylizedExplosionSlot {
  public readonly root = new THREE.Group();
  public inUse = false;
  public generation = 0;
  public elapsed = 0;
  public readonly duration = CFG.durationSec;

  private hScale = 1;
  private vScale = 1;

  // Phase 1: White-yellow core orb + warm floor glow + 5 jagged diagonal flame tongues
  private readonly coreMesh: THREE.Mesh;
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly groundGlowMesh: THREE.Mesh;
  private readonly groundGlowMat: THREE.MeshBasicMaterial;
  private readonly flameMat: THREE.ShaderMaterial;
  private readonly flames: FlameBladeEntry[] = [];

  // Phase 2: Translucent Fresnel heat dome + crisp thin floor ring
  private readonly domeMesh: THREE.Mesh;
  private readonly domeMat: THREE.ShaderMaterial;
  private readonly floorRingMesh: THREE.Mesh;
  private readonly floorRingMat: THREE.MeshBasicMaterial;

  // Phase 3: 5 diagonal fiery chunks + trailing dark smoke beads
  private readonly streakHotMat: THREE.MeshBasicMaterial;
  private readonly streakMidMat: THREE.MeshBasicMaterial;
  private readonly trailSmokeMat: THREE.MeshBasicMaterial;
  private readonly streaks: DiagonalStreakEntry[] = [];

  // Phase 4: 8 stylized dark charcoal smoke spheres + tiny base ember flicker
  private readonly smokeMatA: THREE.MeshBasicMaterial;
  private readonly smokeMatB: THREE.MeshBasicMaterial;
  private readonly baseSmokes: BaseSmokeEntry[] = [];
  private readonly emberMesh: THREE.Mesh;
  private readonly emberMat: THREE.MeshBasicMaterial;

  constructor() {
    this.root.visible = false;

    // --- Phase 1 ---
    this.coreMat = new THREE.MeshBasicMaterial({
      color: CFG.phase1.coreWhiteColor,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coreMesh = new THREE.Mesh(sharedCoreSphereGeo, this.coreMat);
    this.coreMesh.renderOrder = 6;
    this.root.add(this.coreMesh);

    this.groundGlowMat = new THREE.MeshBasicMaterial({
      map: sharedGroundGlowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.groundGlowMesh = new THREE.Mesh(sharedGroundGlowGeo, this.groundGlowMat);
    this.groundGlowMesh.position.y = 0.04;
    this.groundGlowMesh.renderOrder = 3;
    this.root.add(this.groundGlowMesh);

    this.flameMat = new THREE.ShaderMaterial({
      vertexShader: FLAME_TONGUE_VERT,
      fragmentShader: FLAME_TONGUE_FRAG,
      uniforms: {
        uProgress: { value: 0 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < FLAME_COUNT; i++) {
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(sharedFlameBladeGeo, this.flameMat);
      mesh.renderOrder = 5;
      pivot.add(mesh);
      this.root.add(pivot);
      this.flames.push({
        pivot,
        mesh,
        azimuth: 0,
        tilt: 0.55,
        lengthMul: 1,
        widthMul: 1,
      });
    }

    // --- Phase 2 ---
    this.domeMat = new THREE.ShaderMaterial({
      vertexShader: HEAT_DOME_VERT,
      fragmentShader: HEAT_DOME_FRAG,
      uniforms: {
        uOpacity: { value: 0 },
        uCool: { value: 0 },
      },
      transparent: true,
      blending: THREE.NormalBlending,
      side: THREE.FrontSide,
      depthWrite: false,
    });
    this.domeMesh = new THREE.Mesh(sharedHeatDomeGeo, this.domeMat);
    this.domeMesh.position.y = 0.03;
    this.domeMesh.renderOrder = 5;
    this.root.add(this.domeMesh);

    this.floorRingMat = new THREE.MeshBasicMaterial({
      color: CFG.phase2.ringStartColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.floorRingMesh = new THREE.Mesh(sharedFloorRingGeo, this.floorRingMat);
    this.floorRingMesh.position.y = 0.065;
    this.floorRingMesh.renderOrder = 4;
    this.root.add(this.floorRingMesh);

    // --- Phase 3 ---
    this.streakHotMat = new THREE.MeshBasicMaterial({
      color: CFG.phase3.fireHotColor,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.streakMidMat = new THREE.MeshBasicMaterial({
      color: CFG.phase3.fireMidColor,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.trailSmokeMat = new THREE.MeshBasicMaterial({
      color: CFG.phase4.smokeColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });

    for (let i = 0; i < STREAK_COUNT; i++) {
      const headMesh = new THREE.Mesh(sharedStreakFireGeo, this.streakHotMat);
      headMesh.renderOrder = 5;
      const midMesh = new THREE.Mesh(sharedStreakFireGeo, this.streakMidMat);
      midMesh.renderOrder = 4;
      this.root.add(headMesh, midMesh);

      const trailSmokes: THREE.Mesh[] = [];
      for (let t = 0; t < TRAIL_SMOKES_PER_STREAK; t++) {
        const sMesh = new THREE.Mesh(sharedSmokeSphereGeo, this.trailSmokeMat);
        sMesh.renderOrder = 2;
        this.root.add(sMesh);
        trailSmokes.push(sMesh);
      }

      this.streaks.push({
        headMesh,
        midMesh,
        trailSmokes,
        dirX: 1,
        dirY: 1,
        dirZ: 0,
        speed: 4,
        sizeMul: 1,
        delay: 0,
      });
    }

    // --- Phase 4 ---
    this.smokeMatA = new THREE.MeshBasicMaterial({
      color: CFG.phase4.smokeColor,
      transparent: true,
      opacity: 0.94,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    this.smokeMatB = new THREE.MeshBasicMaterial({
      color: CFG.phase4.smokeAltColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });

    for (let i = 0; i < BASE_SMOKE_COUNT; i++) {
      const mesh = new THREE.Mesh(
        sharedSmokeSphereGeo,
        i % 2 === 0 ? this.smokeMatA : this.smokeMatB
      );
      mesh.renderOrder = 2;
      this.root.add(mesh);
      this.baseSmokes.push({
        mesh,
        dirX: 1,
        dirZ: 0,
        baseRadius: 0.5,
        startDist: 0.3,
        driftDist: 0.5,
        startY: 0.3,
        riseY: 0.4,
        popDelay: 0,
        endTime: CFG.phase4.endSec,
      });
    }

    this.emberMat = new THREE.MeshBasicMaterial({
      color: CFG.phase3.fireMidColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberMesh = new THREE.Mesh(sharedStreakFireGeo, this.emberMat);
    this.emberMesh.renderOrder = 5;
    this.root.add(this.emberMesh);
  }

  public activate(x: number, y: number, z: number, scale: number): void {
    const clampedInput = Number.isFinite(scale) ? scale : 1;
    const safeScale = Math.max(0.25, Math.min(CFG.maxScale, clampedInput));
    this.inUse = true;
    this.generation += 1;
    this.elapsed = 0;
    this.hScale = safeScale;
    // Gently compress extreme heights (e.g., 14m E-shockwave) so blasts stay dramatic without clipping camera
    this.vScale = safeScale > 2.4 ? 2.4 + (safeScale - 2.4) * 0.42 : safeScale;

    this.root.scale.set(1, 1, 1);
    this.root.position.set(x, y, z);
    this.root.visible = true;

    const baseAngle = Math.random() * Math.PI * 2;

    // Randomize Phase 1 sharp flame blades shooting diagonally upward
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.azimuth =
        baseAngle +
        (i / this.flames.length) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.45;
      f.tilt = 0.42 + Math.random() * 0.38;
      f.lengthMul = 0.85 + Math.random() * 0.48;
      f.widthMul = 0.82 + Math.random() * 0.36;
      f.pivot.rotation.set(0, f.azimuth, 0);
      f.mesh.rotation.set(f.tilt, 0, (Math.random() - 0.5) * 0.2);
      f.mesh.position.set(0, 0.16 * this.vScale, 0.2 * this.hScale);
    }

    // Randomize Phase 3 diagonal flaming streaks + dark smoke bead trails
    for (let i = 0; i < this.streaks.length; i++) {
      const st = this.streaks[i];
      const az =
        baseAngle +
        0.35 +
        (i / this.streaks.length) * Math.PI * 2 +
        (Math.random() - 0.5) * 0.42;
      const elev = 0.68 + Math.random() * 0.42; // 39..63 deg upward diagonal
      const cosE = Math.cos(elev);
      st.dirX = Math.cos(az) * cosE;
      st.dirY = Math.sin(elev);
      st.dirZ = Math.sin(az) * cosE;
      st.speed = 4.6 + Math.random() * 2.1;
      st.sizeMul = 0.8 + Math.random() * 0.45;
      st.delay = Math.random() * 0.04;
    }

    // Randomize Phase 4 base charcoal smoke spheres clustered tightly around bottom center
    for (let i = 0; i < this.baseSmokes.length; i++) {
      const sm = this.baseSmokes[i];
      const ringFrac = i / this.baseSmokes.length;
      const az = baseAngle + ringFrac * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      sm.dirX = Math.cos(az);
      sm.dirZ = Math.sin(az);
      const isInner = i < 2;
      sm.baseRadius = (isInner ? 0.52 : 0.36 + Math.random() * 0.2) * this.hScale;
      sm.startDist = (isInner ? 0.14 : 0.48 + Math.random() * 0.38) * this.hScale;
      sm.driftDist = (isInner ? 0.2 : 0.42 + Math.random() * 0.32) * this.hScale;
      sm.startY = (isInner ? 0.46 : 0.24 + Math.random() * 0.26) * this.vScale;
      sm.riseY = (0.18 + Math.random() * 0.32) * this.vScale;
      sm.popDelay = Math.random() * 0.045;
      sm.endTime = CFG.phase4.endSec - Math.random() * 0.09;
      sm.mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI
      );
    }

    this.applyFrame(0);
  }

  public update(dt: number): void {
    if (!this.inUse) {
      return;
    }
    this.elapsed += dt;
    this.applyFrame(this.elapsed);
  }

  public get isFinished(): boolean {
    return !this.inUse || this.elapsed >= this.duration;
  }

  public deactivate(): void {
    this.inUse = false;
    this.root.visible = false;
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
  }

  private applyFrame(tSec: number): void {
    const hs = this.hScale;
    const vs = this.vScale;

    // =========================================================================
    // PHASE 1 — White-Yellow Core Flash & Sharp Diagonal Flame Tongues (0.0–0.22s)
    // =========================================================================
    const p1End = CFG.phase1.endSec + 0.03;
    if (tSec <= p1End) {
      const p1 = Math.min(1, tSec / p1End);

      // Core orb: snaps big (0..0.38), cools white->yellow, recedes sharply as smoke enters
      const inflate = p1 < 0.38 ? p1 / 0.38 : 1;
      const deflate = p1 < 0.45 ? 1 : Math.max(0, 1 - (p1 - 0.45) / 0.55);
      const coreR = hs * (0.24 + 0.72 * (1 - Math.pow(1 - inflate, 2.5))) * (0.55 + 0.45 * deflate);
      this.coreMesh.visible = deflate > 0.02;
      this.coreMesh.position.set(0, 0.44 * vs, 0);
      this.coreMesh.scale.set(coreR, coreR * (vs / hs) * 0.92, coreR);
      this.coreMat.color.copy(colorCoreWhite).lerp(colorCoreYellow, Math.min(1, p1 * 1.4));
      this.coreMat.opacity = Math.min(1, deflate * 1.15);

      // Warm golden floor bloom
      this.groundGlowMesh.visible = deflate > 0.02;
      this.groundGlowMesh.scale.setScalar(hs * (0.65 + 1.15 * Math.min(1, p1 * 1.5)));
      this.groundGlowMat.opacity = 0.88 * deflate;

      // 5 Sharp flame tongues shooting diagonally up then pulling back red-orange
      const flameRise = Math.min(1, p1 / 0.48);
      const flameFade = p1 < 0.44 ? 1 : Math.max(0, 1 - (p1 - 0.44) / 0.56);
      const easeRise = 1 - Math.pow(1 - flameRise, 2.4);
      this.flameMat.uniforms.uProgress.value = p1;
      this.flameMat.uniforms.uOpacity.value = flameFade * 0.96;

      for (let i = 0; i < this.flames.length; i++) {
        const f = this.flames[i];
        f.pivot.visible = flameFade > 0.02;
        const len = vs * 2.05 * f.lengthMul * (0.22 + 0.85 * easeRise) * (0.55 + 0.45 * flameFade);
        const wid = hs * 0.62 * f.widthMul * (0.65 + 0.45 * easeRise) * (0.4 + 0.6 * flameFade);
        f.mesh.scale.set(wid, len, wid);
      }
    } else {
      this.coreMesh.visible = false;
      this.groundGlowMesh.visible = false;
      for (let i = 0; i < this.flames.length; i++) {
        this.flames[i].pivot.visible = false;
      }
    }

    // =========================================================================
    // PHASE 2 — Translucent Fresnel Heat Dome & Crisp Thin Floor Ring (0.05–0.48s)
    // =========================================================================
    const p2Start = CFG.phase2.startSec;
    const p2End = CFG.phase2.endSec;
    const ringEnd = p2End + 0.05;

    if (tSec >= p2Start && tSec <= p2End) {
      const u = (tSec - p2Start) / (p2End - p2Start);
      const easeOut = 1 - Math.pow(1 - u, 2.5);
      const domeFadeIn = Math.min(1, u / 0.14);
      const domeFadeOut = u < 0.35 ? 1 : Math.pow(Math.max(0, 1 - (u - 0.35) / 0.65), 1.45);
      const domeR = hs * (0.45 + 1.85 * easeOut);

      this.domeMesh.visible = domeFadeOut > 0.015;
      this.domeMesh.scale.set(domeR, vs * (0.42 + 1.55 * easeOut), domeR);
      this.domeMat.uniforms.uOpacity.value = domeFadeIn * domeFadeOut * 0.94;
      this.domeMat.uniforms.uCool.value = Math.min(1, u * 1.15);
    } else {
      this.domeMesh.visible = false;
    }

    if (tSec >= p2Start && tSec <= ringEnd) {
      const u = (tSec - p2Start) / (ringEnd - p2Start);
      const easeOut = 1 - Math.pow(1 - u, 2.2);
      const ringRadius = hs * (0.35 + (CFG.baseRadius - 0.35) * easeOut);
      const ringAlpha =
        u < 0.12 ? u / 0.12 : Math.pow(Math.max(0, 1 - (u - 0.12) / 0.88), 1.4);

      this.floorRingMesh.visible = ringAlpha > 0.015;
      this.floorRingMesh.scale.setScalar(ringRadius);
      this.floorRingMat.color.copy(colorRingStart).lerp(colorRingEnd, Math.min(1, u * 1.25));
      this.floorRingMat.opacity = 0.94 * ringAlpha;
    } else {
      this.floorRingMesh.visible = false;
    }

    // =========================================================================
    // PHASE 3 — Diagonal Flaming Streaks + Trailing Dark Smoke Beads (0.15–0.75s)
    // =========================================================================
    const p3Start = CFG.phase3.startSec - 0.03;
    const p3End = CFG.phase3.endSec + 0.04;
    if (tSec >= p3Start && tSec <= p3End) {
      const globalU = Math.max(0, Math.min(1, (tSec - p3Start) / (p3End - p3Start)));

      // Shift fiery streak colors bright yellow -> vivid orange -> hot ember red
      this.streakHotMat.color
        .copy(colorFireHot)
        .lerp(colorFireMid, Math.min(1, globalU * 1.35))
        .lerp(colorFireEmber, Math.max(0, (globalU - 0.55) / 0.45));
      this.streakHotMat.opacity = Math.max(0, 1 - Math.pow(globalU, 2.4));

      this.streakMidMat.color
        .copy(colorFireMid)
        .lerp(colorFireEmber, Math.min(1, globalU * 1.25));
      this.streakMidMat.opacity = Math.max(0, 0.92 * (1 - Math.pow(globalU, 2.1)));

      this.trailSmokeMat.opacity =
        globalU < 0.18
          ? (globalU / 0.18) * 0.88
          : Math.max(0, 0.88 * (1 - Math.pow((globalU - 0.18) / 0.82, 1.8)));

      for (let i = 0; i < this.streaks.length; i++) {
        const st = this.streaks[i];
        const localT = tSec - (p3Start + st.delay);
        if (localT <= 0) {
          st.headMesh.visible = false;
          st.midMesh.visible = false;
          for (let k = 0; k < st.trailSmokes.length; k++) {
            st.trailSmokes[k].visible = false;
          }
          continue;
        }

        const totalSpan = p3End - (p3Start + st.delay);
        const u = Math.min(1, localT / Math.max(0.1, totalSpan));
        // Decelerating diagonal launch with subtle gravity pull
        const travel = (1 - Math.pow(1 - u, 1.75)) * st.speed * 0.58;
        const gravDrop = 0.55 * u * u * vs;

        const hx = st.dirX * travel * hs;
        const hy = Math.max(0.12, 0.28 * vs + st.dirY * travel * vs - gravDrop);
        const hz = st.dirZ * travel * hs;

        // Shrink cleanly into tiny glowing orange ember dots (Frames 7 -> 8)
        const headScale = hs * st.sizeMul * (0.95 * (1 - u * 0.78)) * Math.min(1, u / 0.1);
        const stretch = 1.65 - u * 0.55;

        st.headMesh.visible = headScale > 0.015 && u < 0.98;
        st.headMesh.position.set(hx, hy, hz);
        scratchDir.set(st.dirX * hs, Math.max(0.05, st.dirY * vs - 0.7 * u * vs), st.dirZ * hs).normalize();
        scratchQuat.setFromUnitVectors(UP_AXIS, scratchDir);
        st.headMesh.quaternion.copy(scratchQuat);
        st.headMesh.scale.set(headScale * 0.72, headScale * stretch, headScale * 0.72);

        // Secondary trailing fiery blob right behind lead head (Frames 4, 5, 6)
        const uMid = Math.max(0, u - 0.09);
        const travelMid = (1 - Math.pow(1 - uMid, 1.75)) * st.speed * 0.58;
        const gravMid = 0.55 * uMid * uMid * vs;
        const midScale = headScale * 0.74 * Math.max(0, 1 - u * 0.85);
        st.midMesh.visible = midScale > 0.015 && u > 0.06 && u < 0.85;
        st.midMesh.position.set(
          st.dirX * travelMid * hs,
          Math.max(0.1, 0.24 * vs + st.dirY * travelMid * vs - gravMid),
          st.dirZ * travelMid * hs
        );
        st.midMesh.quaternion.copy(scratchQuat);
        st.midMesh.scale.set(midScale * 0.7, midScale * 1.35, midScale * 0.7);

        // Trailing dark charcoal smoke beads along the flight vector (Frames 5, 6, 7)
        for (let k = 0; k < st.trailSmokes.length; k++) {
          const bead = st.trailSmokes[k];
          const lag = 0.14 + k * 0.11;
          const uLag = u - lag;
          if (uLag <= 0.01 || u > 0.96) {
            bead.visible = false;
            continue;
          }
          const tLag = (1 - Math.pow(1 - uLag, 1.75)) * st.speed * 0.58;
          const gLag = 0.55 * uLag * uLag * vs;
          const lifeFrac = Math.min(1, uLag / (1 - lag));
          const pop = Math.min(1, lifeFrac / 0.2);
          const shrink = Math.max(0, 1 - Math.pow(lifeFrac, 1.55));
          const bScale = hs * (0.24 - k * 0.03) * st.sizeMul * pop * shrink;

          bead.visible = bScale > 0.015;
          bead.position.set(
            st.dirX * tLag * hs,
            Math.max(0.12, 0.24 * vs + st.dirY * tLag * vs - gLag),
            st.dirZ * tLag * hs
          );
          bead.scale.setScalar(bScale);
        }
      }
    } else {
      for (let i = 0; i < this.streaks.length; i++) {
        const st = this.streaks[i];
        st.headMesh.visible = false;
        st.midMesh.visible = false;
        for (let k = 0; k < st.trailSmokes.length; k++) {
          st.trailSmokes[k].visible = false;
        }
      }
    }

    // =========================================================================
    // PHASE 4 — Stylized Dark Charcoal Smoke Cluster at Base (0.20–0.90s)
    // =========================================================================
    const p4Start = CFG.phase4.startSec - 0.02;
    if (tSec >= p4Start && tSec <= CFG.phase4.endSec) {
      const globalU = (tSec - p4Start) / (CFG.phase4.endSec - p4Start);
      const endFade = globalU > 0.82 ? Math.max(0, 1 - (globalU - 0.82) / 0.18) : 1;
      this.smokeMatA.opacity = 0.94 * endFade;
      this.smokeMatB.opacity = 0.9 * endFade;

      for (let i = 0; i < this.baseSmokes.length; i++) {
        const sm = this.baseSmokes[i];
        const startT = p4Start + sm.popDelay;
        if (tSec < startT || tSec >= sm.endTime) {
          sm.mesh.visible = false;
          continue;
        }
        const u = (tSec - startT) / Math.max(0.1, sm.endTime - startT);
        // Stylized Unity puff envelope: crisp pop-in -> gentle swell -> smooth shrink to 0
        let scaleMul: number;
        if (u < 0.2) {
          const k = u / 0.2;
          scaleMul = 1 - Math.pow(1 - k, 2.2);
        } else if (u < 0.48) {
          const k = (u - 0.2) / 0.28;
          scaleMul = 1.0 + 0.22 * Math.sin(k * Math.PI * 0.5);
        } else {
          const k = (u - 0.48) / 0.52;
          scaleMul = 1.22 * Math.pow(Math.max(0, 1 - k), 1.45);
        }

        const r = sm.baseRadius * scaleMul;
        sm.mesh.visible = r > 0.02;
        const driftEase = 1 - Math.pow(1 - u, 2.0);
        const dist = sm.startDist + sm.driftDist * driftEase;
        sm.mesh.position.set(
          sm.dirX * dist,
          sm.startY + sm.riseY * driftEase,
          sm.dirZ * dist
        );
        sm.mesh.scale.set(r, r * (0.85 + 0.15 * (vs / hs)), r);
      }

      // Subtle warm center ember flicker lingering near the end (Frames 8 & 9)
      if (tSec >= 0.6 && tSec <= 0.88) {
        const eu = (tSec - 0.6) / 0.28;
        const pulse = Math.sin(eu * Math.PI);
        this.emberMesh.visible = pulse > 0.05;
        this.emberMesh.position.set(0, 0.16 * vs, 0);
        this.emberMesh.scale.setScalar(hs * 0.48 * pulse);
        this.emberMat.opacity = 0.85 * pulse;
      } else {
        this.emberMesh.visible = false;
      }
    } else {
      for (let i = 0; i < this.baseSmokes.length; i++) {
        this.baseSmokes[i].mesh.visible = false;
      }
      this.emberMesh.visible = false;
    }
  }
}

// ============================================================================
// Global Shared Pool & Public `spawnStylizedExplosion` Function
// ============================================================================
const idlePool: StylizedExplosionSlot[] = [];
const activePool: StylizedExplosionSlot[] = [];

function acquireSlot(): StylizedExplosionSlot {
  if (idlePool.length > 0) {
    const slot = idlePool.pop()!;
    activePool.push(slot);
    return slot;
  }

  if (activePool.length < CFG.maxPoolSize) {
    const slot = new StylizedExplosionSlot();
    activePool.push(slot);
    return slot;
  }

  // Soft-cap reached under intense barrage: recycle oldest active slot smoothly
  const recycled = activePool.shift()!;
  recycled.deactivate();
  activePool.push(recycled);
  return recycled;
}

function releaseSlot(slot: StylizedExplosionSlot, expectedGeneration: number): void {
  if (slot.generation !== expectedGeneration || !slot.inUse) {
    return;
  }
  slot.deactivate();
  const idx = activePool.indexOf(slot);
  if (idx !== -1) {
    activePool.splice(idx, 1);
  }
  idlePool.push(slot);
}

/**
 * Shared 4-phase Stylized Explosion VFX spawner used across every explosion in the game
 * (`atk-02` missiles, `atk-03` E shockwave, explosive shots, Boss attacks 1/2/4 & death).
 *
 * - Reuses shared static geometries & pooled slots to stay locked at 60 FPS.
 * - `scale = 1.0` matches a `2.8m` blast radius (`GAME_CONFIG.stylizedExplosion.baseRadius`).
 * - Pass optional `parent` to auto-attach `handle.root`, or attach `handle.root` yourself.
 */
export function spawnStylizedExplosion(
  position: StylizedExplosionPosition | THREE.Vector3,
  scale = 1,
  parent?: THREE.Object3D
): StylizedExplosionHandle {
  const slot = acquireSlot();
  const y = position.y ?? 0;
  slot.activate(position.x, y, position.z, scale);
  const gen = slot.generation;

  // Lightweight per-handle wrapper so stale-handle scene.remove() can never detach a recycled pooled slot
  const holder = new THREE.Group();
  holder.add(slot.root);
  if (parent) {
    parent.add(holder);
  }

  return {
    root: holder,
    get isFinished(): boolean {
      return slot.generation !== gen || slot.isFinished;
    },
    update(dt: number): void {
      if (slot.generation !== gen || !slot.inUse) {
        return;
      }
      slot.update(dt);
    },
    dispose(): void {
      releaseSlot(slot, gen);
      if (holder.parent) {
        holder.parent.remove(holder);
      }
    },
  };
}
