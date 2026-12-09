import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';

const LV_CFG = GAME_CONFIG.player.levelUpVfx;

// Exact shared floor-frame texture constants so the crisp white border lands on exact (±width/2, ±depth/2)
const PAD_TEX_SIZE = 256;
const PAD_BORDER_INSET = 32;
const PAD_INNER_SIZE = PAD_TEX_SIZE - PAD_BORDER_INSET * 2; // 192
const PAD_UV_SCALE = PAD_TEX_SIZE / PAD_INNER_SIZE; // exact 4/3 -> white border === exact (width, depth)
const FLOOR_Y = 0.04;

/**
 * Transparent Canvas2D texture for the hull-hugging rectangular floor pad:
 * - Luminous cyan-blue interior fill
 * - Blinding pure-white -> bright-cyan crisp 4-sided rectangular border at exact `PAD_BORDER_INSET`
 * - Subtle violet-purple outer perimeter glow + tiny dust specks
 */
function createLevelUpPadTexture(): THREE.CanvasTexture {
  const size = PAD_TEX_SIZE;
  const pad = PAD_BORDER_INSET;
  const inner = PAD_INNER_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // 1. Subtle outer violet-purple halo bleeding cleanly outside the 4 edges
    ctx.save();
    ctx.shadowColor = '#a855f7';
    ctx.shadowBlur = 26;
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.78)';
    ctx.lineWidth = 10;
    ctx.strokeRect(pad, pad, inner, inner);
    ctx.restore();

    // 2. Luminous cyan-blue interior pad (brighter near edges, rich sky-cyan inside)
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      inner * 0.1,
      size * 0.5,
      size * 0.5,
      inner * 0.72
    );
    grad.addColorStop(0.0, 'rgba(56, 189, 248, 0.34)');
    grad.addColorStop(0.62, 'rgba(125, 211, 252, 0.56)');
    grad.addColorStop(1.0, 'rgba(224, 242, 254, 0.85)');
    ctx.fillStyle = grad;
    ctx.fillRect(pad, pad, inner, inner);

    // 3. Electric cyan mid border glow
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 7;
    ctx.strokeRect(pad, pad, inner, inner);

    // 4. Razor-sharp pure-white inner edge line
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.strokeRect(pad, pad, inner, inner);
    ctx.restore();

    // 5. Fine glowing violet-white floor dust flecks outside the 4 edges
    const speckCoords: ReadonlyArray<[number, number, number]> = [
      [18, 52, 1.5], [22, 118, 1.8], [16, 194, 1.4], [24, 224, 1.6],
      [236, 44, 1.6], [240, 134, 1.7], [234, 206, 1.5], [228, 232, 1.4],
      [62, 18, 1.5], [128, 14, 1.8], [192, 20, 1.4],
      [58, 238, 1.6], [132, 242, 1.9], [196, 236, 1.5],
    ];
    for (let i = 0; i < speckCoords.length; i++) {
      const [sx, sy, sr] = speckCoords[i];
      ctx.fillStyle = i % 2 === 0 ? 'rgba(233, 213, 255, 0.85)' : 'rgba(186, 230, 253, 0.85)';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Vertical light-curtain wall gradient (bright cyan at floor y=0 -> translucent deep blue -> 0 at top).
 */
function createColumnWallTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Vertical gradient: canvas bottom (y=h -> 3D base y=0) bright cyan -> top (y=0 -> 3D top) transparent
    const vGrad = ctx.createLinearGradient(0, h, 0, 0);
    vGrad.addColorStop(0.0, 'rgba(186, 230, 253, 0.92)');
    vGrad.addColorStop(0.14, 'rgba(56, 189, 248, 0.68)');
    vGrad.addColorStop(0.52, 'rgba(37, 99, 235, 0.34)');
    vGrad.addColorStop(0.84, 'rgba(37, 99, 235, 0.10)');
    vGrad.addColorStop(1.0, 'rgba(37, 99, 235, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);

    // Crisp brighter edges on left/right corners of each wall
    const edgeGrad = ctx.createLinearGradient(0, 0, w, 0);
    edgeGrad.addColorStop(0.0, 'rgba(186, 230, 253, 0.38)');
    edgeGrad.addColorStop(0.18, 'rgba(186, 230, 253, 0.0)');
    edgeGrad.addColorStop(0.82, 'rgba(186, 230, 253, 0.0)');
    edgeGrad.addColorStop(1.0, 'rgba(186, 230, 253, 0.38)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sharp vertical rectangular digital light bar texture (bright pure white core + crisp cyan edges).
 */
function createVerticalBarTexture(): THREE.CanvasTexture {
  const w = 32;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    const vGrad = ctx.createLinearGradient(0, h, 0, 0);
    vGrad.addColorStop(0.0, 'rgba(125, 211, 252, 0.0)');
    vGrad.addColorStop(0.15, 'rgba(186, 230, 253, 0.92)');
    vGrad.addColorStop(0.45, 'rgba(255, 255, 255, 1.0)');
    vGrad.addColorStop(0.88, 'rgba(255, 255, 255, 0.98)');
    vGrad.addColorStop(1.0, 'rgba(186, 230, 253, 0.0)');
    ctx.fillStyle = vGrad;
    ctx.fillRect(4, 0, w - 8, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const sharedPadTex = createLevelUpPadTexture();
const sharedWallTex = createColumnWallTexture();
const sharedBarTex = createVerticalBarTexture();

// Shared unit vertical plane anchored at y = 0 (extends 0 -> +1 upward)
const sharedWallUnitGeo = new THREE.PlaneGeometry(1, 1);
sharedWallUnitGeo.translate(0, 0.5, 0);

const sharedBarGeo = new THREE.PlaneGeometry(1, 1);
const sharedPadGeo = new THREE.PlaneGeometry(1, 1);
sharedPadGeo.rotateX(-Math.PI / 2);

interface RisingBarEntry {
  readonly group: THREE.Group;
  baseX: number;
  baseZ: number;
  width: number;
  height: number;
  speed: number;
  delay: number;
  peakBias: number;
}

/**
 * Hull-hugging Synchronized Cyan-Blue Level-Up Pillar VFX attached to `PlayerVisual`:
 * - Floor rectangular frame, 4 vertical light walls, center needle, and rising vertical bars all
 *   live in one shared `frameGroup` centered strictly at local `(0, 0, 0)` with one shared `(width, depth)`.
 * - Bottom edges of all 4 vertical walls sit flush at `y = FLOOR_Y` on the exact 4 edges of the floor frame.
 * - Floor pad & vertical beam fade and vanish at the exact same instant (`t === totalDurationSec`).
 */
export class LevelUpPillarVfx {
  public readonly root = new THREE.Group();
  /** Unified local-(0,0,0) container holding floor frame, 4 walls, center needle, and rising bars */
  private readonly frameGroup = new THREE.Group();

  private readonly padMesh: THREE.Mesh;
  private readonly padMat: THREE.MeshBasicMaterial;

  private readonly columnGroup = new THREE.Group();
  private readonly columnMat: THREE.MeshBasicMaterial;
  private readonly frontWall: THREE.Mesh;
  private readonly backWall: THREE.Mesh;
  private readonly leftWall: THREE.Mesh;
  private readonly rightWall: THREE.Mesh;

  private readonly needleGroup = new THREE.Group();
  private readonly needleMat: THREE.MeshBasicMaterial;

  private readonly barWhiteMat: THREE.MeshBasicMaterial;
  private readonly barCyanMat: THREE.MeshBasicMaterial;
  private readonly bars: RisingBarEntry[] = [];

  private width: number = LV_CFG.frameWidth;
  private depth: number = LV_CFG.frameLength;
  private active = false;
  private elapsed = 0;

  constructor() {
    this.frameGroup.position.set(0, 0, 0);
    this.root.add(this.frameGroup);

    // 1. Hull-matched luminous cyan-white floor pad with subtle purple outer rim
    //    Scaled by exact `PAD_UV_SCALE` so its crisp white border sits strictly on x = ±width/2, z = ±depth/2.
    this.padMat = new THREE.MeshBasicMaterial({
      map: sharedPadTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.padMesh = new THREE.Mesh(sharedPadGeo, this.padMat);
    this.padMesh.position.set(0, FLOOR_Y, 0);
    this.padMesh.renderOrder = 5;
    this.frameGroup.add(this.padMesh);

    // 2. 4-sided translucent blue vertical light column anchored strictly at y = FLOOR_Y
    //    (walls sit at local y = 0 inside columnGroup so scaling columnGroup.scale.y keeps bottoms glued to floor)
    this.columnMat = new THREE.MeshBasicMaterial({
      map: sharedWallTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.frontWall = new THREE.Mesh(sharedWallUnitGeo, this.columnMat);
    this.backWall = new THREE.Mesh(sharedWallUnitGeo, this.columnMat);
    this.leftWall = new THREE.Mesh(sharedWallUnitGeo, this.columnMat);
    this.leftWall.rotation.y = Math.PI * 0.5;
    this.rightWall = new THREE.Mesh(sharedWallUnitGeo, this.columnMat);
    this.rightWall.rotation.y = Math.PI * 0.5;

    this.frontWall.renderOrder = 6;
    this.backWall.renderOrder = 6;
    this.leftWall.renderOrder = 6;
    this.rightWall.renderOrder = 6;

    this.columnGroup.position.set(0, FLOOR_Y, 0);
    this.columnGroup.add(
      this.frontWall,
      this.backWall,
      this.leftWall,
      this.rightWall
    );
    this.frameGroup.add(this.columnGroup);

    // 3. Beat 3 slender pure-white/cyan center needle beam (crossed vertical planes at exact local center)
    this.needleMat = new THREE.MeshBasicMaterial({
      map: sharedWallTex,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const needleA = new THREE.Mesh(sharedWallUnitGeo, this.needleMat);
    const needleB = new THREE.Mesh(sharedWallUnitGeo, this.needleMat);
    needleB.rotation.y = Math.PI * 0.5;
    needleA.renderOrder = 8;
    needleB.renderOrder = 8;
    this.needleGroup.position.set(0, FLOOR_Y, 0);
    this.needleGroup.add(needleA, needleB);
    this.frameGroup.add(this.needleGroup);

    // 4. Vertical rectangular white-cyan digital energy bars shooting up inside the same frameGroup
    this.barWhiteMat = new THREE.MeshBasicMaterial({
      map: sharedBarTex,
      color: LV_CFG.coreColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.barCyanMat = new THREE.MeshBasicMaterial({
      map: sharedBarTex,
      color: LV_CFG.brightCyanColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < LV_CFG.barCount; i++) {
      const mat = i % 3 === 0 ? this.barCyanMat : this.barWhiteMat;
      const g = new THREE.Group();
      const planeA = new THREE.Mesh(sharedBarGeo, mat);
      const planeB = new THREE.Mesh(sharedBarGeo, mat);
      planeB.rotation.y = Math.PI * 0.5;
      planeA.renderOrder = 7;
      planeB.renderOrder = 7;
      g.add(planeA, planeB);
      this.frameGroup.add(g);

      this.bars.push({
        group: g,
        baseX: 0,
        baseZ: 0,
        width: 0.16,
        height: 1.0,
        speed: 6,
        delay: 0,
        peakBias: 0,
      });
    }

    this.applyFootprintGeometry();
    this.root.visible = false;
  }

  /**
   * Updates the shared `(width, depth)` used simultaneously by the floor frame,
   * all 4 vertical column walls, and the rising bars.
   */
  public setFootprint(width: number, depth: number): void {
    this.width = Math.max(0.5, width);
    this.depth = Math.max(0.5, depth);
    this.applyFootprintGeometry();
  }

  private applyFootprintGeometry(): void {
    const halfW = this.width * 0.5;
    const halfD = this.depth * 0.5;

    // Floor pad white border sits on exact x = ±halfW, z = ±halfD at y = FLOOR_Y
    this.padMesh.scale.set(
      this.width * PAD_UV_SCALE,
      1,
      this.depth * PAD_UV_SCALE
    );

    // 4 vertical column walls sit flush on exact x = ±halfW, z = ±halfD at local y = 0 (world y = FLOOR_Y)
    this.frontWall.position.set(0, 0, halfD);
    this.frontWall.scale.set(this.width, 1, 1);

    this.backWall.position.set(0, 0, -halfD);
    this.backWall.scale.set(this.width, 1, 1);

    this.leftWall.position.set(-halfW, 0, 0);
    this.leftWall.scale.set(this.depth, 1, 1);

    this.rightWall.position.set(halfW, 0, 0);
    this.rightWall.scale.set(this.depth, 1, 1);
  }

  public trigger(): void {
    this.active = true;
    this.elapsed = 0;
    this.root.visible = true;

    const halfW = this.width * 0.5;
    const halfD = this.depth * 0.5;

    for (let i = 0; i < this.bars.length; i++) {
      const b = this.bars[i];
      // Place half strictly along the 4 rectangular perimeter edges and half evenly inside the center
      const isCoreCluster = i >= Math.floor(this.bars.length * 0.5);
      if (isCoreCluster) {
        b.baseX = (Math.random() - 0.5) * this.width * 0.55;
        b.baseZ = (Math.random() - 0.5) * this.depth * 0.55;
        b.delay = 0.12 + Math.random() * 0.22;
        b.width = 0.14 + Math.random() * 0.16;
        b.height = 1.05 + Math.random() * 1.45;
        b.speed = 7.4 + Math.random() * 3.8;
        b.peakBias = 1;
      } else {
        const edge = i % 4;
        const along = (Math.random() - 0.5) * 1.72; // keeps bars strictly inside corners
        if (edge === 0) {
          b.baseX = along * halfW * 0.5;
          b.baseZ = halfD;
        } else if (edge === 1) {
          b.baseX = along * halfW * 0.5;
          b.baseZ = -halfD;
        } else if (edge === 2) {
          b.baseX = -halfW;
          b.baseZ = along * halfD * 0.5;
        } else {
          b.baseX = halfW;
          b.baseZ = along * halfD * 0.5;
        }
        b.delay = Math.random() * 0.16;
        b.width = 0.12 + Math.random() * 0.14;
        b.height = 0.72 + Math.random() * 0.95;
        b.speed = 5.4 + Math.random() * 3.0;
        b.peakBias = 0;
      }
    }

    this.applyFrame(0);
  }

  public reset(): void {
    this.active = false;
    this.elapsed = 0;
    this.root.visible = false;
  }

  public update(dt: number): void {
    if (!this.active) {
      return;
    }
    this.elapsed += dt;
    if (this.elapsed >= LV_CFG.totalDurationSec) {
      this.reset();
      return;
    }
    this.applyFrame(this.elapsed);
  }

  private applyFrame(t: number): void {
    const b1 = LV_CFG.beat1EndSec;
    const b2 = LV_CFG.beat2EndSec;
    const total = LV_CFG.totalDurationSec;
    const maxH = LV_CFG.columnMaxHeight;

    // -------------------------------------------------------------------------
    // 1. Unified Horizontal Scale for Shared frameGroup (Floor Pad + 4 Walls stay 100% locked!)
    //    Reaches opacity 0 & hides at the EXACT moment the vertical beam turns off.
    // -------------------------------------------------------------------------
    let padOpacity = 0;
    let frameHorizScale = 1;
    if (t < 0.08) {
      const u = t / 0.08;
      padOpacity = u;
      frameHorizScale = 0.94 + 0.06 * u;
    } else if (t < b2) {
      padOpacity = 0.94 + 0.06 * Math.sin(t * 28);
      frameHorizScale = 1;
    } else if (t < total) {
      const u = Math.min(1, Math.max(0, (t - b2) / Math.max(0.05, total - b2)));
      const fadeU = u <= 0.12 ? 0 : (u - 0.12) / 0.88;
      padOpacity = 0.96 * Math.pow(Math.max(0, 1 - fadeU), 1.85);
      frameHorizScale = 1 - 0.14 * fadeU * fadeU;
    } else {
      padOpacity = 0;
      frameHorizScale = 0.86;
    }
    this.frameGroup.scale.set(frameHorizScale, 1, frameHorizScale);
    this.padMesh.visible = padOpacity > 0.005;
    this.padMat.opacity = padOpacity;

    // -------------------------------------------------------------------------
    // 2. 4-Sided Blue Light Column (locked to exact 4 floor-frame edges) + Center Needle
    // -------------------------------------------------------------------------
    if (t < b1) {
      // Beat 1: 4 walls shoot cleanly straight up from the exact 4 floor-frame edges
      const u = t / b1;
      const ease = 1 - Math.pow(1 - u, 2.4);
      this.columnGroup.visible = true;
      this.columnGroup.scale.set(1, Math.max(0.05, maxH * 0.72 * ease), 1);
      this.columnMat.opacity = 0.88 * Math.min(1, u / 0.35);
      this.needleGroup.visible = false;
    } else if (t < b2) {
      // Beat 2: Peak tall radiant blue column locked flush on the 4 floor-frame edges
      const u = (t - b1) / (b2 - b1);
      const height = maxH * (0.72 + 0.28 * Math.sin(u * Math.PI * 0.5));
      this.columnGroup.visible = true;
      this.columnGroup.scale.set(1, height, 1);
      this.columnMat.opacity = 0.94;
      this.needleGroup.visible = false;
    } else if (t < total) {
      // Beat 3: 4 walls fade cleanly on the 4 edges (never detaching from the floor frame!)
      //         while the slender center needle peaks & vanishes in exact lockstep with the pad
      const u = Math.min(1, Math.max(0, (t - b2) / Math.max(0.05, total - b2)));
      const wallFade = Math.pow(Math.max(0, 1 - u), 1.65);

      this.columnGroup.visible = wallFade > 0.015;
      this.columnGroup.scale.set(1, maxH * (1.0 - 0.16 * u), 1);
      this.columnMat.opacity = 0.92 * wallFade;

      const needleEnv = Math.sin(u * Math.PI);
      const needleW = (0.36 * Math.pow(1 - u, 0.75) + 0.05) / Math.max(0.5, frameHorizScale);
      this.needleGroup.visible = needleEnv > 0.015;
      this.needleGroup.scale.set(needleW, maxH * (0.98 - 0.18 * u), needleW);
      this.needleMat.opacity = 0.98 * needleEnv;
    } else {
      this.columnGroup.visible = false;
      this.needleGroup.visible = false;
    }

    // -------------------------------------------------------------------------
    // 3. Vertical Rectangular White-Cyan Energy Bars Shooting Upward (Beats 1-3)
    // -------------------------------------------------------------------------
    if (t < total) {
      const span3 = Math.max(0.05, total - b2);
      const pullIn =
        t > b2 ? Math.pow(Math.max(0, 1 - (t - b2) / span3), 1.7) : 1;
      const globalFade =
        t > b2 + span3 * 0.4
          ? Math.max(0, 1 - (t - (b2 + span3 * 0.4)) / (span3 * 0.6))
          : 1;
      this.barWhiteMat.opacity = 0.98 * globalFade;
      this.barCyanMat.opacity = 0.92 * globalFade;

      for (let i = 0; i < this.bars.length; i++) {
        const bar = this.bars[i];
        const localT = t - bar.delay;
        if (localT <= 0) {
          bar.group.visible = false;
          continue;
        }
        const y = FLOOR_Y + 0.3 + localT * bar.speed;
        if (y > maxH + 1.2) {
          bar.group.visible = false;
          continue;
        }
        const stretch = 1 + Math.min(0.65, localT * 1.1) + bar.peakBias * 0.25;
        const wScale = bar.width * (0.4 + 0.6 * pullIn);
        bar.group.visible = globalFade > 0.015;
        bar.group.position.set(bar.baseX * pullIn, y, bar.baseZ * pullIn);
        bar.group.scale.set(wScale, bar.height * stretch, wScale);
      }
    } else {
      for (let i = 0; i < this.bars.length; i++) {
        this.bars[i].group.visible = false;
      }
    }
  }

  public dispose(): void {
    this.padMat.dispose();
    this.columnMat.dispose();
    this.needleMat.dispose();
    this.barWhiteMat.dispose();
    this.barCyanMat.dispose();
  }
}
