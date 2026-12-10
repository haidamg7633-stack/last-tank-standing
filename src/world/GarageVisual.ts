import * as THREE from 'three';
import { GAME_CONFIG, GARAGE_ENV_CONFIG } from '../config/gameConfig';
import { safeDisposeResource } from '../core/AssetManager';
import type { TankColorId } from '../core/SettingsManager';
import type { AssetLoader } from '../utils/AssetLoader';
import { TankModelController } from '../utils/TankModelController';
import { GarageEnvironmentVisual } from './GarageEnvironmentVisual';
import type { TurntableScreenAnchor } from './PauseVisual';

/**
 * Isolated 3D Industrial Maintenance Hangar (`BAY 07 // ASTERION`) showcase for customizing
 * the player tank in Garage:
 * - Renders full-screen using an optical-axis off-axis frustum (`camera.setViewOffset`) so
 *   the turntable stays dead-level left of center (~32% X, clear of right UI panels) while
 *   the 3D industrial workshop extends seamlessly across 100% of the viewport.
 * - Combines synchronized 5.0-second overhead spotlight double-flicker, 3-point separation
 *   lighting, procedural low-poly hangar environment (`GarageEnvironmentVisual`), smooth 360°
 *   turntable drag + clamped vertical elevation orbit (strictly on active left-drag), and
 *   clamped scroll zoom. Camera remains rock-solid stationary on free mouse movement.
 */
export class GarageVisual {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly environmentVisual: GarageEnvironmentVisual;
  private readonly turntableGroup = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly tankController: TankModelController;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private overheadSpotLight!: THREE.SpotLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private pedestalRimMat!: THREE.MeshBasicMaterial;
  private pedestalInnerRimMat!: THREE.MeshBasicMaterial;

  private active = false;
  private dragSurfaceEl: HTMLElement | null = null;
  private onFlickerCallback: ((factor: number) => void) | null = null;

  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private currentYaw: number = GAME_CONFIG.garage.initialYawRad;
  private targetYaw: number = GAME_CONFIG.garage.initialYawRad;
  private angularVelocity = 0;

  private currentElevationDeg: number = GAME_CONFIG.garage.cameraElevationDeg;
  private targetElevationDeg: number = GAME_CONFIG.garage.cameraElevationDeg;

  private defaultFitDistance: number = GAME_CONFIG.garage.cameraDistance;
  private currentZoomDistance: number = GAME_CONFIG.garage.cameraDistance;
  private targetZoomDistance: number = GAME_CONFIG.garage.cameraDistance;

  private flickerClock = 0;
  private lastFlickerFactor = 1;

  private fullWidth = 1280;
  private fullHeight = 720;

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

    // 1. Deep industrial hangar scene with exponential depth fog separating dark background from tank
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(GARAGE_ENV_CONFIG.fogColor);
    this.scene.fog = new THREE.FogExp2(
      GARAGE_ENV_CONFIG.fogColor,
      GARAGE_ENV_CONFIG.fogDensity
    );
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    // 2. Full-screen off-axis PerspectiveCamera centered optically on the left turntable axis
    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1, 0.2, 90);
    this.syncViewportSize(width, height);

    // 3. Synchronized Overhead Key SpotLight + soft fill/hemi (paired with 3-point rim lights in environment)
    this.buildShowroomLights();

    // 4. 3D Industrial Maintenance Hangar Environment (`garageEnvGroup`, hidden until Garage active)
    this.environmentVisual = new GarageEnvironmentVisual();
    this.environmentVisual.setVisible(false);
    this.scene.add(this.environmentVisual.garageEnvGroup);

    // 5. Circular dark slate turntable with dual luminous blue inset rings (top flush at y = 0)
    this.buildTurntableStage();

    // 6. Player tank model centered strictly on optical axis (0, 0, 0)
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

    const fullAspect = Math.max(0.5, this.fullWidth / Math.max(1, this.fullHeight));
    const centerXNorm = cfg.viewportWidthRatio * 0.5;
    const leftShowcaseWidth = Math.max(1, this.fullWidth * cfg.viewportWidthRatio);
    const leftShowcaseAspect = Math.max(
      0.4,
      leftShowcaseWidth / Math.max(1, this.fullHeight)
    );

    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(cfg.cameraFov * 0.5));
    const minHalfWidthWorld =
      (cfg.pedestalRadius + cfg.pedestalFitMargin) / leftShowcaseAspect;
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

    this.camera.aspect = fullAspect;
    const viewOffsetX = (0.5 - centerXNorm) * this.fullWidth;
    this.camera.setViewOffset(
      this.fullWidth,
      this.fullHeight,
      viewOffsetX,
      0,
      this.fullWidth,
      this.fullHeight
    );
    this.applyCameraTransform();
  }

  private applyCameraTransform(): void {
    const cfg = GAME_CONFIG.garage;
    const motion = GARAGE_ENV_CONFIG.cameraMotion;
    const clampedElev = Math.max(
      motion.minElevationDeg,
      Math.min(motion.maxElevationDeg, this.currentElevationDeg)
    );
    const elevRad = THREE.MathUtils.degToRad(clampedElev);

    const camY = Math.max(
      1.25,
      cfg.lookAtY + Math.sin(elevRad) * this.currentZoomDistance
    );
    const camZ = Math.cos(elevRad) * this.currentZoomDistance;

    this.camera.up.set(0, 1, 0);
    this.camera.position.set(0, camY, camZ);
    this.camera.lookAt(0, cfg.lookAtY, 0);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
  }

  /**
   * Renders the full-screen 3D Industrial Maintenance Hangar with the turntable optically
   * centered left of center via `setViewOffset`, then restores renderer state cleanly.
   */
  public render(renderer: THREE.WebGLRenderer): void {
    renderer.getSize(this.tmpRendererSize);
    const fullWidth = Math.max(1, Math.round(this.tmpRendererSize.x));
    const fullHeight = Math.max(1, Math.round(this.tmpRendererSize.y));

    if (fullWidth !== this.fullWidth || fullHeight !== this.fullHeight) {
      this.syncViewportSize(fullWidth, fullHeight);
    }

    renderer.getClearColor(this.tmpPrevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(GARAGE_ENV_CONFIG.fogColor, 1);
    renderer.clear(true, true, true);
    renderer.render(this.scene, this.camera);

    renderer.setClearColor(this.tmpPrevClearColor, prevClearAlpha);
  }

  /**
   * Projects the 3D turntable center & front lower rim at the default framing distance
   * so the spotlight cone, tilted nameplate, and drag/zoom hint stay cleanly aligned
   * beneath the turntable even while zooming or parallaxing.
   */
  public getTurntableScreenAnchor(): TurntableScreenAnchor {
    const cfg = GAME_CONFIG.garage;
    const clamp = cfg.anchorClamp;
    const fullAspect = Math.max(0.5, this.fullWidth / Math.max(1, this.fullHeight));
    const centerXNormTarget = cfg.viewportWidthRatio * 0.5;

    this.anchorCamera.fov = cfg.cameraFov;
    this.anchorCamera.aspect = fullAspect;
    this.anchorCamera.near = 0.2;
    this.anchorCamera.far = 90;
    this.anchorCamera.setViewOffset(
      this.fullWidth,
      this.fullHeight,
      (0.5 - centerXNormTarget) * this.fullWidth,
      0,
      this.fullWidth,
      this.fullHeight
    );

    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    const camY = cfg.lookAtY + Math.sin(elevRad) * this.defaultFitDistance;
    const camZ = Math.cos(elevRad) * this.defaultFitDistance;
    this.anchorCamera.up.set(0, 1, 0);
    this.anchorCamera.position.set(0, camY, camZ);
    this.anchorCamera.lookAt(0, cfg.lookAtY, 0);
    this.anchorCamera.updateMatrixWorld();
    this.anchorCamera.updateProjectionMatrix();

    this.projVec.set(0, 0, 0).project(this.anchorCamera);
    const centerXNorm = (this.projVec.x + 1) * 0.5;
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
   * Enables or disables Garage drag rotation, clamped orbit/zoom, parallax, hangar environment
   * visibility, and spotlight flicker. Detaches all listeners cleanly when deactivated.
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
      this.environmentVisual.setVisible(false);
      return;
    }

    this.detachInteractionListeners();
    this.active = true;
    this.dragSurfaceEl = dragSurfaceEl;
    this.onFlickerCallback = onFlickerUpdate;
    this.environmentVisual.setVisible(true);

    // Reset yaw, elevation, zoom, and 5s double-flicker spotlight cycle cleanly
    this.currentYaw = GAME_CONFIG.garage.initialYawRad;
    this.targetYaw = this.currentYaw;
    this.angularVelocity = 0;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);
    this.isDragging = false;

    this.currentElevationDeg = GAME_CONFIG.garage.cameraElevationDeg;
    this.targetElevationDeg = this.currentElevationDeg;

    this.currentZoomDistance = this.defaultFitDistance;
    this.targetZoomDistance = this.defaultFitDistance;
    this.applyCameraTransform();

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
    this.lastPointerY = event.clientY;
    this.angularVelocity = 0;
    if (this.dragSurfaceEl) {
      this.dragSurfaceEl.style.cursor = 'grabbing';
    }
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.active || !this.isDragging) {
      return;
    }

    const motion = GARAGE_ENV_CONFIG.cameraMotion;
    const deltaX = event.clientX - this.lastPointerX;
    const deltaY = event.clientY - this.lastPointerY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    const deltaAngle = deltaX * GAME_CONFIG.garage.dragSensitivity;
    this.targetYaw += deltaAngle;
    this.angularVelocity = deltaAngle * 48;

    // Clamped vertical pitch orbit strictly while left-dragging (never moves on free hover)
    this.targetElevationDeg = Math.max(
      motion.minElevationDeg,
      Math.min(
        motion.maxElevationDeg,
        this.targetElevationDeg + deltaY * motion.pitchDragSensitivity
      )
    );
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
    const motion = GARAGE_ENV_CONFIG.cameraMotion;
    const clampedDt = Math.min(0.05, Math.max(0, dt));

    // 1. Smooth 360-degree turntable drag + glide inertia
    if (!this.isDragging && Math.abs(this.angularVelocity) > 0.001) {
      this.targetYaw += this.angularVelocity * clampedDt;
      this.angularVelocity *= Math.exp(-cfg.inertiaDamping * clampedDt);
    } else if (!this.isDragging) {
      this.angularVelocity = 0;
    }

    const rotAlpha = 1 - Math.exp(-cfg.rotationFollowSpeed * clampedDt);
    this.currentYaw += (this.targetYaw - this.currentYaw) * rotAlpha;
    this.turntableGroup.rotation.set(0, this.currentYaw, 0);

    // 2. Smooth zoom & clamped elevation orbit interpolation (camera stays stationary when idle)
    const zoomDelta = this.targetZoomDistance - this.currentZoomDistance;
    const elevDelta = this.targetElevationDeg - this.currentElevationDeg;
    if (Math.abs(zoomDelta) > 0.0008 || Math.abs(elevDelta) > 0.0008) {
      const zoomAlpha = 1 - Math.exp(-cfg.zoomFollowSpeed * clampedDt);
      this.currentZoomDistance += zoomDelta * zoomAlpha;

      const elevAlpha = 1 - Math.exp(-motion.elevationFollowSpeed * clampedDt);
      this.currentElevationDeg += elevDelta * elevAlpha;

      this.applyCameraTransform();
    }

    // 3. 5.0-second cycle Double-Flicker synchronized with Pause Showroom VFX & 3D shafts
    const fl = cfg.spotlightFlicker;
    const totalCycle =
      fl.steadyDurationSec + fl.firstDipSec + fl.midRecoverSec + fl.secondDipSec;
    this.flickerClock = (this.flickerClock + clampedDt) % totalCycle;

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

    // 4. Animate industrial hangar exhaust fans, dust motes, LEDs & volumetric shafts
    this.environmentVisual.update(clampedDt);
  }

  private applySpotlightIntensity(factor: number): void {
    const cfg = GAME_CONFIG.garage;
    this.overheadSpotLight.intensity = cfg.spotLightIntensity * factor;
    this.fillLight.intensity = cfg.fillLightIntensity * (0.45 + 0.55 * factor);
    this.hemiLight.intensity = cfg.ambientIntensity * (0.55 + 0.45 * factor);
    this.pedestalRimMat.opacity = 0.45 + 0.45 * factor;
    this.pedestalInnerRimMat.opacity = 0.2 + 0.25 * factor;
    this.environmentVisual.setSpotlightFlicker(factor);
  }

  private buildShowroomLights(): void {
    const cfg = GAME_CONFIG.garage;

    this.hemiLight = new THREE.HemisphereLight(
      0xcbd5e1,
      0x0b111b,
      cfg.ambientIntensity
    );
    this.scene.add(this.hemiLight);

    // Primary overhead hangar Key SpotLight casting crisp soft shadows onto tank & turntable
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
    this.overheadSpotLight.shadow.camera.far = 24;
    this.scene.add(this.overheadSpotLight);
    this.scene.add(this.overheadSpotLight.target);

    // Subtle cool front-left fill so dark hull paint remains crisply legible
    this.fillLight = new THREE.DirectionalLight(0x93c5fd, cfg.fillLightIntensity);
    this.fillLight.position.set(-4.8, 3.8, 6.2);
    this.scene.add(this.fillLight);
  }

  private buildTurntableStage(): void {
    const cfg = GAME_CONFIG.garage;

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
    this.environmentVisual.handleResize();
  }

  public async warmupShaders(renderer: THREE.WebGLRenderer): Promise<void> {
    const prevVisible = this.environmentVisual.garageEnvGroup.visible;
    this.environmentVisual.setVisible(true);
    if (typeof renderer.compileAsync === 'function') {
      await renderer.compileAsync(this.scene, this.camera);
    } else {
      renderer.compile(this.scene, this.camera);
    }
    this.environmentVisual.setVisible(prevVisible);
  }

  public dispose(): void {
    this.setActive(false);
    this.environmentVisual.dispose();
    for (const geo of this.disposableGeos) {
      safeDisposeResource(geo);
    }
    for (const mat of this.disposableMats) {
      safeDisposeResource(mat);
    }
  }
}
