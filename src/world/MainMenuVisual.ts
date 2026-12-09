import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { AssetLoader } from '../utils/AssetLoader';
import {
  ALL_MODULE_PREFIXES,
  TankModelController,
} from '../utils/TankModelController';

type LightCyclePhase = 'STEADY_LIT' | 'FLICKER_OFF' | 'BLACKOUT' | 'FLICKER_ON';

export interface MainMenuVisualCallbacks {
  onFlickerSfx?: () => void;
  onLightFactorChange?: (factor: number, isBlackout: boolean) => void;
}

/**
 * Isolated 3D Main Menu Static Turntable Showcase (`Main menu (1).jpg`):
 * - Pure `#000000` background rendered into the right-bottom oval spotlight viewport.
 * - Strictly locked static turntable (zero auto-rotation, zero drag, zero zoom).
 * - Preloads TWO black (`m-den`) Player tank models on the exact same locked 3/4 rear-left transform:
 *     1) `baseTankGroup`: standard base hull + turret (no modules).
 *     2) `fullModuleTankGroup`: full upgrade loadout across all 3 branches (`atk/def/spd`), black paint.
 * - Runs an infinite 4-phase fluorescent light cycle configured in `GAME_CONFIG.mainMenuShowcase`:
 *     Phase 1: 5.0s steady lit (Base Tank)
 *     Phase 2: 2-blink flicker off -> 2.0s pitch blackout (turntable + tank hidden, swap to Full Module)
 *     Phase 3: 1-2 blink flicker on (Full Module visible on first flash) -> 5.0s steady lit
 *     Phase 4: 2-blink flicker off -> 2.0s pitch blackout (swap back to Base Tank) -> repeat forever.
 */
export class MainMenuVisual {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly envTexture: THREE.Texture | null;
  private readonly showcaseRoot = new THREE.Group();
  private readonly tankPivot = new THREE.Group();
  private readonly baseTankGroup = new THREE.Group();
  private readonly fullModuleTankGroup = new THREE.Group();

  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private overheadSpotLight!: THREE.SpotLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private pedestalRimMat!: THREE.MeshBasicMaterial;

  private active = false;
  private callbacks: MainMenuVisualCallbacks = {};

  // 4-phase fluorescent light & model-swap state machine
  private phase: LightCyclePhase = 'STEADY_LIT';
  private phaseTimer = 0;
  private flickerStepIndex = 0;
  private showingFullModules = false;
  private currentLightFactor = 1;

  // Sub-viewport rectangle in device-independent canvas pixels (WebGL bottom-left origin)
  private fullWidth = 1280;
  private fullHeight = 720;
  private vpX = 560;
  private vpY = 94;
  private vpW = 640;
  private vpH = 432;

  private readonly tmpRendererSize = new THREE.Vector2();
  private readonly tmpPrevClearColor = new THREE.Color();

  constructor(
    assetLoader: AssetLoader,
    environmentTexture: THREE.Texture | null,
    width: number,
    height: number
  ) {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    this.envTexture = environmentTexture;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(cfg.backgroundColor);
    if (environmentTexture) {
      this.scene.environment = environmentTexture;
    }

    this.camera = new THREE.PerspectiveCamera(cfg.cameraFov, 1, 0.2, 80);
    this.syncViewportSize(width, height);

    this.buildLights();
    this.buildStaticTurntable();

    // Locked 3/4 rear-left orientation matching reference mockup (zero user rotation)
    this.tankPivot.position.set(0, 0, 0);
    this.tankPivot.rotation.set(0, cfg.lockedYawRad, 0);
    this.showcaseRoot.add(this.tankPivot);
    this.scene.add(this.showcaseRoot);

    // Preload BOTH black (`m-den`) tank models once so swaps during blackout have zero stutter
    this.buildPreloadedTankModels(assetLoader);
    this.resetCycleToPhase1();
  }

  private buildPreloadedTankModels(assetLoader: AssetLoader): void {
    const paintId = GAME_CONFIG.mainMenuShowcase.tankColor;

    // 1. Base Tank (`m-den`, zero modules attached)
    const baseModel = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh(false)
    );
    const baseCtrl = new TankModelController(baseModel, paintId, 'MainMenuBase');
    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      baseCtrl.setModuleVisible(ALL_MODULE_PREFIXES[i], false);
    }
    this.baseTankGroup.add(baseModel);
    this.tankPivot.add(this.baseTankGroup);

    // 2. Full-Module Tank (`m-den`, all 3 branches equipped)
    const fullModel = assetLoader.createModelSync('player', () =>
      this.createPlaceholderMesh(true)
    );
    const fullCtrl = new TankModelController(fullModel, paintId, 'MainMenuFull');
    for (let i = 0; i < ALL_MODULE_PREFIXES.length; i++) {
      fullCtrl.setModuleVisible(ALL_MODULE_PREFIXES[i], true);
    }
    // Re-apply color after toggling modules so every newly revealed module mesh shares `m-den`
    fullCtrl.setTankColor(paintId);
    this.fullModuleTankGroup.add(fullModel);
    this.tankPivot.add(this.fullModuleTankGroup);
  }

  private buildLights(): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;

    this.hemiLight = new THREE.HemisphereLight(
      0xdbeafe,
      0x0b1017,
      cfg.ambientIntensity
    );
    this.scene.add(this.hemiLight);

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

    // Cool front-left studio fill to sculpt matte-black armor bevels & red rear detail
    this.fillLight = new THREE.DirectionalLight(0xcbd5e1, cfg.fillLightIntensity);
    this.fillLight.position.set(-5.2, 4.6, 5.4);
    this.scene.add(this.fillLight);

    // Crisp upper-right rim light highlighting turret silhouette & cannon barrel
    this.rimLight = new THREE.DirectionalLight(0x93c5fd, cfg.rimLightIntensity);
    this.rimLight.position.set(4.6, 5.8, -5.2);
    this.scene.add(this.rimLight);
  }

  private buildStaticTurntable(): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;

    // Ground shadow catcher inside showcaseRoot (hidden completely during blackout)
    const floorGeo = new THREE.PlaneGeometry(24, 24);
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
    this.showcaseRoot.add(floorMesh);

    // Outer dark stepped bezel
    const outerGeo = new THREE.CylinderGeometry(
      cfg.pedestalRadius + 0.14,
      cfg.pedestalRadius + 0.22,
      cfg.pedestalHeight,
      72
    );
    const outerMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalOuterColor,
      roughness: 0.8,
      metalness: 0.25,
    });
    this.disposableGeos.push(outerGeo);
    this.disposableMats.push(outerMat);

    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.y = -cfg.pedestalHeight * 0.5 - 0.015;
    outerMesh.receiveShadow = true;
    this.showcaseRoot.add(outerMesh);

    // Flat static dark slate-blue turntable top plate strictly at y = 0
    const pedGeo = new THREE.CylinderGeometry(
      cfg.pedestalRadius,
      cfg.pedestalRadius + 0.06,
      cfg.pedestalHeight,
      72
    );
    const pedMat = new THREE.MeshStandardMaterial({
      color: cfg.pedestalColor,
      roughness: 0.72,
      metalness: 0.24,
    });
    this.disposableGeos.push(pedGeo);
    this.disposableMats.push(pedMat);

    const pedestalMesh = new THREE.Mesh(pedGeo, pedMat);
    pedestalMesh.position.y = -cfg.pedestalHeight * 0.5;
    pedestalMesh.receiveShadow = true;
    this.showcaseRoot.add(pedestalMesh);

    // Subtle inset ring near turntable edge
    const rimGeo = new THREE.RingGeometry(
      cfg.pedestalRadius * 0.87,
      cfg.pedestalRadius * 0.895,
      80
    );
    rimGeo.rotateX(-Math.PI / 2);
    this.pedestalRimMat = new THREE.MeshBasicMaterial({
      color: cfg.pedestalRimColor,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposableGeos.push(rimGeo);
    this.disposableMats.push(this.pedestalRimMat);

    const rimMesh = new THREE.Mesh(rimGeo, this.pedestalRimMat);
    rimMesh.position.y = 0.004;
    this.showcaseRoot.add(rimMesh);
  }

  private createPlaceholderMesh(fullModules: boolean): THREE.Object3D {
    const p = GAME_CONFIG.player.placeholder;
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.48,
      metalness: 0.35,
    });
    this.disposableMats.push(mat);

    const hullGeo = new THREE.BoxGeometry(p.bodyRadius * 1.9, p.bodyHeight, p.bodyRadius * 2.5);
    this.disposableGeos.push(hullGeo);
    const hull = new THREE.Mesh(hullGeo, mat);
    hull.position.y = p.bodyHeight * 0.5;
    hull.castShadow = true;
    group.add(hull);

    const turretGeo = new THREE.BoxGeometry(
      p.bodyRadius * (fullModules ? 1.35 : 1.05),
      p.bodyHeight * 0.65,
      p.bodyRadius * 1.35
    );
    this.disposableGeos.push(turretGeo);
    const turret = new THREE.Mesh(turretGeo, mat);
    turret.position.y = p.bodyHeight + p.bodyHeight * 0.32;
    turret.castShadow = true;
    group.add(turret);

    return group;
  }

  private syncViewportSize(width: number, height: number): void {
    const rect = GAME_CONFIG.mainMenuShowcase.viewportRect;
    this.fullWidth = Math.max(1, Math.round(width));
    this.fullHeight = Math.max(1, Math.round(height));

    this.vpX = Math.round(this.fullWidth * rect.leftRatio);
    this.vpW = Math.max(1, Math.round(this.fullWidth * rect.widthRatio));
    this.vpH = Math.max(1, Math.round(this.fullHeight * rect.heightRatio));
    const cssTopPx = Math.round(this.fullHeight * rect.topRatio);
    // WebGL viewport origin is bottom-left
    this.vpY = Math.max(0, this.fullHeight - cssTopPx - this.vpH);

    this.updateCameraFraming();
  }

  private updateCameraFraming(): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    const aspect = this.vpW / Math.max(1, this.vpH);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const elevRad = THREE.MathUtils.degToRad(cfg.cameraElevationDeg);
    const baseDist = cfg.cameraDistance;
    // Gently pull back only if viewport becomes unusually narrow
    const aspectScale = aspect < 1.25 ? 1.25 / Math.max(0.65, aspect) : 1;
    const dist = baseDist * aspectScale;

    const camY = cfg.lookAtY + Math.sin(elevRad) * dist;
    const camZ = Math.cos(elevRad) * dist;
    this.camera.position.set(0, camY, camZ);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, cfg.lookAtY, 0);
  }

  public handleResize(width: number, height: number): void {
    this.syncViewportSize(width, height);
  }

  /**
   * Activates or pauses the Main Menu 3D showcase.
   * Entering Main Menu ALWAYS resets cleanly to Phase 1 (Base Tank steady lit for 5.0s).
   * Leaving Main Menu immediately stops the cycle so zero GPU/CPU work runs in background.
   */
  public setActive(active: boolean, callbacks: MainMenuVisualCallbacks = {}): void {
    this.active = active;
    this.callbacks = active ? callbacks : {};
    if (active) {
      this.resetCycleToPhase1();
    } else {
      this.showcaseRoot.visible = false;
      this.applyLightFactor(0, true);
    }
  }

  private resetCycleToPhase1(): void {
    this.showingFullModules = false;
    this.baseTankGroup.visible = true;
    this.fullModuleTankGroup.visible = false;
    this.showcaseRoot.visible = true;
    this.phase = 'STEADY_LIT';
    this.phaseTimer = 0;
    this.flickerStepIndex = 0;
    this.applyLightFactor(1.0, false);
  }

  private applyLightFactor(factor: number, isBlackout: boolean): void {
    const cfg = GAME_CONFIG.mainMenuShowcase;
    const clamped = isBlackout ? 0 : Math.max(0, Math.min(1, factor));
    this.currentLightFactor = clamped;

    // Disable PMREM environment completely during blackout for 100% pure #000000
    this.scene.environment = isBlackout ? null : this.envTexture;

    this.overheadSpotLight.intensity = cfg.spotLightIntensity * clamped;
    this.hemiLight.intensity = cfg.ambientIntensity * clamped;
    this.fillLight.intensity = cfg.fillLightIntensity * clamped;
    this.rimLight.intensity = cfg.rimLightIntensity * clamped;
    this.pedestalRimMat.opacity = 0.42 * clamped;

    this.callbacks.onLightFactorChange?.(clamped, isBlackout);
  }

  public update(dt: number): void {
    if (!this.active || dt <= 0) {
      return;
    }

    const cycle = GAME_CONFIG.mainMenuShowcase.lightCycle;
    const clampedDt = Math.min(dt, 0.1);
    this.phaseTimer += clampedDt;

    if (this.phase === 'STEADY_LIT') {
      if (this.phaseTimer >= cycle.steadyDurationSec) {
        this.phase = 'FLICKER_OFF';
        this.phaseTimer = 0;
        this.flickerStepIndex = 0;
        const firstStep = cycle.flickerOffSteps[0];
        if (firstStep) {
          this.showcaseRoot.visible = true;
          this.applyLightFactor(firstStep.factor, false);
          if (firstStep.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        }
      }
      return;
    }

    if (this.phase === 'FLICKER_OFF') {
      const steps = cycle.flickerOffSteps;
      const step = steps[this.flickerStepIndex];
      if (!step || this.phaseTimer >= step.durationSec) {
        this.phaseTimer -= step ? step.durationSec : 0;
        this.flickerStepIndex += 1;
        if (this.flickerStepIndex < steps.length) {
          const next = steps[this.flickerStepIndex];
          this.showcaseRoot.visible = true;
          this.applyLightFactor(next.factor, false);
          if (next.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        } else {
          // Enter 2.0s pitch blackout: hide turntable + tank completely, swap model silently
          this.phase = 'BLACKOUT';
          this.phaseTimer = 0;
          this.showcaseRoot.visible = false;
          this.applyLightFactor(0, true);

          this.showingFullModules = !this.showingFullModules;
          this.baseTankGroup.visible = !this.showingFullModules;
          this.fullModuleTankGroup.visible = this.showingFullModules;
        }
      }
      return;
    }

    if (this.phase === 'BLACKOUT') {
      if (this.phaseTimer >= cycle.blackoutDurationSec) {
        // Enter Flicker On: immediately reveal swapped model + turntable on the very first flash
        this.phase = 'FLICKER_ON';
        this.phaseTimer = 0;
        this.flickerStepIndex = 0;
        this.showcaseRoot.visible = true;
        const firstOn = cycle.flickerOnSteps[0];
        if (firstOn) {
          this.applyLightFactor(firstOn.factor, false);
          if (firstOn.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        } else {
          this.phase = 'STEADY_LIT';
          this.applyLightFactor(1.0, false);
        }
      }
      return;
    }

    if (this.phase === 'FLICKER_ON') {
      const steps = cycle.flickerOnSteps;
      const step = steps[this.flickerStepIndex];
      if (!step || this.phaseTimer >= step.durationSec) {
        this.phaseTimer -= step ? step.durationSec : 0;
        this.flickerStepIndex += 1;
        if (this.flickerStepIndex < steps.length) {
          const next = steps[this.flickerStepIndex];
          this.showcaseRoot.visible = true;
          this.applyLightFactor(next.factor, false);
          if (next.triggerSfx) {
            this.callbacks.onFlickerSfx?.();
          }
        } else {
          // Lock steady lit for 5.0s showing the newly revealed model
          this.phase = 'STEADY_LIT';
          this.phaseTimer = 0;
          this.showcaseRoot.visible = true;
          this.applyLightFactor(1.0, false);
        }
      }
    }
  }

  public render(renderer: THREE.WebGLRenderer): void {
    renderer.getSize(this.tmpRendererSize);
    const fullWidth = Math.max(1, Math.round(this.tmpRendererSize.x));
    const fullHeight = Math.max(1, Math.round(this.tmpRendererSize.y));
    if (fullWidth !== this.fullWidth || fullHeight !== this.fullHeight) {
      this.syncViewportSize(fullWidth, fullHeight);
    }

    renderer.getClearColor(this.tmpPrevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    // Step 1: Clear full canvas to pure pitch black #000000
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(GAME_CONFIG.mainMenuShowcase.backgroundColor, 1);
    renderer.clear(true, true, true);

    // Step 2: Render static turntable + black tank strictly when lit (skip GPU draw during 2.0s blackout)
    if (this.showcaseRoot.visible && this.currentLightFactor > 0.001) {
      renderer.setScissorTest(true);
      renderer.setScissor(this.vpX, this.vpY, this.vpW, this.vpH);
      renderer.setViewport(this.vpX, this.vpY, this.vpW, this.vpH);
      renderer.render(this.scene, this.camera);
    }

    // Step 3: Always restore full viewport, scissor, and clear color
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, fullWidth, fullHeight);
    renderer.setClearColor(this.tmpPrevClearColor, prevClearAlpha);
  }

  public dispose(): void {
    this.active = false;
    this.callbacks = {};
    for (let i = 0; i < this.disposableGeos.length; i++) {
      this.disposableGeos[i].dispose();
    }
    for (let i = 0; i < this.disposableMats.length; i++) {
      this.disposableMats[i].dispose();
    }
    this.disposableGeos.length = 0;
    this.disposableMats.length = 0;
  }
}
