import { GAME_CONFIG, getRequiredExpForLevel } from '../../config/gameConfig';
import { SYNERGY_CONFIG } from '../../config/synergyConfig';
import { PhysicsSystem, type CircleCollider, type PointXZ } from '../../core/PhysicsSystem';
import type { MoveVector2D } from '../../core/InputManager';
import {
  createNeutralMatchModifiers,
  type MatchModifiers,
} from '../../logic/MatchModifiers';
import {
  SynergySystem,
  type SynergyActivationToast,
} from '../../systems/SynergySystem';
import type {
  ModuleId,
  StatUpgradeId,
  UpgradeTargetPlayer,
} from '../../systems/UpgradeSystem';

export interface ProjectileSpawnRequest {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  damage: number;
}

export interface LaserFireRequest {
  startX: number;
  startZ: number;
  dirX: number;
  dirZ: number;
  length: number;
  halfWidth: number;
  damage: number;
  isGhostEnhanced: boolean;
  hasOverheat: boolean;
}

export interface ElectricAuraPulse {
  x: number;
  z: number;
  radius: number;
  damage: number;
  applySlow: boolean;
  chainTargets: number;
}

export interface ShockwaveRequest {
  x: number;
  z: number;
  radius: number;
}

export interface DamageOutcome {
  readonly tookDamage: boolean;
  readonly brokeShield: boolean;
  readonly lostHp: boolean;
  readonly triggeredInstantReflex: boolean;
}

export interface PlayerUpdateResult {
  primaryShots: ProjectileSpawnRequest[];
  laserShot: LaserFireRequest | null;
  triggerMissileSalvo: boolean;
  miniMissileCount: number;
  electricAuraPulse: ElectricAuraPulse | null;
  shockwaveTrigger: ShockwaveRequest | null;
  dashJustEnded: boolean;
  ghostLaserArmed: boolean;
}

type ModuleUnlockListener = (moduleId: ModuleId) => void;
type ResetListener = () => void;

/**
 * Pure gameplay state & logic for the Player on the XZ ground plane:
 * - Segmented HP & per-segment regenerating Virtual Shield
 * - Polynomial EXP & Leveling with dynamic pickup radius
 * - 9 Main Modules (with Tier-3 cap enforced by UpgradeSystem) + 8 Stat Upgrade lines
 * - Event callbacks for PlayerVisual modular attachments
 * Zero Three.js or visual dependencies.
 */
export class PlayerLogic implements CircleCollider, UpgradeTargetPlayer {
  public x = 0;
  public z = 0;
  /** Independent hull rotation (follows movement direction, holds when stopped) */
  public bodyAngle = 0;
  /** Current angular velocity (rad/s) for heavy, inertial tank hull turning */
  private bodyAngularVelocity = 0;
  /** Independent turret rotation (tracks nearest target, returns gently to bodyAngle when idle) */
  public turretAngle = 0;
  public isMoving = false;

  public get rotationY(): number {
    return this.bodyAngle;
  }

  /**
   * World XZ position of the hull (`p-duoi`) rotation origin.
   */
  public getHullPivotXZ(): PointXZ {
    return {
      x: this.x,
      z: this.z + GAME_CONFIG.player.hullPivotOffsetZ,
    };
  }

  /**
   * World XZ position of the turret (`p-tren`) rotation origin seated on `p-duoi`.
   */
  public getTurretPivotXZ(): PointXZ {
    const cfg = GAME_CONFIG.player;
    return {
      x: this.x + Math.sin(this.bodyAngle) * cfg.turretMountOffsetZ,
      z:
        this.z +
        cfg.hullPivotOffsetZ +
        Math.cos(this.bodyAngle) * cfg.turretMountOffsetZ,
    };
  }

  // Segmented HP & Shield (integers)
  public hp: number = GAME_CONFIG.player.initialMaxHp;
  public maxHp: number = GAME_CONFIG.player.initialMaxHp;
  public currentShield: number = GAME_CONFIG.player.initialMaxShield;
  public maxShield: number = GAME_CONFIG.player.initialMaxShield;
  public shieldRegenTimer = 0;
  /** Auto shield regeneration is strictly locked until Module Armor 2 (`armor_2` / `def-02`) is owned */
  public shieldRegenUnlocked = false;

  public readonly radius: number = GAME_CONFIG.player.hitboxRadius;

  // Level & EXP
  public level = 1;
  public currentExp = 0;
  public expToNextLevel: number = getRequiredExpForLevel(1);

  // Protection timers & Debug God Mode (never sets invulnerabilityTimer so tank never blinks)
  public invulnerabilityTimer = 0;
  public dashImmortalTimer = 0;
  public debugGodMode = false;

  // Modules, stat upgrades, synergy controller & callbacks
  public readonly unlockedModules = new Set<ModuleId>();
  public readonly unlockedStatUpgrades = new Set<StatUpgradeId>();
  public readonly synergy = new SynergySystem();
  private readonly moduleUnlockListeners: ModuleUnlockListener[] = [];
  private readonly resetListeners: ResetListener[] = [];

  // Synergy runtime timers & counters (pure math, reset on Restart/Menu)
  public ghostLaserReady = false;
  public rapidAssaultTimer = 0;
  public instantReflexTimer = 0;
  private missileStormTimer = 0;
  private def1KillCounter = 0;
  private undyingKillCounter = 0;
  private recycleExpCounter = 0;

  // Cumulative stat upgrade bonuses
  private statSpeedBonusRatio = 0;
  private statDamageBonusRatio = 0;
  private statPickupRadiusBonusRatio = 0;
  private statShieldCooldownReduction = 0;
  private statAttackRangeBonusRatio = 0;
  private extraPrimaryProjectiles = 0;

  // Two-tier Paint × Map match modifiers (applied once per match after reset)
  private matchModifiers: MatchModifiers = createNeutralMatchModifiers();

  // Dynamic map environment effects (updated each frame from MapEnvironmentLogic)
  private envTerrainSlowRatio = 0;
  private envMudTargetSpeed: number | null = null;
  private envAttackRangeMult = 1.0;
  private envFireRateMult = 1.0;
  private envDashDistanceMult = 1.0;
  private envWindVelX = 0;
  private envWindVelZ = 0;

  // Smooth knockback impulse velocity
  private knockbackVelX = 0;
  private knockbackVelZ = 0;

  // Primary auto-fire
  private fireCooldown = 0;

  // Armor 3: Electric Aura tick
  private electricAuraTickTimer = 0;

  // Assault 2/3: Dash charges, active burst & post-Dash temporary speed boost
  public dashMaxCharges = 0;
  private dashCooldownTimers: number[] = [];
  private dashTimeRemaining = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  public postDashSpeedBoostTimer = 0;

  // Firepower 1/2/3 timers
  private laserCooldownTimer = 0;
  public isChargingLaser = false;
  private laserChargeElapsed = 0;
  private missileSalvoCooldownTimer = 0;
  public isChargingMissiles = false;
  private missileChargeElapsed = 0;
  public activeSkillCooldown = 0;
  public isChargingShockwave = false;
  private shockwaveChargeElapsed = 0;

  public get isAlive(): boolean {
    return this.hp > 0;
  }

  public get isImmortal(): boolean {
    return this.dashImmortalTimer > 0;
  }

  public get isInvulnerable(): boolean {
    return this.invulnerabilityTimer > 0 || this.dashImmortalTimer > 0;
  }

  public get isDashing(): boolean {
    return this.dashTimeRemaining > 0;
  }

  public get laserChargeProgress(): number {
    if (!this.isChargingLaser) {
      return 0;
    }
    const dur = GAME_CONFIG.upgrades.firepower1.chargeDuration;
    return dur > 0 ? Math.max(0, Math.min(1, this.laserChargeElapsed / dur)) : 1;
  }

  public get missileChargeProgress(): number {
    if (!this.isChargingMissiles) {
      return 0;
    }
    const dur = GAME_CONFIG.upgrades.firepower2.chargeDuration;
    return dur > 0 ? Math.max(0, Math.min(1, this.missileChargeElapsed / dur)) : 1;
  }

  public get shockwaveChargeProgress(): number {
    if (!this.isChargingShockwave) {
      return 0;
    }
    const dur = GAME_CONFIG.upgrades.firepower3.chargeDuration;
    return dur > 0 ? Math.max(0, Math.min(1, this.shockwaveChargeElapsed / dur)) : 1;
  }

  public get damageMultiplier(): number {
    return (1 + this.statDamageBonusRatio) * this.matchModifiers.playerDamageMult;
  }

  public get aoeRadiusMultiplier(): number {
    return this.matchModifiers.playerAoeRadiusMult;
  }

  public get healOnUpgradePick(): number {
    return this.matchModifiers.playerHealOnUpgradePick;
  }

  public get terrainSlowResist(): number {
    return this.matchModifiers.playerTerrainSlowResist;
  }

  private get baseEffectiveMoveSpeed(): number {
    const assaultBonus = this.unlockedModules.has('assault_1')
      ? GAME_CONFIG.upgrades.assault1.speedBonusRatio
      : 0;
    const postDashBonus =
      this.postDashSpeedBoostTimer > 0
        ? GAME_CONFIG.upgrades.assault2.postDashSpeedBonusRatio
        : 0;
    const reflexBonus =
      this.instantReflexTimer > 0
        ? SYNERGY_CONFIG.circuits.instantReflex.speedBonusRatio
        : 0;
    return (
      GAME_CONFIG.player.moveSpeed *
      (1 + assaultBonus + postDashBonus + reflexBonus + this.statSpeedBonusRatio) *
      this.matchModifiers.playerMoveSpeedMult
    );
  }

  public get effectiveTerrainSlowRatio(): number {
    if (this.envMudTargetSpeed !== null) {
      const playerSpeed = this.baseEffectiveMoveSpeed;
      if (playerSpeed <= 0) {
        return 0;
      }
      const slowAmount = Math.max(0, playerSpeed - this.envMudTargetSpeed);
      const actualSlow = slowAmount * (1 - this.matchModifiers.playerTerrainSlowResist);
      return Math.max(0, Math.min(1, actualSlow / playerSpeed));
    }
    return Math.max(
      0,
      Math.min(0.75, this.envTerrainSlowRatio * (1 - this.matchModifiers.playerTerrainSlowResist))
    );
  }

  public get effectiveMoveSpeed(): number {
    const playerSpeed = this.baseEffectiveMoveSpeed;
    if (this.envMudTargetSpeed !== null) {
      const slowAmount = Math.max(0, playerSpeed - this.envMudTargetSpeed);
      return playerSpeed - slowAmount * (1 - this.matchModifiers.playerTerrainSlowResist);
    }
    const terrainMul = Math.max(0.25, 1 - this.effectiveTerrainSlowRatio);
    return playerSpeed * terrainMul;
  }

  public get effectiveFireRate(): number {
    const rapidBonus =
      this.rapidAssaultTimer > 0
        ? SYNERGY_CONFIG.circuits.rapidAssault.fireRateBonusRatio
        : 0;
    return (
      GAME_CONFIG.player.fireRate *
      (1 + rapidBonus) *
      this.matchModifiers.playerFireRateMult *
      this.envFireRateMult
    );
  }

  public get isRapidAssaultActive(): boolean {
    return this.rapidAssaultTimer > 0;
  }

  public get isFaradayActive(): boolean {
    return this.synergy.hasCircuit('cir_faraday_cage') && this.currentShield > 0;
  }

  public get effectiveAuraRadius(): number {
    const base = GAME_CONFIG.upgrades.armor3.auraRadius;
    const faradayScaled = this.isFaradayActive
      ? base * (1 + SYNERGY_CONFIG.circuits.faradayCage.radiusBonusRatio)
      : base;
    return faradayScaled * this.matchModifiers.playerAoeRadiusMult;
  }

  public get effectiveAuraDps(): number {
    const base = GAME_CONFIG.upgrades.armor3.dps;
    return this.isFaradayActive
      ? base * (1 + SYNERGY_CONFIG.circuits.faradayCage.damageBonusRatio)
      : base;
  }

  public get effectiveMissileCount(): number {
    return this.synergy.hasBreakthrough('bt_atk2_salvo')
      ? SYNERGY_CONFIG.breakthroughs.atk2Salvo.missileCount
      : GAME_CONFIG.upgrades.firepower2.missileCount;
  }

  public get effectiveMissileCooldown(): number {
    const base = GAME_CONFIG.upgrades.firepower2.cooldown;
    return this.synergy.hasBreakthrough('bt_atk2_salvo')
      ? base * (1 - SYNERGY_CONFIG.breakthroughs.atk2Salvo.cooldownReductionRatio)
      : base;
  }

  public get effectiveAttackRange(): number {
    return (
      GAME_CONFIG.player.attackRange *
      (1 + this.statAttackRangeBonusRatio) *
      this.matchModifiers.playerAttackRangeMult *
      this.envAttackRangeMult
    );
  }

  public get effectivePickupRadius(): number {
    return (
      GAME_CONFIG.exp.pickupRadius *
      (1 + this.statPickupRadiusBonusRatio) *
      this.matchModifiers.playerExpPickupRangeMult
    );
  }

  public get effectiveShieldRegenInterval(): number {
    const multiplier = Math.max(
      GAME_CONFIG.player.minShieldRegenMultiplier,
      1 - this.statShieldCooldownReduction
    );
    return GAME_CONFIG.player.shieldRegenInterval * multiplier;
  }

  public get dashChargesAvailable(): number {
    return Math.max(0, this.dashMaxCharges - this.dashCooldownTimers.length);
  }

  public get dashNextRechargeRemaining(): number {
    if (this.dashCooldownTimers.length === 0) {
      return 0;
    }
    let minVal = this.dashCooldownTimers[0];
    for (let i = 1; i < this.dashCooldownTimers.length; i++) {
      if (this.dashCooldownTimers[i] < minVal) {
        minVal = this.dashCooldownTimers[i];
      }
    }
    return minVal;
  }

  public hasModule(moduleId: ModuleId): boolean {
    return this.unlockedModules.has(moduleId);
  }

  public onModuleUnlocked(listener: ModuleUnlockListener): () => void {
    this.moduleUnlockListeners.push(listener);
    return () => {
      const idx = this.moduleUnlockListeners.indexOf(listener);
      if (idx >= 0) {
        this.moduleUnlockListeners.splice(idx, 1);
      }
    };
  }

  public onReset(listener: ResetListener): () => void {
    this.resetListeners.push(listener);
    return () => {
      const idx = this.resetListeners.indexOf(listener);
      if (idx >= 0) {
        this.resetListeners.splice(idx, 1);
      }
    };
  }

  public reset(): void {
    this.x = 0;
    this.z = 0;
    this.bodyAngle = 0;
    this.bodyAngularVelocity = 0;
    this.turretAngle = 0;
    this.isMoving = false;

    this.maxHp = GAME_CONFIG.player.initialMaxHp;
    this.hp = this.maxHp;
    this.maxShield = GAME_CONFIG.player.initialMaxShield;
    this.currentShield = this.maxShield;
    this.shieldRegenTimer = 0;
    this.shieldRegenUnlocked = false;

    this.level = 1;
    this.currentExp = 0;
    this.expToNextLevel = getRequiredExpForLevel(1);

    this.invulnerabilityTimer = 0;
    this.dashImmortalTimer = 0;
    this.debugGodMode = false;
    this.fireCooldown = 0;

    this.statSpeedBonusRatio = 0;
    this.statDamageBonusRatio = 0;
    this.statPickupRadiusBonusRatio = 0;
    this.statShieldCooldownReduction = 0;
    this.statAttackRangeBonusRatio = 0;
    this.extraPrimaryProjectiles = 0;

    this.matchModifiers = createNeutralMatchModifiers();
    this.envTerrainSlowRatio = 0;
    this.envMudTargetSpeed = null;
    this.envAttackRangeMult = 1.0;
    this.envFireRateMult = 1.0;
    this.envDashDistanceMult = 1.0;
    this.envWindVelX = 0;
    this.envWindVelZ = 0;
    this.knockbackVelX = 0;
    this.knockbackVelZ = 0;

    this.electricAuraTickTimer = 0;
    this.dashMaxCharges = 0;
    this.dashCooldownTimers = [];
    this.dashTimeRemaining = 0;
    this.dashDirX = 0;
    this.dashDirZ = 1;
    this.postDashSpeedBoostTimer = 0;

    this.laserCooldownTimer = 0;
    this.isChargingLaser = false;
    this.laserChargeElapsed = 0;
    this.missileSalvoCooldownTimer = 0;
    this.isChargingMissiles = false;
    this.missileChargeElapsed = 0;
    this.activeSkillCooldown = 0;
    this.isChargingShockwave = false;
    this.shockwaveChargeElapsed = 0;

    this.unlockedModules.clear();
    this.unlockedStatUpgrades.clear();
    this.synergy.reset();
    this.ghostLaserReady = false;
    this.rapidAssaultTimer = 0;
    this.instantReflexTimer = 0;
    this.missileStormTimer = 0;
    this.def1KillCounter = 0;
    this.undyingKillCounter = 0;
    this.recycleExpCounter = 0;
    for (const listener of this.resetListeners) {
      listener();
    }
  }

  /**
   * Applies fresh 2-tier match modifiers once right after `reset()` when starting a match.
   * Always derives `maxHp` cleanly from base `GAME_CONFIG.player.initialMaxHp` (never compounds).
   */
  public applyMatchModifiers(modifiers: MatchModifiers): void {
    this.matchModifiers = modifiers;
    this.maxHp = Math.max(
      1,
      Math.round(GAME_CONFIG.player.initialMaxHp * modifiers.playerMaxHpMult)
    );
    this.hp = this.maxHp;
  }

  /**
   * Syncs per-frame dynamic map environment effects (Jungle mud speed cap, Desert sandstorm
   * wind push, range & fire-rate penalties) without stacking.
   */
  public setEnvironmentEffects(effects: {
    terrainSlowRatio: number;
    mudTargetSpeed?: number | null;
    attackRangeMult: number;
    fireRateMult?: number;
    dashDistanceMult: number;
    windVelX: number;
    windVelZ: number;
  }): void {
    this.envTerrainSlowRatio = Math.max(0, Math.min(0.75, effects.terrainSlowRatio));
    this.envMudTargetSpeed = effects.mudTargetSpeed ?? null;
    this.envAttackRangeMult = Math.max(0.5, effects.attackRangeMult);
    this.envFireRateMult = Math.max(0.25, effects.fireRateMult ?? 1.0);
    this.envDashDistanceMult = Math.max(0.5, effects.dashDistanceMult);
    this.envWindVelX = effects.windVelX;
    this.envWindVelZ = effects.windVelZ;
  }

  /**
   * Tier-1 coating passive (`m-bac` Titan Phản Quang): restores +1 HP segment
   * whenever the player confirms any upgrade card on Level-Up.
   */
  public applyUpgradePickHeal(): number {
    const amount = this.matchModifiers.playerHealOnUpgradePick;
    if (!this.isAlive || amount <= 0 || this.hp >= this.maxHp) {
      return 0;
    }
    const prevHp = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - prevHp;
  }

  /**
   * Applies a smooth knockback impulse on the XZ plane.
   */
  public applyKnockbackImpulse(
    dirX: number,
    dirZ: number,
    baseImpulse: number,
    envKnockbackMult = 1.0
  ): void {
    if (!this.isAlive || baseImpulse <= 0) {
      return;
    }
    const len = Math.hypot(dirX, dirZ);
    if (len < 0.0001) {
      return;
    }
    const strength = baseImpulse * Math.max(0.2, envKnockbackMult);
    this.knockbackVelX += (dirX / len) * strength;
    this.knockbackVelZ += (dirZ / len) * strength;

    const maxSpeed = 24;
    const curSpeed = Math.hypot(this.knockbackVelX, this.knockbackVelZ);
    if (curSpeed > maxSpeed) {
      const scale = maxSpeed / curSpeed;
      this.knockbackVelX *= scale;
      this.knockbackVelZ *= scale;
    }
  }

  public unlockModule(moduleId: ModuleId): void {
    if (this.unlockedModules.has(moduleId)) {
      return;
    }
    this.unlockedModules.add(moduleId);

    const u = GAME_CONFIG.upgrades;
    switch (moduleId) {
      case 'armor_1':
        this.maxHp += u.armor1.bonusMaxHp;
        this.hp = Math.min(this.maxHp, this.hp + u.armor1.bonusMaxHp);
        break;
      case 'armor_2':
        this.shieldRegenUnlocked = true;
        this.maxShield += u.armor2.bonusMaxShield;
        this.currentShield = Math.min(
          this.maxShield,
          this.currentShield + u.armor2.bonusMaxShield
        );
        if (this.currentShield >= this.maxShield) {
          this.shieldRegenTimer = 0;
        } else if (this.shieldRegenTimer <= 0) {
          this.shieldRegenTimer = this.effectiveShieldRegenInterval;
        }
        break;
      case 'armor_3':
        this.electricAuraTickTimer = 0;
        break;
      case 'assault_1':
        // Speed bonus read dynamically via effectiveMoveSpeed
        break;
      case 'assault_2':
        this.dashMaxCharges = u.assault2.maxCharges;
        this.dashCooldownTimers = [];
        break;
      case 'assault_3':
        this.dashMaxCharges = u.assault3.maxCharges;
        break;
      case 'firepower_1':
        this.laserCooldownTimer = 0.25;
        this.isChargingLaser = false;
        this.laserChargeElapsed = 0;
        break;
      case 'firepower_2':
        this.missileSalvoCooldownTimer = 0.25;
        this.isChargingMissiles = false;
        this.missileChargeElapsed = 0;
        break;
      case 'firepower_3':
        this.activeSkillCooldown = 0;
        this.isChargingShockwave = false;
        this.shockwaveChargeElapsed = 0;
        break;
    }

    for (const listener of this.moduleUnlockListeners) {
      listener(moduleId);
    }
  }

  /**
   * Evaluates 3-tier synergies after any upgrade unlock and returns newly activated toasts.
   */
  public evaluateSynergies(): SynergyActivationToast[] {
    return this.synergy.evaluate(this.unlockedModules, this.unlockedStatUpgrades);
  }

  /**
   * Handles enemy kill triggers for DEF-01 Breakthrough (40 kills -> +1 HP)
   * and Undying Phantom Awakening (3 kills during 3s immortality -> +1 Shield).
   */
  public onEnemyKilled(): { healedHp: boolean; restoredShield: boolean } {
    let healedHp = false;
    let restoredShield = false;

    if (!this.isAlive) {
      return { healedHp, restoredShield };
    }

    if (this.synergy.hasBreakthrough('bt_def1_repair')) {
      this.def1KillCounter += 1;
      if (this.def1KillCounter >= SYNERGY_CONFIG.breakthroughs.def1Repair.killsRequired) {
        this.def1KillCounter = 0;
        if (this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + 1);
          healedHp = true;
        }
      }
    }

    if (this.isImmortal && this.synergy.hasAwakening('undying_phantom')) {
      this.undyingKillCounter += 1;
      if (
        this.undyingKillCounter >= SYNERGY_CONFIG.awakenings.undyingPhantom.killsPerShield
      ) {
        this.undyingKillCounter = 0;
        if (this.maxShield > 0 && this.currentShield < this.maxShield) {
          this.currentShield = Math.min(this.maxShield, this.currentShield + 1);
          if (this.currentShield >= this.maxShield) {
            this.shieldRegenTimer = 0;
          }
          restoredShield = true;
        }
      }
    }

    return { healedHp, restoredShield };
  }

  /**
   * Handles EXP orb pickup triggers for SPD-03 Breakthrough (-0.25s Dash & E CD during immortality)
   * and Battlefield Recycle Circuit (20 EXP -> 3 free mini missiles).
   */
  public onExpOrbCollected(): { reducedCooldown: boolean; spawnRecycleMissiles: number } {
    let reducedCooldown = false;
    let spawnRecycleMissiles = 0;

    if (!this.isAlive) {
      return { reducedCooldown, spawnRecycleMissiles };
    }

    if (this.isImmortal && this.synergy.hasBreakthrough('bt_spd3_siphon')) {
      const cut = SYNERGY_CONFIG.breakthroughs.spd3Siphon.cooldownReductionPerExp;
      if (this.activeSkillCooldown > 0) {
        this.activeSkillCooldown = Math.max(0, this.activeSkillCooldown - cut);
        reducedCooldown = true;
      }
      for (let i = this.dashCooldownTimers.length - 1; i >= 0; i--) {
        this.dashCooldownTimers[i] -= cut;
        reducedCooldown = true;
        if (this.dashCooldownTimers[i] <= 0) {
          this.dashCooldownTimers.splice(i, 1);
        }
      }
    }

    if (this.synergy.hasCircuit('cir_battlefield_recycle')) {
      this.recycleExpCounter += 1;
      if (
        this.recycleExpCounter >=
        SYNERGY_CONFIG.circuits.battlefieldRecycle.expCountRequired
      ) {
        this.recycleExpCounter = 0;
        spawnRecycleMissiles =
          SYNERGY_CONFIG.circuits.battlefieldRecycle.miniMissileCount;
      }
    }

    return { reducedCooldown, spawnRecycleMissiles };
  }

  /**
   * Handles Barrel Overload Circuit: Laser hitting >= 3 enemies cuts missile cooldown by 1.5s.
   */
  public onLaserHitEnemies(hitCount: number): boolean {
    if (
      !this.synergy.hasCircuit('cir_barrel_overload') ||
      hitCount < SYNERGY_CONFIG.circuits.barrelOverload.minEnemiesHit
    ) {
      return false;
    }
    if (this.missileSalvoCooldownTimer > 0) {
      this.missileSalvoCooldownTimer = Math.max(
        0,
        this.missileSalvoCooldownTimer -
          SYNERGY_CONFIG.circuits.barrelOverload.missileCooldownReduction
      );
      return true;
    }
    return false;
  }

  public unlockStatUpgrade(statId: StatUpgradeId): void {
    if (this.unlockedStatUpgrades.has(statId)) {
      return;
    }
    this.unlockedStatUpgrades.add(statId);

    const s = GAME_CONFIG.upgrades.statUpgrades;
    switch (statId) {
      case 'stat_shield_1':
        this.addMaxShield(s.shield[0]);
        break;
      case 'stat_shield_2':
        this.addMaxShield(s.shield[1]);
        break;
      case 'stat_shield_3':
        this.addMaxShield(s.shield[2]);
        break;

      case 'stat_speed_1':
        this.statSpeedBonusRatio += s.speed[0];
        break;
      case 'stat_speed_2':
        this.statSpeedBonusRatio += s.speed[1];
        break;
      case 'stat_speed_3':
        this.statSpeedBonusRatio += s.speed[2];
        break;

      case 'stat_damage_1':
        this.statDamageBonusRatio += s.damage[0];
        break;
      case 'stat_damage_2':
        this.statDamageBonusRatio += s.damage[1];
        break;
      case 'stat_damage_3':
        this.statDamageBonusRatio += s.damage[2];
        break;

      case 'stat_pickup_1':
        this.statPickupRadiusBonusRatio += s.pickupRadius[0];
        break;
      case 'stat_pickup_2':
        this.statPickupRadiusBonusRatio += s.pickupRadius[1];
        break;
      case 'stat_pickup_3':
        this.statPickupRadiusBonusRatio += s.pickupRadius[2];
        break;

      case 'stat_hp_1':
        this.addMaxHp(s.maxHp[0]);
        break;
      case 'stat_hp_2':
        this.addMaxHp(s.maxHp[1]);
        break;
      case 'stat_hp_3':
        this.addMaxHp(s.maxHp[2]);
        break;

      case 'stat_shield_cd_1':
        this.applyShieldCdReduction(s.shieldCooldownReduction[0]);
        break;
      case 'stat_shield_cd_2':
        this.applyShieldCdReduction(s.shieldCooldownReduction[1]);
        break;
      case 'stat_shield_cd_3':
        this.applyShieldCdReduction(s.shieldCooldownReduction[2]);
        break;

      case 'stat_range_1':
        this.statAttackRangeBonusRatio += s.attackRange[0];
        break;
      case 'stat_range_2':
        this.statAttackRangeBonusRatio += s.attackRange[1];
        break;
      case 'stat_range_3':
        this.statAttackRangeBonusRatio += s.attackRange[2];
        break;

      case 'stat_multishot_1':
        this.extraPrimaryProjectiles += s.extraProjectiles[0];
        break;
      case 'stat_multishot_2':
        this.extraPrimaryProjectiles += s.extraProjectiles[1];
        break;
    }
  }

  private addMaxShield(amount: number): void {
    this.maxShield += amount;
    this.currentShield = Math.min(this.maxShield, this.currentShield + amount);
    if (!this.shieldRegenUnlocked || this.currentShield >= this.maxShield) {
      this.shieldRegenTimer = 0;
    }
  }

  private addMaxHp(amount: number): void {
    this.maxHp += amount;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  private applyShieldCdReduction(ratio: number): void {
    this.statShieldCooldownReduction += ratio;
    if (this.shieldRegenUnlocked && this.shieldRegenTimer > 0) {
      this.shieldRegenTimer = Math.min(
        this.shieldRegenTimer,
        this.effectiveShieldRegenInterval
      );
    }
  }

  public healFull(): void {
    this.hp = this.maxHp;
    if (this.maxShield > 0) {
      this.currentShield = this.maxShield;
      this.shieldRegenTimer = 0;
    }
  }

  /**
   * Adds EXP and processes any level-ups using the polynomial curve.
   * Returns the number of levels gained on this pickup.
   */
  public addExp(amount: number): number {
    if (!this.isAlive || amount <= 0) {
      return 0;
    }

    this.currentExp += amount;
    let levelsGained = 0;

    while (this.currentExp >= this.expToNextLevel) {
      this.currentExp -= this.expToNextLevel;
      this.level += 1;
      this.expToNextLevel = getRequiredExpForLevel(this.level);
      levelsGained += 1;
    }

    return levelsGained;
  }

  /**
   * Triggers Dash if unlocked (Assault 2/3), not locked by Shockwave charge, and at least 1 charge is ready.
   */
  public tryTriggerDash(moveInput: MoveVector2D): boolean {
    if (
      !this.isAlive ||
      this.isChargingShockwave ||
      this.dashMaxCharges <= 0 ||
      this.isDashing
    ) {
      return false;
    }
    if (this.dashChargesAvailable <= 0) {
      return false;
    }

    const hasMove = moveInput.x !== 0 || moveInput.z !== 0;
    if (hasMove) {
      const len = Math.hypot(moveInput.x, moveInput.z) || 1;
      this.dashDirX = moveInput.x / len;
      this.dashDirZ = moveInput.z / len;
    } else {
      this.dashDirX = Math.sin(this.bodyAngle);
      this.dashDirZ = Math.cos(this.bodyAngle);
    }

    const u = GAME_CONFIG.upgrades;
    this.dashTimeRemaining = u.assault2.dashDuration;
    this.dashCooldownTimers.push(u.assault2.dashCooldown);

    if (this.unlockedModules.has('assault_3')) {
      this.dashImmortalTimer = u.assault3.immortalDuration;
      this.missileStormTimer = 0.05;
      this.undyingKillCounter = 0;
    }

    return true;
  }

  /**
   * Begins Firepower 3's 1s stationary charge-up if unlocked and off cooldown.
   * Immediately halts player movement; detonation fires when `chargeDuration` elapses.
   */
  public tryTriggerActiveSkill(): boolean {
    if (
      !this.isAlive ||
      !this.unlockedModules.has('firepower_3') ||
      this.activeSkillCooldown > 0 ||
      this.isChargingShockwave
    ) {
      return false;
    }

    this.isChargingShockwave = true;
    this.shockwaveChargeElapsed = 0;
    this.dashTimeRemaining = 0;
    this.bodyAngularVelocity = 0;
    this.isMoving = false;
    return true;
  }

  /**
   * Advances movement, dash, timers, per-segment shield regen, auto-aim, and automatic skills.
   */
  public update(
    dt: number,
    moveInput: MoveVector2D,
    nearestTarget: PointXZ | null,
    hasAnyEnemy: boolean
  ): PlayerUpdateResult {
    const result: PlayerUpdateResult = {
      primaryShots: [],
      laserShot: null,
      triggerMissileSalvo: false,
      miniMissileCount: 0,
      electricAuraPulse: null,
      shockwaveTrigger: null,
      dashJustEnded: false,
      ghostLaserArmed: false,
    };

    if (!this.isAlive) {
      this.isMoving = false;
      this.isChargingLaser = false;
      this.laserChargeElapsed = 0;
      this.isChargingMissiles = false;
      this.missileChargeElapsed = 0;
      this.isChargingShockwave = false;
      this.shockwaveChargeElapsed = 0;
      return result;
    }

    const cfg = GAME_CONFIG.player;
    const u = GAME_CONFIG.upgrades;

    // 1. Update protection & ability timers
    if (this.invulnerabilityTimer > 0) {
      this.invulnerabilityTimer = Math.max(0, this.invulnerabilityTimer - dt);
    }
    if (this.dashImmortalTimer > 0) {
      this.dashImmortalTimer = Math.max(0, this.dashImmortalTimer - dt);
      // Missile Storm Awakening: fire 1 mini missile every 0.5s while immortal
      if (this.synergy.hasAwakening('missile_storm') && hasAnyEnemy) {
        this.missileStormTimer -= dt;
        if (this.missileStormTimer <= 0) {
          this.missileStormTimer += SYNERGY_CONFIG.awakenings.missileStorm.fireInterval;
          result.miniMissileCount += 1;
        }
      }
    } else {
      this.missileStormTimer = 0;
    }
    if (this.postDashSpeedBoostTimer > 0) {
      this.postDashSpeedBoostTimer = Math.max(0, this.postDashSpeedBoostTimer - dt);
    }
    if (this.rapidAssaultTimer > 0) {
      this.rapidAssaultTimer = Math.max(0, this.rapidAssaultTimer - dt);
    }
    if (this.instantReflexTimer > 0) {
      this.instantReflexTimer = Math.max(0, this.instantReflexTimer - dt);
    }
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }
    if (this.activeSkillCooldown > 0) {
      this.activeSkillCooldown = Math.max(0, this.activeSkillCooldown - dt);
    }

    // Independent per-charge Dash cooldowns
    for (let i = this.dashCooldownTimers.length - 1; i >= 0; i--) {
      this.dashCooldownTimers[i] -= dt;
      if (this.dashCooldownTimers[i] <= 0) {
        this.dashCooldownTimers.splice(i, 1);
      }
    }

    // Per-segment Virtual Shield regen: ONLY active once Module Armor 2 (`def-02`) unlocks shield regen
    if (
      this.shieldRegenUnlocked &&
      this.maxShield > 0 &&
      this.currentShield < this.maxShield
    ) {
      if (this.shieldRegenTimer <= 0) {
        this.shieldRegenTimer = this.effectiveShieldRegenInterval;
      }
      this.shieldRegenTimer -= dt;
      if (this.shieldRegenTimer <= 0) {
        this.currentShield = Math.min(this.maxShield, this.currentShield + 1);
        this.shieldRegenTimer =
          this.currentShield < this.maxShield ? this.effectiveShieldRegenInterval : 0;
      }
    } else {
      this.shieldRegenTimer = 0;
    }

    // 2. Movement & Firepower 3 stationary charge lock
    const hasMove = !this.isChargingShockwave && (moveInput.x !== 0 || moveInput.z !== 0);
    this.isMoving = !this.isChargingShockwave && (hasMove || this.dashTimeRemaining > 0);

    if (this.isChargingShockwave) {
      this.shockwaveChargeElapsed += dt;
      if (this.shockwaveChargeElapsed >= u.firepower3.chargeDuration) {
        this.isChargingShockwave = false;
        this.shockwaveChargeElapsed = 0;
        this.activeSkillCooldown = u.firepower3.cooldown;
        result.shockwaveTrigger = {
          x: this.x,
          z: this.z,
          radius: this.effectiveAttackRange * this.matchModifiers.playerAoeRadiusMult,
        };
      }
    } else if (this.dashTimeRemaining > 0) {
      const stepDt = Math.min(dt, this.dashTimeRemaining);
      const dashSpeed =
        (u.assault2.dashDistance * this.envDashDistanceMult) / u.assault2.dashDuration;
      const nextX = this.x + this.dashDirX * dashSpeed * stepDt;
      const nextZ = this.z + this.dashDirZ * dashSpeed * stepDt;
      const clamped = PhysicsSystem.clampToArena(
        nextX,
        nextZ,
        this.radius,
        GAME_CONFIG.world.arenaHalfSize
      );
      this.x = clamped.x;
      this.z = clamped.z;
      this.dashTimeRemaining = Math.max(0, this.dashTimeRemaining - dt);
      if (this.dashTimeRemaining <= 0) {
        this.postDashSpeedBoostTimer = u.assault2.postDashSpeedBoostDuration;
        result.dashJustEnded = true;

        // Rapid Assault Circuit: +60% primary fire rate for 2.5s after Dash
        if (this.synergy.hasCircuit('cir_rapid_assault')) {
          this.rapidAssaultTimer = SYNERGY_CONFIG.circuits.rapidAssault.duration;
        }

        // Ghost Gunner Awakening: arm instant 1.5x-width Laser right after Dash
        if (
          this.synergy.hasAwakening('ghost_gunner') &&
          this.unlockedModules.has('firepower_1')
        ) {
          this.ghostLaserReady = true;
          result.ghostLaserArmed = true;
        }
      }
    } else if (hasMove) {
      const speed = this.effectiveMoveSpeed;
      const nextX = this.x + moveInput.x * speed * dt;
      const nextZ = this.z + moveInput.z * speed * dt;
      const clamped = PhysicsSystem.clampToArena(
        nextX,
        nextZ,
        this.radius,
        GAME_CONFIG.world.arenaHalfSize
      );
      this.x = clamped.x;
      this.z = clamped.z;
    }

    // 2B. Apply gentle environmental wind drift (Desert sandstorm) & decaying knockback velocity
    if (!this.isChargingShockwave && this.dashTimeRemaining <= 0) {
      const hasWind = this.envWindVelX !== 0 || this.envWindVelZ !== 0;
      const hasKb =
        Math.abs(this.knockbackVelX) > 0.02 || Math.abs(this.knockbackVelZ) > 0.02;
      if (hasWind || hasKb) {
        const nextX = this.x + (this.envWindVelX + this.knockbackVelX) * dt;
        const nextZ = this.z + (this.envWindVelZ + this.knockbackVelZ) * dt;
        const clamped = PhysicsSystem.clampToArena(
          nextX,
          nextZ,
          this.radius,
          GAME_CONFIG.world.arenaHalfSize
        );
        this.x = clamped.x;
        this.z = clamped.z;
      }
    }
    if (this.knockbackVelX !== 0 || this.knockbackVelZ !== 0) {
      const damp = Math.exp(-GAME_CONFIG.mapEnvironment.knockback.playerVelocityDamping * dt);
      this.knockbackVelX *= damp;
      this.knockbackVelZ *= damp;
      if (Math.hypot(this.knockbackVelX, this.knockbackVelZ) < 0.04) {
        this.knockbackVelX = 0;
        this.knockbackVelZ = 0;
      }
    }

    // 3A. Hull rotation (bodyAngle): heavy, inertial tank turning along shortest angle [-PI, PI];
    // holds current heading cleanly when stationary or locked during Shockwave charge.
    let targetBodyAngle: number | null = null;
    if (!this.isChargingShockwave) {
      if (this.dashTimeRemaining > 0) {
        targetBodyAngle = Math.atan2(this.dashDirX, this.dashDirZ);
      } else if (hasMove) {
        targetBodyAngle = Math.atan2(moveInput.x, moveInput.z);
      }
    }

    if (targetBodyAngle !== null) {
      const bodyDelta = PhysicsSystem.shortestAngleDelta(this.bodyAngle, targetBodyAngle);
      const maxSpeed = cfg.bodyTurnSpeed;
      // Smooth arrival target velocity ramps down near targetBodyAngle to prevent overshoot
      const desiredAngularVel = Math.max(
        -maxSpeed,
        Math.min(maxSpeed, bodyDelta * cfg.bodyTurnResponse)
      );
      const maxVelChange = cfg.bodyTurnAccel * dt;
      const velDiff = desiredAngularVel - this.bodyAngularVelocity;
      if (Math.abs(velDiff) <= maxVelChange) {
        this.bodyAngularVelocity = desiredAngularVel;
      } else {
        this.bodyAngularVelocity += Math.sign(velDiff) * maxVelChange;
      }
      this.bodyAngularVelocity = Math.max(
        -maxSpeed,
        Math.min(maxSpeed, this.bodyAngularVelocity)
      );

      const angleStep = this.bodyAngularVelocity * dt;
      if (
        Math.abs(bodyDelta) <= 0.001 ||
        (Math.sign(angleStep) === Math.sign(bodyDelta) &&
          Math.abs(angleStep) >= Math.abs(bodyDelta))
      ) {
        this.bodyAngle = PhysicsSystem.normalizeAngle(targetBodyAngle);
        this.bodyAngularVelocity = 0;
      } else {
        this.bodyAngle = PhysicsSystem.normalizeAngle(this.bodyAngle + angleStep);
      }
    } else {
      // Stopped moving: hold current bodyAngle and shed rotational momentum
      this.bodyAngularVelocity = 0;
    }

    // 3B. Turret rotation (turretAngle): smoothly aims at nearest enemy, else realigns gently toward bodyAngle
    let desiredTurretAngle = this.bodyAngle;
    let turretSpeed: number = cfg.turretReturnSpeed;
    if (nearestTarget) {
      const dx = nearestTarget.x - this.x;
      const dz = nearestTarget.z - this.z;
      if (dx * dx + dz * dz > 0.0001) {
        desiredTurretAngle = Math.atan2(dx, dz);
        turretSpeed = cfg.turretTurnSpeed;
      }
    }

    const turretDelta = PhysicsSystem.shortestAngleDelta(
      this.turretAngle,
      desiredTurretAngle
    );
    const maxTurretStep = turretSpeed * dt;
    if (Math.abs(turretDelta) <= maxTurretStep) {
      this.turretAngle = desiredTurretAngle;
    } else {
      this.turretAngle += Math.sign(turretDelta) * maxTurretStep;
    }

    // 4. Primary auto-shooter: fires strictly along turretAngle from `p-tren` origin (with fan spread when upgraded)
    if (nearestTarget && this.fireCooldown <= 0) {
      const totalShots = 1 + this.extraPrimaryProjectiles;
      const shotDamage = GAME_CONFIG.projectile.damage * this.damageMultiplier;
      const halfSpreadIndex = (totalShots - 1) / 2;
      const turretPivot = this.getTurretPivotXZ();

      for (let i = 0; i < totalShots; i++) {
        const offsetAngle = (i - halfSpreadIndex) * cfg.primarySpreadRad;
        const angle = this.turretAngle + offsetAngle;
        const dirX = Math.sin(angle);
        const dirZ = Math.cos(angle);
        result.primaryShots.push({
          x: turretPivot.x + dirX * cfg.muzzleForwardOffset,
          z: turretPivot.z + dirZ * cfg.muzzleForwardOffset,
          dirX,
          dirZ,
          damage: shotDamage,
        });
      }

      this.fireCooldown = 1 / this.effectiveFireRate;
    }

    // 5. Armor 3: Electric Aura periodic DPS pulse (scaled by damageMultiplier + Faraday + Chain Breakthrough)
    if (this.unlockedModules.has('armor_3')) {
      this.electricAuraTickTimer -= dt;
      if (this.electricAuraTickTimer <= 0) {
        this.electricAuraTickTimer += u.armor3.tickInterval;
        const hasChain = this.synergy.hasBreakthrough('bt_def3_chain');
        result.electricAuraPulse = {
          x: this.x,
          z: this.z,
          radius: this.effectiveAuraRadius,
          damage: this.effectiveAuraDps * this.damageMultiplier * u.armor3.tickInterval,
          applySlow: hasChain,
          chainTargets: hasChain ? SYNERGY_CONFIG.breakthroughs.def3Chain.chainTargets : 0,
        };
      }
    }

    // 6. Firepower 1: 1s muzzle charge-up (or instant Ghost Gunner shot!) -> Heavy piercing Laser
    if (this.unlockedModules.has('firepower_1')) {
      const hasOverheat = this.synergy.hasBreakthrough('bt_atk1_overheat');
      const overheatMul = hasOverheat
        ? 1 + SYNERGY_CONFIG.breakthroughs.atk1Overheat.widthBonusRatio
        : 1;

      if (this.ghostLaserReady) {
        // Ghost Gunner Awakening: skip 1s charge immediately and fire 1.5x wide Laser
        this.ghostLaserReady = false;
        this.isChargingLaser = false;
        this.laserChargeElapsed = 0;
        this.laserCooldownTimer = u.firepower1.cooldown;

        const dirX = Math.sin(this.turretAngle);
        const dirZ = Math.cos(this.turretAngle);
        const rightX = Math.cos(this.turretAngle);
        const rightZ = -Math.sin(this.turretAngle);
        const turretPivot = this.getTurretPivotXZ();
        const originCfg = u.firepower1.laserMuzzleOffset;
        result.laserShot = {
          startX:
            turretPivot.x +
            dirX * originCfg.forwardOffset +
            rightX * originCfg.sideOffset,
          startZ:
            turretPivot.z +
            dirZ * originCfg.forwardOffset +
            rightZ * originCfg.sideOffset,
          dirX,
          dirZ,
          length: u.firepower1.beamLength,
          halfWidth:
            u.firepower1.beamHalfWidth *
            overheatMul *
            SYNERGY_CONFIG.awakenings.ghostGunner.laserWidthMultiplier,
          damage: u.firepower1.damage * this.damageMultiplier,
          isGhostEnhanced: true,
          hasOverheat,
        };
      } else if (this.isChargingLaser) {
        this.laserChargeElapsed += dt;
        if (this.laserChargeElapsed >= u.firepower1.chargeDuration) {
          this.isChargingLaser = false;
          this.laserChargeElapsed = 0;
          this.laserCooldownTimer = u.firepower1.cooldown;

          const dirX = Math.sin(this.turretAngle);
          const dirZ = Math.cos(this.turretAngle);
          const rightX = Math.cos(this.turretAngle);
          const rightZ = -Math.sin(this.turretAngle);
          const turretPivot = this.getTurretPivotXZ();
          const originCfg = u.firepower1.laserMuzzleOffset;
          result.laserShot = {
            startX:
              turretPivot.x +
              dirX * originCfg.forwardOffset +
              rightX * originCfg.sideOffset,
            startZ:
              turretPivot.z +
              dirZ * originCfg.forwardOffset +
              rightZ * originCfg.sideOffset,
            dirX,
            dirZ,
            length: u.firepower1.beamLength,
            halfWidth: u.firepower1.beamHalfWidth * overheatMul,
            damage: u.firepower1.damage * this.damageMultiplier,
            isGhostEnhanced: false,
            hasOverheat,
          };
        }
      } else {
        this.laserCooldownTimer -= dt;
        if (this.laserCooldownTimer <= 0) {
          this.isChargingLaser = true;
          this.laserChargeElapsed = 0;
        }
      }
    }

    // 7. Firepower 2: Top-barrel particle charge-up -> Automatic 5 (or 8) Missile curved salvo
    if (this.unlockedModules.has('firepower_2')) {
      if (this.isChargingMissiles) {
        this.missileChargeElapsed += dt;
        if (this.missileChargeElapsed >= u.firepower2.chargeDuration) {
          this.isChargingMissiles = false;
          this.missileChargeElapsed = 0;
          this.missileSalvoCooldownTimer = this.effectiveMissileCooldown;
          result.triggerMissileSalvo = true;
        }
      } else {
        if (this.missileSalvoCooldownTimer > 0) {
          this.missileSalvoCooldownTimer = Math.max(
            0,
            this.missileSalvoCooldownTimer - dt
          );
        }
        if (this.missileSalvoCooldownTimer <= 0 && hasAnyEnemy) {
          this.isChargingMissiles = true;
          this.missileChargeElapsed = 0;
        }
      }
    }

    return result;
  }

  /**
   * Segmented damage: drains virtual shield first (1 hit = 1 shield segment),
   * then drains HP segments once shield is depleted. Ignored during i-frames or immortality.
   */
  public takeDamage(segments: number = GAME_CONFIG.player.damagePerHit): DamageOutcome {
    if (!this.isAlive || this.debugGodMode || this.isInvulnerable || segments <= 0) {
      return {
        tookDamage: false,
        brokeShield: false,
        lostHp: false,
        triggeredInstantReflex: false,
      };
    }

    let brokeShield = false;
    let lostHp = false;
    let triggeredInstantReflex = false;

    if (this.currentShield > 0) {
      this.currentShield = Math.max(0, this.currentShield - segments);
      brokeShield = true;
      if (
        this.shieldRegenUnlocked &&
        this.currentShield < this.maxShield &&
        this.shieldRegenTimer <= 0
      ) {
        this.shieldRegenTimer = this.effectiveShieldRegenInterval;
      }
    } else {
      this.hp = Math.max(0, this.hp - segments);
      lostHp = true;

      // Instant Reflex Circuit: on real HP loss, cut shield regen remaining by 50% + 2s +30% speed
      if (this.isAlive && this.synergy.hasCircuit('cir_instant_reflex')) {
        const cfg = SYNERGY_CONFIG.circuits.instantReflex;
        if (
          this.shieldRegenUnlocked &&
          this.maxShield > 0 &&
          this.currentShield < this.maxShield
        ) {
          if (this.shieldRegenTimer <= 0) {
            this.shieldRegenTimer = this.effectiveShieldRegenInterval;
          }
          this.shieldRegenTimer *= 1 - cfg.shieldRegenCutRatio;
        }
        this.instantReflexTimer = cfg.duration;
        triggeredInstantReflex = true;
      }
    }

    this.invulnerabilityTimer = GAME_CONFIG.player.invulnerabilityDuration;
    return {
      tookDamage: true,
      brokeShield,
      lostHp,
      triggeredInstantReflex,
    };
  }

  /**
   * Direct true-HP tick damage from standing outside the Red Static Arena Zone
   * (1 HP/sec, bypasses regular hit i-frames so zone boundary is always dangerous).
   */
  public takeZoneDamage(segments: number = GAME_CONFIG.arenaZone.outsideDamagePerTick): DamageOutcome {
    if (!this.isAlive || this.debugGodMode || segments <= 0) {
      return {
        tookDamage: false,
        brokeShield: false,
        lostHp: false,
        triggeredInstantReflex: false,
      };
    }

    this.hp = Math.max(0, this.hp - segments);
    return {
      tookDamage: true,
      brokeShield: false,
      lostHp: true,
      triggeredInstantReflex: false,
    };
  }
}
