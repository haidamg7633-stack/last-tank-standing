import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  GAME_CONFIG,
  type BossVariantConfig,
  type StageId,
} from '../config/gameConfig';
import type { MapId } from '../config/assetsManifest';
import { SYNERGY_CONFIG, type AwakeningId } from '../config/synergyConfig';
import { CampaignProgressManager } from './CampaignProgressManager';
import { OnboardingManager } from './OnboardingManager';
import { InputManager } from './InputManager';
import { PhysicsSystem } from './PhysicsSystem';
import {
  generateMapObstacles,
  type MapObstacleLogic,
} from './MapObstacleSystem';
import { BgmManager } from '../audio/BgmManager';
import { SfxManager } from '../audio/SfxManager';
import { SettingsManager, type TankColorId } from './SettingsManager';
import {
  createNeutralMatchModifiers,
  getMatchModifiers,
  type MatchModifiers,
} from '../logic/MatchModifiers';
import {
  MapEnvironmentLogic,
  type MeteorImpactEvent,
} from '../logic/MapEnvironmentLogic';
import { AssetLoader } from '../utils/AssetLoader';
import {
  AssetManager,
  yieldAnimationFrame,
  type ProceduralWarmupEntry,
} from './AssetManager';
import { LevelVisual } from '../world/LevelVisual';
import {
  MapEnvironmentVisual,
  createCachedMudArchetypeTexture,
} from '../world/MapEnvironmentVisual';
import { createContactAoTexture } from '../world/ObstacleDressingBuilder';
import { createPauseRadialAlphaTexture } from '../world/PauseMapBackdropVisual';
import { MapPreviewDiorama } from '../world/MapPreviewDiorama';
import { GarageVisual } from '../world/GarageVisual';
import { MainMenuVisual } from '../world/MainMenuVisual';
import { PauseVisual } from '../world/PauseVisual';
import { MatchEndVisual } from '../world/MatchEndVisual';
import { ArenaZoneLogic } from '../world/ArenaZoneLogic';
import { ArenaZoneVisual } from '../world/ArenaZoneVisual';
import { BossLogic, type BossBurstEvent } from '../entities/boss/BossLogic';
import { BossVisual } from '../entities/boss/BossVisual';
import { BossAttackVfx } from '../vfx/BossAttackVfx';
import { BossUI } from '../ui/BossUI';
import {
  PlayerLogic,
  type DamageOutcome,
  type LaserFireRequest,
  type ElectricAuraPulse,
  type ShockwaveRequest,
} from '../entities/player/PlayerLogic';
import { PlayerVisual } from '../entities/player/PlayerVisual';
import { EnemyLogic, type BaseEnemyLogic } from '../entities/enemy/EnemyLogic';
import { EnemyVisual } from '../entities/enemy/EnemyVisual';
import { RangedEnemyLogic } from '../entities/enemy/RangedEnemyLogic';
import { RangedEnemyVisual } from '../entities/enemy/RangedEnemyVisual';
import { ChargerEnemyLogic } from '../entities/enemy/ChargerEnemyLogic';
import { ChargerEnemyVisual } from '../entities/enemy/ChargerEnemyVisual';
import { ProjectileLogic } from '../entities/projectile/ProjectileLogic';
import { ProjectileVisual } from '../entities/projectile/ProjectileVisual';
import { EnemyProjectileLogic } from '../entities/projectile/EnemyProjectileLogic';
import { EnemyProjectileVisual } from '../entities/projectile/EnemyProjectileVisual';
import { MissileLogic } from '../entities/missile/MissileLogic';
import {
  MissileVisual,
  type MissileVisualVariant,
} from '../entities/missile/MissileVisual';
import { ExpOrbLogic, type ExpOrbTier } from '../entities/exp/ExpOrbLogic';
import { ExpOrbVisual } from '../entities/exp/ExpOrbVisual';
import { LaserBeamVisual } from '../entities/effects/LaserBeamVisual';
import { ExperimentalLaserVisual } from '../experiments/laserVfx/ExperimentalLaserVisual';
import { DashJetThrusterVfx } from '../vfx/DashJetThrusterVfx';
import { MissileLaunchVfx } from '../vfx/MissileLaunchVfx';
import { MuzzleFlashVfx } from '../vfx/MuzzleFlashVfx';
import { TankTrackMarksVfx } from '../vfx/TankTrackMarksVfx';
import {
  TrackDustVfx,
  buildCachedDustPlumeAtlasTexture,
  buildCachedGritShardsAtlasTexture,
} from '../vfx/TrackDustVfx';
import { ScorchMarksVfx } from '../vfx/ScorchMarksVfx';
import { ObstacleDebrisVfx } from '../vfx/ObstacleDebrisVfx';
import { WheelSmokeVfx } from '../vfx/WheelSmokeVfx';
import { Impact1Vfx } from '../vfx/Impact1Vfx';
import { Impact2Vfx } from '../vfx/Impact2Vfx';
import { spawnStylizedExplosion } from '../vfx/StylizedExplosionVfx';
import { EnemyElectricVfxSystem } from '../vfx/EnemyElectricVfxSystem';
import { EnemySawSparksVfx } from '../vfx/EnemySawSparksVfx';
import { ChargerDashVortexTrailVfx } from '../vfx/ChargerDashVortexTrailVfx';
import {
  ElectricArcBurstVfx,
  RingPulseVfx,
  StaticElectricZoneVfx,
  type ArcSegment3D,
} from '../vfx/SynergyPulseVfx';
import {
  AftershockWaveVfx,
  DashRamSparksVfx,
  EnemySlowSparksVfx,
  ExpSiphonTetherVfx,
  FlatFireRingVfx,
  LaserHitSparksVfx,
  MissileSidePuffsVfx,
  MissileTrailPuffVfx,
  RisingHealCylinderVfx,
  ShieldHitDomeVfx,
  ShieldShatterShardsVfx,
  VanguardDashEndBlastVfx,
} from '../vfx/EvolvedSkillVfx';
import type { LightningTargetXZ } from '../vfx/LaserShieldVfx';
import type { SynergySnapshot } from '../systems/SynergySystem';
import {
  getIconIdForCard,
  getModuleBranchIconId,
  getModuleTier,
  getStatLineFromStatId,
  ICON_MANIFEST,
  STAT_LINE_TO_ICON_ID,
} from '../config/iconManifest';
import {
  UpgradeSystem,
  type ModuleBranchCode,
  type UpgradeCardDefinition,
  type UpgradeCardId,
  type UpgradeTier,
} from '../systems/UpgradeSystem';
import { HUD } from '../ui/HUD';
import type { PlayerLoadoutSnapshot } from '../ui/LevelUpUI';
import { GarageUI } from '../ui/GarageUI';
import { MapSelectUI } from '../ui/MapSelectUI';
import { StageSelectUI } from '../ui/StageSelectUI';
import {
  MatchEndUI,
  type MatchEndReportData,
  type MatchFinalUpgradeItem,
  type MatchOutcome,
  type MatchUpgradeMilestone,
} from '../ui/MatchEndUI';
import { TitleScreenUI } from '../ui/TitleScreenUI';
import { DialogueUI, type DialogueOpenOptions } from '../ui/DialogueUI';
import { BootLoadingUI } from '../ui/BootLoadingUI';
import { LoadingScreenUI } from '../ui/LoadingScreenUI';
import { OutcomeBannerUI } from '../ui/OutcomeBannerUI';
import {
  getMainMenuGuideLines,
  type DialogueLine,
  type DialogueSequenceId,
} from '../config/dialogueData';
import { ScreenTransitionOverlay } from '../ui/ScreenTransitionOverlay';
import { DoorTransition } from '../ui/DoorTransition';
import { DebugPanel, type DebugBranchCode } from '../ui/DebugPanel';

export type GameState =
  | 'BOOT'
  | 'TITLE'
  | 'MENU'
  | 'GARAGE'
  | 'MAP_SELECT'
  | 'STAGE_SELECT'
  | 'PLAYING'
  | 'PAUSED'
  | 'UPGRADE'
  | 'AWAKENING_PICK'
  | 'GAME_OVER'
  | 'VICTORY'
  | 'EXITED';

interface PendingAftershock {
  x: number;
  z: number;
  radius: number;
  damage: number;
  remaining: number;
}

interface EnemyVisualLike {
  readonly root: THREE.Group;
  syncFromLogic(logic: BaseEnemyLogic, dt?: number): void;
  beginDeathFade(): void;
  setFadeOpacity(remainingRatio: number): void;
  dispose(): void;
}

interface FadingCorpse {
  visual: EnemyVisualLike;
  remaining: number;
  duration: number;
}

interface TransientEffect {
  readonly root: THREE.Object3D;
  readonly isFinished: boolean;
  update(dt: number): void;
  dispose(): void;
}

/**
 * Top-level game coordinator:
 * - Starts in MENU state and manages MENU / PLAYING / PAUSED / UPGRADE / GAME_OVER / EXITED.
 * - Owns the Three.js Scene, Isometric Camera, WebGLRenderer, and animation loop.
 * - Orchestrates decoupled Logic updates, XZ Physics collisions, Melee/Ranged/Charger enemies,
 *   enemy projectiles, EXP & Upgrades, Settings, and Visual syncing.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly settingsManager: SettingsManager;
  private readonly bgm: BgmManager;
  private readonly sfx: SfxManager;
  private readonly campaignProgress: CampaignProgressManager;
  private readonly onboarding: OnboardingManager;
  private readonly inputManager: InputManager;
  private readonly assetManager: AssetManager;
  private readonly assetLoader: AssetLoader;
  private readonly levelVisual: LevelVisual;
  private readonly mapEnvironmentLogic = new MapEnvironmentLogic();
  private readonly mapEnvironmentVisual = new MapEnvironmentVisual();
  private readonly enemyElectricVfx: EnemyElectricVfxSystem;
  private readonly enemySawSparksVfx: EnemySawSparksVfx;
  private readonly chargerDashTrailVfx: ChargerDashVortexTrailVfx;
  private readonly arenaZoneLogic = new ArenaZoneLogic();
  private readonly arenaZoneVisual: ArenaZoneVisual;
  private readonly bossAttackVfx: BossAttackVfx;
  private readonly bossUI: BossUI;
  private bossLogic: BossLogic | null = null;
  private bossVisual: BossVisual | null = null;
  private pendingBossBursts: BossBurstEvent[] = [];
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private mainMenuVisual: MainMenuVisual | null = null;
  private garageVisual: GarageVisual | null = null;
  private pauseVisual: PauseVisual | null = null;
  private matchEndVisual: MatchEndVisual | null = null;
  private mapPreviewDiorama: MapPreviewDiorama | null = null;
  private readonly garageUI: GarageUI;
  private readonly mapSelectUI: MapSelectUI;
  private readonly stageSelectUI: StageSelectUI;
  private readonly matchEndUI: MatchEndUI;
  private readonly titleScreenUI: TitleScreenUI;
  private readonly dialogueUI: DialogueUI;
  private readonly bootLoadingUI: BootLoadingUI;
  private readonly loadingScreenUI: LoadingScreenUI;
  private readonly outcomeBannerUI: OutcomeBannerUI;
  private readonly screenTransition: ScreenTransitionOverlay;
  private readonly doorTransition: DoorTransition;
  private readonly upgradeSystem: UpgradeSystem;
  private readonly hud: HUD;
  private readonly debugPanel: DebugPanel | null;

  private readonly playerLogic = new PlayerLogic();
  private playerVisual!: PlayerVisual;

  private enemies: BaseEnemyLogic[] = [];
  private readonly enemyVisuals = new Map<number, EnemyVisualLike>();

  private projectiles: ProjectileLogic[] = [];
  private readonly projectileVisuals = new Map<number, ProjectileVisual>();

  private enemyProjectiles: EnemyProjectileLogic[] = [];
  private readonly enemyProjectileVisuals = new Map<number, EnemyProjectileVisual>();

  private missiles: MissileLogic[] = [];
  private readonly missileVisuals = new Map<number, MissileVisual>();

  private expOrbs: ExpOrbLogic[] = [];
  private readonly expOrbVisuals = new Map<number, ExpOrbVisual>();

  private mapObstacles: MapObstacleLogic[] = [];
  private activeMatchModifiers: MatchModifiers = createNeutralMatchModifiers();
  private expGainFraction = 0;

  private effects: TransientEffect[] = [];
  private staticElectricZones: StaticElectricZoneVfx[] = [];
  private pendingAftershocks: PendingAftershock[] = [];
  private dashHitEnemyIds = new Set<number>();
  private fadingCorpses: FadingCorpse[] = [];
  private readonly electricShieldTargets: LightningTargetXZ[] = [];

  private state: GameState = 'BOOT';
  private selectedMapId: MapId = GAME_CONFIG.mapSelect.defaultMapId;
  private selectedStageId: StageId = GAME_CONFIG.stageSelect.defaultStageId;
  private stageSlideTransitioning = false;
  private nextEntityId = 1;
  private elapsedSeconds = 0;
  private kills = 0;
  private totalDamageDealt = 0;
  private bossKillCounted = false;
  private upgradeTimeline: MatchUpgradeMilestone[] = [];
  private spawnTimer = 0;
  private pendingLevelUps = 0;

  // VFX spawn timers (Pooled ground tread marks, procedural track dust, explosion scorch marks, Assault 2 wheel smoke & jet thruster)
  private readonly tankTrackMarksVfx: TankTrackMarksVfx;
  private readonly trackDustVfx: TrackDustVfx;
  private readonly trackDustEmitters = new Float32Array(12);
  private readonly trackDustRimRails = new Float32Array(12);
  private readonly trackDustInput = {
    emitters: new Float32Array(12),
    rimRails: new Float32Array(12),
    x: 0,
    z: 0,
    bodyAngle: 0,
    isAlive: false,
    isDashing: false,
    isBoosted: false,
    inMud: false,
    sandstormIntensity: 0,
    windDirX: 0,
    windDirZ: 0,
  };
  private readonly scorchMarksVfx: ScorchMarksVfx;
  private moveTrailTimer = 0;
  private activeDashJet: DashJetThrusterVfx | null = null;

  // Smoothed camera focus point on XZ plane + temporary camera shake state
  private cameraTargetX = 0;
  private cameraTargetZ = 0;
  private shakeIntensity = 0;
  private shakeDuration = 0;
  private shakeElapsed = 0;

  private lastFrameTime = 0;
  private rafId: number | null = null;
  private isDisposed = false;
  private readonly unsubPause: () => void;
  private readonly onResizeBound: () => void;
  private readonly onFullscreenChangeBound: () => void;
  private readonly onUiPointerOverBound: (e: PointerEvent) => void;
  private readonly onUiClickBound: (e: MouseEvent) => void;
  private lastHoveredUiEl: Element | null = null;
  private lastGarageFlickerFactor = 1;
  private muddySfxTimer = 0;
  private lastSandstormPhase: string = 'CALM';
  private readonly seenBossAttackSlots = new WeakSet<object>();
  private readonly seenMeteorIds = new Set<number>();

  constructor(container: HTMLElement) {
    this.container = container;

    // 0. Hydrate/mount Global Boot Loading UI IMMEDIATELY before anything else paints
    this.bootLoadingUI = new BootLoadingUI(container);

    // 1. Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(GAME_CONFIG.world.backgroundColor);

    // 2. Isometric Camera (narrow FOV perspective positioned at 3/4 top-down offset)
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camCfg = GAME_CONFIG.camera;
    this.camera = new THREE.PerspectiveCamera(
      camCfg.fov,
      width / height,
      camCfg.near,
      camCfg.far
    );
    this.snapCameraTo(0, 0);

    // 3. Renderer with soft shadows, alpha support for transparent 3D Match End stage & filmic PBR tone mapping
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    // Precompute studio IBL environment so PBR/metallic .glb models never look black
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // 4. Systems & World (Single centralized AssetManager & Boot-driven SFX preload)
    this.settingsManager = new SettingsManager();
    this.bgm = new BgmManager(this.settingsManager);
    this.sfx = new SfxManager(this.settingsManager, false);
    this.campaignProgress = new CampaignProgressManager();
    this.onboarding = new OnboardingManager();
    this.inputManager = new InputManager(this.settingsManager);
    this.assetManager = AssetManager.getInstance();
    this.assetLoader = this.assetManager.loader;
    this.levelVisual = new LevelVisual(this.scene);
    this.tankTrackMarksVfx = new TankTrackMarksVfx();
    this.scene.add(this.tankTrackMarksVfx.root);
    this.trackDustInput.emitters = this.trackDustEmitters;
    this.trackDustInput.rimRails = this.trackDustRimRails;
    this.trackDustVfx = new TrackDustVfx();
    this.scene.add(this.trackDustVfx.root);
    this.scorchMarksVfx = new ScorchMarksVfx();
    this.scene.add(this.scorchMarksVfx.root);
    this.enemyElectricVfx = new EnemyElectricVfxSystem();
    this.scene.add(this.enemyElectricVfx.root);
    this.enemySawSparksVfx = new EnemySawSparksVfx();
    this.scene.add(this.enemySawSparksVfx.root);
    this.chargerDashTrailVfx = new ChargerDashVortexTrailVfx();
    this.scene.add(this.chargerDashTrailVfx.root);
    this.arenaZoneVisual = new ArenaZoneVisual();
    this.scene.add(this.arenaZoneVisual.root);
    this.bossAttackVfx = new BossAttackVfx();
    this.scene.add(this.bossAttackVfx.root);
    this.upgradeSystem = new UpgradeSystem();
    this.hud = new HUD(container, this.settingsManager, {
      onStartGame: () => this.enterGarage(),
      onOpenGuide: () =>
        this.openDialogue(getMainMenuGuideLines(), {
          backdropMode: 'solid',
        }),
      onRestart: () => this.startNewGame(),
      onResumeGame: () => this.resumeGame(),
      onTogglePause: () => this.togglePause(),
      onReturnToMenu: () => this.enterMainMenu(),
      onReturnToTitle: () => this.enterTitleScreen(),
      onExitGame: () => this.exitGame(),
      onSelectUpgrade: (choiceId) => this.handleSelectUpgrade(choiceId),
      onRollUpgradeSlot: (slotIndex, currentCardIds) =>
        this.handleRollUpgradeSlot(slotIndex, currentCardIds),
      onSelectAwakening: (awakeningId) => this.handleSelectAwakening(awakeningId),
      onOpenSkillTree: () => this.hud.openSkillTree(this.getLoadoutSnapshot()),
      onHoverUpgradeCard: (isModule) =>
        this.sfx.playUiHover(isModule ? 'card_module' : 'card_stat'),
      onTriggerActiveSkill: () => this.tryActivateShockwave(),
      onKeyCaptureChange: (isCapturing) => this.inputManager.setSuspended(isCapturing),
      onSettingsSaved: () => this.sfx.playSettingsSaved(),
      onResetOnboarding: () => {
        this.onboarding.resetAll();
        this.sfx.playSettingsSaved();
      },
    });
    this.syncSettingsProfileContext();
    this.sfx.setSubtitleListener((tag) => {
      if (this.state === 'PLAYING') {
        this.hud.showSoundSubtitle(tag);
      }
    });

    this.garageUI = new GarageUI(
      container,
      {
        tankColor: this.settingsManager.getSelectedTankColor(),
        tankName: this.settingsManager.getTankName(),
        tankNumber: this.settingsManager.getTankNumber(),
      },
      {
        onBackToMenu: () => this.enterMainMenu(),
        onProceedToPlay: () => this.enterMapSelectFromGarage(),
        onSelectColor: (colorId) => this.handleSelectTankColor(colorId),
        onChangeTankName: (name) => {
          this.settingsManager.setTankName(name);
          this.sfx.playMechanicalKeyTap();
        },
        onChangeTankNumber: (num) => {
          this.settingsManager.setTankNumber(num);
          this.sfx.playMechanicalKeyTap();
        },
        canHandleInput: () => !this.isAnyTransitioning && !this.dialogueUI.isOpen,
      }
    );

    this.mapSelectUI = new MapSelectUI(container, this.selectedMapId, {
      onSelectMap: (mapId) => {
        this.selectedMapId = mapId;
        this.syncSettingsProfileContext();
        this.sfx.playMapSelectPing();
      },
      onConfirmMap: (mapId) => {
        this.selectedMapId = mapId;
        this.enterStageSelectFromMapSelect(mapId);
      },
      onBackToGarage: () => this.enterGarage(),
      canHandleInput: () => !this.isAnyTransitioning && !this.dialogueUI.isOpen,
    });
    this.mapSelectUI.setTankColor(this.settingsManager.getSelectedTankColor());

    this.stageSelectUI = new StageSelectUI(container, this.campaignProgress, {
      onChangeMap: (mapId) => {
        this.selectedMapId = mapId;
      },
      onSelectStage: (stageId) => {
        this.selectedStageId = stageId;
      },
      onLaunchStage: (mapId, stageId) => {
        this.selectedMapId = mapId;
        this.selectedStageId = stageId;
        this.startNewGameFromStageSelect();
      },
      onBackToMapSelect: () => this.returnToMapSelectFromStageSelect(),
      canHandleInput: () => !this.isAnyTransitioning && !this.dialogueUI.isOpen,
    });

    // Mount BossUI after HUD/Garage so Warning Banner (z:920) stacks cleanly above
    this.bossUI = new BossUI(container, {
      onRestart: () => this.startNewGame(),
      onReturnToMenu: () => this.enterMainMenu(),
    });

    // Mount unified Gunmetal Steel Match End Report (`BIÊN BẢN TRẬN`) for Victory & Defeat
    this.matchEndUI = new MatchEndUI(container, {
      onReturnToGarage: () => this.enterGarage(),
      onReplay: () => this.startNewGame(),
      canHandleInput: () => !this.isAnyTransitioning && !this.dialogueUI.isOpen,
    });

    // Keep all overlays hidden underneath BootLoadingUI until 100% preload completes
    this.hud.hideAllOverlays();
    this.titleScreenUI = new TitleScreenUI(container, () => {
      if (this.state === 'TITLE') {
        this.enterMainMenu();
      }
    });

    this.debugPanel = GAME_CONFIG.ENABLE_DEBUG_PANEL
      ? new DebugPanel(container, {
          onToggleGodMode: () => this.debugToggleGodMode(),
          onAddLevel: () => this.debugAddLevel(),
          onSpawnEnemy2: () => this.debugSpawnEnemyKind('ranged'),
          onSpawnEnemy3: () => this.debugSpawnEnemyKind('charger'),
          onUpgradeBranch: (branch) => this.debugUpgradeBranch(branch),
          onJumpNearBoss: () => this.debugJumpNearBoss(),
          onTestVictory: () => this.debugTriggerVictory(),
          onTestDefeat: () => this.debugTriggerDefeat(),
        })
      : null;

    // Mount full-screen Military Story & Tutorial Dialogue Overlay (`DialogueUI`)
    this.dialogueUI = new DialogueUI(container, {
      onButtonSfx: () => this.sfx.playUiClick(),
      onOpenStateChange: (isOpen) => {
        this.hud.setDialogueOpen(isOpen);
        this.inputManager.setSuspended(isOpen);
      },
    });

    // Mount Tactical Deployment `%` Loading Screen & Victory/Defeat Slam Typography Banner
    this.loadingScreenUI = new LoadingScreenUI(container);
    this.outcomeBannerUI = new OutcomeBannerUI(container);

    // Mount fullscreen transitions last so Menu fade, CRT Pause, and Armored Blast Door sit on top
    this.screenTransition = new ScreenTransitionOverlay(container);
    this.doorTransition = new DoorTransition(container);

    this.unsubPause = this.inputManager.onPauseRequested(() => {
      this.togglePause();
    });

    this.onResizeBound = this.handleResize.bind(this);
    this.onFullscreenChangeBound = () => {
      this.handleResize();
      window.requestAnimationFrame(() => {
        if (!this.isDisposed) {
          this.handleResize();
        }
      });
    };
    window.addEventListener('resize', this.onResizeBound);
    document.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
    document.addEventListener('webkitfullscreenchange', this.onFullscreenChangeBound);

    // Delegated tactical UI hover & click SFX across Menu, Garage, MapSelect, Pause, MatchEnd
    const hoverSelector =
      '.tac-btn, .hud-btn, .garage-color-btn, .garage-num-step, .map-select-card, .lu-roll-btn, .stage-card-btn, .stg-toggle-btn, .stg-key-btn';
    const clickSelector =
      '.tac-btn, .hud-btn, .garage-num-step, .stage-card-btn, .stg-toggle-btn, .stg-key-btn';
    this.onUiPointerOverBound = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const btn = target?.closest(hoverSelector) ?? null;
      if (btn && btn !== this.lastHoveredUiEl) {
        this.lastHoveredUiEl = btn;
        this.sfx.playUiHover('button');
      } else if (!btn) {
        this.lastHoveredUiEl = null;
      }
    };
    this.onUiClickBound = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const btn = target?.closest(clickSelector);
      if (btn) {
        this.sfx.playUiClick();
      }
    };
    this.container.addEventListener('pointerover', this.onUiPointerOverBound, true);
    this.container.addEventListener('click', this.onUiClickBound, true);

    // Wire proximity-based environmental micro-foley callbacks from MapEnvironmentVisual
    this.mapEnvironmentVisual.setSfxHooks({
      onShootingStar: () => this.sfx.playShootingStar(),
      onLunarVent: () => this.sfx.playLunarVent(),
      onMudBubble: () => this.sfx.playMudBubble(),
      onFireflyShimmer: () => this.sfx.playFireflyShimmer(),
      onDustDevil: () => this.sfx.playDustDevil(),
    });
  }

  /**
   * 5-Stage Global Boot Preload Pipeline (`0% -> 100%` before revealing Main Menu):
   * 1. `0% - 35%`: Preload all `.glb` 3D models (Player, Enemies, Bosses, 3 Maps & all Props)
   * 2. `35% - 60%`: Preload 2D portraits/UI textures & pre-bake shared Procedural CanvasTextures
   * 3. `60% - 75%`: Preload all 10+ SFX binary ArrayBuffers & initiate BGM preloading
   * 4. `75% - 95%`: Build Garage/Menu/Pause/Dioramas, upload VRAM textures, compile Shaders & pre-warm pools
   * 5. `95% - 100%`: Reveal 100%-ready Main Menu with smooth fade-out from BootLoadingUI
   */
  public async start(): Promise<void> {
    // Phase 1 (0% -> 35%): All 3D models (entities, obstacles, 3 terrains)
    this.bootLoadingUI.setPhaseProgress('models', 0);
    await this.assetManager.preloadAll3DModels((p) => {
      this.bootLoadingUI.setPhaseProgress('models', p);
    });
    if (this.isDisposed) return;

    // Phase 2 (35% -> 60%): Portraits, UI textures & shared Procedural CanvasTextures
    this.bootLoadingUI.setPhaseProgress('textures', 0);
    const proceduralWarmupEntries: ProceduralWarmupEntry[] = [
      { key: 'dust:plume-atlas', build: () => buildCachedDustPlumeAtlasTexture() },
      { key: 'dust:grit-atlas', build: () => buildCachedGritShardsAtlasTexture() },
      { key: 'pause:radial-alpha', build: () => createPauseRadialAlphaTexture() },
      { key: 'contact:ao', build: () => createContactAoTexture() },
      {
        key: 'mud:organic_pool',
        build: () => createCachedMudArchetypeTexture('organic_pool'),
      },
      {
        key: 'mud:elongated_trench',
        build: () => createCachedMudArchetypeTexture('elongated_trench'),
      },
      {
        key: 'mud:kidney_bog',
        build: () => createCachedMudArchetypeTexture('kidney_bog'),
      },
      {
        key: 'mud:twin_lobe',
        build: () => createCachedMudArchetypeTexture('twin_lobe'),
      },
    ];
    await this.assetManager.preloadTexturesAndProceduralAssets(
      proceduralWarmupEntries,
      (p) => {
        this.bootLoadingUI.setPhaseProgress('textures', p);
      }
    );
    if (this.isDisposed) return;

    // Phase 3 (60% -> 75%): Binary SFX ArrayBuffers & BGM track preloading
    this.bootLoadingUI.setPhaseProgress('audio', 0);
    await this.assetManager.preloadAudioAssets(this.sfx, this.bgm, (p) => {
      this.bootLoadingUI.setPhaseProgress('audio', p);
    });
    if (this.isDisposed) return;

    // Phase 4 (75% -> 95%): Build 3D showcase scenes, pre-render 3 Map Dioramas & GPU Shader Warmup
    this.bootLoadingUI.setPhaseProgress('warmup', 0.05);
    const selectedColor = this.settingsManager.getSelectedTankColor();
    this.playerVisual = new PlayerVisual(
      this.assetLoader,
      this.playerLogic,
      selectedColor
    );
    this.scene.add(this.playerVisual.root);
    await yieldAnimationFrame();
    if (this.isDisposed) return;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.mainMenuVisual = new MainMenuVisual(
      this.assetLoader,
      this.envRenderTarget.texture,
      width,
      height
    );
    this.garageVisual = new GarageVisual(
      this.assetLoader,
      this.envRenderTarget.texture,
      width,
      height,
      selectedColor
    );
    this.pauseVisual = new PauseVisual(
      this.assetLoader,
      this.envRenderTarget.texture,
      width,
      height,
      selectedColor
    );
    this.matchEndVisual = new MatchEndVisual(
      this.assetLoader,
      this.envRenderTarget.texture,
      selectedColor
    );
    this.mapPreviewDiorama = new MapPreviewDiorama(
      this.assetLoader,
      this.mapSelectUI.getDioramaCanvases()
    );
    this.bootLoadingUI.setPhaseProgress('warmup', 0.25);
    await yieldAnimationFrame();
    if (this.isDisposed) return;

    // 4A. Pre-build, compile & paint Frame 1 of all 3 Map Preview 3D Dioramas (0ms wait on Map Select!)
    await this.mapPreviewDiorama.prebuildAndWarmup();
    this.bootLoadingUI.setPhaseProgress('warmup', 0.52);
    if (this.isDisposed) return;

    // 4B. Pre-upload cached textures to main WebGLRenderer VRAM in gentle non-blocking chunks
    const cachedTextures = this.assetManager.getAllCachedTexturesForGpuWarmup();
    const texBatchSize = 6;
    for (let i = 0; i < cachedTextures.length; i += texBatchSize) {
      if (this.isDisposed) return;
      const end = Math.min(cachedTextures.length, i + texBatchSize);
      for (let t = i; t < end; t++) {
        this.renderer.initTexture(cachedTextures[t]);
      }
      this.bootLoadingUI.setPhaseProgress(
        'warmup',
        0.52 + (end / Math.max(1, cachedTextures.length)) * 0.2
      );
      await yieldAnimationFrame();
    }
    if (this.isDisposed) return;

    // 4C. Pre-compile shaders for Main Menu, Garage, Pause, and Gameplay + pre-warm combat object pools
    await this.mainMenuVisual.warmupShaders(this.renderer);
    await yieldAnimationFrame();
    if (this.isDisposed) return;

    await this.garageVisual.warmupShaders(this.renderer);
    await yieldAnimationFrame();
    if (this.isDisposed) return;

    await this.pauseVisual.warmupShaders(this.renderer);
    await yieldAnimationFrame();
    if (this.isDisposed) return;

    this.bootLoadingUI.setPhaseProgress('warmup', 0.85);
    await this.warmupCombatShadersAndPools();
    this.bootLoadingUI.setPhaseProgress('warmup', 1.0);
    await yieldAnimationFrame();
    if (this.isDisposed) return;

    // Phase 5 (95% -> 100%): Prepare Title Screen (Logo + "NHẤN NÚT BẤT KỲ") underneath, start RAF loop, then fade out boot screen
    this.bootLoadingUI.setPhaseProgress('ready', 1.0);
    this.state = 'TITLE';
    this.snapCameraTo(0, 0);
    this.playerVisual.syncFromLogic(this.playerLogic, 0);
    this.levelVisual.followTarget(0, 0);
    this.titleScreenUI.show();

    this.lastFrameTime = performance.now();
    const tick = (now: number): void => {
      if (this.isDisposed) {
        this.rafId = null;
        return;
      }

      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(Math.max(rawDt, 0), GAME_CONFIG.engine.maxDeltaTime);

      try {
        this.bgm.update(dt);
        this.dialogueUI.update(dt);
        this.update(dt);
        this.render();
      } catch (err) {
        console.error('[GameEngine] Frame tick error:', err);
      }

      if (!this.isDisposed) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);

    await this.bootLoadingUI.finish();
  }

  /**
   * Compiles combat shader programs upfront (`PlayerVisual` + headlights + `TrackDustVfx` +
   * `TankTrackMarksVfx` + `ScorchMarksVfx` + enemies + projectiles + explosions + EXP orbs)
   * using lightweight offscreen temporary meshes that are detached immediately after compile.
   */
  private async warmupCombatShadersAndPools(): Promise<void> {
    const warmupGroup = new THREE.Group();
    warmupGroup.position.set(0, -120, 0);

    const tmpEnemy = new EnemyVisual(this.assetLoader);
    const tmpRanged = new RangedEnemyVisual(this.assetLoader);
    const tmpCharger = new ChargerEnemyVisual(this.assetLoader);
    const tmpProj = new ProjectileVisual(this.assetLoader, false);
    const tmpRapidProj = new ProjectileVisual(this.assetLoader, true);
    const tmpEProj = new EnemyProjectileVisual(this.assetLoader);
    const tmpOrb = new ExpOrbVisual(this.assetLoader, 'normal');
    const tmpPurpleOrb = new ExpOrbVisual(this.assetLoader, 'purple');
    const tmpExplosion = spawnStylizedExplosion({ x: 0, y: 0, z: 0 }, 1, warmupGroup);

    // Include one matte mud plane so Jungle's Lambert mud shader compiles upfront
    const mudGeo = new THREE.PlaneGeometry(1, 1);
    const mudTex = this.assetManager.getProceduralTexture('mud:organic_pool');
    const mudMat = new THREE.MeshLambertMaterial({
      map: mudTex,
      transparent: true,
      depthWrite: false,
    });
    const mudMesh = new THREE.Mesh(mudGeo, mudMat);

    warmupGroup.add(
      tmpEnemy.root,
      tmpRanged.root,
      tmpCharger.root,
      tmpProj.root,
      tmpRapidProj.root,
      tmpEProj.root,
      tmpOrb.root,
      tmpPurpleOrb.root,
      mudMesh
    );
    this.scene.add(warmupGroup);

    // Pre-sync player visual & pooled track dust so their instanced/shader buffers are initialized
    this.playerVisual.syncFromLogic(this.playerLogic, 0);
    this.snapCameraTo(0, 0);

    if (typeof this.renderer.compileAsync === 'function') {
      await this.renderer.compileAsync(this.scene, this.camera);
    } else {
      this.renderer.compile(this.scene, this.camera);
    }

    this.scene.remove(warmupGroup);
    tmpEnemy.dispose();
    tmpRanged.dispose();
    tmpCharger.dispose();
    tmpProj.dispose();
    tmpRapidProj.dispose();
    tmpEProj.dispose();
    tmpOrb.dispose();
    tmpPurpleOrb.dispose();
    tmpExplosion.dispose();
    mudGeo.dispose();
    mudMat.dispose();
  }

  private handleSelectTankColor(colorId: TankColorId): void {
    this.settingsManager.setSelectedTankColor(colorId);
    this.garageVisual?.setTankColor(colorId);
    this.playerVisual?.setTankColor(colorId);
    this.mapSelectUI.setTankColor(colorId);
    this.sfx.playUiClick();
    this.sfx.playPaintSpray();
  }

  /**
   * Completely clears and disposes all map obstacles, terrain visuals, mud decals,
   * ambient dust/fireflies/sandstorm VFX, and scene fog before leaving or switching maps.
   */
  private disposeMapEnvironment(): void {
    this.sfx.stopAllLoops();
    this.seenMeteorIds.clear();
    this.muddySfxTimer = 0;
    this.lastSandstormPhase = 'CALM';
    this.mapEnvironmentVisual.disposeMapEnvironment();
    this.mapEnvironmentLogic.clear();
    this.tankTrackMarksVfx.clear();
    this.trackDustVfx.reset();
    this.scorchMarksVfx.clear();
    this.bossUI.syncPhase2Vignette(false);
    this.mapObstacles = [];
    this.levelVisual.clearMapVisual();
  }

  private activateGarageShowroom(): void {
    const selectedColor = this.settingsManager.getSelectedTankColor();
    this.garageVisual?.setTankColor(selectedColor);
    this.lastGarageFlickerFactor = 1;
    this.garageVisual?.setActive(
      true,
      this.garageUI.getDragSurfaceElement(),
      (factor) => {
        this.garageUI.setSpotlightFlicker(factor);
        if (factor < 0.7 && this.lastGarageFlickerFactor >= 0.7) {
          this.sfx.playGarageFlickerCrackle();
        }
        this.lastGarageFlickerFactor = factor;
      }
    );
    const anchor = this.garageVisual?.getTurntableScreenAnchor() ?? {
      centerXNorm: GAME_CONFIG.garage.viewportWidthRatio * 0.5,
      centerYNorm: 0.55,
      plateTopYNorm: 0.78,
    };
    this.garageUI.updateTurntableAnchor(anchor);
  }

  private activateMatchEndShowroom(): void {
    const selectedColor = this.settingsManager.getSelectedTankColor();
    this.matchEndVisual?.syncPlayerState(
      selectedColor,
      this.playerLogic.unlockedModules
    );
    this.matchEndVisual?.setActive(
      true,
      this.matchEndUI.getTurntableStageElement()
    );
  }

  private get isAnyTransitioning(): boolean {
    return (
      this.bootLoadingUI.isActive ||
      this.screenTransition.isTransitioning ||
      this.doorTransition.isTransitioning ||
      this.stageSlideTransitioning ||
      this.loadingScreenUI.isActive ||
      this.outcomeBannerUI.isActive
    );
  }

  /** Exact closing + impact-lock duration of the 2 blast door leaves (used exclusively for closed-door.mp3) */
  private getBlastDoorCloseDurationSec(): number {
    const cfg = GAME_CONFIG.transitions.blastDoor;
    return (cfg.closeDurationMs + cfg.shakeDurationMs) / 1000;
  }

  public openDialogue(
    sequenceOrId: DialogueSequenceId | readonly DialogueLine[],
    options?: DialogueOpenOptions
  ): void {
    if (this.isAnyTransitioning) {
      return;
    }
    this.inputManager.clear();
    this.dialogueUI.open(sequenceOrId, {
      backdropMode: options?.backdropMode ?? 'solid',
      onComplete: () => {
        this.inputManager.clear();
        options?.onComplete?.();
      },
      onSkip: () => {
        this.inputManager.clear();
        if (options?.onSkip) {
          options.onSkip();
        } else {
          options?.onComplete?.();
        }
      },
    });
  }

  /** First-time Garage visit: `story_intro` (solid) -> smoothly chained into `tutorial_garage` (dim) */
  private maybeTriggerGarageOnboarding(): void {
    if (this.state !== 'GARAGE' || this.onboarding.isGarageIntroDone()) {
      return;
    }
    const openGarageTutorial = (): void => {
      if (this.state !== 'GARAGE') {
        return;
      }
      const finishGarageOnboarding = (): void => {
        this.onboarding.markGarageIntroDone();
      };
      this.openDialogue('tutorial_garage', {
        backdropMode: 'dim',
        onComplete: finishGarageOnboarding,
        onSkip: finishGarageOnboarding,
      });
    };
    this.openDialogue('story_intro', {
      backdropMode: 'solid',
      onComplete: openGarageTutorial,
      onSkip: openGarageTutorial,
    });
  }

  /** First-time Map Select visit: `tutorial_map_select` (dim) */
  private maybeTriggerMapSelectOnboarding(): void {
    if (this.state !== 'MAP_SELECT' || this.onboarding.isMapSelectDone()) {
      return;
    }
    const finishMapSelectOnboarding = (): void => {
      this.onboarding.markMapSelectDone();
    };
    this.openDialogue('tutorial_map_select', {
      backdropMode: 'dim',
      onComplete: finishMapSelectOnboarding,
      onSkip: finishMapSelectOnboarding,
    });
  }

  /**
   * Match start flow:
   * - 1st match (`!combatTutorialDone`): keep combat paused, run `tutorial_combat` (dim),
   *   then mark `combatTutorialDone = true` and immediately open starter `LevelUpUI`.
   * - Subsequent matches: open starter `LevelUpUI` directly.
   */
  private beginMatchInitialFlow(): void {
    if (this.state !== 'UPGRADE' || this.pendingLevelUps <= 0) {
      return;
    }
    if (!this.onboarding.isCombatTutorialDone()) {
      const finishCombatTutorial = (): void => {
        this.onboarding.markCombatTutorialDone();
        if (this.state === 'UPGRADE' && this.pendingLevelUps > 0) {
          this.openUpgradeModal();
        }
      };
      this.openDialogue('tutorial_combat', {
        backdropMode: 'dim',
        onComplete: finishCombatTutorial,
        onSkip: finishCombatTutorial,
      });
      return;
    }
    this.openUpgradeModal();
  }

  public enterGarage(): void {
    if (this.isAnyTransitioning) {
      return;
    }

    this.sfx.fadeOutOutcomeSamples(0.25);

    // Blast Door transition for MENU -> GARAGE, MAP_SELECT -> GARAGE, and Match End -> GARAGE
    if (
      this.state === 'MENU' ||
      this.state === 'MAP_SELECT' ||
      this.state === 'GAME_OVER' ||
      this.state === 'VICTORY'
    ) {
      this.inputManager.clear();
      this.sfx.playDoorTransition(this.getBlastDoorCloseDurationSec());
      this.doorTransition.play(
        () => {
          this.applyGarageState();
        },
        () => {
          this.lastFrameTime = performance.now();
          this.inputManager.clear();
          this.maybeTriggerGarageOnboarding();
        }
      );
      return;
    }

    this.applyGarageState();
    this.maybeTriggerGarageOnboarding();
  }

  public getSelectedMapId(): MapId {
    return this.selectedMapId;
  }

  public getSelectedStageId(): StageId {
    return this.selectedStageId;
  }

  private getSelectedMapDefinition() {
    return (
      GAME_CONFIG.mapSelect.maps.find((m) => m.id === this.selectedMapId) ??
      GAME_CONFIG.mapSelect.maps[0]
    );
  }

  private syncSettingsProfileContext(): void {
    const mapDef = this.getSelectedMapDefinition();
    const badgeByMap: Record<MapId, string> = {
      'mat-trang': 'MT',
      'rung-ram': 'RR',
      'sa-mac': 'SM',
    };
    const shortNameByMap: Record<MapId, string> = {
      'mat-trang': 'Mặt Trăng',
      'rung-ram': 'Rừng rậm',
      'sa-mac': 'Sa mạc',
    };
    this.hud.setSettingsContext({
      mapId: this.selectedMapId,
      mapDisplayName: shortNameByMap[this.selectedMapId] ?? mapDef.stageLabel,
      unitBadgeCode: badgeByMap[this.selectedMapId] ?? 'MT',
    });
  }

  private getSelectedStageDefinition() {
    return this.campaignProgress.getStageDefinition(this.selectedStageId);
  }

  private applyGarageState(): void {
    this.mainMenuVisual?.setActive(false);
    this.pauseVisual?.setActive(false);
    this.matchEndVisual?.setActive(false);
    this.mapSelectUI.setVisible(false);
    this.mapPreviewDiorama?.stop();
    this.stageSelectUI.setVisible(false);
    this.matchEndUI.hide();
    this.clearSimulationEntities();
    this.disposeMapEnvironment();
    this.playerLogic.reset();
    this.inputManager.clear();

    const selectedColor = this.settingsManager.getSelectedTankColor();
    this.playerVisual?.setTankColor(selectedColor);
    this.garageUI.syncState({
      tankColor: selectedColor,
      tankName: this.settingsManager.getTankName(),
      tankNumber: this.settingsManager.getTankNumber(),
    });

    this.state = 'GARAGE';
    this.hud.hideAllOverlays();
    this.debugPanel?.setVisible(false);
    this.activateGarageShowroom();
    this.garageUI.setVisible(true);
    this.sfx.startGarageAmbient();
    this.bgm.playMenuFlowBgm({ duckMode: 'none' });
    this.render();
  }

  /** Blast Door transition strictly for GARAGE -> MAP_SELECT */
  public enterMapSelectFromGarage(): void {
    if (this.isAnyTransitioning) {
      return;
    }
    this.inputManager.clear();
    this.sfx.playDoorTransition(this.getBlastDoorCloseDurationSec());
    this.doorTransition.play(
      () => {
        this.applyMapSelectState();
      },
      () => {
        this.lastFrameTime = performance.now();
        this.inputManager.clear();
        this.maybeTriggerMapSelectOnboarding();
      }
    );
  }

  private applyMapSelectState(): void {
    this.mainMenuVisual?.setActive(false);
    this.garageVisual?.setActive(false);
    this.pauseVisual?.setActive(false);
    this.matchEndVisual?.setActive(false);
    this.restoreFullViewport();
    this.garageUI.setVisible(false);
    this.stageSelectUI.setVisible(false);
    this.hud.hideAllOverlays();
    this.debugPanel?.setVisible(false);
    this.disposeMapEnvironment();
    this.inputManager.clear();

    this.state = 'MAP_SELECT';
    this.mapSelectUI.setTankColor(this.settingsManager.getSelectedTankColor());
    this.mapSelectUI.refreshProgress((id) =>
      this.campaignProgress.getMapClearedCount(id)
    );
    this.mapSelectUI.setSelectedMap(this.selectedMapId);
    this.mapSelectUI.setVisible(true);
    this.mapPreviewDiorama?.start();
    this.bgm.playMenuFlowBgm({ duckMode: 'none' });
  }

  /**
   * Vertical slide transition for MAP_SELECT -> STAGE_SELECT over shared briefing board
   * (3 map cards slide down off bottom, then Stage Select slides up from bottom).
   */
  public enterStageSelectFromMapSelect(mapId: MapId): void {
    if (this.isAnyTransitioning) {
      return;
    }
    this.selectedMapId = mapId;
    this.stageSlideTransitioning = true;
    this.inputManager.clear();

    this.mapSelectUI.slideOutToBottom(() => {
      this.mapPreviewDiorama?.stop();
      this.state = 'STAGE_SELECT';
      this.bgm.playMenuFlowBgm({ duckMode: 'none' });
      this.stageSelectUI.slideInFromBottom(mapId, this.selectedStageId, () => {
        this.selectedStageId = this.stageSelectUI.getCurrentStageId();
        this.stageSlideTransitioning = false;
      });
    });
  }

  /**
   * Reverse vertical slide transition for STAGE_SELECT -> MAP_SELECT over shared briefing board
   * (Stage Select slides down off bottom, then 3 map cards slide back up from bottom).
   */
  public returnToMapSelectFromStageSelect(): void {
    if (this.isAnyTransitioning) {
      return;
    }
    this.stageSlideTransitioning = true;
    this.inputManager.clear();

    this.stageSelectUI.slideOutToBottom(() => {
      this.state = 'MAP_SELECT';
      this.bgm.playMenuFlowBgm({ duckMode: 'none' });
      this.mapSelectUI.setTankColor(this.settingsManager.getSelectedTankColor());
      this.mapSelectUI.refreshProgress((id) =>
        this.campaignProgress.getMapClearedCount(id)
      );
      this.mapSelectUI.setSelectedMap(this.selectedMapId);
      this.mapPreviewDiorama?.start();
      this.mapSelectUI.slideInFromBottom(() => {
        this.stageSlideTransitioning = false;
        this.maybeTriggerMapSelectOnboarding();
      });
    });
  }

  /** Military Deployment `%` Loading Screen for STAGE_SELECT -> PLAYING (preloads 3D map, obstacles, boss & map BGM) */
  public startNewGameFromStageSelect(): void {
    if (this.isAnyTransitioning) {
      return;
    }
    if (!this.campaignProgress.isStageUnlocked(this.selectedStageId)) {
      return;
    }
    this.inputManager.clear();
    this.outcomeBannerUI.cancel();
    this.bgm.stop(GAME_CONFIG.audioEngine.bgm.fadeOutSec);
    // Start buffering target map BGM right inside the Launch click gesture
    this.bgm.preloadTrack(this.selectedMapId);
    this.sfx.fadeOutOutcomeSamples(0.25);

    const stageDef = this.getSelectedStageDefinition();
    this.loadingScreenUI.show(this.selectedMapId, stageDef.code);

    void (async () => {
      try {
        await this.assetLoader.preloadMapAssets(
          this.selectedMapId,
          (progress01, phase) => {
            this.loadingScreenUI.setProgress(progress01, phase);
          }
        );
        if (this.isDisposed) {
          return;
        }
        this.loadingScreenUI.setProgress(0.62, 'assets');
        await yieldAnimationFrame();
        if (this.isDisposed) {
          return;
        }
        this.applyStartNewGameState(true);
        this.loadingScreenUI.setProgress(0.95, 'weapons');
        await yieldAnimationFrame();
        if (this.isDisposed) {
          return;
        }
        await this.loadingScreenUI.finish();
        if (this.isDisposed) {
          return;
        }
        this.lastFrameTime = performance.now();
        this.inputManager.clear();
        this.beginMatchInitialFlow();
      } catch (err) {
        console.error('[GameEngine] Map loading error:', err);
        this.loadingScreenUI.hideImmediately();
      }
    })();
  }

  /** Direct match start/restart (GAME_OVER / VICTORY) without Blast Door transition */
  public startNewGame(): void {
    if (this.isAnyTransitioning) {
      return;
    }
    this.applyStartNewGameState(false);
  }

  private applyStartNewGameState(deferInitialUpgradeModal = false): void {
    this.outcomeBannerUI.cancel();
    this.sfx.fadeOutOutcomeSamples(0.25);
    this.mainMenuVisual?.setActive(false);
    this.garageVisual?.setActive(false);
    this.pauseVisual?.setActive(false);
    this.matchEndVisual?.setActive(false);
    this.restoreFullViewport();
    this.garageUI.setVisible(false);
    this.mapSelectUI.setVisible(false);
    this.mapPreviewDiorama?.stop();
    this.stageSelectUI.setVisible(false);
    this.matchEndUI.hide();

    this.clearSimulationEntities();
    this.disposeMapEnvironment();
    const bossVariant = this.getActiveBossVariant();
    this.bossUI.setBossIdentity(bossVariant.code, bossVariant.displayName);

    // Reset all base stats cleanly first, then apply 2-tier Paint × Map modifiers ONCE (zero stacking)
    const selectedColor = this.settingsManager.getSelectedTankColor();
    this.activeMatchModifiers = getMatchModifiers(selectedColor, this.selectedMapId);
    this.expGainFraction = 0;
    this.playerLogic.reset();
    this.playerLogic.applyMatchModifiers(this.activeMatchModifiers);
    this.inputManager.clear();
    this.playerVisual?.setTankColor(selectedColor);
    this.playerVisual?.setHeadlightMapTheme(this.selectedMapId);
    this.tankTrackMarksVfx.setMapTheme(this.selectedMapId);
    this.trackDustVfx.setMapTheme(this.selectedMapId);
    this.trackDustVfx.reset();

    // Generate pure Logic static obstacles (scaled against real Player size) & build 3D map terrain + environment VFX
    this.mapObstacles = generateMapObstacles(
      this.selectedMapId,
      this.assetLoader.getPlayerReferenceSize()
    );
    this.levelVisual.loadMapVisual(
      this.selectedMapId,
      this.mapObstacles,
      this.assetLoader
    );
    this.mapEnvironmentLogic.resetForMap(this.selectedMapId, this.mapObstacles);
    this.mapEnvironmentVisual.loadMapEnvironment(
      this.selectedMapId,
      this.mapEnvironmentLogic,
      this.scene,
      this.mapObstacles,
      this.assetLoader.getMapTerrainTemplate(this.selectedMapId),
      this.renderer.capabilities.getMaxAnisotropy(),
      this.assetLoader
    );
    const initialEnv = this.mapEnvironmentLogic.update(
      0,
      this.playerLogic.x,
      this.playerLogic.z
    );
    this.playerLogic.setEnvironmentEffects(initialEnv);

    this.elapsedSeconds = 0;
    this.kills = 0;
    this.totalDamageDealt = 0;
    this.bossKillCounted = false;
    this.upgradeTimeline = [];
    // Grant 1 starter upgrade pick at Level 1 / 0 EXP before combat begins
    this.pendingLevelUps = 1;
    this.moveTrailTimer = 0;
    this.activeDashJet = null;
    this.spawnTimer = GAME_CONFIG.enemy.initialSpawnDelay;

    this.snapCameraTo(this.playerLogic.x, this.playerLogic.z);
    this.playerVisual?.syncFromLogic(this.playerLogic, 0);
    this.levelVisual.followTarget(this.playerLogic.x, this.playerLogic.z);

    this.state = 'UPGRADE';
    this.bgm.playMapBgm(this.selectedMapId, {
      restart: true,
      duckMode: 'upgrade',
    });
    this.lastFrameTime = performance.now();
    const mapDef = this.getSelectedMapDefinition();
    const stageDef = this.getSelectedStageDefinition();
    this.hud.setZoneName(`${mapDef.zoneLabel} · ${stageDef.code}`);
    this.hud.showGameplay();
    this.debugPanel?.setVisible(true);
    this.syncDebugPanelState();
    this.syncHUD();
    // Immediately render the main Gameplay scene & camera so previous screen never lingers
    this.render();
    if (!deferInitialUpgradeModal) {
      this.beginMatchInitialFlow();
    }
  }

  public enterMainMenu(): void {
    if (this.isAnyTransitioning) {
      return;
    }
    this.outcomeBannerUI.cancel();
    this.inputManager.clear();
    this.bgm.stop(GAME_CONFIG.audioEngine.bgm.fadeOutSec);
    this.sfx.fadeOutOutcomeSamples(0.25);
    this.sfx.fadeOutAmbient();
    this.sfx.playMenuTransitionFade();
    this.screenTransition.playBlackFade(() => {
      this.titleScreenUI.hideImmediately();
      this.applyMainMenuState();
      this.render();
    });
  }

  private applyMainMenuState(): void {
    this.garageVisual?.setActive(false);
    this.pauseVisual?.setActive(false);
    this.matchEndVisual?.setActive(false);
    this.restoreFullViewport();
    this.garageUI.setVisible(false);
    this.mapSelectUI.setVisible(false);
    this.mapPreviewDiorama?.stop();
    this.stageSelectUI.setVisible(false);
    this.matchEndUI.hide();

    this.clearSimulationEntities();
    this.disposeMapEnvironment();
    this.playerLogic.reset();
    this.inputManager.clear();
    this.playerVisual?.setTankColor(this.settingsManager.getSelectedTankColor());

    this.elapsedSeconds = 0;
    this.kills = 0;
    this.totalDamageDealt = 0;
    this.bossKillCounted = false;
    this.upgradeTimeline = [];
    this.pendingLevelUps = 0;

    this.snapCameraTo(0, 0);
    this.playerVisual?.syncFromLogic(this.playerLogic, 0);
    this.levelVisual.followTarget(0, 0);

    this.state = 'MENU';
    this.bgm.stop(GAME_CONFIG.audioEngine.bgm.fadeOutSec);
    this.debugPanel?.setVisible(false);
    this.syncSettingsProfileContext();
    this.hud.showMainMenu();
    this.mainMenuVisual?.setActive(true, {
      onFlickerSfx: () => this.sfx.playGarageFlickerCrackle(),
      onLightFactorChange: (factor, isBlackout) =>
        this.hud.setMainMenuSpotlightFactor(factor, isBlackout),
    });
  }

  /** Returns cleanly from Main Menu (`MENU`) back to the Logo + "NHẤN NÚT BẤT KỲ" Title Screen (`TITLE`) */
  public enterTitleScreen(): void {
    if (this.isAnyTransitioning || this.dialogueUI.isOpen || this.state !== 'MENU') {
      return;
    }
    this.inputManager.clear();
    this.outcomeBannerUI.cancel();
    this.bgm.stop(GAME_CONFIG.audioEngine.bgm.fadeOutSec);
    this.sfx.fadeOutOutcomeSamples(0.25);
    this.sfx.playMenuTransitionFade();
    this.screenTransition.playBlackFade(() => {
      this.mainMenuVisual?.setActive(false);
      this.garageVisual?.setActive(false);
      this.pauseVisual?.setActive(false);
      this.matchEndVisual?.setActive(false);
      this.mapPreviewDiorama?.stop();
      this.hud.hideAllOverlays();
      this.debugPanel?.setVisible(false);
      this.state = 'TITLE';
      this.titleScreenUI.show();
    });
  }

  public togglePause(): void {
    if (this.isAnyTransitioning || this.dialogueUI.isOpen) {
      return;
    }

    if (this.hud.isSkillTreeOpen) {
      this.hud.closeSkillTree();
      return;
    }

    if (this.hud.isSettingsOpen) {
      this.hud.closeSettings();
      return;
    }

    if (this.hud.isAbandonConfirmOpen) {
      this.hud.closeAbandonConfirm();
      return;
    }

    if (this.state === 'MENU') {
      this.enterTitleScreen();
      return;
    }

    if (this.state === 'PLAYING') {
      this.inputManager.clear();
      this.bgm.setDuckMode('pause');
      this.sfx.stopAllLoops();
      this.sfx.playCrtPauseOff();
      this.screenTransition.playCrtPause(() => {
        this.applyPauseState();
      });
    } else if (this.state === 'PAUSED') {
      this.resumeGame();
    }
    // Intentionally ignore Pause shortcut during UPGRADE, GAME_OVER, EXITED
  }

  private applyPauseState(): void {
    this.state = 'PAUSED';
    this.inputManager.clear();
    this.debugPanel?.setVisible(false);

    const selectedColor = this.settingsManager.getSelectedTankColor();
    this.pauseVisual?.syncPlayerState(
      selectedColor,
      this.playerLogic.unlockedModules
    );
    this.pauseVisual?.syncMapEnvironment(
      this.selectedMapId,
      this.assetLoader.getMapTerrainTemplate(this.selectedMapId),
      this.renderer.capabilities.getMaxAnisotropy()
    );
    this.pauseVisual?.setActive(
      true,
      this.hud.getPauseDragSurface(),
      (factor) => this.hud.setPauseSpotlightFlicker(factor)
    );

    const anchor = this.pauseVisual?.getTurntableScreenAnchor() ?? {
      centerXNorm: GAME_CONFIG.pauseScreen.viewportWidthRatio * 0.5,
      centerYNorm: 0.56,
      plateTopYNorm: 0.82,
    };
    const mapDef = this.getSelectedMapDefinition();
    this.syncSettingsProfileContext();
    this.hud.showPauseMenu({
      elapsedSeconds: this.elapsedSeconds,
      tankColorId: selectedColor,
      tankName: this.settingsManager.getTankName(),
      tankNumber: this.settingsManager.getTankNumber(),
      stageName: mapDef.stageLabel,
      matchModifiers: this.activeMatchModifiers,
      loadout: this.getLoadoutSnapshot(),
      turntableAnchor: anchor,
    });
    this.render();
  }

  public resumeGame(): void {
    if (this.state !== 'PAUSED' || this.isAnyTransitioning) {
      return;
    }
    this.inputManager.clear();
    this.sfx.playCrtPauseOn();
    this.screenTransition.playCrtPause(
      () => {
        this.applyResumeState();
      },
      () => {
        this.lastFrameTime = performance.now();
      }
    );
  }

  private applyResumeState(): void {
    this.pauseVisual?.setActive(false);
    this.restoreFullViewport();
    this.hud.hidePauseMenu();
    this.hud.showGameplay();
    this.debugPanel?.setVisible(true);
    this.inputManager.clear();
    this.lastFrameTime = performance.now();
    this.state = 'PLAYING';
    this.bgm.setDuckMode('none');
    this.sfx.startMapAmbient(this.selectedMapId);
    // Immediately render gameplay scene so zero Pause showroom frame lingers
    this.render();
  }

  /** Guarantees full-screen WebGL viewport & scissor reset after exiting Pause showroom */
  private restoreFullViewport(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, Math.max(1, width), Math.max(1, height));
  }

  public exitGame(): void {
    this.loadingScreenUI.hideImmediately();
    this.outcomeBannerUI.cancel();
    this.dialogueUI.close();
    this.mainMenuVisual?.setActive(false);
    this.bgm.stop(0.1);
    this.sfx.stopAllLoops();
    this.garageVisual?.setActive(false);
    this.pauseVisual?.setActive(false);
    this.matchEndVisual?.setActive(false);
    this.restoreFullViewport();
    this.garageUI.setVisible(false);
    this.mapSelectUI.setVisible(false);
    this.mapPreviewDiorama?.stop();
    this.stageSelectUI.setVisible(false);
    this.matchEndUI.hide();
    this.clearSimulationEntities();
    this.disposeMapEnvironment();
    this.inputManager.clear();
    this.state = 'EXITED';
    this.debugPanel?.setVisible(false);
    this.hud.showExitScreen();
  }

  private debugAddLevel(): void {
    if (this.state !== 'PLAYING' && this.state !== 'PAUSED') {
      return;
    }
    const neededExp = Math.max(
      1,
      this.playerLogic.expToNextLevel - this.playerLogic.currentExp
    );
    const gained = this.playerLogic.addExp(neededExp);
    this.pendingLevelUps += gained;
    this.syncHUD();

    if (this.pendingLevelUps > 0) {
      if (this.state === 'PAUSED') {
        this.pauseVisual?.setActive(false);
        this.hud.hidePauseMenu();
        this.hud.showGameplay();
        this.debugPanel?.setVisible(true);
      }
      this.openUpgradeModal();
    }
  }

  private syncDebugPanelState(): void {
    if (!this.debugPanel) {
      return;
    }
    const unlocked = this.playerLogic.unlockedModules;
    const countTier = (ids: readonly ['armor_1' | 'assault_1' | 'firepower_1', 'armor_2' | 'assault_2' | 'firepower_2', 'armor_3' | 'assault_3' | 'firepower_3']): number => {
      let tier = 0;
      for (let i = 0; i < ids.length; i++) {
        if (unlocked.has(ids[i])) {
          tier = i + 1;
        }
      }
      return tier;
    };
    this.debugPanel.syncState({
      godMode: this.playerLogic.debugGodMode,
      branchTiers: {
        def: countTier(['armor_1', 'armor_2', 'armor_3']),
        spd: countTier(['assault_1', 'assault_2', 'assault_3']),
        atk: countTier(['firepower_1', 'firepower_2', 'firepower_3']),
      },
      hasAnyTier3: this.upgradeSystem.hasAnyTier3Unlocked(unlocked),
    });
  }

  private debugToggleGodMode(): void {
    if (
      this.state !== 'PLAYING' &&
      this.state !== 'PAUSED' &&
      this.state !== 'UPGRADE'
    ) {
      return;
    }
    this.playerLogic.debugGodMode = !this.playerLogic.debugGodMode;
    this.syncDebugPanelState();
  }

  private debugSpawnEnemyKind(kind: 'ranged' | 'charger'): void {
    if (
      this.state !== 'PLAYING' &&
      this.state !== 'PAUSED' &&
      this.state !== 'UPGRADE'
    ) {
      return;
    }
    const unlockThreshold =
      kind === 'ranged'
        ? GAME_CONFIG.rangedEnemy.unlockKills
        : GAME_CONFIG.chargerEnemy.unlockKills;
    if (this.kills < unlockThreshold) {
      this.kills = unlockThreshold;
    }

    // Spawn immediately near the player at a safe combat distance
    const cfg = GAME_CONFIG.enemy;
    const angle = Math.random() * Math.PI * 2;
    const radius =
      cfg.spawnRadiusMin + Math.random() * (cfg.spawnRadiusMax - cfg.spawnRadiusMin) * 0.5;
    const arenaClamp = GAME_CONFIG.world.arenaHalfSize - 2.5;
    const spawnX = Math.max(
      -arenaClamp,
      Math.min(arenaClamp, this.playerLogic.x + Math.cos(angle) * radius)
    );
    const spawnZ = Math.max(
      -arenaClamp,
      Math.min(arenaClamp, this.playerLogic.z + Math.sin(angle) * radius)
    );
    const id = this.nextEntityId++;
    const enemyMods = this.activeMatchModifiers.enemy;

    let enemyLogic: BaseEnemyLogic;
    let enemyVisual: EnemyVisualLike;
    if (kind === 'charger') {
      const chargerMetrics = this.assetLoader.getNormalizedMetrics('chargerEnemy');
      const chargerLogic = new ChargerEnemyLogic(
        id,
        spawnX,
        spawnZ,
        chargerMetrics?.width,
        enemyMods
      );
      enemyLogic = chargerLogic;
      enemyVisual = new ChargerEnemyVisual(this.assetLoader, chargerLogic.chargeWidth);
    } else {
      enemyLogic = new RangedEnemyLogic(id, spawnX, spawnZ, enemyMods);
      enemyVisual = new RangedEnemyVisual(this.assetLoader);
    }

    if (this.mapObstacles.length > 0) {
      PhysicsSystem.resolveStaticCircleObstacles(
        enemyLogic,
        enemyLogic.radius,
        this.mapObstacles,
        GAME_CONFIG.mapObstacles.collisionResolutionPasses,
        GAME_CONFIG.world.arenaHalfSize
      );
    }

    enemyVisual.syncFromLogic(enemyLogic, 0);
    this.enemies.push(enemyLogic);
    this.enemyVisuals.set(id, enemyVisual);
    this.scene.add(enemyVisual.root);
    this.syncHUD();
  }

  private debugUpgradeBranch(branch: DebugBranchCode): void {
    if (
      this.state !== 'PLAYING' &&
      this.state !== 'PAUSED' &&
      this.state !== 'UPGRADE'
    ) {
      return;
    }

    const branchModules: Record<
      DebugBranchCode,
      readonly [
        'armor_1' | 'assault_1' | 'firepower_1',
        'armor_2' | 'assault_2' | 'firepower_2',
        'armor_3' | 'assault_3' | 'firepower_3',
      ]
    > = {
      def: ['armor_1', 'armor_2', 'armor_3'],
      spd: ['assault_1', 'assault_2', 'assault_3'],
      atk: ['firepower_1', 'firepower_2', 'firepower_3'],
    };

    const tiers = branchModules[branch];
    const hasAnyTier3 = this.upgradeSystem.hasAnyTier3Unlocked(
      this.playerLogic.unlockedModules
    );
    // Strict Tier-3 exclusivity: max 1 branch may reach Tier 3; the other 2 cap at Tier 2
    const alreadyTier3 = this.playerLogic.unlockedModules.has(tiers[2]);
    const targetTier = alreadyTier3 ? 3 : hasAnyTier3 ? 2 : 3;

    let appliedAny = false;
    for (let i = 0; i < targetTier; i++) {
      const modId = tiers[i];
      if (this.playerLogic.unlockedModules.has(modId)) {
        continue;
      }
      const def = this.upgradeSystem.getDefinition(modId);
      this.upgradeSystem.applyChoice(this.playerLogic, modId);
      this.recordUpgradeMilestone(def);
      appliedAny = true;
    }

    if (!appliedAny) {
      this.syncDebugPanelState();
      return;
    }

    const newToasts = this.playerLogic.evaluateSynergies();
    for (let i = 0; i < newToasts.length; i++) {
      this.hud.showSynergyToast(newToasts[i]);
    }

    this.playerVisual.syncFromLogic(this.playerLogic, 0);
    this.playerVisual.triggerLevelUpVfx();
    this.sfx.playLevelUpPillar(true, GAME_CONFIG.player.levelUpVfx.totalDurationSec);
    this.syncHUD();
    this.syncDebugPanelState();

    // Handle 2-2-2 -> 3-2-2 Awakening picker cleanly if triggered via Debug
    if (this.playerLogic.synergy.pendingAwakeningChoice && this.state === 'PLAYING') {
      this.state = 'AWAKENING_PICK';
      this.inputManager.clear();
      this.bgm.setDuckMode('upgrade');
      this.sfx.stopAllLoops();
      this.hud.showAwakeningPicker(this.playerLogic.synergy.pendingAwakeningChoice);
    }
  }

  private debugJumpNearBoss(): void {
    if (
      this.state !== 'PLAYING' &&
      this.state !== 'PAUSED' &&
      this.state !== 'UPGRADE'
    ) {
      return;
    }
    const nearTarget = Math.max(0, GAME_CONFIG.arenaZone.triggerKills - 5);
    if (this.kills < nearTarget) {
      this.kills = nearTarget;
    }
    this.syncHUD();
  }

  private debugTriggerVictory(): void {
    if (this.state !== 'PLAYING') {
      return;
    }
    if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
      this.damageBoss(this.bossLogic.hp + 10);
      return;
    }
    this.triggerVictory();
  }

  private debugTriggerDefeat(): void {
    if (this.state !== 'PLAYING') {
      return;
    }
    this.triggerGameOver();
  }

  private clearSimulationEntities(): void {
    for (const enemy of this.enemies) {
      const visual = this.enemyVisuals.get(enemy.id);
      if (visual) {
        this.scene.remove(visual.root);
        visual.dispose();
      }
    }
    this.enemies = [];
    this.enemyVisuals.clear();

    for (const proj of this.projectiles) {
      const visual = this.projectileVisuals.get(proj.id);
      if (visual) {
        this.scene.remove(visual.root);
        visual.dispose();
      }
    }
    this.projectiles = [];
    this.projectileVisuals.clear();

    for (const eProj of this.enemyProjectiles) {
      const visual = this.enemyProjectileVisuals.get(eProj.id);
      if (visual) {
        this.scene.remove(visual.root);
        visual.dispose();
      }
    }
    this.enemyProjectiles = [];
    this.enemyProjectileVisuals.clear();

    for (const missile of this.missiles) {
      const visual = this.missileVisuals.get(missile.id);
      if (visual) {
        this.scene.remove(visual.root);
        visual.dispose();
      }
    }
    this.missiles = [];
    this.missileVisuals.clear();

    for (const orb of this.expOrbs) {
      const visual = this.expOrbVisuals.get(orb.id);
      if (visual) {
        this.scene.remove(visual.root);
        visual.dispose();
      }
    }
    this.expOrbs = [];
    this.expOrbVisuals.clear();

    for (const fx of this.effects) {
      this.scene.remove(fx.root);
      fx.dispose();
    }
    this.effects = [];
    this.activeDashJet = null;
    this.tankTrackMarksVfx.clear();
    this.trackDustVfx.reset();
    this.scorchMarksVfx.clear();
    this.enemyElectricVfx.clear();
    this.enemySawSparksVfx.clear();
    this.chargerDashTrailVfx.clear();
    this.arenaZoneLogic.reset();
    this.arenaZoneVisual.syncFromLogic(this.arenaZoneLogic, 0);
    this.bossAttackVfx.clear();
    this.bossUI.reset();
    if (this.bossVisual) {
      this.scene.remove(this.bossVisual.root);
      this.bossVisual.dispose();
      this.bossVisual = null;
    }
    this.bossLogic = null;
    this.pendingBossBursts = [];
    this.totalDamageDealt = 0;
    this.bossKillCounted = false;
    this.upgradeTimeline = [];

    for (const zone of this.staticElectricZones) {
      this.scene.remove(zone.root);
      zone.dispose();
    }
    this.staticElectricZones = [];
    this.pendingAftershocks = [];
    this.dashHitEnemyIds.clear();
    this.hud.clearTransientAlerts();

    for (const corpse of this.fadingCorpses) {
      this.scene.remove(corpse.visual.root);
      corpse.visual.dispose();
    }
    this.fadingCorpses = [];
    this.electricShieldTargets.length = 0;
    this.shakeIntensity = 0;
    this.shakeDuration = 0;
    this.shakeElapsed = 0;
  }

  private update(dt: number): void {
    if (this.state === 'BOOT') {
      return;
    }

    if (this.state === 'MENU') {
      this.mainMenuVisual?.update(dt);
      return;
    }

    if (this.state === 'GARAGE') {
      this.garageVisual?.update(dt);
      this.sfx.updateGarageAmbient(dt);
      return;
    }

    if (this.state === 'MAP_SELECT' || this.state === 'STAGE_SELECT') {
      return;
    }

    if (this.state === 'PAUSED') {
      this.pauseVisual?.update(dt);
      return;
    }

    // Rotate the 3D final tank turntable showcase continuously on Match End (Victory & Defeat)
    if (this.state === 'VICTORY' || this.state === 'GAME_OVER') {
      this.matchEndVisual?.update(dt);
      return;
    }

    if (this.state !== 'PLAYING' || this.isAnyTransitioning) {
      return;
    }

    this.elapsedSeconds += dt;
    this.hud.updateTransientAlerts(dt);

    // 0. Advance per-map environmental mechanics (Moon Meteor Shower, Jungle Mud Patches, Desert Sandstorm)
    const suppressMeteorSpawn =
      this.arenaZoneLogic.phase === 'BOSS_DYING' ||
      this.arenaZoneLogic.phase === 'VICTORY';
    const envFrame = this.mapEnvironmentLogic.update(
      dt,
      this.playerLogic.x,
      this.playerLogic.z,
      {
        telegraphDurationMult: this.activeMatchModifiers.enemy.telegraphDurationMult,
        isBossPhase: this.arenaZoneLogic.isActive,
        bossZoneRadius: this.arenaZoneLogic.currentRadius,
        suppressMeteorSpawn,
      }
    );
    if (this.selectedMapId === 'sa-mac') {
      const curPhase = this.mapEnvironmentLogic.sandstormPhase;
      if (curPhase === 'WARNING' && this.lastSandstormPhase !== 'WARNING') {
        this.sfx.emitImportantSubtitle('[BÃO CÁT ĐANG TỚI]');
      }
      this.lastSandstormPhase = curPhase;
    }
    this.playerLogic.setEnvironmentEffects(envFrame);
    // Play descending whistle once for each newly spawned Moon meteor strike
    if (this.selectedMapId === 'mat-trang') {
      for (let m = 0; m < this.mapEnvironmentLogic.activeMeteors.length; m++) {
        const meteor = this.mapEnvironmentLogic.activeMeteors[m];
        if (!this.seenMeteorIds.has(meteor.id)) {
          this.seenMeteorIds.add(meteor.id);
          this.sfx.playMeteorTelegraph(meteor.telegraphDuration);
        }
      }
    }
    if (envFrame.meteorImpacts.length > 0) {
      this.resolveMeteorImpacts(envFrame.meteorImpacts);
      if (this.state !== 'PLAYING' || this.isAnyTransitioning) {
        return;
      }
    }

    // 1. Read inputs (movement + Dash + Active Skill)
    const moveVector = this.inputManager.getMovementVector();
    if (this.inputManager.consumeDashPressed()) {
      const dashed = this.playerLogic.tryTriggerDash(moveVector);
      if (dashed) {
        this.dashHitEnemyIds.clear();
        this.startDashJetThruster();
        this.sfx.playDashBoost();
      }
    }
    if (this.inputManager.consumeActiveSkillPressed()) {
      this.tryActivateShockwave();
    }

    // 2. Auto-target nearest alive enemy (or active Boss in combat) within dynamic effectiveAttackRange
    let nearestEnemy: { x: number; z: number } | null = PhysicsSystem.findNearestInRange(
      this.playerLogic,
      this.enemies,
      this.playerLogic.effectiveAttackRange,
      (enemy) => enemy.isAlive
    );
    const boss = this.bossLogic;
    if (boss && boss.isAlive && !boss.isInvulnerable) {
      const bossRange = this.playerLogic.effectiveAttackRange + boss.radius;
      const bossDistSq = PhysicsSystem.distanceSqXZ(
        this.playerLogic.x,
        this.playerLogic.z,
        boss.x,
        boss.z
      );
      if (bossDistSq <= bossRange * bossRange) {
        if (
          !nearestEnemy ||
          bossDistSq <
            PhysicsSystem.distanceSqXZ(
              this.playerLogic.x,
              this.playerLogic.z,
              nearestEnemy.x,
              nearestEnemy.z
            )
        ) {
          nearestEnemy = boss;
        }
      }
    }
    const hasAnyAliveEnemy =
      this.enemies.some((enemy) => enemy.isAlive) ||
      Boolean(boss && boss.isAlive && !boss.isInvulnerable);

    const prevPlayerX = this.playerLogic.x;
    const prevPlayerZ = this.playerLogic.z;
    const prevPlayerShield = this.playerLogic.currentShield;
    const playerResult = this.playerLogic.update(
      dt,
      moveVector,
      nearestEnemy,
      hasAnyAliveEnemy
    );
    if (this.playerLogic.currentShield > prevPlayerShield) {
      this.sfx.playShieldRegen();
    }

    // Swept static map obstacle resolution (blocks hull & Dash cleanly with zero rock clipping)
    if (this.mapObstacles.length > 0) {
      PhysicsSystem.resolveSweptStaticCircleObstacles(
        this.playerLogic,
        prevPlayerX,
        prevPlayerZ,
        GAME_CONFIG.mapObstacles.playerCollisionRadius,
        this.mapObstacles,
        GAME_CONFIG.mapObstacles.sweptSubstepMaxDist,
        GAME_CONFIG.mapObstacles.collisionResolutionPasses,
        GAME_CONFIG.world.arenaHalfSize
      );
    }

    if (playerResult.primaryShots.length > 0) {
      for (let i = 0; i < playerResult.primaryShots.length; i++) {
        const shot = playerResult.primaryShots[i];
        this.spawnProjectile(shot.x, shot.z, shot.dirX, shot.dirZ, shot.damage);
      }
      this.spawnPrimaryMuzzleFlash();
      this.sfx.playPrimaryCannon();
    }

    if (playerResult.electricAuraPulse) {
      this.applyElectricAuraPulse(playerResult.electricAuraPulse);
    }

    if (playerResult.laserShot) {
      this.firePiercingLaser(playerResult.laserShot);
    }

    if (playerResult.triggerMissileSalvo) {
      this.fireHomingMissileSalvo();
    }

    if (playerResult.miniMissileCount > 0) {
      this.fireMiniMissiles(
        playerResult.miniMissileCount,
        SYNERGY_CONFIG.awakenings.missileStorm.miniMissileDamageRatio,
        false,
        'missile_storm'
      );
    }

    if (playerResult.ghostLaserArmed) {
      const turretPivot = this.playerLogic.getTurretPivotXZ();
      const angle = this.playerLogic.turretAngle;
      const origin = GAME_CONFIG.upgrades.firepower1.laserMuzzleOffset;
      const fx = new RingPulseVfx(
        turretPivot.x + Math.sin(angle) * origin.forwardOffset,
        origin.heightOffset,
        turretPivot.z + Math.cos(angle) * origin.forwardOffset,
        1.55,
        SYNERGY_CONFIG.awakenings.ghostGunner.snapChargeColor,
        SYNERGY_CONFIG.awakenings.ghostGunner.snapChargeFlashDuration,
        6
      );
      this.effects.push(fx);
      this.scene.add(fx.root);
    }

    // Active Dash interactions: SPD-02 Breakthrough (Ram) & Vanguard Charger Awakening (Dash Zap + track arcs)
    if (this.playerLogic.isDashing) {
      this.resolveDashSynergyContacts();
    }

    if (playerResult.dashJustEnded) {
      this.dashHitEnemyIds.clear();
      if (this.playerLogic.synergy.hasAwakening('vanguard_charger')) {
        this.triggerVanguardDashEndBlast();
      }
    }

    if (playerResult.shockwaveTrigger) {
      this.executeShockwaveDetonation(playerResult.shockwaveTrigger);
    }

    // Update persistent 4s electric zones (Annihilation Fortress) & delayed 0.6s aftershocks (ATK-03 Breakthrough)
    this.updateStaticElectricZones(dt);
    this.updatePendingAftershocks(dt);

    // Spawn Assault 1 movement trails & Assault 2/3 dash afterimages
    this.updateMovementVFX(dt);

    // 3. Red Static Arena Zone (500-kill shrink -> Boss Warning -> Boss Entrance & Combat)
    this.updateArenaZoneAndBoss(dt);
    if (this.state !== 'PLAYING' || this.isAnyTransitioning) {
      return;
    }

    // 4. Enemy spawning (Melee + Ranged >=100 kills + Charger >=250 kills; 1.5x while zone shrinks, stops at final radius)
    this.updateEnemySpawner(dt);

    // 4. Update Enemy AI & movement (with Jungle mud slow + Desert wind drift, and spawn Ranged projectiles)
    const sepRadius = GAME_CONFIG.enemy.separationRadius;
    const enemyMudSlow = this.mapEnvironmentLogic.enemyMudSlowRatio;
    const enemyWindX = this.mapEnvironmentLogic.enemyWindVelX;
    const enemyWindZ = this.mapEnvironmentLogic.enemyWindVelZ;
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive) {
        continue;
      }
      enemy.terrainSlowRatio =
        enemyMudSlow > 0 && this.mapEnvironmentLogic.isPointInMud(enemy.x, enemy.z)
          ? enemyMudSlow
          : 0;
      const sep = PhysicsSystem.computeSeparationXZ(enemy, this.enemies, sepRadius);
      const prevRangedCharging =
        enemy instanceof RangedEnemyLogic ? enemy.isCharging : false;
      const prevChargerState =
        enemy instanceof ChargerEnemyLogic ? enemy.state : null;
      const output = enemy.update(
        dt,
        this.playerLogic.x,
        this.playerLogic.z,
        sep.x,
        sep.z
      );
      if (enemy instanceof RangedEnemyLogic && !prevRangedCharging && enemy.isCharging) {
        this.sfx.playEnemyRangedCharge();
      }
      if (enemy instanceof ChargerEnemyLogic && enemy.state !== prevChargerState) {
        if (enemy.state === 'WINDUP') {
          this.sfx.playEnemyChargerCharge();
        } else if (enemy.state === 'CHARGE') {
          this.sfx.playEnemyChargerDash();
        }
      }
      if (enemyWindX !== 0 || enemyWindZ !== 0) {
        enemy.x += enemyWindX * dt;
        enemy.z += enemyWindZ * dt;
      }
      if (this.mapObstacles.length > 0) {
        PhysicsSystem.resolveStaticCircleObstacles(
          enemy,
          enemy.radius,
          this.mapObstacles,
          GAME_CONFIG.mapObstacles.collisionResolutionPasses,
          GAME_CONFIG.world.arenaHalfSize
        );
      }
      if (output.projectileShot) {
        this.spawnEnemyProjectile(
          output.projectileShot.x,
          output.projectileShot.z,
          output.projectileShot.dirX,
          output.projectileShot.dirZ
        );
        this.sfx.playEnemyRangedShoot();
      }
    }

    // 5. Update Projectiles, Enemy Projectiles & Curved Homing Missiles
    for (let i = 0; i < this.projectiles.length; i++) {
      this.projectiles[i].update(dt);
    }

    for (let i = 0; i < this.enemyProjectiles.length; i++) {
      this.enemyProjectiles[i].update(dt);
    }

    const homingTargets =
      this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable
        ? [...this.enemies, this.bossLogic]
        : this.enemies;
    for (let i = 0; i < this.missiles.length; i++) {
      const missile = this.missiles[i];
      const expired = missile.update(dt, homingTargets);
      if (expired) {
        this.detonateMissile(missile);
      }
    }

    // 6. Resolve XZ Circle Collisions
    this.resolveCollisions();

    // 7. Update EXP Orbs using dynamic effectivePickupRadius
    this.updateExpOrbs(dt);

    // 8. Update transient visual effects & 1s fading enemy corpses
    this.updateEffects(dt);
    this.updateFadingCorpses(dt);

    // 9. Remove dead entities & sync surviving Visuals from Logic
    this.cleanupDeadEntities();
    this.syncVisuals(dt);
    this.updateCamera(dt);
    this.levelVisual.followTarget(this.playerLogic.x, this.playerLogic.z);

    // 10. Update continuous tank engine, mud squelch, map ambient, sandstorm, zone & Boss Phase 2 loops
    const isPlayerInMud =
      this.selectedMapId === 'rung-ram' && envFrame.mudTargetSpeed !== null;
    if (isPlayerInMud) {
      this.muddySfxTimer = GAME_CONFIG.visualPolish.treadMarks.muddyDurationSec;
    } else if (this.muddySfxTimer > 0) {
      this.muddySfxTimer = Math.max(0, this.muddySfxTimer - dt);
    }
    const moveMag = Math.min(1, Math.hypot(moveVector.x, moveVector.z));
    const speedRatio = this.playerLogic.isDashing
      ? 1
      : this.playerLogic.isMoving
        ? Math.max(0.35, moveMag)
        : 0;
    const distanceToZoneWallM =
      this.arenaZoneLogic.isActive && this.arenaZoneLogic.phase !== 'VICTORY'
        ? Math.max(
            0,
            this.arenaZoneLogic.currentRadius -
              Math.hypot(this.playerLogic.x, this.playerLogic.z)
          )
        : null;
    this.sfx.updateCombatLoops({
      dt,
      mapId: this.selectedMapId,
      speedRatio,
      isInMudOrMuddy:
        this.selectedMapId === 'rung-ram' &&
        (isPlayerInMud || this.muddySfxTimer > 0),
      sandstormIntensity:
        this.selectedMapId === 'sa-mac'
          ? this.mapEnvironmentLogic.sandstormIntensity
          : 0,
      distanceToZoneWallM,
      isBossPhase2: Boolean(
        this.bossLogic && this.bossLogic.isAlive && this.bossLogic.isPhase2
      ),
    });
    this.syncHUD();

    // 10. Enter UPGRADE state if the player leveled up
    if (this.pendingLevelUps > 0 && this.state === 'PLAYING') {
      this.openUpgradeModal();
    }
  }

  private updateMovementVFX(dt: number): void {
    const hullPivot = this.playerLogic.getHullPivotXZ();

    // Pooled Ground Tank Tread Marks (always active when driving, tinted muddy brown in Jungle mud for 2s)
    this.tankTrackMarksVfx.syncMudState(this.mapEnvironmentLogic.playerInMud, dt);
    if (this.playerLogic.isAlive) {
      this.tankTrackMarksVfx.setDualCoreEnabled(
        this.playerLogic.hasModule('assault_1') &&
          this.playerLogic.synergy.hasBreakthrough('bt_spd2_ram')
      );
      this.tankTrackMarksVfx.recordPlayerPosition(
        hullPivot.x,
        hullPivot.z,
        this.playerLogic.bodyAngle,
        this.playerLogic.isMoving
      );
    }

    // Assault 2/3 (`spd-02`/`spd-03`): Blue rocket-jet exhaust plumes stay anchored to `p-duoi`
    // throughout Dash + 1s sustain + 1s shrink until fully finished.
    if (this.activeDashJet) {
      if (this.activeDashJet.isFinished) {
        this.activeDashJet = null;
      } else {
        this.activeDashJet.updateTransform(
          hullPivot.x,
          hullPivot.z,
          this.playerLogic.bodyAngle
        );
        if (!this.playerLogic.isDashing) {
          this.activeDashJet.finishDash();
        }
      }
    }

    if (this.playerLogic.isDashing) {
      return;
    }

    // Assault 2 (`spd-02`): Dual rear-wheel smoke/dust puffs while driving
    if (this.playerLogic.hasModule('assault_2') && this.playerLogic.isMoving) {
      this.moveTrailTimer -= dt;
      if (this.moveTrailTimer <= 0) {
        const smokeVfx = new WheelSmokeVfx(
          hullPivot.x,
          hullPivot.z,
          this.playerLogic.bodyAngle
        );
        this.effects.push(smokeVfx);
        this.scene.add(smokeVfx.root);
        this.moveTrailTimer = GAME_CONFIG.upgrades.assault2.smokeSpawnInterval;
      }
    } else {
      this.moveTrailTimer = 0;
    }
  }

  private startDashJetThruster(): void {
    if (this.activeDashJet) {
      this.activeDashJet.forceExpire();
    }
    const hullPivot = this.playerLogic.getHullPivotXZ();
    const jet = new DashJetThrusterVfx(
      hullPivot.x,
      hullPivot.z,
      this.playerLogic.bodyAngle
    );
    this.activeDashJet = jet;
    this.effects.push(jet);
    this.scene.add(jet.root);
  }

  private spawnPrimaryMuzzleFlash(): void {
    const cfg = GAME_CONFIG.player;
    const angle = this.playerLogic.turretAngle;
    const turretPivot = this.playerLogic.getTurretPivotXZ();
    const muzzleX = turretPivot.x + Math.sin(angle) * cfg.muzzleForwardOffset;
    const muzzleZ = turretPivot.z + Math.cos(angle) * cfg.muzzleForwardOffset;

    const flash = new MuzzleFlashVfx(
      muzzleX,
      cfg.muzzleHeight,
      muzzleZ,
      angle,
      this.playerLogic.isRapidAssaultActive
    );
    this.effects.push(flash);
    this.scene.add(flash.root);
  }

  private applyElectricAuraPulse(pulse: ElectricAuraPulse): void {
    const chainCfg = SYNERGY_CONFIG.breakthroughs.def3Chain;
    const hitThisPulse: BaseEnemyLogic[] = [];
    const hitIds = new Set<number>();

    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive) {
        continue;
      }
      const hitRadius = pulse.radius + enemy.radius;
      if (
        PhysicsSystem.distanceSqXZ(pulse.x, pulse.z, enemy.x, enemy.z) <=
        hitRadius * hitRadius
      ) {
        if (pulse.applySlow) {
          enemy.applySlow(chainCfg.slowRatio, chainCfg.slowDuration);
        }
        hitThisPulse.push(enemy);
        hitIds.add(enemy.id);
        const killed = this.damageEnemy(enemy, pulse.damage);
        if (killed) {
          this.handleEnemyKilled(enemy);
        }
      }
    }

    if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
      const hitRadius = pulse.radius + this.bossLogic.radius;
      if (
        PhysicsSystem.distanceSqXZ(pulse.x, pulse.z, this.bossLogic.x, this.bossLogic.z) <=
        hitRadius * hitRadius
      ) {
        this.damageBoss(pulse.damage);
        this.sfx.playElectricZap();
      }
    }
    if (hitThisPulse.length > 0) {
      this.sfx.playElectricZap();
    }

    // DEF-03 Breakthrough (Sét Lan Truyền): full gameplay chain damage/slow, capped & 25% thinner visual arcs
    if (pulse.chainTargets > 0 && hitThisPulse.length > 0) {
      const auraEvo = GAME_CONFIG.vfxEvolution.electricAura;
      const chainArcs: ArcSegment3D[] = [];
      const chainDamage = pulse.damage * chainCfg.chainDamageRatio;
      const chainRadiusSq = chainCfg.chainRadius * chainCfg.chainRadius;
      let slowSparkCount = 0;

      for (let i = 0; i < hitThisPulse.length; i++) {
        const source = hitThisPulse[i];
        if (source.isAlive && slowSparkCount < auraEvo.maxSlowSparksPerPulse) {
          slowSparkCount += 1;
          const slowFx = new EnemySlowSparksVfx(source.x, source.z);
          this.effects.push(slowFx);
          this.scene.add(slowFx.root);
        }

        let chained = 0;
        let linkedTankToSource = false;
        for (let j = 0; j < this.enemies.length && chained < pulse.chainTargets; j++) {
          const cand = this.enemies[j];
          if (!cand.isAlive || cand.id === source.id || hitIds.has(cand.id)) {
            continue;
          }
          if (
            PhysicsSystem.distanceSqXZ(source.x, source.z, cand.x, cand.z) <=
            chainRadiusSq
          ) {
            chained += 1;
            hitIds.add(cand.id);
            cand.applySlow(chainCfg.slowRatio, chainCfg.slowDuration);
            if (chainArcs.length < auraEvo.maxChainArcsPerPulse) {
              if (!linkedTankToSource) {
                linkedTankToSource = true;
                chainArcs.push({
                  ax: pulse.x,
                  ay: 0.9,
                  az: pulse.z,
                  bx: source.x,
                  by: 0.72,
                  bz: source.z,
                });
              }
              if (chainArcs.length < auraEvo.maxChainArcsPerPulse) {
                chainArcs.push({
                  ax: source.x,
                  ay: 0.72,
                  az: source.z,
                  bx: cand.x,
                  by: 0.72,
                  bz: cand.z,
                });
              }
            }
            if (slowSparkCount < auraEvo.maxSlowSparksPerPulse) {
              slowSparkCount += 1;
              const slowFx = new EnemySlowSparksVfx(cand.x, cand.z);
              this.effects.push(slowFx);
              this.scene.add(slowFx.root);
            }
            const killed = this.damageEnemy(cand, chainDamage);
            if (killed) {
              this.handleEnemyKilled(cand);
            }
          }
        }
      }

      if (chainArcs.length > 0) {
        const arcFx = new ElectricArcBurstVfx(
          chainArcs,
          auraEvo.chainArcColor,
          auraEvo.chainArcDuration,
          auraEvo.chainCoreHalfWidth,
          auraEvo.chainSheathHalfWidth
        );
        this.effects.push(arcFx);
        this.scene.add(arcFx.root);
      }
    }
  }

  private firePiercingLaser(laser: LaserFireRequest): void {
    const laserDurationSec = GAME_CONFIG.USE_EXPERIMENTAL_LASER_VFX
      ? 0.48
      : GAME_CONFIG.upgrades.firepower1.visualDuration;
    this.sfx.playLaserFire(laserDurationSec);
    const endX = laser.startX + laser.dirX * laser.length;
    const endZ = laser.startZ + laser.dirZ * laser.length;

    const beamVisual = GAME_CONFIG.USE_EXPERIMENTAL_LASER_VFX
      ? new ExperimentalLaserVisual(
          laser.startX,
          laser.startZ,
          laser.dirX,
          laser.dirZ,
          laser.length,
          laser.halfWidth,
          laser.isGhostEnhanced,
          laser.hasOverheat
        )
      : new LaserBeamVisual(
          laser.startX,
          laser.startZ,
          laser.dirX,
          laser.dirZ,
          laser.length,
          laser.halfWidth,
          laser.isGhostEnhanced,
          laser.hasOverheat
        );
    this.effects.push(beamVisual);
    this.scene.add(beamVisual.root);

    // Subtle camera shake on Laser fire
    const shake = GAME_CONFIG.camera.shake;
    this.triggerCameraShake(
      shake.laserFireIntensity * (laser.isGhostEnhanced ? 1.25 : 1),
      shake.laserFireDuration
    );

    const overheatCfg = SYNERGY_CONFIG.breakthroughs.atk1Overheat;
    let directHits = 0;
    let miniBlastVfxSpawned = 0;
    const miniBlastCenters: Array<{ x: number; z: number }> = [];

    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive) {
        continue;
      }
      if (
        PhysicsSystem.circleIntersectsSegmentXZ(
          enemy,
          laser.startX,
          laser.startZ,
          endX,
          endZ,
          laser.halfWidth
        )
      ) {
        directHits += 1;
        if (laser.hasOverheat) {
          miniBlastCenters.push({ x: enemy.x, z: enemy.z });
        }
        const killed = this.damageEnemy(enemy, laser.damage);
        if (killed) {
          this.handleEnemyKilled(enemy);
        }
      }
    }

    if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
      if (
        PhysicsSystem.circleIntersectsSegmentXZ(
          this.bossLogic,
          laser.startX,
          laser.startZ,
          endX,
          endZ,
          laser.halfWidth
        )
      ) {
        directHits += 1;
        this.damageBoss(laser.damage);
      }
    }

    // ATK-01 Breakthrough (Laser Quá Nhiệt): straight backward yellow-orange hit sparks + small blast (throttled)
    if (laser.hasOverheat && miniBlastCenters.length > 0) {
      const miniDamage = laser.damage * overheatCfg.miniBlastDamageRatio;
      const miniRadius =
        overheatCfg.miniBlastRadius * this.playerLogic.aoeRadiusMultiplier;
      const maxHitSparks = GAME_CONFIG.vfxEvolution.laser.hitSparkMaxPerBeam;
      let hitSparksSpawned = 0;

      for (let c = 0; c < miniBlastCenters.length; c++) {
        const pos = miniBlastCenters[c];
        if (hitSparksSpawned < maxHitSparks) {
          hitSparksSpawned += 1;
          const sparkFx = new LaserHitSparksVfx(
            pos.x,
            pos.z,
            laser.dirX,
            laser.dirZ
          );
          this.effects.push(sparkFx);
          this.scene.add(sparkFx.root);
        }
        if (miniBlastVfxSpawned < overheatCfg.maxVfxPerBeam) {
          miniBlastVfxSpawned += 1;
          const blastFx = new Impact2Vfx(
            pos.x,
            pos.z,
            miniRadius * overheatCfg.vfxScale * 2.1
          );
          this.effects.push(blastFx);
          this.scene.add(blastFx.root);
        }
        for (let e = 0; e < this.enemies.length; e++) {
          const other = this.enemies[e];
          if (!other.isAlive) {
            continue;
          }
          const hitR = miniRadius + other.radius;
          if (
            PhysicsSystem.distanceSqXZ(pos.x, pos.z, other.x, other.z) <=
            hitR * hitR
          ) {
            const killed = this.damageEnemy(other, miniDamage);
            if (killed) {
              this.handleEnemyKilled(other);
            }
          }
        }
      }
    }

    // Barrel Overload Circuit: Laser hitting >= 3 enemies cuts missile cooldown by 1.5s
    if (this.playerLogic.onLaserHitEnemies(directHits)) {
      this.spawnPlayerRingPulse(0xf97316, 2.2);
      this.hud.showFloatingCallout('-1.5s CD', '#fdba74');
    }
  }

  private fireHomingMissileSalvo(): void {
    const cfg = GAME_CONFIG.upgrades.firepower2;
    const originCfg = cfg.launchOrigin;
    const turretPivot = this.playerLogic.getTurretPivotXZ();
    const missileCount = this.playerLogic.effectiveMissileCount;
    const missilePool =
      this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable
        ? [...this.enemies, this.bossLogic]
        : this.enemies;
    const targets = PhysicsSystem.findKNearest(
      this.playerLogic,
      missilePool,
      missileCount,
      (enemy) => enemy.isAlive
    );

    if (targets.length === 0) {
      return;
    }
    this.sfx.playMissileLaunch(true);

    // Subtle camera shake when launching missile salvo
    const shake = GAME_CONFIG.camera.shake;
    this.triggerCameraShake(shake.missileLaunchIntensity, shake.missileLaunchDuration);
    this.sfx.playMissileLaunch(false);

    const baseAngle = this.playerLogic.turretAngle;
    const forwardX = Math.sin(baseAngle);
    const forwardZ = Math.cos(baseAngle);
    const rightX = Math.cos(baseAngle);
    const rightZ = -Math.sin(baseAngle);

    // Top-barrel pod origin on `p-tren`
    const podX =
      turretPivot.x +
      forwardX * originCfg.forwardOffset +
      rightX * originCfg.sideOffset;
    const podZ =
      turretPivot.z +
      forwardZ * originCfg.forwardOffset +
      rightZ * originCfg.sideOffset;

    // Compact ignition mini-explosion VFX at the top-barrel missile launcher
    const launchVfx = new MissileLaunchVfx(
      podX,
      originCfg.heightOffset,
      podZ,
      baseAngle
    );
    this.effects.push(launchVfx);
    this.scene.add(launchVfx.root);

    const hasSalvoBt = this.playerLogic.synergy.hasBreakthrough('bt_atk2_salvo');
    if (hasSalvoBt) {
      const sidePuffs = new MissileSidePuffsVfx(
        turretPivot.x,
        originCfg.heightOffset,
        turretPivot.z,
        baseAngle
      );
      this.effects.push(sidePuffs);
      this.scene.add(sidePuffs.root);
    }

    const damage = cfg.damage * this.playerLogic.damageMultiplier;
    const halfSpreadIndex = (missileCount - 1) / 2;
    const stepAngle =
      missileCount > 1 ? cfg.launchSpreadRad / (missileCount - 1) : 0;

    for (let i = 0; i < missileCount; i++) {
      const target = targets[i % targets.length];
      const launchAngle = baseAngle + (i - halfSpreadIndex) * stepAngle;
      const weaveDir = i % 2 === 0 ? 1 : -1;
      const lateralPodOffset = (i - halfSpreadIndex) * 0.1;

      const spawnX = podX + rightX * lateralPodOffset;
      const spawnZ = podZ + rightZ * lateralPodOffset;

      const id = this.nextEntityId++;
      const missileLogic = new MissileLogic(
        id,
        spawnX,
        spawnZ,
        launchAngle,
        target.id,
        damage,
        weaveDir,
        this.playerLogic.aoeRadiusMultiplier
      );
      const missileVisual = new MissileVisual(
        this.assetLoader,
        hasSalvoBt ? 'breakthrough' : 'default'
      );
      missileVisual.syncFromLogic(missileLogic, 0);

      this.missiles.push(missileLogic);
      this.missileVisuals.set(id, missileVisual);
      this.scene.add(missileVisual.root);
    }
  }

  /**
   * Launches compact homing mini-missiles for Missile Storm Awakening, Thunder Retaliation, & Battlefield Recycle.
   */
  private fireMiniMissiles(
    count: number,
    damageRatio: number,
    radialSpread = false,
    variant: MissileVisualVariant = 'default'
  ): void {
    const cfg = GAME_CONFIG.upgrades.firepower2;
    const miniPool =
      this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable
        ? [...this.enemies, this.bossLogic]
        : this.enemies;
    const targets = PhysicsSystem.findKNearest(
      this.playerLogic,
      miniPool,
      count,
      (enemy) => enemy.isAlive
    );
    if (targets.length === 0) {
      return;
    }
    this.sfx.playMissileLaunch(true);

    const damage = cfg.damage * damageRatio * this.playerLogic.damageMultiplier;
    const origin = this.playerLogic.getTurretPivotXZ();

    for (let i = 0; i < count; i++) {
      const target = targets[i % targets.length];
      const launchAngle = radialSpread
        ? (i / Math.max(1, count)) * Math.PI * 2
        : Math.atan2(target.x - origin.x, target.z - origin.z) +
          (Math.random() - 0.5) * 0.5;
      const id = this.nextEntityId++;
      const missileLogic = new MissileLogic(
        id,
        origin.x + Math.sin(launchAngle) * 0.75,
        origin.z + Math.cos(launchAngle) * 0.75,
        launchAngle,
        target.id,
        damage,
        i % 2 === 0 ? 1 : -1,
        this.playerLogic.aoeRadiusMultiplier
      );
      const missileVisual = new MissileVisual(this.assetLoader, variant);
      missileVisual.root.scale.setScalar(radialSpread ? 1 : 0.78);
      missileVisual.syncFromLogic(missileLogic, 0);

      this.missiles.push(missileLogic);
      this.missileVisuals.set(id, missileVisual);
      this.scene.add(missileVisual.root);
    }
  }

  private detonateMissile(missile: MissileLogic): void {
    const blastVisual = new Impact2Vfx(
      missile.x,
      missile.z,
      missile.explosionRadius
    );
    this.effects.push(blastVisual);
    this.scene.add(blastVisual.root);
    this.scorchMarksVfx.spawn(missile.x, missile.z, missile.explosionRadius);
    this.sfx.playMissileExplode();

    const visual = this.missileVisuals.get(missile.id);
    const missileEvo = GAME_CONFIG.vfxEvolution.missile;
    if (visual?.variant === 'breakthrough') {
      const ringFx = new FlatFireRingVfx(
        missile.x,
        missile.z,
        missileEvo.flatRingRadius,
        missileEvo.defaultRingColor
      );
      this.effects.push(ringFx);
      this.scene.add(ringFx.root);
    } else if (visual?.variant === 'missile_storm') {
      const ringFx = new FlatFireRingVfx(
        missile.x,
        missile.z,
        missileEvo.flatRingRadius,
        missileEvo.emeraldColor
      );
      this.effects.push(ringFx);
      this.scene.add(ringFx.root);
    }

    const kbMult = this.mapEnvironmentLogic.knockbackMult;
    const blastPush = GAME_CONFIG.mapEnvironment.knockback.missileBlastEnemyImpulse * kbMult;
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive) {
        continue;
      }
      const hitRadius = missile.explosionRadius + enemy.radius;
      const distSq = PhysicsSystem.distanceSqXZ(missile.x, missile.z, enemy.x, enemy.z);
      if (distSq <= hitRadius * hitRadius) {
        const killed = this.damageEnemy(enemy, missile.damage);
        if (killed) {
          this.handleEnemyKilled(enemy);
        } else if (blastPush > 0) {
          const dist = Math.sqrt(distSq) || 1;
          enemy.applyKnockback(
            ((enemy.x - missile.x) / dist) * blastPush,
            ((enemy.z - missile.z) / dist) * blastPush
          );
        }
      }
    }

    if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
      const hitRadius = missile.explosionRadius + this.bossLogic.radius;
      if (
        PhysicsSystem.distanceSqXZ(
          missile.x,
          missile.z,
          this.bossLogic.x,
          this.bossLogic.z
        ) <=
        hitRadius * hitRadius
      ) {
        this.damageBoss(missile.damage);
      }
    }
  }

  private tryActivateShockwave(): void {
    if (this.state !== 'PLAYING' || this.isAnyTransitioning) {
      return;
    }

    const startedCharge = this.playerLogic.tryTriggerActiveSkill();
    if (!startedCharge) {
      return;
    }
    this.sfx.playShockwaveCharge(GAME_CONFIG.upgrades.firepower3.chargeDuration);

    if (this.activeDashJet) {
      this.activeDashJet.forceExpire();
      this.activeDashJet = null;
    }
    this.syncHUD();
  }

  private executeShockwaveDetonation(shockwave: ShockwaveRequest): void {
    const explosionVisual = new Impact1Vfx(
      shockwave.x,
      shockwave.z,
      shockwave.radius
    );
    this.effects.push(explosionVisual);
    this.scene.add(explosionVisual.root);

    const shake = GAME_CONFIG.camera.shake;
    this.triggerCameraShake(shake.shockwaveIntensity, shake.shockwaveDuration);
    this.sfx.playShockwaveDetonate();

    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive) {
        continue;
      }
      const hitRadius = shockwave.radius + enemy.radius;
      if (
        PhysicsSystem.distanceSqXZ(shockwave.x, shockwave.z, enemy.x, enemy.z) <=
        hitRadius * hitRadius
      ) {
        if (this.instantKillEnemy(enemy)) {
          this.handleEnemyKilled(enemy);
        }
      }
    }

    // Shockwave deals heavy burst damage to Boss instead of instant-killing it
    if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
      const hitRadius = shockwave.radius + this.bossLogic.radius;
      if (
        PhysicsSystem.distanceSqXZ(
          shockwave.x,
          shockwave.z,
          this.bossLogic.x,
          this.bossLogic.z
        ) <=
        hitRadius * hitRadius
      ) {
        this.damageBoss(260 * this.playerLogic.damageMultiplier);
      }
    }

    // Annihilation Fortress Awakening: leave a 4s stationary electric zone at blast center
    if (this.playerLogic.synergy.hasAwakening('annihilation_fortress')) {
      const zoneCfg = SYNERGY_CONFIG.awakenings.annihilationFortress;
      const zone = new StaticElectricZoneVfx(
        shockwave.x,
        shockwave.z,
        shockwave.radius * zoneCfg.zoneRadiusRatio,
        zoneCfg.zoneDuration,
        zoneCfg.zoneDps * this.playerLogic.damageMultiplier
      );
      this.staticElectricZones.push(zone);
      this.scene.add(zone.root);
    }

    // ATK-03 Breakthrough (Dư Chấn Kép): schedule 2nd explosion +0.6s later, 1.25x radius, 50% damage
    if (this.playerLogic.synergy.hasBreakthrough('bt_atk3_aftershock')) {
      const afterCfg = SYNERGY_CONFIG.breakthroughs.atk3Aftershock;
      this.pendingAftershocks.push({
        x: shockwave.x,
        z: shockwave.z,
        radius: shockwave.radius * afterCfg.radiusMultiplier,
        damage: afterCfg.baseDamage * this.playerLogic.damageMultiplier,
        remaining: afterCfg.delay,
      });
    }

    this.cleanupDeadEntities();
    this.syncHUD();
  }

  private updateStaticElectricZones(dt: number): void {
    if (this.staticElectricZones.length === 0) {
      return;
    }
    const tickInterval = SYNERGY_CONFIG.awakenings.annihilationFortress.zoneTickInterval;
    const surviving: StaticElectricZoneVfx[] = [];

    for (let z = 0; z < this.staticElectricZones.length; z++) {
      const zone = this.staticElectricZones[z];
      const targets: BaseEnemyLogic[] = [];
      for (let i = 0; i < this.enemies.length; i++) {
        const enemy = this.enemies[i];
        if (!enemy.isAlive) {
          continue;
        }
        const hitR = zone.radius + enemy.radius;
        if (
          PhysicsSystem.distanceSqXZ(zone.centerX, zone.centerZ, enemy.x, enemy.z) <=
          hitR * hitR
        ) {
          targets.push(enemy);
        }
      }

      const shouldDealDamage = zone.step(dt, targets);
      if (shouldDealDamage) {
        const tickDmg = zone.dps * tickInterval;
        for (let i = 0; i < targets.length; i++) {
          if (this.damageEnemy(targets[i], tickDmg)) {
            this.handleEnemyKilled(targets[i]);
          }
        }
        if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
          const hitR = zone.radius + this.bossLogic.radius;
          if (
            PhysicsSystem.distanceSqXZ(
              zone.centerX,
              zone.centerZ,
              this.bossLogic.x,
              this.bossLogic.z
            ) <=
            hitR * hitR
          ) {
            this.damageBoss(tickDmg);
          }
        }
      }

      if (zone.isFinished) {
        this.scene.remove(zone.root);
        zone.dispose();
      } else {
        surviving.push(zone);
      }
    }

    this.staticElectricZones = surviving;
  }

  private updatePendingAftershocks(dt: number): void {
    if (this.pendingAftershocks.length === 0) {
      return;
    }
    const afterCfg = SYNERGY_CONFIG.breakthroughs.atk3Aftershock;
    const remainingList: PendingAftershock[] = [];

    for (let i = 0; i < this.pendingAftershocks.length; i++) {
      const shock = this.pendingAftershocks[i];
      shock.remaining -= dt;
      if (shock.remaining > 0) {
        remainingList.push(shock);
        continue;
      }

      const fx = new AftershockWaveVfx(shock.x, shock.z, shock.radius);
      this.effects.push(fx);
      this.scene.add(fx.root);
      this.triggerCameraShake(afterCfg.shakeIntensity, afterCfg.shakeDuration);

      for (let e = 0; e < this.enemies.length; e++) {
        const enemy = this.enemies[e];
        if (!enemy.isAlive) {
          continue;
        }
        const hitR = shock.radius + enemy.radius;
        if (
          PhysicsSystem.distanceSqXZ(shock.x, shock.z, enemy.x, enemy.z) <=
          hitR * hitR
        ) {
          if (this.damageEnemy(enemy, shock.damage)) {
            this.handleEnemyKilled(enemy);
          }
        }
      }

      if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
        const hitR = shock.radius + this.bossLogic.radius;
        if (
          PhysicsSystem.distanceSqXZ(
            shock.x,
            shock.z,
            this.bossLogic.x,
            this.bossLogic.z
          ) <=
          hitR * hitR
        ) {
          this.damageBoss(shock.damage);
        }
      }
    }

    this.pendingAftershocks = remainingList;
  }

  private resolveDashSynergyContacts(): void {
    const hasRam = this.playerLogic.synergy.hasBreakthrough('bt_spd2_ram');
    const hasVanguard = this.playerLogic.synergy.hasAwakening('vanguard_charger');
    if (!hasRam && !hasVanguard) {
      return;
    }

    const ramCfg = SYNERGY_CONFIG.breakthroughs.spd2Ram;
    const vanCfg = SYNERGY_CONFIG.awakenings.vanguardCharger;
    const px = this.playerLogic.x;
    const pz = this.playerLogic.z;
    const zapArcs: ArcSegment3D[] = [];

    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive || this.dashHitEnemyIds.has(enemy.id)) {
        continue;
      }

      const distSq = PhysicsSystem.distanceSqXZ(px, pz, enemy.x, enemy.z);
      let touched = false;

      if (hasRam) {
        const ramR = ramCfg.ramRadius + enemy.radius;
        if (distSq <= ramR * ramR) {
          touched = true;
          const dist = Math.sqrt(distSq) || 1;
          const nx = (enemy.x - px) / dist;
          const nz = (enemy.z - pz) / dist;
          const kbDist =
            ramCfg.knockbackDistance * this.mapEnvironmentLogic.knockbackMult;
          enemy.applyKnockback(nx * kbDist, nz * kbDist);
          const ramSparks = new DashRamSparksVfx(
            enemy.x,
            enemy.z,
            this.playerLogic.bodyAngle
          );
          this.effects.push(ramSparks);
          this.scene.add(ramSparks.root);
          if (this.damageEnemy(enemy, ramCfg.ramDamage * this.playerLogic.damageMultiplier)) {
            this.handleEnemyKilled(enemy);
          }
        }
      }

      if (hasVanguard && enemy.isAlive) {
        const zapR = vanCfg.dashZapRadius + enemy.radius;
        if (distSq <= zapR * zapR) {
          touched = true;
          zapArcs.push({
            ax: px,
            ay: 0.9,
            az: pz,
            bx: enemy.x,
            by: 0.72,
            bz: enemy.z,
          });
          if (this.damageEnemy(enemy, vanCfg.dashZapDamage * this.playerLogic.damageMultiplier)) {
            this.handleEnemyKilled(enemy);
          }
        }
      }

      if (touched) {
        this.dashHitEnemyIds.add(enemy.id);
      }
    }

    if (hasVanguard && Math.random() < 0.45) {
      const yaw = this.playerLogic.bodyAngle;
      const backX = -Math.sin(yaw);
      const backZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      for (let side = -1; side <= 1; side += 2) {
        const sx = px + rightX * side * 0.65 + backX * 0.4;
        const sz = pz + rightZ * side * 0.65 + backZ * 0.4;
        zapArcs.push({
          ax: sx,
          ay: 0.08,
          az: sz,
          bx: sx + backX * 1.45,
          by: 0.08,
          bz: sz + backZ * 1.45,
        });
      }
    }

    if (zapArcs.length > 0) {
      const arcFx = new ElectricArcBurstVfx(zapArcs, vanCfg.zapColor, 0.2, 0.036, 0.09);
      this.effects.push(arcFx);
      this.scene.add(arcFx.root);
    }
  }

  private triggerVanguardDashEndBlast(): void {
    const vanCfg = SYNERGY_CONFIG.awakenings.vanguardCharger;
    const px = this.playerLogic.x;
    const pz = this.playerLogic.z;
    const blastFx = new VanguardDashEndBlastVfx(px, pz);
    this.effects.push(blastFx);
    this.scene.add(blastFx.root);

    const arcs: ArcSegment3D[] = [];
    const blastRadius = vanCfg.endBlastRadius * this.playerLogic.aoeRadiusMultiplier;
    const kbDist = vanCfg.endBlastKnockback * this.mapEnvironmentLogic.knockbackMult;
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.isAlive) {
        continue;
      }
      const hitR = blastRadius + enemy.radius;
      const distSq = PhysicsSystem.distanceSqXZ(px, pz, enemy.x, enemy.z);
      if (distSq <= hitR * hitR) {
        const dist = Math.sqrt(distSq) || 1;
        enemy.applyKnockback(
          ((enemy.x - px) / dist) * kbDist,
          ((enemy.z - pz) / dist) * kbDist
        );
        if (arcs.length < 10) {
          arcs.push({
            ax: px,
            ay: 0.85,
            az: pz,
            bx: enemy.x,
            by: 0.7,
            bz: enemy.z,
          });
        }
        if (this.damageEnemy(enemy, vanCfg.endBlastDamage * this.playerLogic.damageMultiplier)) {
          this.handleEnemyKilled(enemy);
        }
      }
    }

    if (arcs.length > 0) {
      const arcFx = new ElectricArcBurstVfx(arcs, vanCfg.zapColor, 0.22, 0.038, 0.095);
      this.effects.push(arcFx);
      this.scene.add(arcFx.root);
    }
  }

  private spawnPlayerRingPulse(colorHex: number, radius = 2.4, particles = 0): void {
    const fx = new RingPulseVfx(
      this.playerLogic.x,
      0.08,
      this.playerLogic.z,
      radius,
      colorHex,
      0.32,
      particles
    );
    this.effects.push(fx);
    this.scene.add(fx.root);
  }

  private handlePlayerDamageOutcome(outcome: DamageOutcome): void {
    if (!outcome.tookDamage) {
      return;
    }

    // Immediate Camera Screen Shake whenever Player loses Virtual Shield or real HP
    const shakeCfg = GAME_CONFIG.camera.shake;
    if (outcome.lostHp) {
      this.triggerCameraShake(
        shakeCfg.playerHpHitIntensity,
        shakeCfg.playerHpHitDuration
      );
      this.sfx.playHullHit();
    } else if (outcome.brokeShield) {
      this.triggerCameraShake(
        shakeCfg.playerShieldHitIntensity,
        shakeCfg.playerShieldHitDuration
      );
      if (this.playerLogic.currentShield <= 0) {
        this.sfx.playShieldShatter();
      } else {
        this.sfx.playShieldAbsorb();
      }
    }

    if (!this.playerLogic.isAlive) {
      return;
    }

    const px = this.playerLogic.x;
    const pz = this.playerLogic.z;

    if (outcome.brokeShield) {
      // DEF-02 Shield Hit Dome: wireframe icosahedron flashes for 0.2s if shield still absorbs (> 0 remaining)
      if (this.playerLogic.currentShield > 0) {
        const domeFx = new ShieldHitDomeVfx(px, pz);
        this.effects.push(domeFx);
        this.scene.add(domeFx.root);
      }

      // DEF-02 Breakthrough (Xung Phá Vỡ): tumbling triangular glass shards + crisp push ring + knockback
      if (this.playerLogic.synergy.hasBreakthrough('bt_def2_shatter')) {
        const shatterCfg = SYNERGY_CONFIG.breakthroughs.def2Shatter;
        const shardFx = new ShieldShatterShardsVfx(px, pz, shatterCfg.pushRadius);
        this.effects.push(shardFx);
        this.scene.add(shardFx.root);
        const shatterKb =
          shatterCfg.pushDistance * this.mapEnvironmentLogic.knockbackMult;
        for (let i = 0; i < this.enemies.length; i++) {
          const enemy = this.enemies[i];
          if (!enemy.isAlive) {
            continue;
          }
          const hitR = shatterCfg.pushRadius + enemy.radius;
          const distSq = PhysicsSystem.distanceSqXZ(px, pz, enemy.x, enemy.z);
          if (distSq <= hitR * hitR) {
            const dist = Math.sqrt(distSq) || 1;
            enemy.applyKnockback(
              ((enemy.x - px) / dist) * shatterKb,
              ((enemy.z - pz) / dist) * shatterKb
            );
          }
        }
      }

      // Thunder Retaliation Awakening (Lôi Thần Phản Kích): 5 electric-wrapped radial missiles + 2x aura lightning shock
      if (this.playerLogic.synergy.hasAwakening('thunder_retaliation')) {
        const retCfg = SYNERGY_CONFIG.awakenings.thunderRetaliation;
        this.fireMiniMissiles(retCfg.missileCount, 1.0, true, 'thunder_retaliation');

        const auraRadius = this.playerLogic.effectiveAuraRadius;
        const burstDmg =
          this.playerLogic.effectiveAuraDps *
          this.playerLogic.damageMultiplier *
          retCfg.auraDamageMultiplier;
        const arcs: ArcSegment3D[] = [];

        for (let i = 0; i < this.enemies.length; i++) {
          const enemy = this.enemies[i];
          if (!enemy.isAlive) {
            continue;
          }
          const hitR = auraRadius + enemy.radius;
          if (PhysicsSystem.distanceSqXZ(px, pz, enemy.x, enemy.z) <= hitR * hitR) {
            if (arcs.length < 6) {
              arcs.push({
                ax: px,
                ay: 0.95,
                az: pz,
                bx: enemy.x,
                by: 0.72,
                bz: enemy.z,
              });
            }
            if (this.damageEnemy(enemy, burstDmg)) {
              this.handleEnemyKilled(enemy);
            }
          }
        }

        this.spawnPlayerRingPulse(0x38bdf8, auraRadius * 0.55, 10);
        if (arcs.length > 0) {
          const arcFx = new ElectricArcBurstVfx(arcs, 0x38bdf8, 0.22, 0.033, 0.082);
          this.effects.push(arcFx);
          this.scene.add(arcFx.root);
        }
      }
    }

    if (outcome.triggeredInstantReflex) {
      this.spawnPlayerRingPulse(0xf43f5e, 2.8, 8);
      this.hud.showFloatingCallout('-50% CD • +30% TỐC', '#fda4af');
    }
  }

  private updateArenaZoneAndBoss(dt: number): void {
    let aliveNormalCount = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].isAlive) {
        aliveNormalCount += 1;
      }
    }

    const zoneRes = this.arenaZoneLogic.update(
      dt,
      this.kills,
      aliveNormalCount,
      this.playerLogic.x,
      this.playerLogic.z
    );

    if (zoneRes.enteredShrinking) {
      this.hud.showZoneShrinkAlert(GAME_CONFIG.zoneShrinkAlert.durationSec);
      this.sfx.playZoneAlarm(2);
    }

    if (zoneRes.enteredBossWarning) {
      this.bossUI.showWarningBanner();
      this.triggerCameraShake(0.45, 0.35);
      this.sfx.playZoneAlarm(3);
    }

    // Authoritative per-frame sync so the 3.0s Warning Banner is always visibly rendered
    this.bossUI.syncWarningBanner(this.arenaZoneLogic.phase === 'BOSS_WARNING');

    if (zoneRes.bossWarningFinished) {
      this.bossUI.hideWarningBanner();
      this.spawnBoss();
    }

    // Outside-zone true HP damage tick (1 HP/sec + camera shake + HUD crimson edge flash)
    if (zoneRes.zoneDamageTicks > 0 && this.playerLogic.isAlive) {
      const outcome = this.playerLogic.takeZoneDamage(
        zoneRes.zoneDamageTicks * GAME_CONFIG.arenaZone.outsideDamagePerTick
      );
      if (outcome.tookDamage) {
        const shakeCfg = GAME_CONFIG.camera.shake;
        this.triggerCameraShake(
          shakeCfg.zoneTickIntensity,
          shakeCfg.zoneTickDuration
        );
        this.bossUI.triggerZoneDamageFlash();
        if (!this.playerLogic.isAlive) {
          this.triggerGameOver();
          return;
        }
      }
    }

    // Update active Boss-01 AI, all 4 signature attacks, and bulletproof DYING -> VICTORY flow
    const boss = this.bossLogic;
    if (boss) {
      const prevPhase2 = boss.isPhase2;
      const bossOut = boss.update(
        dt,
        this.playerLogic,
        this.playerLogic.effectiveMoveSpeed
      );

      if (!prevPhase2 && boss.isPhase2) {
        this.sfx.playBossPhase2Activate();
      }
      for (let a = 0; a < boss.activeAttacks.length; a++) {
        const slot = boss.activeAttacks[a];
        if (slot.stage === 'CHARGING' && !this.seenBossAttackSlots.has(slot)) {
          this.seenBossAttackSlots.add(slot);
          this.sfx.playBossTelegraph(slot.total);
        }
      }

      if (bossOut.enteredCombat) {
        this.arenaZoneLogic.setPhase('BOSS_FIGHT');
        this.bossUI.updateBossHealth(boss.hp, boss.maxHp, true);
      }

      if (boss.phase === 'DYING') {
        this.arenaZoneLogic.setPhase('BOSS_DYING');
      }

      for (let i = 0; i < bossOut.shakes.length; i++) {
        const s = bossOut.shakes[i];
        this.triggerCameraShake(s.intensity, s.duration);
      }
      if (bossOut.bursts.length > 0) {
        this.pendingBossBursts.push(...bossOut.bursts);
        for (let b = 0; b < bossOut.bursts.length; b++) {
          const burst = bossOut.bursts[b];
          this.sfx.playBossAttackBurst(burst.kind);
          if (
            burst.kind === 'artillery_impact' ||
            burst.kind === 'carpet_burst'
          ) {
            this.scorchMarksVfx.spawn(burst.x, burst.z, burst.radius);
          }
        }
      }

      // Boss crushes or blasts inner playable obstacles on contact or attack hit (never outer border)
      if (boss.phase !== 'DEAD' && this.mapObstacles.length > 0) {
        this.resolveBossObstacleDestruction(boss, bossOut.bursts);
      }

      if (bossOut.playerDamagedBy > 0 && this.playerLogic.isAlive) {
        const outcome = this.playerLogic.takeDamage(bossOut.playerDamagedBy);
        this.handlePlayerDamageOutcome(outcome);
        if (outcome.tookDamage) {
          // Apply knockback away from Boss explosion or Boss center (amplified on Moon, -50% on m-bac)
          let srcX = boss.x;
          let srcZ = boss.z;
          for (let b = 0; b < bossOut.bursts.length; b++) {
            const burst = bossOut.bursts[b];
            if (
              burst.kind === 'missile_explode' ||
              burst.kind === 'artillery_impact' ||
              burst.kind === 'carpet_burst'
            ) {
              srcX = burst.x;
              srcZ = burst.z;
              break;
            }
          }
          this.playerLogic.applyKnockbackImpulse(
            this.playerLogic.x - srcX,
            this.playerLogic.z - srcZ,
            GAME_CONFIG.mapEnvironment.knockback.bossExplosionPlayerImpulse,
            this.mapEnvironmentLogic.knockbackMult
          );
        }
        if (!this.playerLogic.isAlive) {
          this.triggerGameOver();
          return;
        }
      }

      const showBar = boss.isInCombat || (boss.phase === 'DYING' && !boss.hideModel);
      this.bossUI.updateBossHealth(boss.hp, boss.maxHp, showBar);

      if (bossOut.victoryTriggered) {
        this.arenaZoneLogic.setPhase('VICTORY');
        this.bossUI.updateBossHealth(0, boss.maxHp, false);
        // Sync final visual state cleanly before leaving PLAYING loop
        this.bossVisual?.syncFromLogic(boss, dt);
        this.bossAttackVfx.syncFromLogic(boss, this.pendingBossBursts, dt);
        this.pendingBossBursts.length = 0;
        this.triggerVictory();
      }
    }
  }

  private getActiveBossVariant(): BossVariantConfig {
    return GAME_CONFIG.boss.variantsByMap[this.selectedMapId];
  }

  private spawnBoss(): void {
    if (this.bossLogic) {
      return;
    }
    const variant = this.getActiveBossVariant();
    const bossMetrics = this.assetLoader.getNormalizedMetrics(variant.assetKey);
    const playerRefSize = this.assetLoader.getPlayerReferenceSize();
    this.bossUI.setBossIdentity(variant.code, variant.displayName);
    this.bossLogic = new BossLogic(
      variant,
      bossMetrics?.width,
      playerRefSize,
      this.activeMatchModifiers.enemy
    );
    this.bossVisual = new BossVisual(
      this.assetLoader,
      this.bossLogic.radius,
      variant
    );
    this.bossVisual.syncFromLogic(this.bossLogic, 0);
    this.scene.add(this.bossVisual.root);
    this.sfx.playBossSpawn();
  }

  /**
   * Destroys inner playable map obstacles whenever Boss rams directly into them
   * (during both entrance & combat) or strikes them with Boss missiles, AoE explosions,
   * or Boss laser beam. Outer `InstancedMesh` border rocks are never affected.
   */
  private resolveBossObstacleDestruction(
    boss: BossLogic,
    bursts: readonly BossBurstEvent[]
  ): void {
    const hits: MapObstacleLogic[] = [];

    // 1. Direct Boss hull collision (active during ENTERING & full combat)
    PhysicsSystem.collectOverlappingCircles(
      boss.x,
      boss.z,
      boss.radius,
      this.mapObstacles,
      hits
    );

    // 2. Active Boss homing missiles colliding directly with inner obstacles
    const missileBlastRadius = GAME_CONFIG.boss.attack1HomingMissile.explosionRadius;
    for (let i = 0; i < boss.missiles.length; i++) {
      const m = boss.missiles[i];
      if (!m || !m.isAlive) {
        continue;
      }
      const directObs = PhysicsSystem.findCollidingCircle(
        m.x,
        m.z,
        m.radius,
        this.mapObstacles
      );
      if (directObs) {
        m.isAlive = false;
        PhysicsSystem.collectOverlappingCircles(
          m.x,
          m.z,
          missileBlastRadius,
          this.mapObstacles,
          hits
        );
        this.pendingBossBursts.push({
          kind: 'missile_explode',
          x: m.x,
          z: m.z,
          radius: missileBlastRadius,
        });
      }
    }

    // 3. Boss explosion bursts (missile detonation, artillery impact, carpet bomb blast)
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      if (
        b.kind === 'missile_explode' ||
        b.kind === 'artillery_impact' ||
        b.kind === 'carpet_burst'
      ) {
        PhysicsSystem.collectOverlappingCircles(
          b.x,
          b.z,
          b.radius,
          this.mapObstacles,
          hits
        );
      }
    }

    // 4. Firing Boss laser beam slicing through obstacles
    if (boss.goldLaser.active && boss.goldLaser.isFiring) {
      const startX = boss.goldLaser.originX;
      const startZ = boss.goldLaser.originZ;
      const endX = startX + Math.sin(boss.goldLaser.angle) * boss.goldLaser.length;
      const endZ = startZ + Math.cos(boss.goldLaser.angle) * boss.goldLaser.length;
      PhysicsSystem.collectSegmentIntersectingCircles(
        startX,
        startZ,
        endX,
        endZ,
        boss.goldLaser.halfWidth,
        this.mapObstacles,
        hits
      );
    }

    if (hits.length === 0) {
      return;
    }

    const destroyedIds = new Set<number>();
    const destroyedList: MapObstacleLogic[] = [];
    for (let i = 0; i < hits.length; i++) {
      const obs = hits[i];
      if (!destroyedIds.has(obs.id)) {
        destroyedIds.add(obs.id);
        destroyedList.push(obs);
      }
    }

    // Remove destroyed obstacles immediately from Logic collider list
    const remaining: MapObstacleLogic[] = [];
    for (let i = 0; i < this.mapObstacles.length; i++) {
      const obs = this.mapObstacles[i];
      if (!destroyedIds.has(obs.id)) {
        remaining.push(obs);
      }
    }
    this.mapObstacles = remaining;

    // Remove corresponding Visual meshes & spawn bounded stylized explosion VFX
    const bossCfg = GAME_CONFIG.boss;
    const baseRadius = GAME_CONFIG.stylizedExplosion.baseRadius;
    for (let i = 0; i < destroyedList.length; i++) {
      const obs = destroyedList[i];
      this.levelVisual.removeObstacleById(obs.id);
      this.mapEnvironmentVisual.onObstacleDestroyed(obs.id);
      const rawScale =
        (obs.visualRadius * bossCfg.obstacleDestroyVfxScaleMultiplier) / baseRadius;
      const clampedScale = Math.max(
        bossCfg.obstacleDestroyVfxMinScale,
        Math.min(bossCfg.obstacleDestroyVfxMaxScale, rawScale)
      );
      const fx = spawnStylizedExplosion({ x: obs.x, z: obs.z }, clampedScale);
      this.effects.push(fx);
      this.scene.add(fx.root);

      const debrisFx = new ObstacleDebrisVfx(
        obs.x,
        obs.z,
        this.selectedMapId,
        obs.visualRadius
      );
      this.effects.push(debrisFx);
      this.scene.add(debrisFx.root);
      this.sfx.playStylizedExplosion(clampedScale);
      this.sfx.playObstacleBreak(this.selectedMapId);
    }
  }

  private updateEnemySpawner(dt: number): void {
    if (!this.arenaZoneLogic.canSpawnNormalEnemies) {
      return;
    }
    const cfg = GAME_CONFIG.enemy;
    this.spawnTimer -= dt;

    if (this.spawnTimer <= 0 && this.enemies.length < cfg.maxActiveEnemies) {
      this.spawnEnemyAroundPlayer();

      const dynamicInterval = Math.max(
        cfg.spawnIntervalMin,
        cfg.spawnIntervalInitial - this.elapsedSeconds * cfg.spawnIntervalDecayPerSec
      );
      const rateMul = Math.max(0.1, this.arenaZoneLogic.normalSpawnRateMultiplier);
      const envIntervalMul = this.mapEnvironmentLogic.enemySpawnBias.meleeSpawnIntervalMult;
      this.spawnTimer = (dynamicInterval * envIntervalMul) / rateMul;
    }
  }

  private countActiveEnemiesOfKind(kind: BaseEnemyLogic['kind']): number {
    let count = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].isAlive && this.enemies[i].kind === kind) {
        count += 1;
      }
    }
    return count;
  }

  private spawnEnemyAroundPlayer(): void {
    const cfg = GAME_CONFIG.enemy;
    const rangedCfg = GAME_CONFIG.rangedEnemy;
    const chargerCfg = GAME_CONFIG.chargerEnemy;

    const angle = Math.random() * Math.PI * 2;
    const radius =
      cfg.spawnRadiusMin + Math.random() * (cfg.spawnRadiusMax - cfg.spawnRadiusMin);

    const spawnX = this.playerLogic.x + Math.cos(angle) * radius;
    const spawnZ = this.playerLogic.z + Math.sin(angle) * radius;
    const id = this.nextEntityId++;

    const canSpawnCharger =
      this.kills >= chargerCfg.unlockKills &&
      this.countActiveEnemiesOfKind('charger') < chargerCfg.maxActive;

    const canSpawnRanged =
      this.kills >= rangedCfg.unlockKills &&
      this.countActiveEnemiesOfKind('ranged') < rangedCfg.maxActive;

    const bias = this.mapEnvironmentLogic.enemySpawnBias;
    const enemyMods = this.activeMatchModifiers.enemy;
    const chargerChance = Math.min(0.6, chargerCfg.spawnChance * bias.chargerSpawnChanceMult);
    const rangedChance = Math.min(0.6, rangedCfg.spawnChance * bias.rangedSpawnChanceMult);

    let enemyLogic: BaseEnemyLogic;
    let enemyVisual: EnemyVisualLike;

    if (canSpawnCharger && Math.random() < chargerChance) {
      const chargerMetrics = this.assetLoader.getNormalizedMetrics('chargerEnemy');
      const chargerLogic = new ChargerEnemyLogic(
        id,
        spawnX,
        spawnZ,
        chargerMetrics?.width,
        enemyMods
      );
      enemyLogic = chargerLogic;
      enemyVisual = new ChargerEnemyVisual(this.assetLoader, chargerLogic.chargeWidth);
    } else if (canSpawnRanged && Math.random() < rangedChance) {
      enemyLogic = new RangedEnemyLogic(id, spawnX, spawnZ, enemyMods);
      enemyVisual = new RangedEnemyVisual(this.assetLoader);
    } else {
      enemyLogic = new EnemyLogic(id, spawnX, spawnZ, enemyMods);
      enemyVisual = new EnemyVisual(this.assetLoader);
    }

    if (this.mapObstacles.length > 0) {
      PhysicsSystem.resolveStaticCircleObstacles(
        enemyLogic,
        enemyLogic.radius,
        this.mapObstacles,
        GAME_CONFIG.mapObstacles.collisionResolutionPasses,
        GAME_CONFIG.world.arenaHalfSize
      );
    }

    enemyVisual.syncFromLogic(enemyLogic, 0);
    this.enemies.push(enemyLogic);
    this.enemyVisuals.set(id, enemyVisual);
    this.scene.add(enemyVisual.root);
  }

  private spawnProjectile(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    damage?: number
  ): void {
    const id = this.nextEntityId++;
    const projLogic = new ProjectileLogic(id, x, z, dirX, dirZ, damage);
    const projVisual = new ProjectileVisual(
      this.assetLoader,
      this.playerLogic.isRapidAssaultActive
    );
    projVisual.syncFromLogic(projLogic);

    this.projectiles.push(projLogic);
    this.projectileVisuals.set(id, projVisual);
    this.scene.add(projVisual.root);
  }

  private spawnEnemyProjectile(
    x: number,
    z: number,
    dirX: number,
    dirZ: number
  ): void {
    const id = this.nextEntityId++;
    const projLogic = new EnemyProjectileLogic(
      id,
      x,
      z,
      dirX,
      dirZ,
      this.activeMatchModifiers.enemy.projectileSpeedMult
    );
    const projVisual = new EnemyProjectileVisual(this.assetLoader);
    projVisual.syncFromLogic(projLogic, 0);

    this.enemyProjectiles.push(projLogic);
    this.enemyProjectileVisuals.set(id, projVisual);
    this.scene.add(projVisual.root);
  }

  private spawnExpOrb(
    x: number,
    z: number,
    value: number,
    tier: ExpOrbTier = 'normal'
  ): void {
    const id = this.nextEntityId++;
    const orbLogic = new ExpOrbLogic(id, x, z, value, tier);
    const orbVisual = new ExpOrbVisual(this.assetLoader, tier);
    orbVisual.syncFromLogic(orbLogic, 0);

    this.expOrbs.push(orbLogic);
    this.expOrbVisuals.set(id, orbVisual);
    this.scene.add(orbVisual.root);
  }

  private damageEnemy(enemy: BaseEnemyLogic, amount: number): boolean {
    if (!enemy.isAlive || amount <= 0) {
      return false;
    }
    const hpBefore = enemy.hp;
    const killed = enemy.takeDamage(amount);
    this.totalDamageDealt += Math.max(0, hpBefore - enemy.hp);
    return killed;
  }

  private instantKillEnemy(enemy: BaseEnemyLogic): boolean {
    if (!enemy.isAlive) {
      return false;
    }
    const hpBefore = enemy.hp;
    const killed = enemy.instantKill();
    if (killed) {
      this.totalDamageDealt += Math.max(0, hpBefore);
    }
    return killed;
  }

  private damageBoss(amount: number): boolean {
    const boss = this.bossLogic;
    if (!boss || !boss.isAlive || boss.isInvulnerable || amount <= 0) {
      return false;
    }
    const hpBefore = boss.hp;
    const killed = boss.takeDamage(amount);
    this.totalDamageDealt += Math.max(0, hpBefore - boss.hp);
    if (killed && !this.bossKillCounted) {
      this.bossKillCounted = true;
      this.kills += 1;
    }
    return killed;
  }

  private handleEnemyKilled(enemy: BaseEnemyLogic): void {
    this.kills += 1;
    const isPurpleDrop = enemy.kind === 'ranged' || enemy.kind === 'charger';
    const expVal = isPurpleDrop
      ? GAME_CONFIG.exp.orbValue * GAME_CONFIG.exp.purpleOrbValueMultiplier
      : enemy.expValue;
    this.spawnExpOrb(enemy.x, enemy.z, expVal, isPurpleDrop ? 'purple' : 'normal');

    const deathExplosionScale =
      enemy.kind === 'charger'
        ? GAME_CONFIG.chargerEnemy.deathExplosionScale
        : enemy.kind === 'ranged'
          ? GAME_CONFIG.rangedEnemy.deathExplosionScale
          : GAME_CONFIG.enemy.deathExplosionScale;
    const destroyVfx = spawnStylizedExplosion(
      { x: enemy.x, z: enemy.z },
      deathExplosionScale
    );
    this.effects.push(destroyVfx);
    this.scene.add(destroyVfx.root);
    this.sfx.playStylizedExplosion(deathExplosionScale);

    const killTriggers = this.playerLogic.onEnemyKilled();
    const healEvo = GAME_CONFIG.vfxEvolution.immortalityAndHeal;
    if (killTriggers.healedHp) {
      const cylFx = new RisingHealCylinderVfx(
        this.playerLogic.x,
        this.playerLogic.z,
        healEvo.healHpColor
      );
      this.effects.push(cylFx);
      this.scene.add(cylFx.root);
      this.hud.showFloatingCallout('+1 HP', '#4ade80');
    }
    if (killTriggers.restoredShield) {
      const cylFx = new RisingHealCylinderVfx(
        this.playerLogic.x,
        this.playerLogic.z,
        healEvo.healShieldColor
      );
      this.effects.push(cylFx);
      this.scene.add(cylFx.root);
      this.hud.showFloatingCallout('+1 SHIELD', '#7dd3fc');
    }
  }

  private resolveCollisions(): void {
    // 1. Primary Projectiles vs Enemies
    for (let p = 0; p < this.projectiles.length; p++) {
      const proj = this.projectiles[p];
      if (!proj.isAlive) {
        continue;
      }

      // Stop primary projectile with crisp ricochet sparks when colliding with static map rocks/towers
      if (
        this.mapObstacles.length > 0 &&
        PhysicsSystem.findCollidingCircle(
          proj.x,
          proj.z,
          proj.radius,
          this.mapObstacles
        )
      ) {
        proj.markHit();
        const sparkFx = new LaserHitSparksVfx(
          proj.x,
          proj.z,
          proj.dirX,
          proj.dirZ
        );
        this.effects.push(sparkFx);
        this.scene.add(sparkFx.root);
        continue;
      }

      for (let e = 0; e < this.enemies.length; e++) {
        const enemy = this.enemies[e];
        if (!enemy.isAlive) {
          continue;
        }

        if (PhysicsSystem.circlesOverlap(proj, enemy)) {
          const killed = this.damageEnemy(enemy, proj.damage);
          proj.markHit();
          if (killed) {
            this.handleEnemyKilled(enemy);
          }
          break;
        }
      }

      if (
        proj.isAlive &&
        this.bossLogic &&
        this.bossLogic.isAlive &&
        !this.bossLogic.isInvulnerable &&
        PhysicsSystem.circlesOverlap(proj, this.bossLogic)
      ) {
        this.damageBoss(proj.damage);
        proj.markHit();
      }
    }

    // 2. Homing Missiles vs Enemies & Boss (AoE detonation)
    for (let m = 0; m < this.missiles.length; m++) {
      const missile = this.missiles[m];
      if (!missile.isAlive) {
        continue;
      }

      if (
        this.mapObstacles.length > 0 &&
        PhysicsSystem.findCollidingCircle(
          missile.x,
          missile.z,
          missile.radius,
          this.mapObstacles
        )
      ) {
        missile.markDetonated();
        this.detonateMissile(missile);
        continue;
      }

      for (let e = 0; e < this.enemies.length; e++) {
        const enemy = this.enemies[e];
        if (!enemy.isAlive) {
          continue;
        }

        if (PhysicsSystem.circlesOverlap(missile, enemy)) {
          missile.markDetonated();
          this.detonateMissile(missile);
          break;
        }
      }

      if (
        missile.isAlive &&
        this.bossLogic &&
        this.bossLogic.isAlive &&
        !this.bossLogic.isInvulnerable &&
        PhysicsSystem.circlesOverlap(missile, this.bossLogic)
      ) {
        missile.markDetonated();
        this.detonateMissile(missile);
      }
    }

    // 3. Enemy Projectiles vs Player (shared segmented shield/HP + i-frames)
    for (let i = 0; i < this.enemyProjectiles.length; i++) {
      const eProj = this.enemyProjectiles[i];
      if (!eProj.isAlive) {
        continue;
      }

      // Enemy projectiles are blocked by static map rocks/towers (tactical cover)
      if (
        this.mapObstacles.length > 0 &&
        PhysicsSystem.findCollidingCircle(
          eProj.x,
          eProj.z,
          eProj.radius,
          this.mapObstacles
        )
      ) {
        eProj.markHit();
        continue;
      }

      if (PhysicsSystem.circlesOverlap(eProj, this.playerLogic)) {
        eProj.markHit();
        const outcome = this.playerLogic.takeDamage(eProj.damage);
        this.handlePlayerDamageOutcome(outcome);
        if (!this.playerLogic.isAlive) {
          this.triggerGameOver();
          return;
        }
      }
    }

    // 4. Enemies (Melee, Ranged, Charger) vs Player contact damage
    for (let e = 0; e < this.enemies.length; e++) {
      const enemy = this.enemies[e];
      if (!enemy.isAlive) {
        continue;
      }

      const hitPlayer =
        enemy instanceof ChargerEnemyLogic && enemy.state === 'CHARGE'
          ? PhysicsSystem.circleIntersectsSegmentXZ(
              this.playerLogic,
              enemy.prevX,
              enemy.prevZ,
              enemy.x,
              enemy.z,
              enemy.chargeHalfWidth
            )
          : PhysicsSystem.circlesOverlap(enemy, this.playerLogic);

      if (hitPlayer) {
        const outcome = this.playerLogic.takeDamage(enemy.contactDamage);
        this.handlePlayerDamageOutcome(outcome);
        if (outcome.tookDamage) {
          const kbCfg = GAME_CONFIG.mapEnvironment.knockback;
          const baseImpulse =
            enemy instanceof ChargerEnemyLogic
              ? kbCfg.chargerHitPlayerImpulse
              : kbCfg.enemyContactPlayerImpulse;
          this.playerLogic.applyKnockbackImpulse(
            this.playerLogic.x - enemy.x,
            this.playerLogic.z - enemy.z,
            baseImpulse,
            this.mapEnvironmentLogic.knockbackMult
          );
        }
        if (!this.playerLogic.isAlive) {
          this.triggerGameOver();
          return;
        }
      }
    }

    // 5. Boss hull contact damage vs Player
    if (
      this.bossLogic &&
      this.bossLogic.isAlive &&
      !this.bossLogic.isInvulnerable &&
      PhysicsSystem.circlesOverlap(this.bossLogic, this.playerLogic)
    ) {
      const outcome = this.playerLogic.takeDamage(this.bossLogic.contactDamage);
      this.handlePlayerDamageOutcome(outcome);
      if (outcome.tookDamage) {
        this.playerLogic.applyKnockbackImpulse(
          this.playerLogic.x - this.bossLogic.x,
          this.playerLogic.z - this.bossLogic.z,
          GAME_CONFIG.mapEnvironment.knockback.bossContactPlayerImpulse,
          this.mapEnvironmentLogic.knockbackMult
        );
      }
      if (!this.playerLogic.isAlive) {
        this.triggerGameOver();
        return;
      }
    }
  }

  private updateExpOrbs(dt: number): void {
    const pickupRadius = this.playerLogic.effectivePickupRadius;
    for (let i = 0; i < this.expOrbs.length; i++) {
      const orb = this.expOrbs[i];
      if (orb.isCollected) {
        continue;
      }
      const collected = orb.update(
        dt,
        this.playerLogic.x,
        this.playerLogic.z,
        pickupRadius
      );
      if (collected) {
        this.sfx.playExpPickup(orb.tier);
        const rawExp = orb.value * this.activeMatchModifiers.expGainMult + this.expGainFraction;
        const awardedExp = Math.max(1, Math.floor(rawExp));
        this.expGainFraction = Math.max(0, rawExp - awardedExp);
        const levelsGained = this.playerLogic.addExp(awardedExp);
        this.pendingLevelUps += levelsGained;

        const expTriggers = this.playerLogic.onExpOrbCollected();
        const showSiphonTether =
          expTriggers.reducedCooldown ||
          (this.playerLogic.isImmortal &&
            this.playerLogic.synergy.hasBreakthrough('bt_spd3_siphon'));
        if (showSiphonTether) {
          const tetherFx = new ExpSiphonTetherVfx(
            orb.x,
            orb.z,
            this.playerLogic.x,
            this.playerLogic.z
          );
          this.effects.push(tetherFx);
          this.scene.add(tetherFx.root);
        }
        if (expTriggers.reducedCooldown) {
          this.hud.showFloatingCallout('-CD', '#5eead4');
        }
        if (expTriggers.spawnRecycleMissiles > 0) {
          this.spawnPlayerRingPulse(0x34d399, 2.5, 8);
          this.fireMiniMissiles(
            expTriggers.spawnRecycleMissiles,
            SYNERGY_CONFIG.circuits.battlefieldRecycle.miniMissileDamageRatio
          );
        }
      }
    }
  }

  private updateEffects(dt: number): void {
    this.tankTrackMarksVfx.update(dt);
    this.scorchMarksVfx.update(dt);
    const activeEffects: TransientEffect[] = [];
    for (let i = 0; i < this.effects.length; i++) {
      const fx = this.effects[i];
      fx.update(dt);
      if (fx.isFinished) {
        this.scene.remove(fx.root);
        fx.dispose();
      } else {
        activeEffects.push(fx);
      }
    }
    this.effects = activeEffects;
  }

  private updateFadingCorpses(dt: number): void {
    const remainingCorpses: FadingCorpse[] = [];
    for (let i = 0; i < this.fadingCorpses.length; i++) {
      const corpse = this.fadingCorpses[i];
      corpse.remaining -= dt;
      if (corpse.remaining <= 0) {
        this.scene.remove(corpse.visual.root);
        corpse.visual.dispose();
      } else {
        corpse.visual.setFadeOpacity(corpse.remaining / corpse.duration);
        remainingCorpses.push(corpse);
      }
    }
    this.fadingCorpses = remainingCorpses;
  }

  private cleanupDeadEntities(): void {
    const fadeDuration = GAME_CONFIG.enemy.deathFadeDuration;
    const aliveEnemies: BaseEnemyLogic[] = [];
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (enemy.isAlive) {
        aliveEnemies.push(enemy);
      } else {
        const visual = this.enemyVisuals.get(enemy.id);
        if (visual) {
          this.enemyVisuals.delete(enemy.id);
          if (fadeDuration > 0) {
            visual.beginDeathFade();
            this.fadingCorpses.push({
              visual,
              remaining: fadeDuration,
              duration: fadeDuration,
            });
          } else {
            this.scene.remove(visual.root);
            visual.dispose();
          }
        }
      }
    }
    this.enemies = aliveEnemies;

    const aliveProjectiles: ProjectileLogic[] = [];
    for (let i = 0; i < this.projectiles.length; i++) {
      const proj = this.projectiles[i];
      if (proj.isAlive) {
        aliveProjectiles.push(proj);
      } else {
        const visual = this.projectileVisuals.get(proj.id);
        if (visual) {
          this.scene.remove(visual.root);
          visual.dispose();
          this.projectileVisuals.delete(proj.id);
        }
      }
    }
    this.projectiles = aliveProjectiles;

    const aliveEnemyProjectiles: EnemyProjectileLogic[] = [];
    for (let i = 0; i < this.enemyProjectiles.length; i++) {
      const eProj = this.enemyProjectiles[i];
      if (eProj.isAlive) {
        aliveEnemyProjectiles.push(eProj);
      } else {
        const visual = this.enemyProjectileVisuals.get(eProj.id);
        if (visual) {
          this.scene.remove(visual.root);
          visual.dispose();
          this.enemyProjectileVisuals.delete(eProj.id);
        }
      }
    }
    this.enemyProjectiles = aliveEnemyProjectiles;

    const aliveMissiles: MissileLogic[] = [];
    for (let i = 0; i < this.missiles.length; i++) {
      const missile = this.missiles[i];
      if (missile.isAlive) {
        aliveMissiles.push(missile);
      } else {
        const visual = this.missileVisuals.get(missile.id);
        if (visual) {
          this.scene.remove(visual.root);
          visual.dispose();
          this.missileVisuals.delete(missile.id);
        }
      }
    }
    this.missiles = aliveMissiles;

    const activeOrbs: ExpOrbLogic[] = [];
    for (let i = 0; i < this.expOrbs.length; i++) {
      const orb = this.expOrbs[i];
      if (!orb.isCollected) {
        activeOrbs.push(orb);
      } else {
        const visual = this.expOrbVisuals.get(orb.id);
        if (visual) {
          this.scene.remove(visual.root);
          visual.dispose();
          this.expOrbVisuals.delete(orb.id);
        }
      }
    }
    this.expOrbs = activeOrbs;
  }

  private syncVisuals(dt: number): void {
    if (!this.playerVisual) {
      return;
    }
    this.playerVisual.syncFromLogic(this.playerLogic, dt);

    // Pooled World-Space stylized TrackDustVfx + TrackRimMicroDust (hugging exact Box3 wheel rims)
    this.playerVisual.writeTrackEmitterWorldPositions(
      this.trackDustEmitters,
      this.playerLogic.bodyAngle
    );
    this.playerVisual.writeTrackRimRailWorldPositions(
      this.trackDustRimRails,
      this.playerLogic.bodyAngle
    );
    const dustIn = this.trackDustInput;
    dustIn.x = this.playerLogic.x;
    dustIn.z = this.playerLogic.z;
    dustIn.bodyAngle = this.playerLogic.bodyAngle;
    dustIn.isAlive = this.playerLogic.isAlive;
    dustIn.isDashing = this.playerLogic.isDashing;
    dustIn.isBoosted =
      this.playerLogic.postDashSpeedBoostTimer > 0 ||
      this.playerLogic.instantReflexTimer > 0;
    dustIn.inMud =
      this.selectedMapId === 'rung-ram' && this.mapEnvironmentLogic.playerInMud;
    dustIn.sandstormIntensity =
      this.selectedMapId === 'sa-mac'
        ? this.mapEnvironmentLogic.sandstormIntensity
        : 0;
    dustIn.windDirX = this.mapEnvironmentLogic.windDirX;
    dustIn.windDirZ = this.mapEnvironmentLogic.windDirZ;
    this.trackDustVfx.update(dt, dustIn);

    // Sync Armor 3 Electric Shield & real-time lightning arcs to every enemy inside effectiveAuraRadius
    this.electricShieldTargets.length = 0;
    if (this.playerLogic.isAlive && this.playerLogic.hasModule('armor_3')) {
      const auraRadius = this.playerLogic.effectiveAuraRadius;
      for (let i = 0; i < this.enemies.length; i++) {
        const enemy = this.enemies[i];
        if (!enemy.isAlive) {
          continue;
        }
        const hitR = auraRadius + enemy.radius;
        if (
          PhysicsSystem.distanceSqXZ(
            this.playerLogic.x,
            this.playerLogic.z,
            enemy.x,
            enemy.z
          ) <=
          hitR * hitR
        ) {
          this.electricShieldTargets.push(enemy);
        }
      }
      if (this.bossLogic && this.bossLogic.isAlive && !this.bossLogic.isInvulnerable) {
        const hitR = auraRadius + this.bossLogic.radius;
        if (
          PhysicsSystem.distanceSqXZ(
            this.playerLogic.x,
            this.playerLogic.z,
            this.bossLogic.x,
            this.bossLogic.z
          ) <=
          hitR * hitR
        ) {
          this.electricShieldTargets.push(this.bossLogic);
        }
      }
    }
    this.playerVisual.syncElectricShield(
      this.playerLogic,
      this.electricShieldTargets,
      dt
    );

    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      const visual = this.enemyVisuals.get(enemy.id);
      if (visual) {
        visual.syncFromLogic(enemy, dt);
      }
    }
    this.enemyElectricVfx.update(this.enemies, dt);
    this.enemySawSparksVfx.update(this.enemies, dt);
    this.chargerDashTrailVfx.update(this.enemies, dt);
    this.mapEnvironmentVisual.update(dt, this.mapEnvironmentLogic, this.playerLogic);
    this.arenaZoneVisual.syncFromLogic(this.arenaZoneLogic, dt);

    // Dynamic Battlefield Atmosphere Lighting (Desert sandstorm -18%, 500-kill zone -11% & Boss Phase 2 warm-red tint + vignette)
    const isZoneDimActive =
      this.arenaZoneLogic.isActive && this.arenaZoneLogic.phase !== 'VICTORY';
    const isBossPhase2 = Boolean(
      this.bossLogic && this.bossLogic.isAlive && this.bossLogic.isPhase2
    );
    const sandstormIntensity =
      this.selectedMapId === 'sa-mac'
        ? this.mapEnvironmentLogic.sandstormIntensity
        : 0;
    this.levelVisual.updateAtmosphereLighting(
      dt,
      isZoneDimActive,
      isBossPhase2,
      sandstormIntensity
    );
    this.bossUI.syncPhase2Vignette(isBossPhase2);
    if (this.bossLogic && this.bossVisual) {
      this.bossVisual.syncFromLogic(this.bossLogic, dt);
    }
    this.bossAttackVfx.syncFromLogic(this.bossLogic, this.pendingBossBursts, dt);
    this.pendingBossBursts.length = 0;

    for (let i = 0; i < this.projectiles.length; i++) {
      const proj = this.projectiles[i];
      const visual = this.projectileVisuals.get(proj.id);
      if (visual) {
        visual.syncFromLogic(proj);
      }
    }

    for (let i = 0; i < this.enemyProjectiles.length; i++) {
      const eProj = this.enemyProjectiles[i];
      const visual = this.enemyProjectileVisuals.get(eProj.id);
      if (visual) {
        visual.syncFromLogic(eProj, dt);
      }
    }

    for (let i = 0; i < this.missiles.length; i++) {
      const missile = this.missiles[i];
      const visual = this.missileVisuals.get(missile.id);
      if (visual) {
        const trail = visual.syncFromLogic(missile, dt);
        if (trail.emitTrail) {
          const puffFx = new MissileTrailPuffVfx(
            trail.x,
            trail.y,
            trail.z,
            trail.fireColor
          );
          this.effects.push(puffFx);
          this.scene.add(puffFx.root);
        }
      }
    }

    for (let i = 0; i < this.expOrbs.length; i++) {
      const orb = this.expOrbs[i];
      const visual = this.expOrbVisuals.get(orb.id);
      if (visual) {
        visual.syncFromLogic(orb, dt);
      }
    }
  }

  private getSynergySnapshot(): SynergySnapshot {
    if (!this.playerLogic.synergy) {
      return {
        awakening: {
          locked: null,
          primaryBranch: null,
          secondaryBranches: [],
          pendingChoice: null,
        },
        breakthroughs: [],
        circuits: [],
      };
    }
    return this.playerLogic.synergy.getSnapshot(
      this.playerLogic.unlockedModules,
      this.playerLogic.unlockedStatUpgrades
    );
  }

  private getLoadoutSnapshot(): PlayerLoadoutSnapshot {
    return {
      unlockedModules: this.playerLogic.unlockedModules,
      unlockedStats: this.playerLogic.unlockedStatUpgrades,
      synergy: this.getSynergySnapshot(),
      getDefinition: (id) => this.upgradeSystem.getDefinition(id),
    };
  }

  private openUpgradeModal(): void {
    this.state = 'UPGRADE';
    this.inputManager.clear();
    this.bgm.setDuckMode('upgrade');
    this.sfx.stopAllLoops();
    const choices = this.upgradeSystem.getUpgradeChoices(
      this.playerLogic.unlockedModules,
      this.playerLogic.unlockedStatUpgrades
    );
    this.hud.showUpgradeModal(
      choices,
      this.playerLogic.level,
      this.getLoadoutSnapshot()
    );
  }

  private handleRollUpgradeSlot(
    slotIndex: number,
    currentCardIds: readonly UpgradeCardId[]
  ): UpgradeCardDefinition | null {
    if (this.state !== 'UPGRADE') {
      return null;
    }
    const previousId = currentCardIds[slotIndex];
    if (!previousId) {
      return null;
    }
    this.sfx.playUpgradeRoll();
    return this.upgradeSystem.rollReplacementChoice(
      this.playerLogic.unlockedModules,
      this.playerLogic.unlockedStatUpgrades,
      currentCardIds,
      previousId
    );
  }

  /**
   * Resolves Moon meteor shower impacts: reuses `spawnStylizedExplosion`, applies light camera shake,
   * and deals 2-way blast damage to BOTH Player and normal enemies inside the impact radius.
   */
  private resolveMeteorImpacts(impacts: readonly MeteorImpactEvent[]): void {
    const mCfg = GAME_CONFIG.mapEnvironment['mat-trang'].meteorShower;
    const baseRadius = Math.max(0.5, GAME_CONFIG.stylizedExplosion.baseRadius);

    for (let i = 0; i < impacts.length; i++) {
      const impact = impacts[i];
      const scale = Math.max(0.65, impact.radius / baseRadius);
      const blastFx = spawnStylizedExplosion({ x: impact.x, z: impact.z }, scale);
      this.effects.push(blastFx);
      this.scene.add(blastFx.root);
      this.scorchMarksVfx.spawn(impact.x, impact.z, impact.radius);

      this.triggerCameraShake(
        mCfg.impactShakeIntensity,
        mCfg.impactShakeDuration
      );
      this.sfx.playMeteorImpact();

      // 1. Damage Player if standing inside blast radius
      if (this.playerLogic.isAlive) {
        const hitPlayerR = impact.radius + this.playerLogic.radius;
        if (
          PhysicsSystem.distanceSqXZ(
            impact.x,
            impact.z,
            this.playerLogic.x,
            this.playerLogic.z
          ) <=
          hitPlayerR * hitPlayerR
        ) {
          const outcome = this.playerLogic.takeDamage(mCfg.playerDamage);
          this.handlePlayerDamageOutcome(outcome);
        }
      }

      // 2. Damage all normal enemies inside blast radius
      for (let e = 0; e < this.enemies.length; e++) {
        const enemy = this.enemies[e];
        if (!enemy.isAlive) {
          continue;
        }
        const hitEnemyR = impact.radius + enemy.radius;
        if (
          PhysicsSystem.distanceSqXZ(impact.x, impact.z, enemy.x, enemy.z) <=
          hitEnemyR * hitEnemyR
        ) {
          if (this.damageEnemy(enemy, mCfg.enemyDamage)) {
            this.handleEnemyKilled(enemy);
          }
        }
      }
    }

    if (!this.playerLogic.isAlive) {
      this.triggerGameOver();
    }
  }

  private handleSelectUpgrade(choiceId: UpgradeCardId): void {
    if (this.state !== 'UPGRADE') {
      return;
    }

    const def = this.upgradeSystem.getDefinition(choiceId);
    this.sfx.playUpgradeConfirm(Boolean(def.isModule));
    this.upgradeSystem.applyChoice(this.playerLogic, choiceId);
    const healedHp = this.playerLogic.applyUpgradePickHeal();
    if (healedHp > 0) {
      this.hud.showFloatingCallout(`+${healedHp} HP`, '#4ade80');
      this.sfx.playRepairHeal();
    }
    this.recordUpgradeMilestone(def);
    const newToasts = this.playerLogic.evaluateSynergies();
    for (let i = 0; i < newToasts.length; i++) {
      this.hud.showSynergyToast(newToasts[i]);
    }

    this.pendingLevelUps = Math.max(0, this.pendingLevelUps - 1);

    this.playerVisual.syncFromLogic(this.playerLogic, 0);
    this.syncHUD();
    this.syncDebugPanelState();

    // Special 2-2-2 -> 3-2-2 case: show crisp 2-button Awakening Secondary Core picker
    if (this.playerLogic.synergy.pendingAwakeningChoice) {
      this.hud.hideUpgradeModal();
      this.state = 'AWAKENING_PICK';
      this.hud.showAwakeningPicker(this.playerLogic.synergy.pendingAwakeningChoice);
      return;
    }

    if (this.pendingLevelUps > 0) {
      this.openUpgradeModal();
      return;
    }

    this.hud.hideUpgradeModal();
    this.playerVisual.triggerLevelUpVfx();
    this.sfx.playLevelUpPillar(
      Boolean(def.isModule),
      GAME_CONFIG.player.levelUpVfx.totalDurationSec
    );
    this.playerVisual.syncFromLogic(this.playerLogic, 0);
    this.inputManager.clear();
    this.lastFrameTime = performance.now();
    this.state = 'PLAYING';
    this.bgm.setDuckMode('none');
    this.sfx.startMapAmbient(this.selectedMapId);
  }

  private handleSelectAwakening(awakeningId: AwakeningId): void {
    if (this.state !== 'AWAKENING_PICK') {
      return;
    }

    const toast = this.playerLogic.synergy.resolvePendingAwakening(awakeningId);
    this.hud.hideAwakeningPicker();
    if (toast) {
      this.hud.showSynergyToast(toast);
    }
    this.syncHUD();

    if (this.pendingLevelUps > 0) {
      this.openUpgradeModal();
      return;
    }

    this.playerVisual.triggerLevelUpVfx();
    this.sfx.playLevelUpPillar(
      true,
      GAME_CONFIG.player.levelUpVfx.totalDurationSec
    );
    this.playerVisual.syncFromLogic(this.playerLogic, 0);
    this.inputManager.clear();
    this.lastFrameTime = performance.now();
    this.state = 'PLAYING';
    this.bgm.setDuckMode('none');
    this.sfx.startMapAmbient(this.selectedMapId);
  }

  private snapCameraTo(x: number, z: number): void {
    this.cameraTargetX = x;
    this.cameraTargetZ = z;
    const offset = GAME_CONFIG.camera.offset;
    this.camera.position.set(x + offset.x, offset.y, z + offset.z);
    this.camera.lookAt(x, 0, z);
  }

  /**
   * Triggers a lightweight decaying camera shake applied purely as a temporary
   * frame offset without disturbing smooth player tracking.
   */
  public triggerCameraShake(intensity: number, duration: number): void {
    if (
      intensity <= 0 ||
      duration <= 0 ||
      !this.settingsManager.getSettings().graphics.screenShake
    ) {
      return;
    }
    const currentRemaining =
      this.shakeDuration > 0 && this.shakeElapsed < this.shakeDuration
        ? this.shakeIntensity * (1 - this.shakeElapsed / this.shakeDuration)
        : 0;

    if (intensity >= currentRemaining) {
      this.shakeIntensity = intensity;
      this.shakeDuration = duration;
      this.shakeElapsed = 0;
    }
  }

  private updateCamera(dt: number): void {
    const camCfg = GAME_CONFIG.camera;
    const alpha = 1 - Math.exp(-camCfg.followLerpSpeed * dt);

    this.cameraTargetX += (this.playerLogic.x - this.cameraTargetX) * alpha;
    this.cameraTargetZ += (this.playerLogic.z - this.cameraTargetZ) * alpha;

    let shakeX = 0;
    let shakeY = 0;
    let shakeZ = 0;

    if (this.shakeDuration > 0 && this.shakeElapsed < this.shakeDuration) {
      this.shakeElapsed += dt;
      const decay = Math.max(0, 1 - this.shakeElapsed / this.shakeDuration);
      const amp = this.shakeIntensity * decay;
      shakeX = (Math.random() * 2 - 1) * amp;
      shakeY = (Math.random() * 2 - 1) * amp * 0.6;
      shakeZ = (Math.random() * 2 - 1) * amp;
    }

    this.camera.position.set(
      this.cameraTargetX + camCfg.offset.x + shakeX,
      camCfg.offset.y + shakeY,
      this.cameraTargetZ + camCfg.offset.z + shakeZ
    );
    this.camera.lookAt(
      this.cameraTargetX + shakeX * 0.45,
      shakeY * 0.25,
      this.cameraTargetZ + shakeZ * 0.45
    );
  }

  private recordUpgradeMilestone(def: UpgradeCardDefinition): void {
    const iconId = getIconIdForCard(def.id);
    let shortName = def.title;
    if (def.isModule && def.branch) {
      const branchNames: Record<ModuleBranchCode, string> = {
        atk: 'Hỏa lực',
        def: 'Thiết giáp',
        spd: 'Xung kích',
      };
      shortName = branchNames[def.branch];
    }
    this.upgradeTimeline.push({
      timeSec: this.elapsedSeconds,
      iconId,
      name: shortName,
      tier: def.tier,
      isModule: def.isModule,
    });
  }

  private collectFinalUpgradesForReport(): MatchFinalUpgradeItem[] {
    const items: MatchFinalUpgradeItem[] = [];

    // 1. Highest unlocked tier for each of the 3 main Module branches (atk -> def -> spd)
    const branches: ReadonlyArray<{
      code: ModuleBranchCode;
      name: string;
      ids: readonly [
        'firepower_1' | 'armor_1' | 'assault_1',
        'firepower_2' | 'armor_2' | 'assault_2',
        'firepower_3' | 'armor_3' | 'assault_3',
      ];
    }> = [
      { code: 'atk', name: 'Hỏa lực', ids: ['firepower_1', 'firepower_2', 'firepower_3'] },
      { code: 'def', name: 'Thiết giáp', ids: ['armor_1', 'armor_2', 'armor_3'] },
      { code: 'spd', name: 'Xung kích', ids: ['assault_1', 'assault_2', 'assault_3'] },
    ];

    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      let highest: UpgradeTier | null = null;
      for (let t = 0; t < b.ids.length; t++) {
        if (this.playerLogic.unlockedModules.has(b.ids[t])) {
          highest = getModuleTier(b.ids[t]);
        }
      }
      if (highest !== null) {
        items.push({
          iconId: getModuleBranchIconId(b.ids[0]),
          name: b.name,
          tier: highest,
          isModule: true,
        });
      }
    }

    // 2. Highest unlocked tier for each owned Stat upgrade line
    const statHighest = new Map<
      string,
      { tier: UpgradeTier; iconId: ReturnType<typeof getIconIdForCard>; name: string }
    >();
    for (const statId of this.playerLogic.unlockedStatUpgrades) {
      const line = getStatLineFromStatId(statId);
      const def = this.upgradeSystem.getDefinition(statId);
      const iconId = STAT_LINE_TO_ICON_ID[line];
      const existing = statHighest.get(line);
      if (!existing || def.tier > existing.tier) {
        statHighest.set(line, {
          tier: def.tier,
          iconId,
          name: ICON_MANIFEST[iconId].name,
        });
      }
    }
    for (const entry of statHighest.values()) {
      items.push({
        iconId: entry.iconId,
        name: entry.name,
        tier: entry.tier,
        isModule: false,
      });
    }

    return items;
  }

  private buildMatchEndReport(outcome: MatchOutcome): MatchEndReportData {
    const evalResult = this.campaignProgress.evaluateAndRecordMatch({
      stageId: this.selectedStageId,
      outcome,
      elapsedSec: this.elapsedSeconds,
      kills: this.kills,
      damageDealt: this.totalDamageDealt,
    });

    const mapDef = this.getSelectedMapDefinition();
    const stageDef = this.getSelectedStageDefinition();

    return {
      outcome,
      tankName: this.settingsManager.getTankName(),
      tankNumber: this.settingsManager.getTankNumber(),
      mapName: mapDef.stageLabel.replace(/^vùng\s+/i, ''),
      stageCode: stageDef.code,
      elapsedSeconds: this.elapsedSeconds,
      kills: this.kills,
      damageDealt: this.totalDamageDealt,
      totalUpgrades: this.upgradeTimeline.length,
      isNewRecord: evalResult.isNewRecord,
      finalUpgrades: this.collectFinalUpgradesForReport(),
      upgradeTimeline: this.upgradeTimeline,
    };
  }

  private triggerGameOver(): void {
    if (this.state === 'GAME_OVER' || this.state === 'VICTORY') {
      return;
    }
    this.state = 'GAME_OVER';
    this.inputManager.clear();
    this.bgm.stop(GAME_CONFIG.audioEngine.bgm.outcomeFadeOutSec);
    this.sfx.stopAllLoops();
    this.sfx.playGameOverPowerDown();
    this.debugPanel?.setVisible(false);
    this.hud.hideUpgradeModal();
    this.hud.hideAwakeningPicker();
    this.hud.hidePauseMenu();
    this.hud.hideAllOverlays();
    this.bossUI.hideWarningBanner();
    this.bossUI.updateBossHealth(0, 1, false);
    this.syncHUD();
    const report = this.buildMatchEndReport('DEFEAT');
    this.render();

    const settings = this.settingsManager.getSettings();
    this.outcomeBannerUI.play('DEFEAT', {
      reducedFlash: settings.accessibility.reducedFlash,
      screenShake: settings.graphics.screenShake,
      onSlamImpact: () => {
        this.sfx.playOutcomeSlamImpact('DEFEAT');
        this.triggerCameraShake(0.42, 0.25);
      },
      onComplete: () => {
        if (this.state !== 'GAME_OVER' || this.isDisposed) {
          return;
        }
        this.matchEndUI.show(report);
        this.activateMatchEndShowroom();
        this.render();
      },
    });
  }

  private triggerVictory(): void {
    if (this.state === 'VICTORY') {
      return;
    }
    this.state = 'VICTORY';
    this.inputManager.clear();
    this.bgm.stop(GAME_CONFIG.audioEngine.bgm.outcomeFadeOutSec);
    this.sfx.stopAllLoops();
    this.sfx.playVictoryCue();
    this.debugPanel?.setVisible(false);
    this.hud.hideUpgradeModal();
    this.hud.hideAwakeningPicker();
    this.hud.hidePauseMenu();
    this.hud.hideAllOverlays();
    this.bossUI.hideWarningBanner();
    this.bossUI.updateBossHealth(0, 1, false);
    this.syncHUD();
    const report = this.buildMatchEndReport('VICTORY');
    this.render();

    const settings = this.settingsManager.getSettings();
    this.outcomeBannerUI.play('VICTORY', {
      reducedFlash: settings.accessibility.reducedFlash,
      screenShake: settings.graphics.screenShake,
      onSlamImpact: () => {
        this.sfx.playOutcomeSlamImpact('VICTORY');
        this.triggerCameraShake(0.36, 0.24);
      },
      onComplete: () => {
        if (this.state !== 'VICTORY' || this.isDisposed) {
          return;
        }
        this.matchEndUI.show(report);
        this.activateMatchEndShowroom();
        this.render();
        if (!this.onboarding.isEndingSeen()) {
          const finishEnding = (): void => {
            this.onboarding.markEndingSeen();
          };
          this.openDialogue('story_ending', {
            backdropMode: 'dim',
            onComplete: finishEnding,
            onSkip: finishEnding,
          });
        }
      },
    });
  }

  private syncHUD(): void {
    try {
      this.hud.update({
        hp: this.playerLogic.hp,
        maxHp: this.playerLogic.maxHp,
        currentShield: this.playerLogic.currentShield,
        maxShield: this.playerLogic.maxShield,
        shieldRegenRemaining: this.playerLogic.shieldRegenTimer,
        level: this.playerLogic.level,
        currentExp: this.playerLogic.currentExp,
        expToNextLevel: this.playerLogic.expToNextLevel,
        elapsedSeconds: this.elapsedSeconds,
        kills: this.kills,
        dashMaxCharges: this.playerLogic.dashMaxCharges,
        dashChargesAvailable: this.playerLogic.dashChargesAvailable,
        dashNextRecharge: this.playerLogic.dashNextRechargeRemaining,
        dashCooldownTotal: GAME_CONFIG.upgrades.assault2.dashCooldown,
        dashImmortalRemaining: this.playerLogic.dashImmortalTimer,
        activeSkillUnlocked: this.playerLogic.hasModule('firepower_3'),
        activeSkillCharging: this.playerLogic.isChargingShockwave,
        activeSkillChargeProgress: this.playerLogic.shockwaveChargeProgress,
        activeSkillCooldown: this.playerLogic.activeSkillCooldown,
        activeSkillCooldownTotal: GAME_CONFIG.upgrades.firepower3.cooldown,
        synergySnapshot: this.getSynergySnapshot(),
        environmentAlert: this.mapEnvironmentLogic.getHudAlert(
          this.playerLogic.effectiveTerrainSlowRatio
        ),
      });
    } catch (err) {
      console.error('[GameEngine] HUD sync error:', err);
    }
  }

  private render(): void {
    // Exclusive per-state rendering: 0% main-scene GPU cost when covered by Boot / Title / Map Select / Stage Select
    if (
      this.state === 'BOOT' ||
      this.state === 'TITLE' ||
      this.state === 'MAP_SELECT' ||
      this.state === 'STAGE_SELECT'
    ) {
      return;
    }
    if (this.state === 'MENU' && this.mainMenuVisual) {
      this.mainMenuVisual.render(this.renderer);
      return;
    }
    if (this.state === 'GARAGE' && this.garageVisual) {
      this.garageVisual.render(this.renderer);
      return;
    }
    if (this.state === 'PAUSED' && this.pauseVisual) {
      this.pauseVisual.render(this.renderer);
      return;
    }
    if (
      (this.state === 'GAME_OVER' || this.state === 'VICTORY') &&
      this.matchEndVisual &&
      !this.outcomeBannerUI.isActive
    ) {
      this.matchEndVisual.render(this.renderer);
      return;
    }
    this.renderer.render(this.scene, this.camera);
  }

  private handleResize(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.mainMenuVisual?.handleResize(width, height);
    if (this.garageVisual) {
      this.garageVisual.handleResize(width, height);
      if (this.state === 'GARAGE') {
        this.garageUI.updateTurntableAnchor(
          this.garageVisual.getTurntableScreenAnchor()
        );
      }
    }
    if (this.pauseVisual) {
      this.pauseVisual.handleResize(width, height);
      if (this.state === 'PAUSED') {
        this.hud.updatePauseTurntableAnchor(
          this.pauseVisual.getTurntableScreenAnchor()
        );
      }
    }
    this.renderer.setSize(width, height);
  }

  public dispose(): void {
    this.isDisposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unsubPause();
    window.removeEventListener('resize', this.onResizeBound);
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    document.removeEventListener('webkitfullscreenchange', this.onFullscreenChangeBound);
    this.container.removeEventListener('pointerover', this.onUiPointerOverBound, true);
    this.container.removeEventListener('click', this.onUiClickBound, true);
    this.bgm.dispose();
    this.sfx.dispose();
    this.clearSimulationEntities();
    this.inputManager.dispose();
    this.titleScreenUI.dispose();
    this.dialogueUI.dispose();
    this.bootLoadingUI.dispose();
    this.loadingScreenUI.dispose();
    this.outcomeBannerUI.dispose();
    this.screenTransition.dispose();
    this.doorTransition.dispose();
    this.debugPanel?.dispose();
    this.garageUI.dispose();
    this.mapSelectUI.dispose();
    this.mapPreviewDiorama?.dispose();
    this.stageSelectUI.dispose();
    this.matchEndUI.dispose();
    this.mainMenuVisual?.dispose();
    this.garageVisual?.dispose();
    this.pauseVisual?.dispose();
    this.matchEndVisual?.dispose();
    this.disposeMapEnvironment();
    this.hud.dispose();
    this.playerVisual?.dispose();
    this.tankTrackMarksVfx.dispose();
    this.trackDustVfx.dispose();
    this.scorchMarksVfx.dispose();
    this.enemyElectricVfx.dispose();
    this.enemySawSparksVfx.dispose();
    this.chargerDashTrailVfx.dispose();
    this.arenaZoneVisual.dispose();
    this.bossAttackVfx.dispose();
    this.bossUI.dispose();
    this.envRenderTarget.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
