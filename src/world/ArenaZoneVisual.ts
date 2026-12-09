import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import { StylizedElectricSpriteCluster } from '../vfx/StylizedElectricVfx';
import type { ArenaZoneLogic } from './ArenaZoneLogic';

const RING_SEGMENTS = 96;

/**
 * Pure visual representation of the 500-Kill Red Static Arena Zone:
 * 1. Dark crimson-tinted outer shadow annulus (`y = 0.04`, `NormalBlending`, `#090408`, opacity 0.72)
 *    shrinking smoothly with `currentRadius` while covering the entire map outside the zone.
 * 2. Crisp glowing red circular border (`#ef4444`) with razor-thin pale-pink inner core (`#ffe4e6`).
 * 3. Sharp crackling red electric fence arcs leaping up to ~0.62m along the perimeter.
 */
export class ArenaZoneVisual {
  public readonly root = new THREE.Group();

  // Dynamic annular geometries (inner radius updates live without allocation)
  private readonly outerOverlayGeo: THREE.BufferGeometry;
  private readonly outerOverlayPositions: Float32Array;
  private readonly outerOverlayMat: THREE.MeshBasicMaterial;

  private readonly borderGeo: THREE.BufferGeometry;
  private readonly borderPositions: Float32Array;
  private readonly borderMat: THREE.MeshBasicMaterial;

  private readonly borderCoreGeo: THREE.BufferGeometry;
  private readonly borderCorePositions: Float32Array;
  private readonly borderCoreMat: THREE.MeshBasicMaterial;

  // Stylized red anime electric fence arcs along circumference (zero THREE.LineSegments)
  private readonly fenceArcs: StylizedElectricSpriteCluster;

  private readonly cosTable: Float32Array;
  private readonly sinTable: Float32Array;

  private lastRenderedRadius = -1;
  private arcRefreshTimer = 0;
  private elapsed = 0;

  constructor() {
    const vCfg = GAME_CONFIG.arenaZone.visual;

    this.cosTable = new Float32Array(RING_SEGMENTS + 1);
    this.sinTable = new Float32Array(RING_SEGMENTS + 1);
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2;
      this.cosTable[i] = Math.cos(a);
      this.sinTable[i] = Math.sin(a);
    }

    // 1. Outer Darkening Overlay (annulus from currentRadius -> outerOverlayExtent)
    const overlayBuild = this.createDynamicAnnulus(vCfg.overlayHeightY);
    this.outerOverlayGeo = overlayBuild.geo;
    this.outerOverlayPositions = overlayBuild.positions;
    this.outerOverlayMat = new THREE.MeshBasicMaterial({
      color: vCfg.outerOverlayColor,
      transparent: true,
      opacity: vCfg.outerOverlayOpacity,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const overlayMesh = new THREE.Mesh(this.outerOverlayGeo, this.outerOverlayMat);
    overlayMesh.renderOrder = 2;
    overlayMesh.frustumCulled = false;
    this.root.add(overlayMesh);

    // 2. Red Luminous Perimeter Ring + Thin White-Pink Core
    const borderBuild = this.createDynamicAnnulus(vCfg.borderHeightY);
    this.borderGeo = borderBuild.geo;
    this.borderPositions = borderBuild.positions;
    this.borderMat = new THREE.MeshBasicMaterial({
      color: vCfg.borderColor,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const borderMesh = new THREE.Mesh(this.borderGeo, this.borderMat);
    borderMesh.renderOrder = 3;
    borderMesh.frustumCulled = false;
    this.root.add(borderMesh);

    const coreBuild = this.createDynamicAnnulus(vCfg.borderHeightY + 0.01);
    this.borderCoreGeo = coreBuild.geo;
    this.borderCorePositions = coreBuild.positions;
    this.borderCoreMat = new THREE.MeshBasicMaterial({
      color: vCfg.borderCoreColor,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(this.borderCoreGeo, this.borderCoreMat);
    coreMesh.renderOrder = 4;
    coreMesh.frustumCulled = false;
    this.root.add(coreMesh);

    // 3. Stylized Red Anime Electric Fence Arcs around perimeter (zero THREE.LineSegments)
    this.fenceArcs = new StylizedElectricSpriteCluster({
      count: vCfg.arcCount,
      glowColor: vCfg.arcColor,
      coreColor: 0xffffff,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      renderOrder: 6,
    });
    this.root.add(this.fenceArcs.root);

    this.root.visible = false;
  }

  private createDynamicAnnulus(yHeight: number): {
    geo: THREE.BufferGeometry;
    positions: Float32Array;
  } {
    const vertCount = (RING_SEGMENTS + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    for (let i = 0; i <= RING_SEGMENTS; i++) {
      positions[i * 6 + 1] = yHeight;
      positions[i * 6 + 4] = yHeight;
      if (i < RING_SEGMENTS) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(positions, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    geo.setIndex(indices);
    return { geo, positions };
  }

  private updateAnnulusRadii(
    geo: THREE.BufferGeometry,
    positions: Float32Array,
    innerR: number,
    outerR: number
  ): void {
    const safeInner = Math.max(0.2, innerR);
    const safeOuter = Math.max(safeInner + 0.05, outerR);
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const c = this.cosTable[i];
      const s = this.sinTable[i];
      const o = i * 6;
      positions[o] = c * safeInner;
      positions[o + 2] = s * safeInner;
      positions[o + 3] = c * safeOuter;
      positions[o + 5] = s * safeOuter;
    }
    geo.attributes.position.needsUpdate = true;
  }

  public syncFromLogic(logic: ArenaZoneLogic, dt: number): void {
    if (!logic.isActive) {
      this.root.visible = false;
      this.lastRenderedRadius = -1;
      return;
    }

    this.root.visible = true;
    this.elapsed += dt;
    const vCfg = GAME_CONFIG.arenaZone.visual;
    const r = logic.currentRadius;

    // Update rings whenever radius changed
    if (Math.abs(r - this.lastRenderedRadius) > 0.005) {
      this.lastRenderedRadius = r;
      this.updateAnnulusRadii(
        this.outerOverlayGeo,
        this.outerOverlayPositions,
        r,
        vCfg.outerOverlayExtent
      );
      this.updateAnnulusRadii(
        this.borderGeo,
        this.borderPositions,
        r - vCfg.borderThickness * 0.5,
        r + vCfg.borderThickness * 0.5
      );
      this.updateAnnulusRadii(
        this.borderCoreGeo,
        this.borderCorePositions,
        r - vCfg.borderCoreThickness * 0.5,
        r + vCfg.borderCoreThickness * 0.5
      );
    }

    // Subtle electrical pulse on border ring
    const pulse = 0.8 + 0.2 * Math.sin(this.elapsed * 9.5);
    this.borderMat.opacity = 0.72 + 0.22 * pulse;

    // Refresh jagged red static arcs along perimeter
    this.arcRefreshTimer -= dt;
    if (this.arcRefreshTimer <= 0) {
      this.arcRefreshTimer = vCfg.arcRefreshInterval;
      this.rebuildFenceArcs(r);
    }
  }

  private rebuildFenceArcs(radius: number): void {
    const vCfg = GAME_CONFIG.arenaZone.visual;
    const slots = this.fenceArcs.slots;
    const count = slots.length;
    this.fenceArcs.randomizeFrames();

    for (let i = 0; i < count; i++) {
      const slot = slots[i];
      const baseAngle =
        (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
      const rad = radius + (Math.random() - 0.5) * 0.22;
      const w = 1.65 + Math.random() * 1.1;
      const h = vCfg.arcHeight * (1.35 + Math.random() * 0.65);
      const flipX = Math.random() < 0.5 ? -1 : 1;

      slot.mesh.position.set(
        Math.cos(baseAngle) * rad,
        h * 0.42 + 0.08,
        Math.sin(baseAngle) * rad
      );
      slot.mesh.rotation.set(
        (Math.random() - 0.5) * 0.35,
        -baseAngle + Math.PI * 0.5,
        (Math.random() - 0.5) * 0.4
      );
      slot.mesh.scale.set(w * flipX, h, 1);
    }
  }

  public dispose(): void {
    this.outerOverlayGeo.dispose();
    this.outerOverlayMat.dispose();
    this.borderGeo.dispose();
    this.borderMat.dispose();
    this.borderCoreGeo.dispose();
    this.borderCoreMat.dispose();
    this.fenceArcs.dispose();
  }
}
