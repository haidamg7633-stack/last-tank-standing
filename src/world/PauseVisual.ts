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

export interface TurntableScreenAnchor {
  /** Normalized horizontal screen center (0..1) of the 3D turntable */
  readonly centerXNorm: number;
  /** Normalized vertical screen center (0..1) of the 3D turntable */
  readonly centerYNorm: number;
  /** Normalized vertical screen position (0..1) just below the front rim of the 3D turntable */
  readonly plateTopYNorm: number;
}

/**
 * Isolated 3D Tactical Showroom rendered on the shared WebGLRenderer whenever
 * the game is in `PAUSED` state (never mutates gameplay Scene, Camera, or Logic):
 * - Dark showroom turntable with luminous blue circular rim positioned in the left half.
 * - Live `player_full.glb` synced with the active Garage paint & every unlocked 3D module.
 * - Overhead `THREE.SpotLight` running a 5.0-second double-flicker cycle synchronized frame-for-frame
 *   with the 2D volumetric spotlight cone in `PauseUI`.
 * - Smooth 360-degree horizontal drag rotation with glide inertia bound strictly to the left drag zone.
 */
export class PauseVisual {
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
  private pedestalRimMat!: THREE.MeshBasicMaterial;

  private active = false;
  private dragSurfaceEl: HTMLElement | null = null;
  private onFlickerCallback: ((factor: number) => void) | null = null;

  private isDragging = false;
  private lastPointerX = 0;
  private currentYaw: number = GAME_CONFIG.pauseScreen.initialYawRad;
  private targetYaw: number = GAME_CONFIG.pauseScreen.initialYawRad;
  private angularVelocity = 0;

  private flickerClock = 0;
  private lastFlickerFactor = 1;

  private fullWidth = 1280;
  private fullHeight = 720;
  private viewportWidth = 768;
  private viewportHeight = 720;

  private readonly projVec = new THREE.Vector3();
  private readonly tmpRendererSize = new THREE.Vector2();
  private readonly tmpPrevClearColor = new THREE.Color();

  private readonly onPointerDownBound: (event: PointerEvent) => void;
  private readonly onPointerMoveBound: (event: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;

  constructor(
    assetLoader: AssetLoader,
    environmentTexture: THREE.Texture | null,
    width: number,
    height: number,
    initialColor: TankColorId
  ) {
    const cfg = GAME_CONFIG.pauseScreen;

    // 1. Deep tactical showroom scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(cfg.backgroundColor);
    this.scene.fog = new THREE.FogExp2(cfg.backgroundColor, 0.045);
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    // 2. Optical-axis-centered PerspectiveCamera rendered into a left-shifted WebGL viewport
    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1, 0.2, 100);
    this.syncViewportSize(width, height);

    // 3. Synchronized Overhead SpotLight + subtle studio fill/rim
    this.buildShowroomLights();

    // 4. Circular turntable with luminous blue rim ring (top surface strictly level at y = 0)
    this.buildTurntableStage();

    // 5. Player tank model centered strictly on optical axis (0, 0, 0) with zero X/Z tilt
    this.turntableGroup.position.set(0, 0, 0);
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.modelSlot.position.set(0, 0, 0);
    this.modelSlot.rotation.set(0, 0, 0);
    this.turntableGroup.add(this.modelSlot);
    this.scene.add(this.turntableGroup);

    const model = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh()
    );
    this.modelSlot.add(model);
    this.tankController = new TankModelController(model, initialColor, 'Pause');

    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
  }

  /**
   * Synchronizes the 3D tank on the turntable with the exact live match state:
   * active Garage paint color + all unlocked 3D upgrade modules (`atk/def/spd`).
   */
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

  private syncViewportSize(width: number, height: number): void {
    const cfg = GAME_CONFIG.pauseScreen;
    this.fullWidth = Math.max(1, Math.round(width));
    this.fullHeight = Math.max(1, Math.round(height));
    this.viewportWidth = Math.max(
      1,
      Math.round(this.fullWidth * cfg.viewportWidthRatio)
    );
    this.viewportHeight = this.fullHeight;
    this.updateCameraFraming();
  }

  /**
   * Keeps the PerspectiveCamera strictly centered on the X = 0 optical axis with zero roll
   * (`up = (0, 1, 0)`, looking directly at `(0, lookAtY, 0)`) so the turntable ellipse is
   * 100% horizontally level. Automatically pulls distance back only on narrow viewports
   * so the 1.5x turntable and 360-degree rotating barrel never clip the viewport edges.
   */
  private updateCameraFraming(): void {
    const cfg = GAME_CONFIG.pauseScreen;
    const vpAspect = Math.max(
      0.4,
      this.viewportWidth / Math.max(1, this.viewportHeight)
    );
    this.camera.aspect = vpAspect;

    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(cfg.cameraFov * 0.5));
    const minHalfWidthWorld = (cfg.pedestalRadius + cfg.pedestalFitMargin) / vpAspect;
    const minDistForWidth = minHalfWidthWorld / halfFovTan;
    const effectiveDistance = Math.max(cfg.cameraDistance, minDistForWidth);

    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    const camY = cfg.lookAtY + Math.sin(elevRad) * effectiveDistance;
    const camZ = Math.cos(elevRad) * effectiveDistance;

    this.camera.up.set(0, 1, 0);
    this.camera.position.set(0, camY, camZ);
    this.camera.lookAt(0, cfg.lookAtY, 0);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
  }

  /**
   * Renders the Pause 3D Showroom inside a left-shifted viewport so the turntable sits at
   * ~30% from the left edge with zero perspective tilt. Immediately restores full-screen
   * viewport, scissor state, and clear color after rendering.
   */
  public render(renderer: THREE.WebGLRenderer): void {
    const cfg = GAME_CONFIG.pauseScreen;
    renderer.getSize(this.tmpRendererSize);
    const fullWidth = Math.max(1, Math.round(this.tmpRendererSize.x));
    const fullHeight = Math.max(1, Math.round(this.tmpRendererSize.y));

    if (fullWidth !== this.fullWidth || fullHeight !== this.fullHeight) {
      this.syncViewportSize(fullWidth, fullHeight);
    }

    renderer.getClearColor(this.tmpPrevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Step 1: Clear entire full-screen canvas to Pause showroom background
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(cfg.backgroundColor, 1);
    renderer.clear(true, true, true);

    // Step 2: Render 3D scene centered strictly inside the left viewport
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, this.viewportWidth, fullHeight);
    renderer.setViewport(0, 0, this.viewportWidth, fullHeight);
    renderer.render(this.scene, this.camera);

    // Step 3 (Mandatory): Always restore full-screen viewport, scissor, and clear color
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(this.tmpPrevClearColor, prevClearAlpha);
  }

  /**
   * Projects the 3D turntable center & front lower rim from the left sub-viewport into
   * full-screen normalized viewport coordinates so PauseUI aligns its single spotlight cone
   * and tilted cream nameplate cleanly underneath the turntable.
   */
  public getTurntableScreenAnchor(): TurntableScreenAnchor {
    const cfg = GAME_CONFIG.pauseScreen;
    const clamp = cfg.anchorClamp;
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();

    this.projVec.set(0, 0, 0).project(this.camera);
    const subXNorm = (this.projVec.x + 1) * 0.5;
    const centerXNorm = (subXNorm * this.viewportWidth) / Math.max(1, this.fullWidth);
    const centerYNorm = (1 - this.projVec.y) * 0.5;

    this.projVec
      .set(0, -cfg.pedestalHeight, cfg.pedestalRadius + cfg.nameplateOffsetZ)
      .project(this.camera);
    const plateTopYNorm = (1 - this.projVec.y) * 0.5;

    return {
      centerXNorm: Math.max(clamp.minXNorm, Math.min(clamp.maxXNorm, centerXNorm)),
      centerYNorm: Math.max(0.45, Math.min(0.7, centerYNorm)),
      plateTopYNorm: Math.max(
        clamp.minPlateYNorm,
        Math.min(clamp.maxPlateYNorm, plateTopYNorm)
      ),
    };
  }

  public setActive(
    active: boolean,
    dragSurfaceEl: HTMLElement | null = null,
    onFlickerUpdate: ((factor: number) => void) | null = null
  ): void {
    if (!active) {
      this.detachDragListeners();
      this.active = false;
      this.isDragging = false;
      this.angularVelocity = 0;
      this.onFlickerCallback = null;
      return;
    }

    this.detachDragListeners();
    this.active = true;
    this.dragSurfaceEl = dragSurfaceEl;
    this.onFlickerCallback = onFlickerUpdate;

    // Reset viewing angle & restart 5-second spotlight cycle cleanly
    this.currentYaw = GAME_CONFIG.pauseScreen.initialYawRad;
    this.targetYaw = this.currentYaw;
    this.angularVelocity = 0;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.isDragging = false;
    this.flickerClock = 0;
    this.lastFlickerFactor = 1;
    this.applySpotlightIntensity(1);
    this.onFlickerCallback?.(1);

    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grab';
      this.dragSurfaceEl.addEventListener('pointerdown', this.onPointerDownBound);
      window.addEventListener('pointermove', this.onPointerMoveBound);
      window.addEventListener('pointerup', this.onPointerUpBound);
      window.addEventListener('pointercancel', this.onPointerUpBound);
      window.addEventListener('blur', this.onPointerUpBound);
    }
  }

  private detachDragListeners(): void {
    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = '';
      this.dragSurfaceEl.removeEventListener('pointerdown', this.onPointerDownBound);
      this.dragSurfaceEl = null;
    }
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    window.removeEventListener('blur', this.onPointerUpBound);
  }

  private handlePointerDown(event: PointerEvent): void {
    if (!this.active || event.button !== 0) {
      return;
    }
    this.isDragging = true;
    this.lastPointerX = event.clientX;
    this.angularVelocity = 0;
    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grabbing';
    }
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.active || !this.isDragging) {
      return;
    }
    const deltaX = event.clientX - this.lastPointerX;
    this.lastPointerX = event.clientX;

    const deltaAngle = deltaX * GAME_CONFIG.pauseScreen.dragSensitivity;
    this.targetYaw += deltaAngle;
    this.angularVelocity = deltaAngle * 48;
  }

  private handlePointerUp(): void {
    if (!this.isDragging) {
      return;
    }
    this.isDragging = false;
    if (this.active && this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grab';
    }
  }

  public update(dt: number): void {
    if (!this.active) {
      return;
    }

    const cfg = GAME_CONFIG.pauseScreen;

    // 1. Smooth 360-degree turntable drag + glide inertia
    if (!this.isDragging && Math.abs(this.angularVelocity) > 0.001) {
      this.targetYaw += this.angularVelocity * dt;
      this.angularVelocity *= Math.exp(-cfg.inertiaDamping * dt);
    } else if (!this.isDragging) {
      this.angularVelocity = 0;
    }

    const alpha = 1 - Math.exp(-cfg.rotationFollowSpeed * dt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * alpha;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);

    // 2. 5.0-second cycle Double-Flicker synchronized between 3D SpotLight & 2D Volumetric Cone
    const fl = cfg.spotlightFlicker;
    const totalCycle =
      fl.steadyDurationSec + fl.firstDipSec + fl.midRecoverSec + fl.secondDipSec;
    this.flickerClock = (this.flickerClock + dt) % totalCycle;

    let factor = 1.0;
    if (this.flickerClock >= fl.steadyDurationSec) {
      const t = this.flickerClock - fl.steadyDurationSec;
      if (t < fl.firstDipSec) {
        factor = fl.dipFactor;
      } else if (t < fl.firstDipSec + fl.midRecoverSec) {
        factor = fl.midRecoverFactor;
      } else {
        factor = fl.dipFactor;
      }
    }

    if (Math.abs(factor - this.lastFlickerFactor) > 0.001) {
      this.lastFlickerFactor = factor;
      this.applySpotlightIntensity(factor);
      this.onFlickerCallback?.(factor);
    }
  }

  private applySpotlightIntensity(factor: number): void {
    const cfg = GAME_CONFIG.pauseScreen;
    this.overheadSpotLight.intensity = cfg.spotLightIntensity * factor;
    this.rimLight.intensity = cfg.rimLightIntensity * (0.3 + 0.7 * factor);
    this.fillLight.intensity = cfg.fillLightIntensity * (0.45 + 0.55 * factor);
    this.hemiLight.intensity = cfg.ambientIntensity * (0.55 + 0.45 * factor);
    this.pedestalRimMat.opacity = 0.45 + 0.45 * factor;
  }

  private buildShowroomLights(): void {
    const cfg = GAME_CONFIG.pauseScreen;

    this.hemiLight = new THREE.HemisphereLight(
      0xcbd5e1,
      0x0b111b,
      cfg.ambientIntensity
    );
    this.scene.add(this.hemiLight);

    // Primary overhead hangar SpotLight casting crisp soft shadows onto the turntable
    this.overheadSpotLight = new THREE.SpotLight(
      cfg.spotLightColor,
      cfg.spotLightIntensity,
      cfg.spotLightDistance,
      cfg.spotLightAngleRad,
      cfg.spotLightPenumbra,
      1.35
    );
    this.overheadSpotLight.position.set(
      cfg.spotLightPosition.x,
      cfg.spotLightPosition.y,
      cfg.spotLightPosition.z
    );
    this.overheadSpotLight.target.position.set(0, cfg.spotLightTargetY, 0);
    this.overheadSpotLight.castShadow = true;
    this.overheadSpotLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
    this.overheadSpotLight.shadow.bias = -0.0004;
    this.overheadSpotLight.shadow.camera.near = 2;
    this.overheadSpotLight.shadow.camera.far = 22;
    this.scene.add(this.overheadSpotLight);
    this.scene.add(this.overheadSpotLight.target);

    // Subtle cool front-left fill so hull silhouettes remain legible even on dark paint
    this.fillLight = new THREE.DirectionalLight(0x93c5fd, cfg.fillLightIntensity);
    this.fillLight.position.set(-5.5, 4.2, 4.5);
    this.scene.add(this.fillLight);

    // Cool blue-white rim light sculpting turret & barrel contours
    this.rimLight = new THREE.DirectionalLight(0x60a5fa, cfg.rimLightIntensity);
    this.rimLight.position.set(-2.2, 5.2, -7.2);
    this.scene.add(this.rimLight);
  }

  private buildTurntableStage(): void {
    const cfg = GAME_CONFIG.pauseScreen;

    // Shadow-only floor plane so outside the turntable the scene matches `backgroundColor`
    // bit-for-bit with zero visible seam along the left-viewport boundary
    const floorGeo = new THREE.PlaneGeometry(cfg.floorSize, cfg.floorSize);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShadowMaterial({
      color: 0x000000,
      opacity: cfg.floorShadowOpacity,
    });
    this.disposableGeos.push(floorGeo);
    this.disposableMats.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = -cfg.pedestalHeight;
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);

    // Outer dark stepped bezel under main turntable disc
    const outerGeo = new THREE.CylinderGeometry(
      cfg.pedestalRadius + 0.12,
      cfg.pedestalRadius + 0.16,
      cfg.pedestalHeight,
      72
    );
    const outerMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalOuterColor,
      roughness: 0.72,
      metalness: 0.3,
    });
    this.disposableGeos.push(outerGeo);
    this.disposableMats.push(outerMat);

    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.y = -cfg.pedestalHeight * 0.5 - 0.015;
    outerMesh.receiveShadow = true;
    this.scene.add(outerMesh);

    // Main circular dark slate turntable top plate strictly at y = 0
    const pedGeo = new THREE.CylinderGeometry(
      cfg.pedestalRadius,
      cfg.pedestalRadius + 0.05,
      cfg.pedestalHeight,
      72
    );
    const pedMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalColor,
      roughness: 0.62,
      metalness: 0.34,
    });
    this.disposableGeos.push(pedGeo);
    this.disposableMats.push(pedMat);

    const pedestalMesh = new THREE.Mesh(pedGeo, pedMat);
    pedestalMesh.position.y = -cfg.pedestalHeight * 0.5;
    pedestalMesh.receiveShadow = true;
    this.scene.add(pedestalMesh);

    // Crisp luminous blue circular ring inset near pedestal rim (matching Figma design)
    const rimGeo = new THREE.RingGeometry(
      cfg.pedestalRadius * 0.855,
      cfg.pedestalRadius * 0.88,
      80
    );
    rimGeo.rotateX(-Math.PI / 2);
    this.pedestalRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalRimColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(rimGeo);
    this.disposableMats.push(this.pedestalRimMat);

    const rimMesh = new THREE.Mesh(rimGeo, this.pedestalRimMat);
    rimMesh.position.y = 0.005;
    this.scene.add(rimMesh);
  }

  private createPlaceholderMesh(): THREE.Object3D {
    const p = GAME_CONFIG.player.placeholder;
    const group = new THREE.Group();

    const bodyGeo = new THREE.CylinderGeometry(
      p.bodyRadius * 0.88,
      p.bodyRadius,
      p.bodyHeight,
      20
    );
    const bodyMat = new THREE.MeshStandardMaterial({
      color: p.bodyColor,
      roughness: 0.45,
      metalness: 0.15,
    });
    this.disposableGeos.push(bodyGeo);
    this.disposableMats.push(bodyMat);

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = p.bodyHeight / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const visorGeo = new THREE.BoxGeometry(
      p.visorWidth,
      p.visorHeight,
      p.visorDepth
    );
    const visorMat = new THREE.MeshStandardMaterial({
      color: p.visorColor,
      roughness: 0.3,
      metalness: 0.2,
    });
    this.disposableGeos.push(visorGeo);
    this.disposableMats.push(visorMat);

    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, p.visorY, p.visorZ);
    visor.castShadow = true;
    group.add(visor);

    return group;
  }

  public handleResize(width: number, height: number): void {
    this.syncViewportSize(width, height);
  }

  public dispose(): void {
    this.setActive(false);
    for (const geo of this.disposableGeos) {
      geo.dispose();
    }
    for (const mat of this.disposableMats) {
      mat.dispose();
    }
  }
}
