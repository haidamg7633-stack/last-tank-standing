import * as THREE from 'three';
import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';

const TRACK_MARK_VERT = /* glsl */ `
  attribute float aOpacity;
  attribute vec3 aColor;
  varying vec2 vUv;
  varying float vOpacity;
  varying vec3 vColor;

  void main() {
    vUv = uv;
    vOpacity = aOpacity;
    vColor = aColor;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const TRACK_MARK_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasWhiteCore;
  varying vec2 vUv;
  varying float vOpacity;
  varying vec3 vColor;

  void main() {
    if (vOpacity <= 0.004) discard;
    float mask = texture2D(uMap, vUv).a;
    float alpha = mask * vOpacity;
    if (alpha <= 0.004) discard;
    float coreStripe = smoothstep(0.37, 0.47, vUv.x) * (1.0 - smoothstep(0.53, 0.63, vUv.x));
    vec3 finalColor = mix(vColor, vec3(1.0, 1.0, 1.0), coreStripe * uHasWhiteCore);
    float finalAlpha = min(1.0, alpha + coreStripe * uHasWhiteCore * vOpacity * 0.65);
    gl_FragColor = vec4(finalColor, finalAlpha);
  }
`;

function createTreadMarkTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // Subtle dark continuous tread base strip
    const baseGrad = ctx.createLinearGradient(0, 0, size, 0);
    baseGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    baseGrad.addColorStop(0.14, 'rgba(255,255,255,0.42)');
    baseGrad.addColorStop(0.5, 'rgba(255,255,255,0.52)');
    baseGrad.addColorStop(0.86, 'rgba(255,255,255,0.42)');
    baseGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 4, size, size - 8);

    // Three crisp dark tank-tread cleats/grooves across the track width
    const cleatYs = [10, 28, 46];
    const cleatHeight = 10;
    for (let i = 0; i < cleatYs.length; i++) {
      const y = cleatYs[i];
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fillRect(6, y, size - 12, cleatHeight);

      // Subtle center divider notch for realistic dual-pad tank track silhouette
      ctx.clearRect(size / 2 - 2, y + 1, 4, cleatHeight - 2);
    }

    // Soften top & bottom ends slightly so consecutive segments blend cleanly
    ctx.globalCompositeOperation = 'destination-in';
    const vMask = ctx.createLinearGradient(0, 0, 0, size);
    vMask.addColorStop(0.0, 'rgba(255,255,255,0.2)');
    vMask.addColorStop(0.15, 'rgba(255,255,255,1)');
    vMask.addColorStop(0.85, 'rgba(255,255,255,1)');
    vMask.addColorStop(1.0, 'rgba(255,255,255,0.2)');
    ctx.fillStyle = vMask;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Pooled Ground Tank Tread Marks VFX (1 draw call, fixed 60-decal ring buffer):
 * - Stamps symmetrical left/right flat decals (`y = 0.015`, `depthWrite: false`) behind the Player
 *   tank hull as it drives, fading smoothly to transparent over `3.5s` before returning to the pool.
 * - Jungle Mud Interaction: driving through a mud patch sets `muddyTreadTimer = 2.0s` (resetting
 *   while inside mud), tinting freshly stamped treads wet dark-mud brown and smoothly blending back
 *   to normal color as the timer expires.
 * - Also supports crisp white dual-core stripes when SPD-02 Breakthrough is active.
 */
export class TankTrackMarksVfx {
  public readonly root = new THREE.Group();

  private readonly maxInstances: number;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.InstancedMesh;
  private readonly opacities: Float32Array;
  private readonly initialOpacities: Float32Array;
  private readonly opacityAttr: THREE.InstancedBufferAttribute;
  private readonly colors: Float32Array;
  private readonly colorAttr: THREE.InstancedBufferAttribute;
  private readonly ages: Float32Array;
  private readonly active: Uint8Array;

  private readonly normalCol = new THREE.Color();
  private readonly muddyCol = new THREE.Color();
  private readonly tmpCol = new THREE.Color();
  private readonly dummyObj = new THREE.Object3D();

  private writeCursor = 0;
  private activeCount = 0;
  private muddyTreadTimer = 0;

  private hasAnchor = false;
  private anchorX = 0;
  private anchorZ = 0;

  constructor() {
    const cfg = GAME_CONFIG.visualPolish.treadMarks;
    this.maxInstances = cfg.maxDecals;
    this.normalCol.setHex(cfg.normalColor);
    this.muddyCol.setHex(cfg.muddyColor);

    this.geometry = new THREE.PlaneGeometry(cfg.trackWidth, cfg.segmentLength);
    this.geometry.rotateX(-Math.PI / 2);

    this.opacities = new Float32Array(this.maxInstances);
    this.initialOpacities = new Float32Array(this.maxInstances);
    this.opacityAttr = new THREE.InstancedBufferAttribute(this.opacities, 1);
    this.opacityAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aOpacity', this.opacityAttr);

    this.colors = new Float32Array(this.maxInstances * 3);
    this.colorAttr = new THREE.InstancedBufferAttribute(this.colors, 3);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aColor', this.colorAttr);

    this.texture = createTreadMarkTexture();
    this.material = new THREE.ShaderMaterial({
      vertexShader: TRACK_MARK_VERT,
      fragmentShader: TRACK_MARK_FRAG,
      uniforms: {
        uMap: { value: this.texture },
        uHasWhiteCore: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mesh = new THREE.InstancedMesh(
      this.geometry,
      this.material,
      this.maxInstances
    );
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 3;

    this.ages = new Float32Array(this.maxInstances);
    this.active = new Uint8Array(this.maxInstances);

    // Initialize all pooled instances hidden below floor
    this.dummyObj.position.set(0, -10, 0);
    this.dummyObj.scale.set(0, 0, 0);
    this.dummyObj.updateMatrix();
    for (let i = 0; i < this.maxInstances; i++) {
      this.mesh.setMatrixAt(i, this.dummyObj.matrix);
      this.colors[i * 3] = this.normalCol.r;
      this.colors[i * 3 + 1] = this.normalCol.g;
      this.colors[i * 3 + 2] = this.normalCol.b;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colorAttr.needsUpdate = true;

    this.root.add(this.mesh);
  }

  /**
   * Adjusts normal tread contrast color to stay sharp against the active map's floor.
   */
  public setMapTheme(mapId: MapId): void {
    const cfg = GAME_CONFIG.visualPolish.treadMarks;
    const mapColor = cfg.normalColorByMap[mapId] ?? cfg.normalColor;
    this.normalCol.setHex(mapColor);
  }

  /**
   * Updates Jungle mud-tread timer (`2.5s` while/after rolling through mud).
   */
  public syncMudState(inMud: boolean, dt: number): void {
    const cfg = GAME_CONFIG.visualPolish.treadMarks;
    if (inMud) {
      this.muddyTreadTimer = cfg.muddyDurationSec;
    } else if (this.muddyTreadTimer > 0 && dt > 0) {
      this.muddyTreadTimer = Math.max(0, this.muddyTreadTimer - dt);
    }
  }

  /**
   * Tracks player movement and stamps left/right tread marks whenever the tank
   * advances by `segmentSpacing` meters.
   */
  public recordPlayerPosition(
    tankX: number,
    tankZ: number,
    bodyAngle: number,
    isMoving: boolean
  ): void {
    if (!isMoving) {
      return;
    }

    const cfg = GAME_CONFIG.visualPolish.treadMarks;
    if (!this.hasAnchor) {
      this.stampPair(tankX, tankZ, bodyAngle);
      this.anchorX = tankX;
      this.anchorZ = tankZ;
      this.hasAnchor = true;
      return;
    }

    const dx = tankX - this.anchorX;
    const dz = tankZ - this.anchorZ;
    const dist = Math.hypot(dx, dz);

    // Guard against sudden reset/teleport jumps
    if (dist > 6) {
      this.anchorX = tankX;
      this.anchorZ = tankZ;
      this.stampPair(tankX, tankZ, bodyAngle);
      return;
    }

    if (dist < cfg.segmentSpacing) {
      return;
    }

    const steps = Math.min(6, Math.floor(dist / cfg.segmentSpacing));
    const stepRatio = (steps * cfg.segmentSpacing) / dist;
    const endX = this.anchorX + dx * stepRatio;
    const endZ = this.anchorZ + dz * stepRatio;

    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const px = this.anchorX + (endX - this.anchorX) * f;
      const pz = this.anchorZ + (endZ - this.anchorZ) * f;
      this.stampPair(px, pz, bodyAngle);
    }

    this.anchorX = endX;
    this.anchorZ = endZ;
  }

  private stampPair(tankX: number, tankZ: number, bodyAngle: number): void {
    const cfg = GAME_CONFIG.visualPolish.treadMarks;
    const backX = -Math.sin(bodyAngle);
    const backZ = -Math.cos(bodyAngle);
    const rightX = Math.cos(bodyAngle);
    const rightZ = -Math.sin(bodyAngle);
    const halfSpacing = cfg.trackSpacing * 0.5;

    const baseX = tankX + backX * cfg.rearOffset;
    const baseZ = tankZ + backZ * cfg.rearOffset;

    // Smooth mud blend: full dark brown while timer > blendTail, then smoothly fades back to normal
    const mudBlend =
      this.muddyTreadTimer <= 0
        ? 0
        : Math.min(1, this.muddyTreadTimer / Math.max(0.05, cfg.muddyBlendTailSec));
    this.tmpCol.copy(this.normalCol).lerp(this.muddyCol, mudBlend);
    const opacity =
      cfg.normalOpacity + (cfg.muddyOpacity - cfg.normalOpacity) * mudBlend;

    this.allocateInstance(
      baseX - rightX * halfSpacing,
      cfg.groundY,
      baseZ - rightZ * halfSpacing,
      bodyAngle,
      opacity,
      this.tmpCol.r,
      this.tmpCol.g,
      this.tmpCol.b
    );
    this.allocateInstance(
      baseX + rightX * halfSpacing,
      cfg.groundY,
      baseZ + rightZ * halfSpacing,
      bodyAngle,
      opacity,
      this.tmpCol.r,
      this.tmpCol.g,
      this.tmpCol.b
    );

    this.mesh.instanceMatrix.needsUpdate = true;
    this.opacityAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
  }

  private allocateInstance(
    x: number,
    y: number,
    z: number,
    yaw: number,
    initialOpacity: number,
    r: number,
    g: number,
    b: number
  ): void {
    const idx = this.writeCursor;
    this.writeCursor = (this.writeCursor + 1) % this.maxInstances;

    if (this.active[idx] === 0) {
      this.active[idx] = 1;
      this.activeCount += 1;
    }
    this.ages[idx] = 0;
    this.initialOpacities[idx] = initialOpacity;
    this.opacities[idx] = initialOpacity;
    this.colors[idx * 3] = r;
    this.colors[idx * 3 + 1] = g;
    this.colors[idx * 3 + 2] = b;

    this.dummyObj.position.set(x, y, z);
    this.dummyObj.rotation.set(0, yaw, 0);
    this.dummyObj.scale.set(1, 1, 1);
    this.dummyObj.updateMatrix();
    this.mesh.setMatrixAt(idx, this.dummyObj.matrix);
  }

  public update(dt: number): void {
    if (this.activeCount <= 0 || dt <= 0) {
      return;
    }

    const lifetime = GAME_CONFIG.visualPolish.treadMarks.lifetimeSec;
    let dirty = false;

    for (let i = 0; i < this.maxInstances; i++) {
      if (this.active[i] === 0) {
        continue;
      }
      this.ages[i] += dt;
      dirty = true;

      if (this.ages[i] >= lifetime) {
        this.active[i] = 0;
        this.opacities[i] = 0;
        this.activeCount -= 1;
      } else {
        const remaining = 1 - this.ages[i] / lifetime;
        this.opacities[i] = this.initialOpacities[i] * remaining * remaining;
      }
    }

    if (dirty) {
      this.opacityAttr.needsUpdate = true;
    }
  }

  /**
   * Enables crisp 2-layer white core stripes inside both tank tracks when SPD-02 Breakthrough is active.
   */
  public setDualCoreEnabled(enabled: boolean): void {
    this.material.uniforms.uHasWhiteCore.value = enabled ? 1.0 : 0.0;
  }

  public clear(): void {
    this.material.uniforms.uHasWhiteCore.value = 0.0;
    this.muddyTreadTimer = 0;
    this.hasAnchor = false;
    this.writeCursor = 0;
    this.activeCount = 0;
    this.active.fill(0);
    this.ages.fill(0);
    this.opacities.fill(0);
    this.initialOpacities.fill(0);
    this.opacityAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.texture.dispose();
    this.material.dispose();
  }
}
