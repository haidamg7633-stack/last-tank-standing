import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  LightningBoltBatch,
  fillJaggedLinePoints,
  type BoltPoint3,
} from './LightningBoltRenderer';

export interface LightningTargetXZ {
  readonly x: number;
  readonly z: number;
}

interface PerimeterArcState {
  startAngle: number;
  span: number;
  visibleRemaining: number;
  cooldownRemaining: number;
  points: BoltPoint3[];
}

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
    float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2) * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.7, 0.92, 1.0) * 1.6, a);
  }
`;

const ZAP_SEGMENTS = 7;
const PERIMETER_ARC_SEGMENTS = 6;

/**
 * Armor 3 (`def-03`) Electric Shield VFX:
 * - Thin neon-blue perimeter border + rotating tech brackets
 * - Upgraded thick-core + jagged thin-branch lightning bolts both skittering along
 *   the perimeter ring AND zapping enemies inside `auraRadius`
 * - Outward crackling electric discharge sparks while hitting targets
 */
export class LaserShieldVfx {
  public readonly root = new THREE.Group();

  private readonly radius: number;
  private readonly outerRing: THREE.Mesh;
  private readonly coreRing: THREE.Mesh;
  private readonly outerRingMat: THREE.MeshBasicMaterial;
  private readonly coreRingMat: THREE.MeshBasicMaterial;
  private readonly techArcsGroup = new THREE.Group();
  private readonly techArcMat: THREE.MeshBasicMaterial;
  private readonly innerDiscMat: THREE.MeshBasicMaterial;

  // DEF-03 Breakthrough (`Sét Lan Truyền`): 2 concentric segmented counter-rotating rings (1.0x & 0.85x)
  private readonly chainOuterSegGroup = new THREE.Group();
  private readonly chainInnerSegGroup = new THREE.Group();
  private readonly chainOuterMat: THREE.MeshBasicMaterial;
  private readonly chainInnerMat: THREE.MeshBasicMaterial;
  private chainBreakthroughActive = false;

  // Shared thick-core + thin-branch lightning renderer (perimeter arcs + target zaps)
  private readonly lightningBatch: LightningBoltBatch;
  private readonly perimeterArcs: PerimeterArcState[] = [];
  private readonly scratchZapPoints: BoltPoint3[] = [];
  private readonly maxSimultaneousZaps: number;
  private readonly closestTargetsScratch: Array<{ target: LightningTargetXZ; distSq: number }> = [];

  // Crackling electric sparks active when zapping enemies
  private readonly sparks: THREE.Points;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkMat: THREE.ShaderMaterial;
  private readonly sparkPos: Float32Array;
  private readonly sparkAngles: Float32Array;
  private readonly sparkRadii: Float32Array;
  private readonly sparkCount = 26;

  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private elapsed = 0;
  private refreshTimer = 0;
  private currentScale = 1;
  private faradayBoosted = false;

  constructor(customRadius?: number) {
    this.radius = customRadius ?? GAME_CONFIG.upgrades.armor3.auraRadius;
    const vis = GAME_CONFIG.upgrades.armor3.visual;
    const boltCfg = vis.lightning;

    // 1. Delicate thin outer blue glow halo around perimeter
    const outerGeo = new THREE.RingGeometry(
      this.radius - 0.09,
      this.radius + 0.07,
      96
    );
    outerGeo.rotateX(-Math.PI / 2);
    this.disposableGeos.push(outerGeo);
    this.outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x2563eb,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMats.push(this.outerRingMat);
    this.outerRing = new THREE.Mesh(outerGeo, this.outerRingMat);
    this.outerRing.position.y = 0.04;
    this.root.add(this.outerRing);

    // 2. Razor-sharp cyan-white perimeter core wire
    const coreGeo = new THREE.TorusGeometry(this.radius, 0.024, 8, 96);
    coreGeo.rotateX(Math.PI / 2);
    this.disposableGeos.push(coreGeo);
    this.coreRingMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.coreRingMat);
    this.coreRing = new THREE.Mesh(coreGeo, this.coreRingMat);
    this.coreRing.position.y = vis.ringHeight;
    this.root.add(this.coreRing);

    // 2B. DEF-03 Breakthrough (`Sét Lan Truyền`): 2 concentric segmented rings rotating in opposite directions
    const auraEvo = GAME_CONFIG.vfxEvolution.electricAura;
    this.chainOuterMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chainInnerMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableMats.push(this.chainOuterMat, this.chainInnerMat);

    const outerSegCount = 12;
    const outerSegSpan = (Math.PI * 2) / outerSegCount * 0.62;
    for (let i = 0; i < outerSegCount; i++) {
      const start = (i / outerSegCount) * Math.PI * 2;
      const segGeo = new THREE.RingGeometry(
        this.radius - 0.08,
        this.radius + 0.06,
        10,
        1,
        start,
        outerSegSpan
      );
      segGeo.rotateX(-Math.PI / 2);
      this.disposableGeos.push(segGeo);
      const m = new THREE.Mesh(segGeo, this.chainOuterMat);
      m.position.y = 0.055;
      this.chainOuterSegGroup.add(m);
    }

    const innerR = this.radius * auraEvo.chainInnerRadiusRatio;
    const innerSegCount = 10;
    const innerSegSpan = (Math.PI * 2) / innerSegCount * 0.56;
    for (let i = 0; i < innerSegCount; i++) {
      const start = (i / innerSegCount) * Math.PI * 2;
      const segGeo = new THREE.RingGeometry(
        innerR - 0.06,
        innerR + 0.04,
        10,
        1,
        start,
        innerSegSpan
      );
      segGeo.rotateX(-Math.PI / 2);
      this.disposableGeos.push(segGeo);
      const m = new THREE.Mesh(segGeo, this.chainInnerMat);
      m.position.y = 0.05;
      this.chainInnerSegGroup.add(m);
    }

    this.chainOuterSegGroup.visible = false;
    this.chainInnerSegGroup.visible = false;
    this.root.add(this.chainOuterSegGroup, this.chainInnerSegGroup);

    // 3. Rotating tech bracket arcs just inside the perimeter
    this.techArcMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMats.push(this.techArcMat);

    const arcSegments = 4;
    const arcSpan = Math.PI * 0.28;
    for (let i = 0; i < arcSegments; i++) {
      const startAngle = (i / arcSegments) * Math.PI * 2;
      const arcGeo = new THREE.RingGeometry(
        this.radius * 0.968,
        this.radius * 0.976,
        24,
        1,
        startAngle,
        arcSpan
      );
      arcGeo.rotateX(-Math.PI / 2);
      this.disposableGeos.push(arcGeo);
      const arcMesh = new THREE.Mesh(arcGeo, this.techArcMat);
      arcMesh.position.y = 0.045;
      this.techArcsGroup.add(arcMesh);
    }
    this.root.add(this.techArcsGroup);

    // 4. Subtle translucent blue energy field disc
    const discGeo = new THREE.CircleGeometry(this.radius, 64);
    discGeo.rotateX(-Math.PI / 2);
    this.disposableGeos.push(discGeo);
    this.innerDiscMat = new THREE.MeshBasicMaterial({
      color: 0x1d4ed8,
      transparent: true,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposableMats.push(this.innerDiscMat);
    const discMesh = new THREE.Mesh(discGeo, this.innerDiscMat);
    discMesh.position.y = 0.025;
    this.root.add(discMesh);

    // 5. Shared tapered multi-bolt + forked-branch lightning batch (25% thinner & capped simultaneous bolts)
    this.maxSimultaneousZaps = boltCfg.maxSimultaneousLightningBolts;
    const perimeterArcCount = boltCfg.perimeterArcCount;
    const zapForkSegs = boltCfg.branchesPerZap * 3;
    const perimForkSegs = boltCfg.branchesPerPerimeterArc * 3;
    const maxCoreSegs =
      this.maxSimultaneousZaps * (boltCfg.boltsPerZap * ZAP_SEGMENTS + zapForkSegs + 3) +
      perimeterArcCount * (PERIMETER_ARC_SEGMENTS + perimForkSegs);
    const maxBranchSegs =
      this.maxSimultaneousZaps * (zapForkSegs + 3) + perimeterArcCount * perimForkSegs;

    this.lightningBatch = new LightningBoltBatch({
      maxCoreSegments: maxCoreSegs,
      maxBranchSegments: maxBranchSegs,
      coreColor: boltCfg.coreColor,
      sheathColor: boltCfg.sheathColor,
      branchColor: boltCfg.branchColor,
      coreOpacity: boltCfg.coreOpacity,
      sheathOpacity: boltCfg.sheathOpacity,
      branchOpacity: boltCfg.branchOpacity,
    });
    this.root.add(this.lightningBatch.root);

    for (let i = 0; i <= ZAP_SEGMENTS; i++) {
      this.scratchZapPoints.push({ x: 0, y: 0, z: 0 });
    }

    for (let i = 0; i < perimeterArcCount; i++) {
      const pts: BoltPoint3[] = [];
      for (let s = 0; s <= PERIMETER_ARC_SEGMENTS; s++) {
        pts.push({ x: 0, y: 0, z: 0 });
      }
      this.perimeterArcs.push({
        startAngle: Math.random() * Math.PI * 2,
        span: 0.16 + Math.random() * 0.2,
        visibleRemaining: 0,
        cooldownRemaining: Math.random() * 0.28,
        points: pts,
      });
    }

    // 6. Electric discharge sparks inside the field during attacks
    this.sparkPos = new Float32Array(this.sparkCount * 3);
    this.sparkAngles = new Float32Array(this.sparkCount);
    this.sparkRadii = new Float32Array(this.sparkCount);
    const sizes = new Float32Array(this.sparkCount);

    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkAngles[i] = Math.random() * Math.PI * 2;
      this.sparkRadii[i] = Math.random() * this.radius;
      sizes[i] = 0.22 + Math.random() * 0.26;
    }

    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.disposableGeos.push(this.sparkGeo);

    this.sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      uniforms: { uOpacity: { value: 0 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableMats.push(this.sparkMat);

    this.sparks = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.root.add(this.sparks);

    this.root.visible = false;
  }

  public setEnabled(enabled: boolean): void {
    this.root.visible = enabled;
    if (!enabled) {
      this.lightningBatch.beginFrame();
      this.lightningBatch.endFrame();
      for (let i = 0; i < this.perimeterArcs.length; i++) {
        this.perimeterArcs[i].visibleRemaining = 0;
      }
      this.sparkMat.uniforms.uOpacity.value = 0;
    }
  }

  private regeneratePerimeterArc(arc: PerimeterArcState): void {
    arc.startAngle = Math.random() * Math.PI * 2;
    arc.span = 0.18 + Math.random() * 0.24;
    const baseY = GAME_CONFIG.upgrades.armor3.visual.ringHeight + 0.03;

    for (let s = 0; s <= PERIMETER_ARC_SEGMENTS; s++) {
      const t = s / PERIMETER_ARC_SEGMENTS;
      const envelope = Math.sin(t * Math.PI);
      const angle = arc.startAngle + t * arc.span;
      const radialJitter = (Math.random() - 0.5) * 0.55 * envelope;
      const vertJitter = (Math.random() - 0.5) * 0.26 * envelope;
      const r = this.radius + radialJitter;

      arc.points[s].x = Math.cos(angle) * r;
      arc.points[s].y = Math.max(0.04, baseY + vertJitter);
      arc.points[s].z = Math.sin(angle) * r;
    }
  }

  /**
   * Switches between single continuous ring and dual counter-rotating segmented rings
   * when DEF-03 Breakthrough (`Sét Lan Truyền`) is active.
   */
  public setChainBreakthrough(active: boolean): void {
    if (this.chainBreakthroughActive === active) {
      return;
    }
    this.chainBreakthroughActive = active;
    this.outerRing.visible = !active;
    this.coreRing.visible = !active;
    this.chainOuterSegGroup.visible = active;
    this.chainInnerSegGroup.visible = active;
  }

  /**
   * Smoothly scales & shifts palette to Electric Purple + Ice-White when Faraday Cage is active with shield > 0.
   */
  public setFaradayBoost(active: boolean, effectiveRadius: number, dt: number): void {
    if (this.faradayBoosted !== active) {
      this.faradayBoosted = active;
      const auraEvo = GAME_CONFIG.vfxEvolution.electricAura;
      const boltCfg = GAME_CONFIG.upgrades.armor3.visual.lightning;
      if (active) {
        this.outerRingMat.color.setHex(auraEvo.faradayOuterColor);
        this.coreRingMat.color.setHex(auraEvo.faradayCoreColor);
        this.techArcMat.color.setHex(auraEvo.faradayOuterColor);
        this.innerDiscMat.color.setHex(auraEvo.faradayOuterColor);
        this.chainOuterMat.color.setHex(auraEvo.faradayOuterColor);
        this.chainInnerMat.color.setHex(auraEvo.faradayCoreColor);
        this.lightningBatch.setColors(
          auraEvo.faradayCoreColor,
          auraEvo.faradayOuterColor,
          auraEvo.faradayBranchColor
        );
      } else {
        this.outerRingMat.color.setHex(0x2563eb);
        this.coreRingMat.color.setHex(0xe0f2fe);
        this.techArcMat.color.setHex(0x38bdf8);
        this.innerDiscMat.color.setHex(0x1d4ed8);
        this.chainOuterMat.color.setHex(0x38bdf8);
        this.chainInnerMat.color.setHex(0xe0f2fe);
        this.lightningBatch.setColors(
          boltCfg.coreColor,
          boltCfg.sheathColor,
          boltCfg.branchColor
        );
      }
    }
    const targetScale = this.radius > 0 ? effectiveRadius / this.radius : 1;
    const alpha = dt > 0 ? 1 - Math.exp(-8 * dt) : 1;
    this.currentScale += (targetScale - this.currentScale) * alpha;
    this.root.scale.setScalar(this.currentScale);
  }

  public sync(
    playerX: number,
    playerZ: number,
    targetsInRange: readonly LightningTargetXZ[],
    dt: number
  ): void {
    if (!this.root.visible) {
      return;
    }

    this.elapsed += dt;
    const isAttacking = targetsInRange.length > 0;
    const vis = GAME_CONFIG.upgrades.armor3.visual;
    const boltCfg = vis.lightning;

    // Rotate tech bracket arcs & dual counter-rotating segmented rings (DEF-03 Breakthrough)
    this.techArcsGroup.rotation.y += dt * (isAttacking ? 1.4 : 0.42);
    if (this.chainBreakthroughActive) {
      const auraEvo = GAME_CONFIG.vfxEvolution.electricAura;
      const spinMult = this.faradayBoosted ? 1.45 : 1.0;
      this.chainOuterSegGroup.rotation.y += dt * auraEvo.chainOuterSpinSpeed * spinMult;
      this.chainInnerSegGroup.rotation.y += dt * auraEvo.chainInnerSpinSpeed * spinMult;
    }

    // Subtle neon pulse on the perimeter border (brighter rim when Faraday Cage is boosted)
    const pulseSpeed = isAttacking ? 16 : vis.pulseSpeed;
    const pulse = Math.sin(this.elapsed * pulseSpeed) * 0.5 + 0.5;
    const boost = this.faradayBoosted ? 0.16 : 0;

    this.outerRingMat.opacity = Math.min(
      1,
      (isAttacking ? 0.68 + 0.24 * pulse : 0.44 + 0.18 * pulse) + boost
    );
    this.coreRingMat.opacity = Math.min(
      1,
      (isAttacking ? 0.92 + 0.08 * pulse : 0.78 + 0.14 * pulse) + boost * 0.7
    );
    this.chainOuterMat.opacity = Math.min(1, 0.78 + 0.22 * pulse + boost * 0.6);
    this.chainInnerMat.opacity = Math.min(1, 0.68 + 0.24 * pulse + boost * 0.6);
    this.innerDiscMat.opacity =
      (isAttacking ? 0.1 + 0.05 * pulse : 0.05 + 0.02 * pulse) +
      (this.faradayBoosted ? 0.045 : 0);

    // Update perimeter arc timers (decluttered density; slightly livelier in Faraday overdrive)
    const faradayCadence = this.faradayBoosted ? 0.62 : 1.0;
    for (let i = 0; i < this.perimeterArcs.length; i++) {
      const arc = this.perimeterArcs[i];
      if (arc.visibleRemaining > 0) {
        arc.visibleRemaining -= dt;
        if (arc.visibleRemaining <= 0) {
          arc.cooldownRemaining =
            (isAttacking
              ? 0.055 + Math.random() * 0.11
              : 0.09 + Math.random() * 0.2) * faradayCadence;
        }
      } else {
        arc.cooldownRemaining -= dt;
        if (arc.cooldownRemaining <= 0) {
          this.regeneratePerimeterArc(arc);
          arc.visibleRemaining =
            (0.05 + Math.random() * 0.05) * (this.faradayBoosted ? 1.2 : 1);
        }
      }
    }

    // Refresh jagged lightning geometry at crisp electric cadence
    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = boltCfg.refreshInterval;

      this.lightningBatch.beginFrame();

      // 1. Thick-core + branched crackling arcs around the perimeter ring
      for (let i = 0; i < this.perimeterArcs.length; i++) {
        const arc = this.perimeterArcs[i];
        if (arc.visibleRemaining <= 0) {
          continue;
        }
        this.lightningBatch.addPolylineBolt(
          arc.points,
          PERIMETER_ARC_SEGMENTS + 1,
          boltCfg.perimeterCoreHalfWidth,
          boltCfg.perimeterSheathHalfWidth,
          boltCfg.branchesPerPerimeterArc,
          0.95,
          0.26,
          0.04
        );
      }

      // 2. Slim tapered lightning zapping ONLY the closest `maxSimultaneousLightningBolts` enemies
      //    (combat DPS still hits every enemy inside auraRadius; visual bolts stay clean & readable)
      this.closestTargetsScratch.length = 0;
      for (let i = 0; i < targetsInRange.length; i++) {
        const t = targetsInRange[i];
        const dx = t.x - playerX;
        const dz = t.z - playerZ;
        const dSq = dx * dx + dz * dz;
        if (this.closestTargetsScratch.length < this.maxSimultaneousZaps) {
          this.closestTargetsScratch.push({ target: t, distSq: dSq });
        } else {
          // Replace the farthest entry in our tiny scratch list if this enemy is closer
          let farthestIdx = 0;
          let farthestSq = this.closestTargetsScratch[0].distSq;
          for (let k = 1; k < this.closestTargetsScratch.length; k++) {
            if (this.closestTargetsScratch[k].distSq > farthestSq) {
              farthestSq = this.closestTargetsScratch[k].distSq;
              farthestIdx = k;
            }
          }
          if (dSq < farthestSq) {
            this.closestTargetsScratch[farthestIdx].target = t;
            this.closestTargetsScratch[farthestIdx].distSq = dSq;
          }
        }
      }

      const invScale = this.currentScale > 0.01 ? 1 / this.currentScale : 1;
      for (let i = 0; i < this.closestTargetsScratch.length; i++) {
        const target = this.closestTargetsScratch[i].target;
        const relX = (target.x - playerX) * invScale;
        const relZ = (target.z - playerZ) * invScale;
        const dist = Math.hypot(relX, relZ) || 1;
        const jitter = Math.min(0.7, dist * 0.12);

        for (let b = 0; b < boltCfg.boltsPerZap; b++) {
          const isPrimary = b === 0;
          const widthScale = isPrimary ? 1.0 : 0.48;
          const count = fillJaggedLinePoints(
            this.scratchZapPoints,
            (Math.random() - 0.5) * 0.18,
            0.95 + (isPrimary ? 0 : (Math.random() - 0.5) * 0.2),
            (Math.random() - 0.5) * 0.18,
            relX + (isPrimary ? 0 : (Math.random() - 0.5) * 0.28),
            0.72 + (isPrimary ? 0 : (Math.random() - 0.5) * 0.22),
            relZ + (isPrimary ? 0 : (Math.random() - 0.5) * 0.28),
            ZAP_SEGMENTS,
            jitter * (isPrimary ? 1.0 : 1.32),
            0.34 * (isPrimary ? 1.0 : 1.25),
            0.08
          );

          this.lightningBatch.addPolylineBolt(
            this.scratchZapPoints,
            count,
            boltCfg.zapCoreHalfWidth * widthScale,
            boltCfg.zapSheathHalfWidth * widthScale,
            isPrimary ? boltCfg.branchesPerZap : 0,
            Math.min(1.25, 0.45 + dist * 0.13) * (isPrimary ? 1 : 0.6),
            0.26,
            0.06
          );
        }
      }

      this.lightningBatch.endFrame();
    }

    // Outward flying cyan discharge sparks during active zapping
    if (!isAttacking) {
      this.sparkMat.uniforms.uOpacity.value = 0;
      return;
    }

    const posAttr = this.sparkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkRadii[i] += dt * (5.5 + (i % 4) * 1.4);
      if (this.sparkRadii[i] > this.radius) {
        this.sparkRadii[i] = 0.4 + Math.random() * 1.2;
        this.sparkAngles[i] = Math.random() * Math.PI * 2;
      }
      const r = this.sparkRadii[i];
      const a = this.sparkAngles[i];
      this.sparkPos[i * 3] = Math.cos(a) * r;
      this.sparkPos[i * 3 + 1] =
        0.15 + Math.sin(r * 1.3 + this.elapsed * 8) * 0.35 + 0.25;
      this.sparkPos[i * 3 + 2] = Math.sin(a) * r;
    }
    posAttr.needsUpdate = true;
    this.sparkMat.uniforms.uOpacity.value = 0.85;
  }

  public dispose(): void {
    this.lightningBatch.dispose();
    for (const geo of this.disposableGeos) {
      geo.dispose();
    }
    for (const mat of this.disposableMats) {
      mat.dispose();
    }
  }
}
