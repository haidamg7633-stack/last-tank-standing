import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { TankColorId } from '../core/SettingsManager';
import type { AssetLoader } from '../utils/AssetLoader';
import { TankModelController } from '../utils/TankModelController';
import type { TurntableScreenAnchor } from './PauseVisual';

/**
 * Isolated 3D Hangar / Showroom showcase for customizing the player tank in Garage:
 * - Reuses the exact Pause Showroom lighting & 5.0-second double-flicker SpotLight VFX
 *   synchronized frame-for-frame with the 2D volumetric spotlight cone in `GarageUI`.
 * - Renders into an optical-axis-centered left-shifted WebGL viewport so the turntable
 *   sits cleanly left-of-center with zero perspective tilt while right panels stay clear.
 * - Supports smooth 360-degree horizontal drag rotation with glide inertia and clamped
 *   mouse-wheel zoom (`minZoomDistance` .. `maxZoomDistance` from `GAME_CONFIG.garage`).
 */
export class GarageVisual {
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
  private pedestalInnerRimMat!: THREE.MeshBasicMaterial;

  private active = false;
  private dragSurfaceEl: HTMLElement | null = null;
  private onFlickerCallback: ((factor: number) => void) | null = null;

  private isDragging = false;
  private lastPointerX = 0;
  private currentYaw: number = GAME_CONFIG.garage.initialYawRad;
  private targetYaw: number = GAME_CONFIG.garage.initialYawRad;
  private angularVelocity = 0;

  private defaultFitDistance: number = GAME_CONFIG.garage.cameraDistance;
  private currentZoomDistance: number = GAME_CONFIG.garage.cameraDistance;
  private targetZoomDistance: number = GAME_CONFIG.garage.cameraDistance;

  private flickerClock = 0;
  private lastFlickerFactor = 1;

  private fullWidth = 1280;
  private fullHeight = 720;
  private viewportWidth = 820;
  private viewportHeight = 720;

  private readonly projVec = new THREE.Vector3();
  private readonly anchorCamera = new THREE.PerspectiveCamera();
  private readonly tmpRendererSize = new THREE.Vector2();
  private readonly tmpPrevClearColor = new THREE.Color();

  private readonly onPointerDownBound: (event: PointerEvent) => void;
  private readonly onPointerMoveBound: (event: PointerEvent) => void;
  private readonly onPointerUpBound: () => void;
  private readonly onWheelBound: (event: WheelEvent) => void;

  constructor(
    assetLoader: AssetLoader,
    environmentTexture: THREE.Texture | null,
    width: number,
    height: number,
    initialColor: TankColorId
  ) {
    const cfg = GAME_CONFIG.garage;

    // 1. Deep tactical showroom scene matching Pause Showroom
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(cfg.backgroundColor);
    this.scene.fog = new THREE.FogExp2(cfg.backgroundColor, 0.045);
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    // 2. Optical-axis-centered PerspectiveCamera rendered into a left-shifted WebGL viewport
    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1, 0.2, 100);
    this.syncViewportSize(width, height);

    // 3. Synchronized Overhead SpotLight + subtle studio fill/rim (Pause lighting system)
    this.buildShowroomLights();

    // 4. Circular dark slate turntable with dual luminous blue inset rings (top at y = 0)
    this.buildTurntableStage();

    // 5. Player tank model centered strictly on optical axis (0, 0, 0)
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
    this.tankController = new TankModelController(model, initialColor, 'Garage');

    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);
  }

  public setTankColor(colorId: TankColorId): void {
    this.tankController.setTankColor(colorId);
  }

  private syncViewportSize(width: number, height: number): void {
    const cfg = GAME_CONFIG.garage;
    this.fullWidth = Math.max(1, Math.round(width));
    this.fullHeight = Math.max(1, Math.round(height));
    this.viewportWidth = Math.max(
      1,
      Math.round(this.fullWidth * cfg.viewportWidthRatio)
    );
    this.viewportHeight = this.fullHeight;

    const vpAspect = Math.max(
      0.4,
      this.viewportWidth / Math.max(1, this.viewportHeight)
    );
    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(cfg.cameraFov * 0.5));
    const minHalfWidthWorld = (cfg.pedestalRadius + cfg.pedestalFitMargin) / vpAspect;
    const minDistForWidth = minHalfWidthWorld / halfFovTan;
    this.defaultFitDistance = Math.max(cfg.cameraDistance, minDistForWidth);

    const maxZoom = Math.max(cfg.maxZoomDistance, this.defaultFitDistance);
    this.targetZoomDistance = Math.max(
      cfg.minZoomDistance,
      Math.min(maxZoom, this.targetZoomDistance)
    );
    this.currentZoomDistance = Math.max(
      cfg.minZoomDistance,
      Math.min(maxZoom, this.currentZoomDistance)
    );

    this.camera.aspect = vpAspect;
    this.applyCameraDistance(this.currentZoomDistance);
  }

  private applyCameraDistance(distance: number): void {
    const cfg = GAME_CONFIG.garage;
    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    const camY = cfg.lookAtY + Math.sin(elevRad) * distance;
    const camZ = Math.cos(elevRad) * distance;

    this.camera.up.set(0, 1, 0);
    this.camera.position.set(0, camY, camZ);
    this.camera.lookAt(0, cfg.lookAtY, 0);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
  }

  /**
   * Renders the Garage 3D Showroom inside a left-shifted viewport so the turntable sits
   * dead-level left of center with zero perspective tilt, then restores full-screen
   * viewport, scissor state, and clear color.
   */
  public render(renderer: THREE.WebGLRenderer): void {
    const cfg = GAME_CONFIG.garage;
    renderer.getSize(this.tmpRendererSize);
    const fullWidth = Math.max(1, Math.round(this.tmpRendererSize.x));
    const fullHeight = Math.max(1, Math.round(this.tmpRendererSize.y));

    if (fullWidth !== this.fullWidth || fullHeight !== this.fullHeight) {
      this.syncViewportSize(fullWidth, fullHeight);
    }

    renderer.getClearColor(this.tmpPrevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Step 1: Clear entire full-screen canvas to dark showroom background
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
   * Projects the 3D turntable center & front lower rim at the default framing distance
   * so the spotlight cone, tilted nameplate, and drag/zoom hint stay cleanly aligned
   * beneath the turntable even while zooming the tank in and out.
   */
  public getTurntableScreenAnchor(): TurntableScreenAnchor {
    const cfg = GAME_CONFIG.garage;
    const clamp = cfg.anchorClamp;
    const vpAspect = Math.max(
      0.4,
      this.viewportWidth / Math.max(1, this.viewportHeight)
    );

    this.anchorCamera.fov = cfg.cameraFov;
    this.anchorCamera.aspect = vpAspect;
    this.anchorCamera.near = 0.2;
    this.anchorCamera.far = 100;

    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    const camY = cfg.lookAtY + Math.sin(elevRad) * this.defaultFitDistance;
    const camZ = Math.cos(elevRad) * this.defaultFitDistance;
    this.anchorCamera.up.set(0, 1, 0);
    this.anchorCamera.position.set(0, camY, camZ);
    this.anchorCamera.lookAt(0, cfg.lookAtY, 0);
    this.anchorCamera.updateMatrixWorld();
    this.anchorCamera.updateProjectionMatrix();

    this.projVec.set(0, 0, 0).project(this.anchorCamera);
    const subXNorm = (this.projVec.x + 1) * 0.5;
    const centerXNorm = (subXNorm * this.viewportWidth) / Math.max(1, this.fullWidth);
    const centerYNorm = (1 - this.projVec.y) * 0.5;

    this.projVec
      .set(0, -cfg.pedestalHeight, cfg.pedestalRadius + cfg.nameplateOffsetZ)
      .project(this.anchorCamera);
    const plateTopYNorm = (1 - this.projVec.y) * 0.5;

    return {
      centerXNorm: Math.max(clamp.minXNorm, Math.min(clamp.maxXNorm, centerXNorm)),
      centerYNorm: Math.max(0.45, Math.min(0.68, centerYNorm)),
      plateTopYNorm: Math.max(
        clamp.minPlateYNorm,
        Math.min(clamp.maxPlateYNorm, plateTopYNorm)
      ),
    };
  }

  /**
   * Enables or disables Garage drag rotation, mouse-wheel zoom, and spotlight flicker.
   * Detaches all listeners cleanly when deactivated.
   */
  public setActive(
    active: boolean,
    dragSurfaceEl: HTMLElement | null = null,
    onFlickerUpdate: ((factor: number) => void) | null = null
  ): void {
    if (!active) {
      this.detachInteractionListeners();
      this.active = false;
      this.isDragging = false;
      this.angularVelocity = 0;
      this.onFlickerCallback = null;
      return;
    }

    this.detachInteractionListeners();
    this.active = true;
    this.dragSurfaceEl = dragSurfaceEl;
    this.onFlickerCallback = onFlickerUpdate;

    // Reset yaw, zoom distance, and 5s double-flicker spotlight cycle cleanly
    this.currentYaw = GAME_CONFIG.garage.initialYawRad;
    this.targetYaw = this.currentYaw;
    this.angularVelocity = 0;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.isDragging = false;

    this.currentZoomDistance = this.defaultFitDistance;
    this.targetZoomDistance = this.defaultFitDistance;
    this.applyCameraDistance(this.currentZoomDistance);

    this.flickerClock = 0;
    this.lastFlickerFactor = 1;
    this.applySpotlightIntensity(1);
    this.onFlickerCallback?.(1);

    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grab';
      this.dragSurfaceEl.addEventListener('pointerdown', this.onPointerDownBound);
      this.dragSurfaceEl.addEventListener('wheel', this.onWheelBound, {
        passive: false,
      });
      window.addEventListener('pointermove', this.onPointerMoveBound);
      window.addEventListener('pointerup', this.onPointerUpBound);
      window.addEventListener('pointercancel', this.onPointerUpBound);
      window.addEventListener('blur', this.onPointerUpBound);
    }
  }

  private detachInteractionListeners(): void {
    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = '';
      this.dragSurfaceEl.removeEventListener('pointerdown', this.onPointerDownBound);
      this.dragSurfaceEl.removeEventListener('wheel', this.onWheelBound);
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

    const deltaAngle = deltaX * GAME_CONFIG.garage.dragSensitivity;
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

  private handleWheel(event: WheelEvent): void {
    if (!this.active) {
      return;
    }
    event.preventDefault();

    const cfg = GAME_CONFIG.garage;
    const dir = Math.sign(event.deltaY);
    if (dir === 0) {
      return;
    }

    const maxZoom = Math.max(cfg.maxZoomDistance, this.defaultFitDistance);
    this.targetZoomDistance = Math.max(
      cfg.minZoomDistance,
      Math.min(maxZoom, this.targetZoomDistance + dir * cfg.zoomStep)
    );
  }

  public update(dt: number): void {
    if (!this.active) {
      return;
    }

    const cfg = GAME_CONFIG.garage;

    // 1. Smooth 360-degree turntable drag + glide inertia
    if (!this.isDragging && Math.abs(this.angularVelocity) > 0.001) {
      this.targetYaw += this.angularVelocity * dt;
      this.angularVelocity *= Math.exp(-cfg.inertiaDamping * dt);
    } else if (!this.isDragging) {
      this.angularVelocity = 0;
    }

    const rotAlpha = 1 - Math.exp(-cfg.rotationFollowSpeed * dt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * rotAlpha;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);

    // 2. Smooth mouse-wheel zoom interpolation
    if (Math.abs(this.targetZoomDistance - this.currentZoomDistance) > 0.001) {
      const zoomAlpha = 1 - Math.exp(-cfg.zoomFollowSpeed * dt);
      this.currentZoomDistance +=
        (this.targetZoomDistance - this.currentZoomDistance) * zoomAlpha;
      this.applyCameraDistance(this.currentZoomDistance);
    }

    // 3. 5.0-second cycle Double-Flicker synchronized with Pause Showroom VFX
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
    const cfg = GAME_CONFIG.garage;
    this.overheadSpotLight.intensity = cfg.spotLightIntensity * factor;
    this.rimLight.intensity = cfg.rimLightIntensity * (0.3 + 0.7 * factor);
    this.fillLight.intensity = cfg.fillLightIntensity * (0.45 + 0.55 * factor);
    this.hemiLight.intensity = cfg.ambientIntensity * (0.55 + 0.45 * factor);
    this.pedestalRimMat.opacity = 0.45 + 0.45 * factor;
    this.pedestalInnerRimMat.opacity = 0.2 + 0.25 * factor;
  }

  private buildShowroomLights(): void {
    const cfg = GAME_CONFIG.garage;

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

    // Subtle cool front-left fill so dark paint colors remain readable
    this.fillLight = new THREE.DirectionalLight(0x93c5fd, cfg.fillLightIntensity);
    this.fillLight.position.set(-5.5, 4.2, 4.5);
    this.scene.add(this.fillLight);

    // Cool blue-white rim light sculpting turret & barrel contours
    this.rimLight = new THREE.DirectionalLight(0x60a5fa, cfg.rimLightIntensity);
    this.rimLight.position.set(-2.2, 5.2, -7.2);
    this.scene.add(this.rimLight);
  }

  private buildTurntableStage(): void {
    const cfg = GAME_CONFIG.garage;

    // Shadow-only floor plane so outside the turntable the scene matches `backgroundColor` seamlessly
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

    // Crisp luminous blue outer circular ring inset near pedestal rim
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

    // Thinner inner blue ring matching Garage turntable reference
    const innerRimGeo = new THREE.RingGeometry(
      cfg.pedestalRadius * 0.665,
      cfg.pedestalRadius * 0.678,
      80
    );
    innerRimGeo.rotateX(-Math.PI / 2);
    this.pedestalInnerRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalInnerRimColor,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(innerRimGeo);
    this.disposableMats.push(this.pedestalInnerRimMat);

    const innerRimMesh = new THREE.Mesh(innerRimGeo, this.pedestalInnerRimMat);
    innerRimMesh.position.y = 0.004;
    this.scene.add(innerRimMesh);
  }

  /**
   * Fallback greybox placeholder if player_full.glb is missing (pivot at bottom-center y = 0).
   */
  public createPlaceholderMesh(): THREE.Object3D {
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
