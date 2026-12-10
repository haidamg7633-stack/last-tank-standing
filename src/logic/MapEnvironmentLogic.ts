import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';
import type { CircleCollider } from '../core/PhysicsSystem';

export type MudPatchShapeKind =
  | 'organic_pool'
  | 'elongated_trench'
  | 'kidney_bog'
  | 'twin_lobe';

export interface MudPatchLogic {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Visual organic rotation (radians) & elliptical/elongated stretch read by MapEnvironmentVisual */
  readonly rotationY: number;
  readonly aspectX: number;
  readonly aspectZ: number;
  /** Randomized mud bog silhouette archetype (including elongated channels & curved kidneys) */
  readonly shapeKind: MudPatchShapeKind;
  readonly shapeSeed: number;
}

export type SandstormPhase = 'CALM' | 'WARNING' | 'PEAK' | 'FADING';

export type MeteorStrikePhase = 'TELEGRAPH' | 'FALLING';

export interface MeteorStrikeLogic {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly telegraphDuration: number;
  readonly fallDuration: number;
  elapsed: number;
  phase: MeteorStrikePhase;
  /** Normalized 0..1 descent progress during `FALLING` */
  fallProgress: number;
  readonly startOffsetX: number;
  readonly startOffsetZ: number;
  readonly startHeight: number;
}

export interface MeteorImpactEvent {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface MapEnvironmentUpdateContext {
  readonly telegraphDurationMult?: number;
  readonly isBossPhase?: boolean;
  readonly bossZoneRadius?: number;
  readonly suppressMeteorSpawn?: boolean;
}

export interface HudEnvironmentAlert {
  readonly label: string;
  readonly detail: string;
  readonly tone: 'storm' | 'mud' | 'meteor';
  readonly pulsing: boolean;
}

export interface MapEnemySpawnBias {
  readonly chargerSpawnChanceMult: number;
  readonly rangedSpawnChanceMult: number;
  readonly meleeSpawnIntervalMult: number;
}

export interface PlayerEnvironmentFrame {
  readonly terrainSlowRatio: number;
  /** Target Player move speed when inside Jungle mud (`quai01Speed * 1.25`), or null outside mud */
  readonly mudTargetSpeed: number | null;
  readonly attackRangeMult: number;
  readonly fireRateMult: number;
  readonly dashDistanceMult: number;
  readonly windVelX: number;
  readonly windVelZ: number;
  readonly knockbackMult: number;
  readonly meteorImpacts: readonly MeteorImpactEvent[];
}

/**
 * Pure mathematical Map Environment Logic on the XZ ground plane (zero Three.js imports):
 * - Moon (`mat-trang`): Periodic Meteor Shower every ~7.33s (4-6 meteors around Player, clamped inside Boss ring during Boss phase; 1.5s red AOE telegraph * telegraphDurationMult -> diagonal meteor descent -> 2-way blast).
 * - Jungle (`rung-ram`): 4-6 wide organic Mud Patches (2x radius) slowing Player down toward 1.25x quai-01 speed (mitigated by terrainSlowResist) & enemies by 10%, slight quai-01 pressure.
 * - Desert (`sa-mac`): Periodic Sandstorm (17.5s calm cooldown after storm end -> 2s warning -> 21s peak -> 1.5s fade) with lateral wind push, -24% Player attack range & -20% fire rate at peak, slight quai-02 bias.
 */
export class MapEnvironmentLogic {
  public mapId: MapId = GAME_CONFIG.mapSelect.defaultMapId;

  // Moon periodic meteor shower
  public activeMeteors: MeteorStrikeLogic[] = [];
  private meteorCycleTimer = 0;
  private nextMeteorId = 1;

  // Jungle mud patches
  public mudPatches: MudPatchLogic[] = [];
  public playerInMud = false;

  // Desert sandstorm cycle
  public sandstormPhase: SandstormPhase = 'CALM';
  /** Normalized storm intensity in [0, 1] used by both wind physics & VFX density/fog */
  public sandstormIntensity = 0;
  public windDirX = Math.cos(GAME_CONFIG.mapEnvironment['sa-mac'].windAngleRad);
  public windDirZ = Math.sin(GAME_CONFIG.mapEnvironment['sa-mac'].windAngleRad);
  public stormPhaseTimeRemaining = 0;

  private stormCycleElapsed = 0;

  /**
   * Initializes/resets all environment state cleanly for a newly started match.
   */
  public resetForMap(
    mapId: MapId,
    obstacles: readonly CircleCollider[]
  ): void {
    this.mapId = mapId;
    this.activeMeteors = [];
    this.nextMeteorId = 1;
    this.meteorCycleTimer =
      mapId === 'mat-trang'
        ? GAME_CONFIG.mapEnvironment['mat-trang'].meteorShower.cycleIntervalSec
        : 0;
    this.mudPatches = [];
    this.playerInMud = false;
    this.sandstormPhase = 'CALM';
    this.sandstormIntensity = 0;
    this.stormCycleElapsed = 0;
    this.stormPhaseTimeRemaining = 0;

    const desertCfg = GAME_CONFIG.mapEnvironment['sa-mac'];
    this.windDirX = Math.cos(desertCfg.windAngleRad);
    this.windDirZ = Math.sin(desertCfg.windAngleRad);

    if (mapId === 'rung-ram') {
      this.mudPatches = this.generateMudPatches(obstacles);
    }
  }

  public clear(): void {
    this.activeMeteors = [];
    this.meteorCycleTimer = 0;
    this.nextMeteorId = 1;
    this.mudPatches = [];
    this.playerInMud = false;
    this.sandstormPhase = 'CALM';
    this.sandstormIntensity = 0;
    this.stormCycleElapsed = 0;
    this.stormPhaseTimeRemaining = 0;
  }

  public get knockbackMult(): number {
    return 1.0;
  }

  public get dashDistanceMult(): number {
    return 1.0;
  }

  public get enemySpawnBias(): MapEnemySpawnBias {
    const env = GAME_CONFIG.mapEnvironment[this.mapId];
    return {
      chargerSpawnChanceMult: env.chargerSpawnChanceMult,
      rangedSpawnChanceMult: env.rangedSpawnChanceMult,
      meleeSpawnIntervalMult: env.meleeSpawnIntervalMult,
    };
  }

  public get enemyMudSlowRatio(): number {
    return this.mapId === 'rung-ram'
      ? GAME_CONFIG.mapEnvironment['rung-ram'].enemyMudSlowRatio
      : 0;
  }

  public get enemyWindVelX(): number {
    if (this.mapId !== 'sa-mac' || this.sandstormIntensity <= 0.01) {
      return 0;
    }
    return (
      this.windDirX *
      GAME_CONFIG.mapEnvironment['sa-mac'].windEnemyPushSpeed *
      this.sandstormIntensity
    );
  }

  public get enemyWindVelZ(): number {
    if (this.mapId !== 'sa-mac' || this.sandstormIntensity <= 0.01) {
      return 0;
    }
    return (
      this.windDirZ *
      GAME_CONFIG.mapEnvironment['sa-mac'].windEnemyPushSpeed *
      this.sandstormIntensity
    );
  }

  /**
   * Checks whether world coordinate `(x, z)` lies inside any Jungle Mud Patch
   * (honors rotated elongated / elliptical mud patch footprint cleanly).
   */
  public isPointInMud(x: number, z: number): boolean {
    if (this.mapId !== 'rung-ram' || this.mudPatches.length === 0) {
      return false;
    }
    for (let i = 0; i < this.mudPatches.length; i++) {
      const m = this.mudPatches[i];
      const dx = x - m.x;
      const dz = z - m.z;
      const cosR = Math.cos(-m.rotationY);
      const sinR = Math.sin(-m.rotationY);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const rx = Math.max(0.5, m.radius * m.aspectX * 0.94);
      const rz = Math.max(0.5, m.radius * m.aspectZ * 0.94);
      const normSq = (lx * lx) / (rx * rx) + (lz * lz) / (rz * rz);
      if (normSq <= 1.0) {
        return true;
      }
    }
    return false;
  }

  /**
   * Advances environment timers (Moon meteor shower, Desert sandstorm) and computes this frame's
   * effects on the Player at `(playerX, playerZ)`.
   */
  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    ctx?: MapEnvironmentUpdateContext
  ): PlayerEnvironmentFrame {
    if (this.mapId === 'rung-ram') {
      this.playerInMud = this.isPointInMud(playerX, playerZ);
      const mudTargetSpeed = this.playerInMud
        ? GAME_CONFIG.enemy.moveSpeed *
          GAME_CONFIG.mapEnvironment['rung-ram'].playerMudSpeedQuai01Mult
        : null;
      return {
        terrainSlowRatio: 0,
        mudTargetSpeed,
        attackRangeMult: 1.0,
        fireRateMult: 1.0,
        dashDistanceMult: 1.0,
        windVelX: 0,
        windVelZ: 0,
        knockbackMult: 1.0,
        meteorImpacts: [],
      };
    }

    if (this.mapId === 'sa-mac') {
      this.updateDesertSandstorm(dt);
      const dCfg = GAME_CONFIG.mapEnvironment['sa-mac'];
      const windSpeed = dCfg.windPlayerPushSpeed * this.sandstormIntensity;
      // Full -24% attack range & -20% fire rate (x0.80) during PEAK; smooth partial ramp during WARNING/FADING
      const rangePenalty =
        this.sandstormPhase === 'PEAK'
          ? dCfg.stormAttackRangePenalty
          : this.sandstormPhase === 'WARNING' || this.sandstormPhase === 'FADING'
            ? dCfg.stormAttackRangePenalty * this.sandstormIntensity * 0.5
            : 0;
      const fireRatePenalty = 1 - dCfg.stormFireRateMult;
      const fireRateMult =
        this.sandstormPhase === 'PEAK'
          ? dCfg.stormFireRateMult
          : this.sandstormPhase === 'WARNING' || this.sandstormPhase === 'FADING'
            ? 1 - fireRatePenalty * this.sandstormIntensity * 0.5
            : 1.0;

      return {
        terrainSlowRatio: 0,
        mudTargetSpeed: null,
        attackRangeMult: 1 - rangePenalty,
        fireRateMult,
        dashDistanceMult: 1.0,
        windVelX: this.windDirX * windSpeed,
        windVelZ: this.windDirZ * windSpeed,
        knockbackMult: 1.0,
        meteorImpacts: [],
      };
    }

    // Moon (`mat-trang`): Periodic Meteor Shower
    const meteorImpacts =
      dt > 0 ? this.updateMoonMeteorShower(dt, playerX, playerZ, ctx) : [];
    return {
      terrainSlowRatio: 0,
      mudTargetSpeed: null,
      attackRangeMult: 1.0,
      fireRateMult: 1.0,
      dashDistanceMult: 1.0,
      windVelX: 0,
      windVelZ: 0,
      knockbackMult: 1.0,
      meteorImpacts,
    };
  }

  /**
   * Returns a compact HUD alert tag only while Player is actively affected by
   * a map hazard (keeps HUD clean and uncluttered during normal combat).
   */
  public getHudAlert(effectivePlayerTerrainSlowRatio: number): HudEnvironmentAlert | null {
    if (this.mapId === 'mat-trang' && this.activeMeteors.length > 0) {
      return {
        label: 'THIÊN THẠCH',
        detail: '',
        tone: 'meteor',
        pulsing: true,
      };
    }

    if (this.mapId === 'sa-mac') {
      if (this.sandstormPhase === 'PEAK') {
        const dCfg = GAME_CONFIG.mapEnvironment['sa-mac'];
        const rangePct = Math.round(dCfg.stormAttackRangePenalty * 100);
        const firePct = Math.round((1 - dCfg.stormFireRateMult) * 100);
        return {
          label: 'BÃO CÁT ĐANG QUÉT',
          detail: `-${rangePct}% TẦM · -${firePct}% TỐC BẮN · ${Math.ceil(this.stormPhaseTimeRemaining)}s`,
          tone: 'storm',
          pulsing: true,
        };
      }
      if (this.sandstormPhase === 'WARNING') {
        return {
          label: 'GIÓ BÃO CÁT NỔI LÊN',
          detail: 'SẮP GIẢM TẦM & TỐC BẮN',
          tone: 'storm',
          pulsing: true,
        };
      }
      return null;
    }

    if (this.mapId === 'rung-ram' && this.playerInMud) {
      const slowPct = Math.round(effectivePlayerTerrainSlowRatio * 100);
      return {
        label: 'BÙN LẦY',
        detail: `-${slowPct}% TỐC CHẠY`,
        tone: 'mud',
        pulsing: false,
      };
    }

    return null;
  }

  private updateMoonMeteorShower(
    dt: number,
    playerX: number,
    playerZ: number,
    ctx?: MapEnvironmentUpdateContext
  ): MeteorImpactEvent[] {
    const cfg = GAME_CONFIG.mapEnvironment['mat-trang'].meteorShower;
    const impacts: MeteorImpactEvent[] = [];

    // 1. Advance active meteors (TELEGRAPH -> FALLING -> IMPACT)
    for (let i = this.activeMeteors.length - 1; i >= 0; i--) {
      const m = this.activeMeteors[i];
      m.elapsed += dt;

      if (m.elapsed < m.telegraphDuration) {
        m.phase = 'TELEGRAPH';
        m.fallProgress = 0;
      } else {
        const fallElapsed = m.elapsed - m.telegraphDuration;
        if (fallElapsed < m.fallDuration) {
          m.phase = 'FALLING';
          m.fallProgress = Math.max(
            0,
            Math.min(1, fallElapsed / Math.max(0.05, m.fallDuration))
          );
        } else {
          impacts.push({
            id: m.id,
            x: m.x,
            z: m.z,
            radius: m.radius,
          });
          this.activeMeteors.splice(i, 1);
        }
      }
    }

    // 2. Periodic 11s meteor salvo spawner (suppressed during Boss dying / Victory)
    if (!ctx?.suppressMeteorSpawn) {
      this.meteorCycleTimer -= dt;
      if (this.meteorCycleTimer <= 0) {
        this.meteorCycleTimer += cfg.cycleIntervalSec;
        this.spawnMeteorSalvo(playerX, playerZ, ctx);
      }
    }

    return impacts;
  }

  private spawnMeteorSalvo(
    playerX: number,
    playerZ: number,
    ctx?: MapEnvironmentUpdateContext
  ): void {
    const cfg = GAME_CONFIG.mapEnvironment['mat-trang'].meteorShower;
    const count =
      cfg.countMin +
      Math.floor(Math.random() * (cfg.countMax - cfg.countMin + 1));
    const telegraphMult = Math.max(0.5, ctx?.telegraphDurationMult ?? 1.0);
    const telegraphDuration = cfg.telegraphDurationSec * telegraphMult;
    const arenaLimit = GAME_CONFIG.world.arenaHalfSize - cfg.arenaEdgeMargin;
    const constrainToBossZone =
      Boolean(ctx?.isBossPhase) &&
      typeof ctx?.bossZoneRadius === 'number' &&
      ctx.bossZoneRadius > 0;
    const bossMaxRadius = constrainToBossZone
      ? Math.max(1.5, (ctx?.bossZoneRadius ?? 0) - cfg.bossZoneEdgeMargin)
      : arenaLimit;
    const minSepSq = cfg.minSeparation * cfg.minSeparation;

    const spawned: Array<{ x: number; z: number }> = [];

    for (let i = 0; i < count; i++) {
      let chosenX = playerX;
      let chosenZ = playerZ;
      let found = false;

      for (let attempt = 0; attempt < 32; attempt++) {
        let x: number;
        let z: number;

        if (constrainToBossZone && attempt >= 18) {
          // Fallback directly inside Boss ring if Player is near/outside edge
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.sqrt(Math.random()) * bossMaxRadius;
          x = Math.cos(angle) * dist;
          z = Math.sin(angle) * dist;
        } else {
          const angle = Math.random() * Math.PI * 2;
          const dist =
            cfg.spawnDistMin +
            Math.random() * (cfg.spawnDistMax - cfg.spawnDistMin);
          x = Math.max(-arenaLimit, Math.min(arenaLimit, playerX + Math.cos(angle) * dist));
          z = Math.max(-arenaLimit, Math.min(arenaLimit, playerZ + Math.sin(angle) * dist));
        }

        if (constrainToBossZone && x * x + z * z > bossMaxRadius * bossMaxRadius) {
          continue;
        }

        let tooClose = false;
        for (let s = 0; s < spawned.length; s++) {
          const dx = x - spawned[s].x;
          const dz = z - spawned[s].z;
          if (dx * dx + dz * dz < minSepSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) {
          continue;
        }

        chosenX = x;
        chosenZ = z;
        found = true;
        break;
      }

      if (!found) {
        if (constrainToBossZone) {
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.sqrt(Math.random()) * bossMaxRadius;
          chosenX = Math.cos(angle) * dist;
          chosenZ = Math.sin(angle) * dist;
        } else {
          chosenX = Math.max(-arenaLimit, Math.min(arenaLimit, playerX));
          chosenZ = Math.max(-arenaLimit, Math.min(arenaLimit, playerZ));
        }
      }

      spawned.push({ x: chosenX, z: chosenZ });
      const jitterX = (Math.random() - 0.5) * 2.4;
      const jitterZ = (Math.random() - 0.5) * 2.4;
      this.activeMeteors.push({
        id: this.nextMeteorId++,
        x: chosenX,
        z: chosenZ,
        radius: cfg.aoeRadius,
        telegraphDuration,
        fallDuration: cfg.fallDurationSec,
        elapsed: 0,
        phase: 'TELEGRAPH',
        fallProgress: 0,
        startOffsetX: cfg.fallDiagonalOffsetX + jitterX,
        startOffsetZ: cfg.fallDiagonalOffsetZ + jitterZ,
        startHeight: cfg.fallStartHeight,
      });
    }
  }

  private updateDesertSandstorm(dt: number): void {
    const cfg = GAME_CONFIG.mapEnvironment['sa-mac'];
    // Cooldown countdown starts strictly AFTER the previous storm finishes fading out (zero overlap)
    const calmDur = Math.max(1, cfg.stormCooldownSec);
    const warnEnd = calmDur + cfg.stormWarningDurationSec;
    const peakEnd = warnEnd + cfg.stormPeakDurationSec;
    const totalCycle = peakEnd + cfg.stormFadeOutDurationSec;

    this.stormCycleElapsed = (this.stormCycleElapsed + dt) % totalCycle;
    const t = this.stormCycleElapsed;

    if (t < calmDur) {
      this.sandstormPhase = 'CALM';
      this.sandstormIntensity = 0;
      this.stormPhaseTimeRemaining = calmDur - t;
    } else if (t < warnEnd) {
      this.sandstormPhase = 'WARNING';
      const u = (t - calmDur) / Math.max(0.1, cfg.stormWarningDurationSec);
      this.sandstormIntensity = u * u * (3 - 2 * u);
      this.stormPhaseTimeRemaining = warnEnd - t;
    } else if (t < peakEnd) {
      this.sandstormPhase = 'PEAK';
      this.sandstormIntensity = 1.0;
      this.stormPhaseTimeRemaining = peakEnd - t;
    } else {
      this.sandstormPhase = 'FADING';
      const u = (t - peakEnd) / Math.max(0.1, cfg.stormFadeOutDurationSec);
      const inv = Math.max(0, 1 - u);
      this.sandstormIntensity = inv * inv * (3 - 2 * inv);
      this.stormPhaseTimeRemaining = totalCycle - t;
    }
  }

  private generateMudPatches(
    obstacles: readonly CircleCollider[]
  ): MudPatchLogic[] {
    const cfg = GAME_CONFIG.mapEnvironment['rung-ram'];
    const targetCount =
      cfg.mudPatchCountMin +
      Math.floor(Math.random() * (cfg.mudPatchCountMax - cfg.mudPatchCountMin + 1));
    const arenaLimit = GAME_CONFIG.world.arenaHalfSize - cfg.mudArenaEdgeMargin;
    const patches: MudPatchLogic[] = [];

    for (let i = 0; i < targetCount; i++) {
      const radius =
        cfg.mudRadiusMin + Math.random() * (cfg.mudRadiusMax - cfg.mudRadiusMin);
      for (let attempt = 0; attempt < 96; attempt++) {
        const x = (Math.random() * 2 - 1) * (arenaLimit - radius);
        const z = (Math.random() * 2 - 1) * (arenaLimit - radius);

        // Keep strictly clear of Player spawn (0, 0)
        const minSpawnDist = cfg.mudSpawnSafeRadius + radius;
        if (x * x + z * z < minSpawnDist * minSpawnDist) {
          continue;
        }

        // First 32 attempts avoid obstacles completely; fallback allows wide 2x mud bogs to extend cleanly under floor props
        let blocked = false;
        if (attempt < 32) {
          for (let o = 0; o < obstacles.length; o++) {
            const obs = obstacles[o];
            const minObsDist = obs.radius + radius + cfg.mudObstacleClearance;
            const dx = x - obs.x;
            const dz = z - obs.z;
            if (dx * dx + dz * dz < minObsDist * minObsDist) {
              blocked = true;
              break;
            }
          }
          if (blocked) {
            continue;
          }
        }

        // Keep nicely separated from other mud patches
        for (let p = 0; p < patches.length; p++) {
          const other = patches[p];
          const minPatchDist = other.radius + radius + cfg.mudPatchSeparation;
          const dx = x - other.x;
          const dz = z - other.z;
          if (dx * dx + dz * dz < minPatchDist * minPatchDist) {
            blocked = true;
            break;
          }
        }
        if (blocked) {
          continue;
        }

        // Pick varied mud bog shapes (including elongated trenches, curved kidneys & pinched twin lobes)
        const roll = Math.random();
        let shapeKind: MudPatchShapeKind;
        let aspectX: number;
        let aspectZ: number;
        if (roll < 0.36) {
          shapeKind = 'elongated_trench';
          aspectX = 1.42 + Math.random() * 0.42;
          aspectZ = 0.6 + Math.random() * 0.16;
        } else if (roll < 0.62) {
          shapeKind = 'kidney_bog';
          aspectX = 1.24 + Math.random() * 0.3;
          aspectZ = 0.72 + Math.random() * 0.18;
        } else if (roll < 0.82) {
          shapeKind = 'twin_lobe';
          aspectX = 1.32 + Math.random() * 0.3;
          aspectZ = 0.72 + Math.random() * 0.16;
        } else {
          shapeKind = 'organic_pool';
          aspectX = 0.9 + Math.random() * 0.28;
          aspectZ = 0.84 + Math.random() * 0.24;
        }

        patches.push({
          id: i + 1,
          x,
          z,
          radius,
          rotationY: Math.random() * Math.PI * 2,
          aspectX,
          aspectZ,
          shapeKind,
          shapeSeed: Math.floor(Math.random() * 100000),
        });
        break;
      }
    }

    return patches;
  }
}
