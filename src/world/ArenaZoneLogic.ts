import { GAME_CONFIG } from '../config/gameConfig';

export type ArenaZonePhase =
  | 'INACTIVE'
  | 'SHRINKING'
  | 'LOCKED_CLEARING'
  | 'BOSS_WARNING'
  | 'BOSS_ENTERING'
  | 'BOSS_FIGHT'
  | 'BOSS_DYING'
  | 'VICTORY';

export interface ArenaZoneUpdateResult {
  readonly isPlayerOutside: boolean;
  readonly zoneDamageTicks: number;
  readonly enteredShrinking: boolean;
  readonly enteredBossWarning: boolean;
  readonly bossWarningFinished: boolean;
}

/**
 * Pure mathematical state machine for the 500-Kill Red Static Arena Zone & Boss Progression.
 * - Activates at `kills >= 500` (`SHRINKING`): spawns enemies at 1.5x rate while shrinking
 *   from outer arena edge down to diameter = 4x default Player attackRange (radius = 2x).
 * - Locks at final radius (`LOCKED_CLEARING`): halts all normal enemy spawning and waits
 *   until the last normal enemy is eliminated.
 * - Runs the 3.0s Boss Warning banner (`BOSS_WARNING`), then hands off to Boss Entrance,
 *   Boss Fight, Boss Death, and Victory while keeping the Red Zone locked around (0, 0).
 * Zero Three.js dependencies.
 */
export class ArenaZoneLogic {
  public phase: ArenaZonePhase = 'INACTIVE';
  public currentRadius: number = GAME_CONFIG.arenaZone.startRadius;
  public readonly finalRadius: number =
    (GAME_CONFIG.arenaZone.finalDiameterAttackRangeMultiplier *
      GAME_CONFIG.player.attackRange) *
    0.5;
  public warningRemaining = 0;

  private shrinkElapsed = 0;
  private outsideDamageTimer = 0;

  public get isActive(): boolean {
    return this.phase !== 'INACTIVE';
  }

  /**
   * Normal enemy spawn speed multiplier:
   * - 1.0 before 500 kills
   * - 1.5 while zone is actively shrinking
   * - 0 once zone reaches final radius (no more normal spawns)
   */
  public get normalSpawnRateMultiplier(): number {
    if (this.phase === 'INACTIVE') {
      return 1;
    }
    if (this.phase === 'SHRINKING') {
      return GAME_CONFIG.arenaZone.shrinkingSpawnRateMultiplier;
    }
    return 0;
  }

  public get canSpawnNormalEnemies(): boolean {
    return this.phase === 'INACTIVE' || this.phase === 'SHRINKING';
  }

  public reset(): void {
    this.phase = 'INACTIVE';
    this.currentRadius = GAME_CONFIG.arenaZone.startRadius;
    this.warningRemaining = 0;
    this.shrinkElapsed = 0;
    this.outsideDamageTimer = 0;
  }

  public setPhase(next: ArenaZonePhase): void {
    this.phase = next;
  }

  public update(
    dt: number,
    kills: number,
    aliveNormalEnemies: number,
    playerX: number,
    playerZ: number
  ): ArenaZoneUpdateResult {
    const cfg = GAME_CONFIG.arenaZone;
    let enteredShrinking = false;
    let enteredBossWarning = false;
    let bossWarningFinished = false;

    if (this.phase === 'INACTIVE') {
      if (kills >= cfg.triggerKills) {
        this.phase = 'SHRINKING';
        this.currentRadius = cfg.startRadius;
        this.shrinkElapsed = 0;
        this.outsideDamageTimer = 0;
        enteredShrinking = true;
      } else {
        return {
          isPlayerOutside: false,
          zoneDamageTicks: 0,
          enteredShrinking: false,
          enteredBossWarning: false,
          bossWarningFinished: false,
        };
      }
    }

    if (this.phase === 'SHRINKING') {
      this.shrinkElapsed += dt;
      const t = Math.min(1, this.shrinkElapsed / Math.max(0.1, cfg.shrinkDurationSec));
      this.currentRadius = cfg.startRadius + (this.finalRadius - cfg.startRadius) * t;
      if (t >= 1) {
        this.currentRadius = this.finalRadius;
        this.phase = 'LOCKED_CLEARING';
      }
    }

    if (this.phase === 'LOCKED_CLEARING' && aliveNormalEnemies <= 0) {
      this.phase = 'BOSS_WARNING';
      this.warningRemaining = GAME_CONFIG.boss.warningDurationSec;
      enteredBossWarning = true;
    } else if (this.phase === 'BOSS_WARNING') {
      this.warningRemaining = Math.max(0, this.warningRemaining - dt);
      if (this.warningRemaining <= 0) {
        this.phase = 'BOSS_ENTERING';
        bossWarningFinished = true;
      }
    }

    // Outside-zone damage tick (1 HP/sec) whenever zone is active & match is still ongoing
    let isPlayerOutside = false;
    let zoneDamageTicks = 0;

    if (this.phase !== 'VICTORY') {
      const distSq = playerX * playerX + playerZ * playerZ;
      isPlayerOutside = distSq > this.currentRadius * this.currentRadius;

      if (isPlayerOutside) {
        this.outsideDamageTimer += dt;
        const tickInterval = Math.max(0.1, cfg.outsideDamageTickSec);
        while (this.outsideDamageTimer >= tickInterval) {
          this.outsideDamageTimer -= tickInterval;
          zoneDamageTicks += 1;
        }
      } else {
        // Reset tick accumulation cleanly upon re-entering safe interior
        this.outsideDamageTimer = 0;
      }
    }

    return {
      isPlayerOutside,
      zoneDamageTicks,
      enteredShrinking,
      enteredBossWarning,
      bossWarningFinished,
    };
  }
}
