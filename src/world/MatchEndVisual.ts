import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { TankColorId } from '../core/SettingsManager';
import type { ModuleId } from '../systems/UpgradeSystem';
import type { AssetLoader } from '../utils/AssetLoader';
import {
  ALL_MODULE_PREFIXES,
  MODULE_ID_TO_PREFIX,
  TankModelController,
  type TankModulePrefix,
} from '../utils/TankModelController';

/**
 * Isolated transparent-background 3D turntable showcase rendered during `GAME_OVER`
 * and `VICTORY` strictly inside the illuminated turntable stage slot of `MatchEndUI`.
 *
 * - Displays the Player's final 3D tank (`player_full.glb`) with exact paint color
 *   and every 3D upgrade module unlocked before match end (`atk/def/spd`).
 * - Stands on a glowing dual-ring blue-rimmed circular pedestal illuminated by an
 *   overhead SpotLight with subtle 5s double-flicker synchronized to the 2D light shaft.
 * - Slowly auto-rotates 360° and supports interactive horizontal pointer drag.
 * - Never mutates gameplay Scene, Camera, or Logic.
 */
export class MatchEndVisual {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly turntableGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly tankController: TankModelController;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private overheadSpotLight!: THREE.SpotLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private outerRimMat!: THREE.MeshBasicMaterial;
  private innerRimMat!: THREE.MeshBasicMaterial;

  private active = false;
  private stageEl: HTMLElement | null = null;

  private isDragging = false;
  private lastPointerX = 0;
  private currentYaw: number = GAME_CONFIG.matchEnd.showroom.initialYawRad;
  private targetYaw: number = GAME_CONFIG.matchEnd.showroom.initialYawRad;
  private angularVelocity = 0;

  private readonly tmpRendererSize = new THREE.Vector2();
  private readonly tmpPrevClearColor = new THREE.Color();

  private readonly onPointerDownBound: (event: PointerEvent) => void;
  private readonly onPointerMoveBound: (event: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;

  constructor(
    assetLoader: AssetLoader,
    environmentTexture: THREE.Texture | null,
    initialColor: TankColorId
  ) {
    const cfg = GAME_CONFIG.matchEnd.showroom;

    // Transparent scene background so ruined battlefield skyline SVG shows cleanly behind the 3D tank
    this.scene = new THREE.Scene();
    this.scene.background = null;
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1.5, 0.2, 80);
    this.buildLights();
    this.buildTurntablePedestal();

    this.turntableGroup.position.set(0, 0, 0);
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.modelSlot.position.set(0, 0, 0);
    this.turntableGroup.add(this.modelSlot);
    this.scene.add(this.turntableGroup);

    const model = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh()
    );
    this.modelSlot.add(model);
    this.tankController = new TankModelController(model, initialColor, 'MatchEnd');

    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
  }

  public syncPlayerState(
    colorId: TankColorId,
    unlockedModules: ReadonlySet<ModuleId>
  ): void {
    this.tankController.setTankColor(colorId);

    const visiblePrefixes = new Set<TankModulePrefix>();
    unlockedModules.forEach((modId) => {
      const prefix = MODULE_ID_TO_PREFIX[modId];
      if (prefix) {
        visiblePrefixes.add(prefix);
      }
    });

    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      const prefix = ALL_MODULE_PREFIXES[i];
      this.tankController.setModuleVisible(prefix, visiblePrefixes.has(prefix));
    }
  }

  public setActive(
    active: boolean,
    stageEl: HTMLElement | null = null
  ): void {
    if (!active) {
      this.detachDragListeners();
      this.active = false;
      this.isDragging = false;
      this.angularVelocity = 0;
      this.stageEl = null;
      return;
    }

    this.active = true;
    this.detachDragListeners();
    this.stageEl = stageEl;
    this.currentYaw = GAME_CONFIG.matchEnd.showroom.initialYawRad;
    this.targetYaw = this.currentYaw;
    this.angularVelocity = 0;
    this.turntableGroup.rotation.y = this.currentYaw;
    this.attachDragListeners();
  }

  public update(dt: number): void {
    if (!this.active) {
      return;
    }

    const cfg = GAME_CONFIG.matchEnd.showroom;

    // Gentle continuous turntable showcase rotation when user is not dragging
    if (!this.isDragging) {
      if (Math.abs(this.angularVelocity) > 0.0005) {
        this.targetYaw += this.angularVelocity * dt;
        this.angularVelocity *= Math.exp(-cfg.inertiaDamping * dt);
      } else {
        this.angularVelocity = 0;
        this.targetYaw += cfg.autoRotateSpeedRad * dt;
      }
    }

    const followAlpha = 1 - Math.exp(-cfg.rotationFollowSpeed * dt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * followAlpha;
    this.turntableGroup.rotation.y = this.currentYaw;
  }

  /**
   * Renders the transparent 3D turntable showcase strictly inside the live screen
   * pixel rectangle of `stageEl` (`.me-turntable-stage`), leaving the rest of the
   * WebGL canvas transparent so the ruined battlefield SVG shows cleanly behind it.
   */
  public render(renderer: THREE.WebGLRenderer): void {
    if (!this.active) {
      return;
    }

    renderer.getSize(this.tmpRendererSize);
    const fullW = Math.max(1, Math.round(this.tmpRendererSize.x));
    const fullH = Math.max(1, Math.round(this.tmpRendererSize.y));

    renderer.getClearColor(this.tmpPrevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Clear full canvas to fully transparent alpha so backdrop SVG shines through
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullW, fullH);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);

    // Measure live stage slot rect on screen (fall back to upper-left quadrant if detached)
    let vpLeft = Math.round(fullW * 0.02);
    let vpTop = Math.round(fullH * 0.14);
    let vpW = Math.round(fullW * 0.42);
    let vpH = Math.round(fullH * 0.42);

    if (this.stageEl) {
      const rect = this.stageEl.getBoundingClientRect();
      if (rect.width > 24 && rect.height > 24) {
        vpLeft = Math.max(0, Math.round(rect.left));
        vpTop = Math.max(0, Math.round(rect.top));
        vpW = Math.max(1, Math.min(fullW - vpLeft, Math.round(rect.width)));
        vpH = Math.max(1, Math.min(fullH - vpTop, Math.round(rect.height)));
      }
    }

    // WebGL viewport Y=0 is at bottom edge of canvas
    const vpBottom = Math.max(0, fullH - (vpTop + vpH));
    this.updateCameraForViewport(vpW, vpH);

    renderer.setScissorTest(true);
    renderer.setScissor(vpLeft, vpBottom, vpW, vpH);
    renderer.setViewport(vpLeft, vpBottom, vpW, vpH);
    renderer.render(this.scene, this.camera);

    // Always restore clean full-canvas viewport & clear color
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullW, fullH);
    renderer.setClearColor(this.tmpPrevClearColor, prevClearAlpha);
  }

  private updateCameraForViewport(vpW: number, vpH: number): void {
    const cfg = GAME_CONFIG.matchEnd.showroom;
    const aspect = Math.max(0.5, vpW / Math.max(1, vpH));
    this.camera.aspect = aspect;

    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(cfg.cameraFov * 0.5));
    const minHalfW = (cfg.pedestalRadius + cfg.pedestalFitMargin) / aspect;
    const minDistW = minHalfW / halfFovTan;
    const minDistH = (cfg.pedestalRadius * 0.85) / halfFovTan;
    const dist = Math.max(cfg.cameraDistance, minDistW, minDistH);

    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(
      0,
      cfg.lookAtY + Math.sin(elevRad) * dist,
      Math.cos(elevRad) * dist
    );
    this.camera.lookAt(0, cfg.lookAtY, 0);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
  }

  private buildLights(): void {
    const cfg = GAME_CONFIG.matchEnd.showroom;

    this.hemiLight = new THREE.HemisphereLight(
      0xdbeafe,
      0x1e2530,
      cfg.ambientIntensity
    );
    this.scene.add(this.hemiLight);

    this.overheadSpotLight = new THREE.SpotLight(
      cfg.spotLightColor,
      cfg.spotLightIntensity,
      cfg.spotLightDistance,
      cfg.spotLightAngleRad,
      cfg.spotLightPenumbra,
      1.25
    );
    this.overheadSpotLight.position.set(
      cfg.spotLightPosition.x,
      cfg.spotLightPosition.y,
      cfg.spotLightPosition.z
    );
    this.overheadSpotLight.castShadow = true;
    this.overheadSpotLight.shadow.mapSize.set(1024, 1024);
    this.overheadSpotLight.shadow.bias = -0.0004;
    this.overheadSpotLight.target.position.set(0, 0.45, 0);
    this.scene.add(this.overheadSpotLight);
    this.scene.add(this.overheadSpotLight.target);

    this.fillLight = new THREE.DirectionalLight(0xcbd5e1, cfg.fillLightIntensity);
    this.fillLight.position.set(-5.5, 4.5, 6.5);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, cfg.rimLightIntensity);
    this.rimLight.position.set(4.5, 5.2, -6.5);
    this.scene.add(this.rimLight);
  }

  private buildTurntablePedestal(): void {
    const cfg = GAME_CONFIG.matchEnd.showroom;
    const r = cfg.pedestalRadius;
    const h = cfg.pedestalHeight;

    // 1. Sleek low-profile metallic turntable disc grounded so top sits strictly at y = 0
    const baseGeo = new THREE.CylinderGeometry(r * 0.96, r * 1.02, h, 64);
    const baseMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalColor,
      roughness: 0.52,
      metalness: 0.48,
      transparent: true,
      opacity: 0.88,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -h * 0.5;
    baseMesh.receiveShadow = true;
    this.scene.add(baseMesh);
    this.disposableGeos.push(baseGeo);
    this.disposableMats.push(baseMat);

    // 2. Dark recessed inner plate
    const innerPlateGeo = new THREE.CylinderGeometry(r * 0.82, r * 0.82, 0.014, 56);
    const innerPlateMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalOuterColor,
      roughness: 0.72,
      metalness: 0.35,
    });
    const innerPlate = new THREE.Mesh(innerPlateGeo, innerPlateMat);
    innerPlate.position.y = -0.004;
    innerPlate.receiveShadow = true;
    this.scene.add(innerPlate);
    this.disposableGeos.push(innerPlateGeo);
    this.disposableMats.push(innerPlateMat);

    // 3. Outer & Inner luminous blue circular rings matching the design reference
    const outerRingGeo = new THREE.RingGeometry(r * 0.91, r * 0.965, 72);
    outerRingGeo.rotateX(-Math.PI / 2);
    this.outerRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalRimColor,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, this.outerRimMat);
    outerRing.position.y = 0.008;
    this.scene.add(outerRing);
    this.disposableGeos.push(outerRingGeo);
    this.disposableMats.push(this.outerRimMat);

    const innerRingGeo = new THREE.RingGeometry(r * 0.67, r * 0.705, 64);
    innerRingGeo.rotateX(-Math.PI / 2);
    this.innerRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalInnerRimColor,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, this.innerRimMat);
    innerRing.position.y = 0.009;
    this.scene.add(innerRing);
    this.disposableGeos.push(innerRingGeo);
    this.disposableMats.push(this.innerRimMat);

    // 4. Soft contact shadow plane sitting flush on turntable top
    const shadowGeo = new THREE.CircleGeometry(r * 0.92, 48);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.ShadowMaterial({ opacity: cfg.shadowOpacity });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.position.y = 0.005;
    shadowDisc.receiveShadow = true;
    this.scene.add(shadowDisc);
    this.disposableGeos.push(shadowGeo);
    this.disposableMats.push(shadowMat);
  }

  private handlePointerDown(event: PointerEvent): void {
    if (!this.active || event.button !== 0) {
      return;
    }
    this.isDragging = true;
    this.lastPointerX = event.clientX;
    this.angularVelocity = 0;
    this.stageEl?.classList.add('is-dragging');
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.active || !this.isDragging) {
      return;
    }
    const dx = event.clientX - this.lastPointerX;
    this.lastPointerX = event.clientX;
    const deltaYaw = dx * GAME_CONFIG.matchEnd.showroom.dragSensitivity;
    this.targetYaw += deltaYaw;
    this.angularVelocity = deltaYaw * 36;
  }

  private handlePointerUp(): void {
    if (!this.isDragging) {
      return;
    }
    this.isDragging = false;
    this.stageEl?.classList.remove('is-dragging');
  }

  private attachDragListeners(): void {
    if (!this.stageEl) {
      return;
    }
    this.stageEl.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
  }

  private detachDragListeners(): void {
    if (this.stageEl) {
      this.stageEl.removeEventListener('pointerdown', this.onPointerDownBound);
      this.stageEl.classList.remove('is-dragging');
    }
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
  }

  private createPlaceholderMesh(): THREE.Group {
    const group = new THREE.Group();
    const hullGeo = new THREE.BoxGeometry(1.4, 0.7, 2.0);
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x577346,
      roughness: 0.55,
      metalness: 0.35,
    });
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.position.y = 0.35;
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);
    this.disposableGeos.push(hullGeo);
    this.disposableMats.push(hullMat);
    return group;
  }

  public dispose(): void {
    this.setActive(false);
    for (let i = 0; i < this.disposableGeos.length; i++) {
      this.disposableGeos[i].dispose();
    }
    for (let i = 0; i < this.disposableMats.length; i++) {
      this.disposableMats[i].dispose();
    }
  }
}
