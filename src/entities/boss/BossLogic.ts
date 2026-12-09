import { GAME_CONFIG, type BossVariantConfig } from '../../config/gameConfig';
import { PhysicsSystem, type CircleCollider } from '../../core/PhysicsSystem';
import {
  NEUTRAL_ENEMY_MODIFIERS,
  type EnemyMatchModifiers,
} from '../../logic/MatchModifiers';

export type BossAttackId = 1 | 2 | 3 | 4;
export type BossPhase =
  | 'ENTERING'
  | 'IDLE'
  | 'CHARGING'
  | 'ATTACKING'
  | 'DYING'
  | 'DEAD';

export interface BossHomingMissileState extends CircleCollider {
  readonly id: number;
  x: number;
  z: number;
  angle: number;
  lifetimeRemaining: number;
  maxLifetime: number;
  isAlive: boolean;
}

export interface BossArtilleryTargetState {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  elapsed: number;
  readonly fillDuration: number;
  detonated: boolean;
}

/**
 * Attack 2 persistent ground static electric pool:
 * - Phase 1 (0.0s -> 3.0s): `isActiveDamage = true`, deals tick damage to Player inside radius.
 * - Phase 2 (3.0s -> 4.0s): `isActiveDamage = false` (STRICTLY 0 damage), fades smoothly 1 -> 0.
 */
export interface BossElectricPoolState {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  elapsed: number;
  readonly activeDuration: number;
  readonly fadeDuration: number;
  isActiveDamage: boolean;
  fadeAlpha: number;
  damageTickTimer: number;
}

export interface BossGoldLaserState {
  active: boolean;
  isCharging: boolean;
  isFiring: boolean;
  isLocked: boolean;
  chargeProgress: number;
  fireProgress: number;
  originX: number;
  originZ: number;
  angle: number;
  length: number;
  width: number;
  halfWidth: number;
}

export interface BossCarpetBombState {
  active: boolean;
  isCharging: boolean;
  isDetonating: boolean;
  chargeProgress: number;
  detonationProgress: number;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  centerX: number;
  centerZ: number;
  angle: number;
  width: number;
  halfWidth: number;
  length: number;
}

export interface BossBurstEvent {
  readonly kind:
    | 'missile_launch'
    | 'missile_explode'
    | 'artillery_impact'
    | 'laser_fire'
    | 'carpet_burst'
    | 'boss_death_mini'
    | 'boss_death_final';
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly angle?: number;
}

export interface BossShakeEvent {
  readonly intensity: number;
  readonly duration: number;
}

export interface BossActiveAttackSlot {
  readonly attackId: BossAttackId;
  stage: 'CHARGING' | 'ATTACKING';
  timer: number;
  total: number;
  chargeProgress: number;
  artilleryShotsRemaining: number;
  artilleryShotTimer: number;
  carpetBurstTimer: number;
}

export interface BossUpdateOutput {
  readonly enteredCombat: boolean;
  readonly playerDamagedBy: number;
  readonly bursts: BossBurstEvent[];
  readonly shakes: BossShakeEvent[];
  readonly victoryTriggered: boolean;
}

/**
 * Pure gameplay state & AI state machine for `boss-01`:
 * - 10x HP (`32000`), 1.5x attack hitboxes, random attack selection & 1.5x faster cadence.
 * - Attack 2 leaves persistent ground Static Electric Pools (3.0s active damage + 1.0s safe fade).
 * - Bulletproof single-trigger `DYING -> DEAD -> VICTORY` sequence using an independent
 *   `deathPosition` snapshot so death VFX never crash or freeze the animation loop.
 * Zero Three.js dependencies.
 */
interface TurretAngleSample {
  readonly time: number;
  readonly angle: number;
}

export class BossLogic implements CircleCollider {
  public readonly id = -9999;
  public readonly variant: BossVariantConfig;
  public x = 0;
  public z: number = GAME_CONFIG.boss.entranceStartOffsetZ;
  /** Upper turret (`p-tren`) heading (radians, 0 = +Z): smoothly tracks Player at slow speed */
  public turretAngle = 0;
  /** Lower hull (`p-duoi`) & movement heading (radians, 0 = +Z): lags `bossHullDelaySec` (1.0s) behind `p-tren` */
  public hullAngle = 0;
  public hp: number = GAME_CONFIG.boss.maxHp;
  public readonly maxHp: number = GAME_CONFIG.boss.maxHp;
  public readonly radius: number;
  public readonly contactDamage: number = GAME_CONFIG.boss.contactDamage;

  public phase: BossPhase = 'ENTERING';
  public currentAttack: BossAttackId | null = null;
  public activeAttacks: BossActiveAttackSlot[] = [];
  public chargeProgress = 0;
  public hitFlashTimer = 0;
  public entranceStepClock = 0;

  /** Phase 2 Overload (< 25% HP): triggered once, 2.0s overhead banner + red aura + 2 simultaneous attacks */
  public isPhase2 = false;
  public overloadBannerRemaining = 0;

  /** Single-trigger death guards & independent death coordinates for clean final explosion */
  public isDying = false;
  public hideModel = false;
  public readonly deathPosition = { x: 0, z: 0 };

  // Active sub-attack states (read directly by BossAttackVfx & GameEngine)
  public missiles: BossHomingMissileState[] = [];
  public artilleryTargets: BossArtilleryTargetState[] = [];
  public electricPools: BossElectricPoolState[] = [];
  public readonly goldLaser: BossGoldLaserState = {
    active: false,
    isCharging: false,
    isFiring: false,
    isLocked: false,
    chargeProgress: 0,
    fireProgress: 0,
    originX: 0,
    originZ: 0,
    angle: 0,
    length: GAME_CONFIG.boss.attack3GoldLaser.beamLength,
    width: GAME_CONFIG.boss.attack3GoldLaser.beamWidth,
    halfWidth: GAME_CONFIG.boss.attack3GoldLaser.beamHalfWidth,
  };
  public readonly carpetBomb: BossCarpetBombState = {
    active: false,
    isCharging: false,
    isDetonating: false,
    chargeProgress: 0,
    detonationProgress: 0,
    startX: 0,
    startZ: 0,
    endX: 0,
    endZ: 0,
    centerX: 0,
    centerZ: 0,
    angle: 0,
    width: 9.7,
    halfWidth: 4.85,
    length: GAME_CONFIG.boss.attack4CarpetBomb.stripLength,
  };

  private readonly playerRefSize: number;
  private readonly mods: EnemyMatchModifiers;
  private restTimer: number = GAME_CONFIG.boss.bossAttackCooldownMinSec;
  private headingClock = 0;
  private readonly turretHistory: TurretAngleSample[] = [];

  // Death sequence timeline (independent from mesh)
  private deathElapsed = 0;
  private deathBurstTimer = 0;
  private finalBlastEmitted = false;
  private victoryEmitted = false;

  // Random attack selection tracking (avoids > maxConsecutiveSameAttack repeats)
  private lastAttack: BossAttackId | null = null;
  private consecutiveRepeatCount = 0;
  private nextSubId = 1;

  constructor(
    variant: BossVariantConfig = GAME_CONFIG.boss.variantsByMap['sa-mac'],
    measuredBodyWidth?: number,
    playerRefSize = 3.245,
    mods: EnemyMatchModifiers = NEUTRAL_ENEMY_MODIFIERS
  ) {
    const cfg = GAME_CONFIG.boss;
    this.variant = variant;
    this.mods = mods;
    this.radius =
      measuredBodyWidth && measuredBodyWidth > 0.5
        ? measuredBodyWidth * 0.5
        : cfg.hitboxRadius;
    this.playerRefSize = Math.max(1.5, playerRefSize);
    this.x = 0;
    this.z = cfg.entranceStartOffsetZ;
    this.turretAngle = 0;
    this.hullAngle = 0;
    this.restTimer = cfg.bossAttackCooldownMinSec * this.mods.attackCooldownMult;
    this.turretHistory.push({ time: 0, angle: 0 });
  }

  /** Alias for turret (`p-tren`) aiming angle for read-only consumers */
  public get rotationY(): number {
    return this.turretAngle;
  }

  public get projectileOriginY(): number {
    return this.variant.projectileOriginOffset.y;
  }

  public get laserOriginY(): number {
    return this.variant.laserOriginOffset.y;
  }

  public get isAlive(): boolean {
    return this.hp > 0 && !this.isDying && this.phase !== 'DYING' && this.phase !== 'DEAD';
  }

  public get isInvulnerable(): boolean {
    return (
      this.isDying ||
      this.phase === 'ENTERING' ||
      this.phase === 'DYING' ||
      this.phase === 'DEAD'
    );
  }

  public get isInCombat(): boolean {
    return (
      !this.isDying &&
      (this.phase === 'IDLE' ||
        this.phase === 'CHARGING' ||
        this.phase === 'ATTACKING')
    );
  }

  public get isChargingAttack(): boolean {
    return !this.isDying && this.phase === 'CHARGING';
  }

  /** Returns the world-space XZ center of the `p-tren` turret ring pivot (rotated by `hullAngle`) */
  public getTurretPivotXZ(): { x: number; z: number } {
    const pivotZ = this.variant.turretPivotOffsetZ;
    return {
      x: this.x + Math.sin(this.hullAngle) * pivotZ,
      z: this.z + Math.cos(this.hullAngle) * pivotZ,
    };
  }

  public getMuzzleXZ(): { x: number; z: number } {
    const pivot = this.getTurretPivotXZ();
    const { x: side, z: forward } = this.variant.projectileOriginOffset;
    const sinA = Math.sin(this.turretAngle);
    const cosA = Math.cos(this.turretAngle);
    return {
      x: pivot.x + sinA * forward + cosA * side,
      z: pivot.z + cosA * forward - sinA * side,
    };
  }

  public getLaserMuzzleXZ(angle: number = this.turretAngle): { x: number; z: number } {
    const pivot = this.getTurretPivotXZ();
    const { x: side, z: forward } = this.variant.laserOriginOffset;
    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);
    return {
      x: pivot.x + sinA * forward + cosA * side,
      z: pivot.z + cosA * forward - sinA * side,
    };
  }

  private recordTurretHeading(angle: number): void {
    const keepWindow = GAME_CONFIG.boss.bossHullDelaySec + 0.6;
    this.turretHistory.push({ time: this.headingClock, angle });
    while (
      this.turretHistory.length > 2 &&
      this.turretHistory[1].time < this.headingClock - keepWindow
    ) {
      this.turretHistory.shift();
    }
  }

  private sampleDelayedTurretAngle(targetTime: number): number {
    const hist = this.turretHistory;
    if (hist.length === 0) {
      return this.turretAngle;
    }
    if (targetTime <= hist[0].time) {
      return hist[0].angle;
    }
    const lastIdx = hist.length - 1;
    if (targetTime >= hist[lastIdx].time) {
      return hist[lastIdx].angle;
    }

    for (let i = 0; i < lastIdx; i++) {
      const a = hist[i];
      const b = hist[i + 1];
      if (targetTime >= a.time && targetTime <= b.time) {
        const span = Math.max(0.0001, b.time - a.time);
        const alpha = (targetTime - a.time) / span;
        const delta = PhysicsSystem.shortestAngleDelta(a.angle, b.angle);
        return PhysicsSystem.normalizeAngle(a.angle + delta * alpha);
      }
    }
    return hist[lastIdx].angle;
  }

  public takeDamage(amount: number): boolean {
    if (!this.isAlive || this.isInvulnerable || amount <= 0) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = GAME_CONFIG.enemy.hitFlashDuration;
    if (this.hp <= 0) {
      this.beginDeathSequence();
      return true;
    }

    // Trigger Phase 2 Overload strictly once when HP drops below 25%
    const p2Cfg = GAME_CONFIG.boss.phase2;
    if (!this.isPhase2 && this.hp < this.maxHp * p2Cfg.hpThresholdRatio) {
      this.isPhase2 = true;
      this.overloadBannerRemaining = p2Cfg.bannerDurationSec;
    }
    return false;
  }

  private beginDeathSequence(): void {
    if (this.isDying || this.phase === 'DYING' || this.phase === 'DEAD') {
      return;
    }
    this.isDying = true;
    this.phase = 'DYING';
    this.hideModel = false;
    this.deathPosition.x = this.x;
    this.deathPosition.z = this.z;
    this.currentAttack = null;
    this.activeAttacks = [];
    this.chargeProgress = 0;
    this.hitFlashTimer = 0;
    this.isPhase2 = false;
    this.overloadBannerRemaining = 0;
    this.deathElapsed = 0;
    this.deathBurstTimer = 0;
    this.finalBlastEmitted = false;
    this.victoryEmitted = false;

    // Immediately clear all active attacks, AOEs, & electric pools so player stays safe
    this.missiles = [];
    this.artilleryTargets = [];
    this.electricPools = [];
    this.goldLaser.active = false;
    this.goldLaser.isCharging = false;
    this.goldLaser.isFiring = false;
    this.carpetBomb.active = false;
    this.carpetBomb.isCharging = false;
    this.carpetBomb.isDetonating = false;
  }

  public update(
    dt: number,
    player: CircleCollider,
    playerMoveSpeed: number
  ): BossUpdateOutput {
    const cfg = GAME_CONFIG.boss;
    const bursts: BossBurstEvent[] = [];
    const shakes: BossShakeEvent[] = [];
    let enteredCombat = false;
    let playerDamagedBy = 0;
    let victoryTriggered = false;

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }
    if (this.overloadBannerRemaining > 0) {
      this.overloadBannerRemaining = Math.max(0, this.overloadBannerRemaining - dt);
    }

    // 0. Standardized Death Sequence: mini-explosions -> hide model on main detonation -> let VFX finish -> Victory
    if (this.phase === 'DYING') {
      this.deathElapsed += dt;
      const miniDur = cfg.deathMiniBlastDurationSec;
      const totalDur = miniDur + cfg.deathFinalVfxWaitSec;

      if (!this.finalBlastEmitted && this.deathElapsed < miniDur) {
        this.deathBurstTimer -= dt;
        if (this.deathBurstTimer <= 0) {
          this.deathBurstTimer = 0.16;
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * this.radius * 0.95;
          bursts.push({
            kind: 'boss_death_mini',
            x: this.deathPosition.x + Math.cos(a) * r,
            z: this.deathPosition.z + Math.sin(a) * r,
            radius: 2.8,
          });
          shakes.push({ intensity: 0.5, duration: 0.16 });
        }
      }

      if (!this.finalBlastEmitted && this.deathElapsed >= miniDur) {
        this.finalBlastEmitted = true;
        this.hideModel = true;
        bursts.push({
          kind: 'boss_death_final',
          x: this.deathPosition.x,
          z: this.deathPosition.z,
          radius: this.radius * 2.5,
        });
        shakes.push({ intensity: 1.5, duration: 0.52 });
      }

      if (!this.victoryEmitted && this.deathElapsed >= totalDur) {
        this.victoryEmitted = true;
        this.phase = 'DEAD';
        victoryTriggered = true;
      }

      return {
        enteredCombat,
        playerDamagedBy,
        bursts,
        shakes,
        victoryTriggered,
      };
    }

    if (this.phase === 'DEAD') {
      return {
        enteredCombat,
        playerDamagedBy,
        bursts,
        shakes,
        victoryTriggered,
      };
    }

    // 1. Entrance march from outer edge into (0, 0)
    if (this.phase === 'ENTERING') {
      this.entranceStepClock += dt;
      const dx = 0 - this.x;
      const dz = 0 - this.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.01) {
        const marchAngle = Math.atan2(dx, dz);
        this.hullAngle = marchAngle;
        this.turretAngle = marchAngle;
      }
      const step = cfg.entranceSpeed * dt;
      if (dist <= step) {
        this.x = 0;
        this.z = 0;
        this.headingClock = 0;
        this.turretHistory.length = 0;
        this.turretHistory.push({ time: 0, angle: this.turretAngle });
        this.phase = 'IDLE';
        this.restTimer = cfg.bossAttackCooldownMinSec * this.mods.attackCooldownMult;
        enteredCombat = true;
        shakes.push({ intensity: 0.72, duration: 0.28 });
      } else {
        this.x += (dx / dist) * step;
        this.z += (dz / dist) * step;
      }
      return {
        enteredCombat,
        playerDamagedBy,
        bursts,
        shakes,
        victoryTriggered,
      };
    }

    // 2. Decoupled `p-tren` slow turret tracking + `1.0s`-delayed `p-duoi` hull & pursuit movement
    this.headingClock += dt;
    const isAngleLocked =
      this.goldLaser.active &&
      (this.goldLaser.isLocked || this.goldLaser.isFiring);

    if (!isAngleLocked) {
      const targetAngle = Math.atan2(player.x - this.x, player.z - this.z);
      const delta = PhysicsSystem.shortestAngleDelta(this.turretAngle, targetAngle);
      const maxTurretTurn = cfg.bossTurretTurnSpeed * dt;
      this.turretAngle = PhysicsSystem.normalizeAngle(
        this.turretAngle + Math.max(-maxTurretTurn, Math.min(maxTurretTurn, delta))
      );
    }

    // Record `p-tren` angle history and steer `p-duoi` + movement vector toward the angle from `1.0s` ago
    this.recordTurretHeading(this.turretAngle);
    const delayedHullTarget = this.sampleDelayedTurretAngle(
      this.headingClock - cfg.bossHullDelaySec
    );
    const hullDelta = PhysicsSystem.shortestAngleDelta(
      this.hullAngle,
      delayedHullTarget
    );
    const maxHullTurn = cfg.bossHullTurnSpeed * dt;
    this.hullAngle = PhysicsSystem.normalizeAngle(
      this.hullAngle + Math.max(-maxHullTurn, Math.min(maxHullTurn, hullDelta))
    );

    const toPx = player.x - this.x;
    const toPz = player.z - this.z;
    const distToPlayer = Math.hypot(toPx, toPz);
    const chaseSpeed =
      Math.max(0.5, playerMoveSpeed * cfg.chasePlayerSpeedRatio) *
      this.mods.moveSpeedMult;
    if (distToPlayer > cfg.chaseStopDistance) {
      const step = Math.min(chaseSpeed * dt, distToPlayer - cfg.chaseStopDistance);
      this.x += Math.sin(this.hullAngle) * step;
      this.z += Math.cos(this.hullAngle) * step;
    }

    // Keep Boss strictly inside the locked Red Arena Zone boundary
    const lockedZoneRadius =
      (GAME_CONFIG.arenaZone.finalDiameterAttackRangeMultiplier *
        GAME_CONFIG.player.attackRange) *
      0.5;
    const maxBossOrbit = Math.max(1, lockedZoneRadius - this.radius);
    const distFromCenter = Math.hypot(this.x, this.z);
    if (distFromCenter > maxBossOrbit) {
      const clampFactor = maxBossOrbit / distFromCenter;
      this.x *= clampFactor;
      this.z *= clampFactor;
    }

    // 3. Always update in-flight Homing Missiles, Artillery Targets, and Ground Static Electric Pools
    const missileHit = this.updateHomingMissiles(
      dt,
      player,
      playerMoveSpeed,
      bursts,
      shakes
    );
    if (missileHit > 0) {
      playerDamagedBy = Math.max(playerDamagedBy, missileHit);
    }

    const artilleryHit = this.updateArtilleryTargets(dt, player, bursts, shakes);
    if (artilleryHit > 0) {
      playerDamagedBy = Math.max(playerDamagedBy, artilleryHit);
    }

    const poolHit = this.updateElectricPools(dt, player);
    if (poolHit > 0) {
      playerDamagedBy = Math.max(playerDamagedBy, poolHit);
    }

    // 4. Main Boss Attack State Machine (Phase 1: 1 random attack; Phase 2: 2 distinct simultaneous attacks)
    if (this.activeAttacks.length === 0) {
      this.phase = 'IDLE';
      this.currentAttack = null;
      this.chargeProgress = 0;
      this.restTimer -= dt;
      if (this.restTimer <= 0) {
        if (this.isPhase2) {
          const [first, second] = this.pickTwoDistinctAttacks();
          this.enqueueAttackCharge(first, player);
          this.enqueueAttackCharge(second, player);
        } else {
          this.enqueueAttackCharge(this.pickRandomAttack(), player);
        }
        this.syncPhaseFromActiveAttacks();
      }
    } else {
      const survivingSlots: BossActiveAttackSlot[] = [];

      for (let i = 0; i < this.activeAttacks.length; i++) {
        const slot = this.activeAttacks[i];
        if (slot.stage === 'CHARGING') {
          slot.timer -= dt;
          slot.chargeProgress = Math.max(
            0,
            Math.min(1, 1 - slot.timer / Math.max(0.05, slot.total))
          );

          if (slot.attackId === 3 && this.goldLaser.active) {
            const lCfg = cfg.attack3GoldLaser;
            const scaledLockRemaining =
              lCfg.lockDirectionRemainingSec * this.mods.telegraphDurationMult;
            this.goldLaser.chargeProgress = slot.chargeProgress;
            this.goldLaser.isLocked = slot.timer <= scaledLockRemaining;
            if (!this.goldLaser.isLocked) {
              this.goldLaser.angle = this.rotationY;
            }
            const muzzle = this.getLaserMuzzleXZ(this.goldLaser.angle);
            this.goldLaser.originX = muzzle.x;
            this.goldLaser.originZ = muzzle.z;
          } else if (slot.attackId === 4 && this.carpetBomb.active) {
            this.carpetBomb.chargeProgress = slot.chargeProgress;
          }

          if (slot.timer <= 0) {
            const release = this.enterSlotRelease(slot, player, bursts, shakes);
            if (release.damage > 0) {
              playerDamagedBy = Math.max(playerDamagedBy, release.damage);
            }
            if (!release.completed) {
              survivingSlots.push(slot);
            }
          } else {
            survivingSlots.push(slot);
          }
        } else {
          const step = this.updateSlotAttacking(slot, dt, player, bursts, shakes);
          if (step.damage > 0) {
            playerDamagedBy = Math.max(playerDamagedBy, step.damage);
          }
          if (!step.completed) {
            survivingSlots.push(slot);
          }
        }
      }

      this.activeAttacks = survivingSlots;
      if (this.activeAttacks.length === 0) {
        this.finishCurrentVolley();
      } else {
        this.syncPhaseFromActiveAttacks();
      }
    }

    return {
      enteredCombat,
      playerDamagedBy,
      bursts,
      shakes,
      victoryTriggered,
    };
  }

  private syncPhaseFromActiveAttacks(): void {
    let maxCharge = 0;
    let anyCharging = false;
    for (let i = 0; i < this.activeAttacks.length; i++) {
      const slot = this.activeAttacks[i];
      if (slot.stage === 'CHARGING') {
        anyCharging = true;
        if (slot.chargeProgress > maxCharge) {
          maxCharge = slot.chargeProgress;
        }
      }
    }
    this.currentAttack = this.activeAttacks[0]?.attackId ?? null;
    this.chargeProgress = anyCharging ? maxCharge : 0;
    this.phase = anyCharging ? 'CHARGING' : 'ATTACKING';
  }

  /**
   * Truly random selection across all 4 attacks (1..4), preventing the exact same attack
   * from repeating more than `maxConsecutiveSameAttack` (2) times in a row.
   */
  private pickRandomAttack(): BossAttackId {
    const all: readonly BossAttackId[] = [1, 2, 3, 4];
    const maxRepeats = GAME_CONFIG.boss.maxConsecutiveSameAttack;
    let pool: readonly BossAttackId[] = all;

    if (
      this.lastAttack !== null &&
      this.consecutiveRepeatCount >= maxRepeats
    ) {
      pool = all.filter((id) => id !== this.lastAttack);
    }

    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen === this.lastAttack) {
      this.consecutiveRepeatCount += 1;
    } else {
      this.lastAttack = chosen;
      this.consecutiveRepeatCount = 1;
    }
    return chosen;
  }

  /** Phase 2: picks 2 distinct attacks from [1, 2, 3, 4] to fire simultaneously */
  private pickTwoDistinctAttacks(): [BossAttackId, BossAttackId] {
    const first = this.pickRandomAttack();
    const others = ([1, 2, 3, 4] as readonly BossAttackId[]).filter(
      (id) => id !== first
    );
    const second = others[Math.floor(Math.random() * others.length)];
    return [first, second];
  }

  private enqueueAttackCharge(attack: BossAttackId, player: CircleCollider): void {
    const cfg = GAME_CONFIG.boss;
    const telegraphMult = this.mods.telegraphDurationMult;
    let total = 1;

    if (attack === 1) {
      total = cfg.attack1HomingMissile.chargeDurationSec * telegraphMult;
    } else if (attack === 2) {
      total = cfg.attack2Artillery.chargeDurationSec * telegraphMult;
    } else if (attack === 3) {
      const lCfg = cfg.attack3GoldLaser;
      total = lCfg.aoeFillDurationSec * telegraphMult;
      const muzzle = this.getLaserMuzzleXZ(this.rotationY);
      this.goldLaser.active = true;
      this.goldLaser.isCharging = true;
      this.goldLaser.isFiring = false;
      this.goldLaser.isLocked = false;
      this.goldLaser.chargeProgress = 0;
      this.goldLaser.fireProgress = 0;
      this.goldLaser.originX = muzzle.x;
      this.goldLaser.originZ = muzzle.z;
      this.goldLaser.angle = this.rotationY;
      this.goldLaser.length = lCfg.beamLength;
      this.goldLaser.width = lCfg.beamWidth;
      this.goldLaser.halfWidth = lCfg.beamHalfWidth;
    } else {
      const cCfg = cfg.attack4CarpetBomb;
      total = cCfg.aoeFillDurationSec * telegraphMult;
      const stripWidth = this.playerRefSize * cCfg.stripWidthPlayerRatio;
      const halfLen = cCfg.stripLength * 0.5;
      const toPlayerAngle = Math.atan2(player.x - this.x, player.z - this.z);
      const stripAngle = toPlayerAngle + Math.PI * 0.5;
      const dirX = Math.sin(stripAngle);
      const dirZ = Math.cos(stripAngle);

      this.carpetBomb.active = true;
      this.carpetBomb.isCharging = true;
      this.carpetBomb.isDetonating = false;
      this.carpetBomb.chargeProgress = 0;
      this.carpetBomb.detonationProgress = 0;
      this.carpetBomb.centerX = player.x;
      this.carpetBomb.centerZ = player.z;
      this.carpetBomb.angle = stripAngle;
      this.carpetBomb.width = stripWidth;
      this.carpetBomb.halfWidth = stripWidth * 0.5;
      this.carpetBomb.length = cCfg.stripLength;
      this.carpetBomb.startX = player.x - dirX * halfLen;
      this.carpetBomb.startZ = player.z - dirZ * halfLen;
      this.carpetBomb.endX = player.x + dirX * halfLen;
      this.carpetBomb.endZ = player.z + dirZ * halfLen;
    }

    this.activeAttacks.push({
      attackId: attack,
      stage: 'CHARGING',
      timer: total,
      total,
      chargeProgress: 0,
      artilleryShotsRemaining: 0,
      artilleryShotTimer: 0,
      carpetBurstTimer: 0,
    });
  }

  private enterSlotRelease(
    slot: BossActiveAttackSlot,
    player: CircleCollider,
    bursts: BossBurstEvent[],
    shakes: BossShakeEvent[]
  ): { damage: number; completed: boolean } {
    const cfg = GAME_CONFIG.boss;
    slot.stage = 'ATTACKING';
    slot.chargeProgress = 0;
    let damage = 0;

    if (slot.attackId === 1) {
      const mCfg = cfg.attack1HomingMissile;
      const muzzle = this.getMuzzleXZ();
      const angle = this.turretAngle;
      this.missiles.push({
        id: this.nextSubId++,
        x: muzzle.x,
        z: muzzle.z,
        radius: mCfg.hitboxRadius,
        angle,
        lifetimeRemaining: mCfg.lifetimeSec,
        maxLifetime: mCfg.lifetimeSec,
        isAlive: true,
      });
      bursts.push({
        kind: 'missile_launch',
        x: muzzle.x,
        z: muzzle.z,
        radius: 2.6,
        angle,
      });
      shakes.push({
        intensity: mCfg.launchShakeIntensity,
        duration: mCfg.launchShakeDuration,
      });
      return { damage: 0, completed: true };
    }

    if (slot.attackId === 2) {
      const aCfg = cfg.attack2Artillery;
      slot.artilleryShotsRemaining = aCfg.shotCount;
      slot.artilleryShotTimer = 0;
      return { damage: 0, completed: false };
    }

    if (slot.attackId === 3) {
      const lCfg = cfg.attack3GoldLaser;
      const muzzle = this.getLaserMuzzleXZ(this.goldLaser.angle);
      this.goldLaser.originX = muzzle.x;
      this.goldLaser.originZ = muzzle.z;
      this.goldLaser.isCharging = false;
      this.goldLaser.isFiring = true;
      this.goldLaser.isLocked = true;
      this.goldLaser.fireProgress = 0;
      slot.total = lCfg.beamDurationSec;
      slot.timer = lCfg.beamDurationSec;

      bursts.push({
        kind: 'laser_fire',
        x: muzzle.x,
        z: muzzle.z,
        radius: lCfg.beamWidth,
        angle: this.goldLaser.angle,
      });
      shakes.push({
        intensity: lCfg.beamShakeIntensity,
        duration: lCfg.beamShakeDuration,
      });

      const dirX = Math.sin(this.goldLaser.angle);
      const dirZ = Math.cos(this.goldLaser.angle);
      if (
        PhysicsSystem.circleIntersectsSegmentXZ(
          player,
          this.goldLaser.originX,
          this.goldLaser.originZ,
          this.goldLaser.originX + dirX * this.goldLaser.length,
          this.goldLaser.originZ + dirZ * this.goldLaser.length,
          this.goldLaser.halfWidth
        )
      ) {
        damage = Math.max(damage, lCfg.damage);
      }
      return { damage, completed: false };
    }

    // Attack 4: Carpet Bombing
    const cCfg = cfg.attack4CarpetBomb;
    this.carpetBomb.isCharging = false;
    this.carpetBomb.isDetonating = true;
    this.carpetBomb.detonationProgress = 0;
    slot.total = cCfg.detonationDurationSec;
    slot.timer = cCfg.detonationDurationSec;
    slot.carpetBurstTimer = cCfg.explosionBurstIntervalSec;

    const dirX = Math.sin(this.carpetBomb.angle);
    const dirZ = Math.cos(this.carpetBomb.angle);
    const perpX = -dirZ;
    const perpZ = dirX;
    for (let b = 0; b < 2; b++) {
      const along = (Math.random() - 0.5) * this.carpetBomb.length * 0.92;
      const across = (Math.random() - 0.5) * this.carpetBomb.width * 0.65;
      bursts.push({
        kind: 'carpet_burst',
        x: this.carpetBomb.centerX + dirX * along + perpX * across,
        z: this.carpetBomb.centerZ + dirZ * along + perpZ * across,
        radius: this.carpetBomb.halfWidth * 0.8,
      });
    }

    shakes.push({
      intensity: cCfg.detonationShakeIntensity,
      duration: cCfg.detonationShakeDuration,
    });

    if (
      PhysicsSystem.circleIntersectsSegmentXZ(
        player,
        this.carpetBomb.startX,
        this.carpetBomb.startZ,
        this.carpetBomb.endX,
        this.carpetBomb.endZ,
        this.carpetBomb.halfWidth
      )
    ) {
      damage = Math.max(damage, cCfg.damage);
    }
    return { damage, completed: false };
  }

  private updateSlotAttacking(
    slot: BossActiveAttackSlot,
    dt: number,
    player: CircleCollider,
    bursts: BossBurstEvent[],
    shakes: BossShakeEvent[]
  ): { damage: number; completed: boolean } {
    const cfg = GAME_CONFIG.boss;
    let damage = 0;

    if (slot.attackId === 2) {
      const aCfg = cfg.attack2Artillery;
      slot.artilleryShotTimer -= dt;
      if (slot.artilleryShotsRemaining > 0 && slot.artilleryShotTimer <= 0) {
        const aoeRadius = this.playerRefSize * aCfg.aoeDiameterPlayerRatio * 0.5;
        this.artilleryTargets.push({
          id: this.nextSubId++,
          x: player.x,
          z: player.z,
          radius: aoeRadius,
          elapsed: 0,
          fillDuration: aCfg.aoeFillDurationSec * this.mods.telegraphDurationMult,
          detonated: false,
        });
        slot.artilleryShotsRemaining -= 1;
        slot.artilleryShotTimer = aCfg.shotIntervalSec * this.mods.attackCooldownMult;
        shakes.push({
          intensity: aCfg.launchShakeIntensity,
          duration: aCfg.launchShakeDuration,
        });
      }
      return { damage: 0, completed: slot.artilleryShotsRemaining <= 0 };
    }

    if (slot.attackId === 3) {
      const lCfg = cfg.attack3GoldLaser;
      slot.timer -= dt;
      this.goldLaser.fireProgress = Math.max(
        0,
        Math.min(1, 1 - slot.timer / Math.max(0.05, slot.total))
      );

      const muzzle = this.getLaserMuzzleXZ(this.goldLaser.angle);
      this.goldLaser.originX = muzzle.x;
      this.goldLaser.originZ = muzzle.z;

      const dirX = Math.sin(this.goldLaser.angle);
      const dirZ = Math.cos(this.goldLaser.angle);
      const endX = this.goldLaser.originX + dirX * this.goldLaser.length;
      const endZ = this.goldLaser.originZ + dirZ * this.goldLaser.length;

      if (
        PhysicsSystem.circleIntersectsSegmentXZ(
          player,
          this.goldLaser.originX,
          this.goldLaser.originZ,
          endX,
          endZ,
          this.goldLaser.halfWidth
        )
      ) {
        damage = Math.max(damage, lCfg.damage);
      }

      if (slot.timer <= 0) {
        this.goldLaser.active = false;
        this.goldLaser.isCharging = false;
        this.goldLaser.isFiring = false;
        return { damage, completed: true };
      }
      return { damage, completed: false };
    }

    if (slot.attackId === 4) {
      const cCfg = cfg.attack4CarpetBomb;
      slot.timer -= dt;
      this.carpetBomb.detonationProgress = Math.max(
        0,
        Math.min(1, 1 - slot.timer / Math.max(0.05, slot.total))
      );

      slot.carpetBurstTimer -= dt;
      if (slot.carpetBurstTimer <= 0) {
        slot.carpetBurstTimer = cCfg.explosionBurstIntervalSec;
        const dirX = Math.sin(this.carpetBomb.angle);
        const dirZ = Math.cos(this.carpetBomb.angle);
        const perpX = -dirZ;
        const perpZ = dirX;
        for (let b = 0; b < 2; b++) {
          const along = (Math.random() - 0.5) * this.carpetBomb.length * 0.92;
          const across = (Math.random() - 0.5) * this.carpetBomb.width * 0.65;
          bursts.push({
            kind: 'carpet_burst',
            x: this.carpetBomb.centerX + dirX * along + perpX * across,
            z: this.carpetBomb.centerZ + dirZ * along + perpZ * across,
            radius: this.carpetBomb.halfWidth * 0.8,
          });
        }
        shakes.push({
          intensity: cCfg.detonationShakeIntensity,
          duration: cCfg.detonationShakeDuration,
        });
      }

      if (
        PhysicsSystem.circleIntersectsSegmentXZ(
          player,
          this.carpetBomb.startX,
          this.carpetBomb.startZ,
          this.carpetBomb.endX,
          this.carpetBomb.endZ,
          this.carpetBomb.halfWidth
        )
      ) {
        damage = Math.max(damage, cCfg.damage);
      }

      if (slot.timer <= 0) {
        this.carpetBomb.active = false;
        this.carpetBomb.isCharging = false;
        this.carpetBomb.isDetonating = false;
        return { damage, completed: true };
      }
      return { damage, completed: false };
    }

    return { damage: 0, completed: true };
  }

  private finishCurrentVolley(): void {
    const cfg = GAME_CONFIG.boss;
    this.phase = 'IDLE';
    this.currentAttack = null;
    this.chargeProgress = 0;
    const rawRest =
      cfg.bossAttackCooldownMinSec +
      Math.random() * (cfg.bossAttackCooldownMaxSec - cfg.bossAttackCooldownMinSec);
    this.restTimer = rawRest * this.mods.attackCooldownMult;
  }

  private updateHomingMissiles(
    dt: number,
    player: CircleCollider,
    playerMoveSpeed: number,
    bursts: BossBurstEvent[],
    shakes: BossShakeEvent[]
  ): number {
    const mCfg = GAME_CONFIG.boss.attack1HomingMissile;
    const speed =
      Math.max(2.5, playerMoveSpeed * mCfg.speedPlayerRatio) *
      this.mods.projectileSpeedMult;
    let damage = 0;
    const surviving: BossHomingMissileState[] = [];

    for (let i = 0; i < this.missiles.length; i++) {
      const m = this.missiles[i];
      if (!m.isAlive) {
        continue;
      }

      const desiredAngle = Math.atan2(player.x - m.x, player.z - m.z);
      const delta = PhysicsSystem.shortestAngleDelta(m.angle, desiredAngle);
      const maxTurn = mCfg.turnRateRadPerSec * dt;
      m.angle = PhysicsSystem.normalizeAngle(
        m.angle + Math.max(-maxTurn, Math.min(maxTurn, delta))
      );

      m.x += Math.sin(m.angle) * speed * dt;
      m.z += Math.cos(m.angle) * speed * dt;
      m.lifetimeRemaining -= dt;

      const hitPlayer = PhysicsSystem.circlesOverlap(m, player);
      const expired = m.lifetimeRemaining <= 0;

      if (hitPlayer || expired) {
        m.isAlive = false;
        bursts.push({
          kind: 'missile_explode',
          x: m.x,
          z: m.z,
          radius: mCfg.explosionRadius,
        });
        shakes.push({
          intensity: mCfg.explodeShakeIntensity,
          duration: mCfg.explodeShakeDuration,
        });
        if (hitPlayer) {
          damage = Math.max(damage, mCfg.damage);
        }
      } else {
        surviving.push(m);
      }
    }

    this.missiles = surviving;
    return damage;
  }

  private updateArtilleryTargets(
    dt: number,
    player: CircleCollider,
    bursts: BossBurstEvent[],
    shakes: BossShakeEvent[]
  ): number {
    const aCfg = GAME_CONFIG.boss.attack2Artillery;
    const poolCfg = aCfg.electricPool;
    let damage = 0;
    const surviving: BossArtilleryTargetState[] = [];

    for (let i = 0; i < this.artilleryTargets.length; i++) {
      const target = this.artilleryTargets[i];
      target.elapsed += dt;
      if (target.elapsed >= target.fillDuration) {
        target.detonated = true;
        bursts.push({
          kind: 'artillery_impact',
          x: target.x,
          z: target.z,
          radius: target.radius,
        });
        shakes.push({
          intensity: aCfg.impactShakeIntensity,
          duration: aCfg.impactShakeDuration,
        });

        // Immediately leave behind a Ground Static Electric Pool (3.0s active dmg + 1.0s safe fade)
        this.electricPools.push({
          id: this.nextSubId++,
          x: target.x,
          z: target.z,
          radius: target.radius,
          elapsed: 0,
          activeDuration: poolCfg.activeDurationSec,
          fadeDuration: poolCfg.fadeDurationSec,
          isActiveDamage: true,
          fadeAlpha: 1,
          damageTickTimer: poolCfg.damageTickIntervalSec * 0.5,
        });

        const hitR = target.radius + player.radius;
        if (
          PhysicsSystem.distanceSqXZ(target.x, target.z, player.x, player.z) <=
          hitR * hitR
        ) {
          damage = Math.max(damage, aCfg.damage);
        }
      } else {
        surviving.push(target);
      }
    }

    this.artilleryTargets = surviving;
    return damage;
  }

  private updateElectricPools(dt: number, player: CircleCollider): number {
    const poolCfg = GAME_CONFIG.boss.attack2Artillery.electricPool;
    let damage = 0;
    const surviving: BossElectricPoolState[] = [];

    for (let i = 0; i < this.electricPools.length; i++) {
      const pool = this.electricPools[i];
      pool.elapsed += dt;
      const totalLife = pool.activeDuration + pool.fadeDuration;
      if (pool.elapsed >= totalLife) {
        continue;
      }

      if (pool.elapsed < pool.activeDuration) {
        // Phase 1 (0.0s -> 3.0s): Active static electric damage on tick interval
        pool.isActiveDamage = true;
        pool.fadeAlpha = 1;
        const hitR = pool.radius + player.radius;
        const inside =
          PhysicsSystem.distanceSqXZ(pool.x, pool.z, player.x, player.z) <=
          hitR * hitR;

        if (inside) {
          pool.damageTickTimer -= dt;
          if (pool.damageTickTimer <= 0) {
            pool.damageTickTimer = poolCfg.damageTickIntervalSec;
            damage = Math.max(damage, poolCfg.damagePerTick);
          }
        } else {
          // Slight grace so re-entering triggers promptly without instant frame-0 spike
          pool.damageTickTimer = Math.min(pool.damageTickTimer, 0.15);
        }
      } else {
        // Phase 2 (3.0s -> 4.0s): STRICTLY 0 DAMAGE — safe fade-out 1 -> 0 over 1.0s
        pool.isActiveDamage = false;
        const fadeT =
          (pool.elapsed - pool.activeDuration) / Math.max(0.05, pool.fadeDuration);
        pool.fadeAlpha = Math.max(0, 1 - fadeT);
      }

      surviving.push(pool);
    }

    this.electricPools = surviving;
    return damage;
  }
}
