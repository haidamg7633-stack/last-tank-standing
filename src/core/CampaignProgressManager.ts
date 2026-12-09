import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG, type StageDefinition, type StageId } from '../config/gameConfig';

interface StoredCampaignProgress {
  clearedStages: StageId[];
  bestClearTimesSec: Partial<Record<StageId, number>>;
}

export interface StageMatchRecord {
  bestKills: number;
  bestDamage: number;
  bestSurvivalSec: number;
}

export interface MatchRecordEvaluation {
  readonly isNewRecord: boolean;
  readonly beatClearTime: boolean;
  readonly beatHighScore: boolean;
}

const ALL_STAGE_IDS = new Set<string>(
  GAME_CONFIG.stageSelect.stages.map((s) => s.id)
);

/**
 * Persists campaign stage unlocks, shortest clear-time records (`bestClearTime`),
 * and per-stage combat high scores (`bestKills`, `bestDamage`, `bestSurvivalSec`)
 * in `localStorage`. Pure TypeScript — zero Three.js dependencies.
 */
export class CampaignProgressManager {
  private readonly clearedStages = new Set<StageId>();
  private readonly bestClearTimesSec = new Map<StageId, number>();
  private readonly matchRecords = new Map<StageId, StageMatchRecord>();

  constructor() {
    this.loadFromStorage();
    this.loadMatchRecordsFromStorage();
  }

  public getStagesForMap(mapId: MapId): readonly StageDefinition[] {
    return GAME_CONFIG.stageSelect.stages.filter((s) => s.mapId === mapId);
  }

  public getStageDefinition(stageId: StageId): StageDefinition {
    return (
      GAME_CONFIG.stageSelect.stages.find((s) => s.id === stageId) ??
      GAME_CONFIG.stageSelect.stages[0]
    );
  }

  public isStageCleared(stageId: StageId): boolean {
    return this.clearedStages.has(stageId);
  }

  public isStageUnlocked(stageId: StageId): boolean {
    const def = this.getStageDefinition(stageId);
    return !def.locked;
  }

  public getDefaultUnlockedStageForMap(mapId: MapId): StageDefinition {
    const stages = this.getStagesForMap(mapId);
    const firstUnlocked = stages.find((s) => !s.locked);
    return firstUnlocked ?? stages[stages.length - 1];
  }

  public getPrerequisiteStage(stageId: StageId): StageDefinition | null {
    const def = this.getStageDefinition(stageId);
    if (def.stageIndex <= 1) {
      return null;
    }
    return (
      GAME_CONFIG.stageSelect.stages.find(
        (s) => s.mapId === def.mapId && s.stageIndex === def.stageIndex - 1
      ) ?? null
    );
  }

  public getMapClearedCount(mapId: MapId): number {
    const stages = this.getStagesForMap(mapId);
    let count = 0;
    for (let i = 0; i < stages.length; i++) {
      if (this.clearedStages.has(stages[i].id)) {
        count += 1;
      }
    }
    return count;
  }

  public getBestClearTimeSec(stageId: StageId): number | null {
    const val = this.bestClearTimesSec.get(stageId);
    return typeof val === 'number' && Number.isFinite(val) && val >= 0
      ? val
      : null;
  }

  public getBestClearTimeFormatted(stageId: StageId): string {
    const sec = this.getBestClearTimeSec(stageId);
    if (sec === null) {
      return GAME_CONFIG.stageSelect.emptyRecordLabel;
    }
    const clamped = Math.max(0, Math.floor(sec));
    const minutes = Math.floor(clamped / 60);
    const seconds = clamped % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  /**
   * Records a stage victory, unlocks the next stage in the same map, and stores the
   * shortest clear time (`bestClearTime`) in `localStorage`.
   */
  public recordStageClear(stageId: StageId, clearTimeSec: number): void {
    if (!ALL_STAGE_IDS.has(stageId)) {
      return;
    }
    this.clearedStages.add(stageId);

    if (Number.isFinite(clearTimeSec) && clearTimeSec >= 0) {
      const existing = this.bestClearTimesSec.get(stageId);
      if (existing === undefined || clearTimeSec < existing) {
        this.bestClearTimesSec.set(stageId, clearTimeSec);
      }
    }

    this.saveToStorage();
  }

  /**
   * Evaluates a completed match (Victory or Defeat) against stored records in `localStorage`,
   * persists any improved records (`bestClearTime` on Victory + `bestKills`/`bestDamage`/`bestSurvivalSec`),
   * and returns whether the `KỶ LỤC MỚI` badge should be displayed.
   */
  public evaluateAndRecordMatch(params: {
    stageId: StageId;
    outcome: 'VICTORY' | 'DEFEAT';
    elapsedSec: number;
    kills: number;
    damageDealt: number;
  }): MatchRecordEvaluation {
    const { stageId, outcome, elapsedSec, kills, damageDealt } = params;
    const safeTime = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
    const safeKills = Math.max(0, Math.floor(kills));
    const safeDamage = Math.max(0, Math.round(damageDealt));

    let beatClearTime = false;
    let beatHighScore = false;

    if (ALL_STAGE_IDS.has(stageId)) {
      if (outcome === 'VICTORY') {
        const prevBestClear = this.bestClearTimesSec.get(stageId);
        if (prevBestClear === undefined || safeTime < prevBestClear) {
          beatClearTime = true;
        }
        this.recordStageClear(stageId, safeTime);
      }

      const prev = this.matchRecords.get(stageId);
      if (!prev) {
        // First completed run on this stage counts as a new record if player actually fought or won
        if (outcome === 'VICTORY' || safeKills > 0 || safeDamage > 0) {
          beatHighScore = true;
        }
        this.matchRecords.set(stageId, {
          bestKills: safeKills,
          bestDamage: safeDamage,
          bestSurvivalSec: safeTime,
        });
        this.saveMatchRecordsToStorage();
      } else {
        let updated = false;
        if (safeKills > prev.bestKills) {
          prev.bestKills = safeKills;
          beatHighScore = true;
          updated = true;
        }
        if (safeDamage > prev.bestDamage) {
          prev.bestDamage = safeDamage;
          beatHighScore = true;
          updated = true;
        }
        if (outcome === 'DEFEAT' && safeTime > prev.bestSurvivalSec) {
          prev.bestSurvivalSec = safeTime;
          beatHighScore = true;
          updated = true;
        }
        if (updated) {
          this.saveMatchRecordsToStorage();
        }
      }
    }

    return {
      isNewRecord: beatClearTime || beatHighScore,
      beatClearTime,
      beatHighScore,
    };
  }

  private loadMatchRecordsFromStorage(): void {
    try {
      const raw = window.localStorage.getItem(
        GAME_CONFIG.matchEnd.recordsStorageKey
      );
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Partial<Record<string, Partial<StageMatchRecord>>>;
      if (!parsed || typeof parsed !== 'object') {
        return;
      }
      for (const [id, rec] of Object.entries(parsed)) {
        if (!ALL_STAGE_IDS.has(id) || !rec || typeof rec !== 'object') {
          continue;
        }
        this.matchRecords.set(id as StageId, {
          bestKills:
            typeof rec.bestKills === 'number' && Number.isFinite(rec.bestKills)
              ? Math.max(0, Math.floor(rec.bestKills))
              : 0,
          bestDamage:
            typeof rec.bestDamage === 'number' && Number.isFinite(rec.bestDamage)
              ? Math.max(0, Math.round(rec.bestDamage))
              : 0,
          bestSurvivalSec:
            typeof rec.bestSurvivalSec === 'number' &&
            Number.isFinite(rec.bestSurvivalSec)
              ? Math.max(0, rec.bestSurvivalSec)
              : 0,
        });
      }
    } catch {
      // Ignore malformed storage or private-browsing errors cleanly
    }
  }

  private saveMatchRecordsToStorage(): void {
    try {
      const out: Partial<Record<StageId, StageMatchRecord>> = {};
      for (const [id, rec] of this.matchRecords.entries()) {
        out[id] = rec;
      }
      window.localStorage.setItem(
        GAME_CONFIG.matchEnd.recordsStorageKey,
        JSON.stringify(out)
      );
    } catch {
      // Ignore storage quota or private-browsing errors cleanly
    }
  }

  private loadFromStorage(): void {
    try {
      const raw = window.localStorage.getItem(GAME_CONFIG.stageSelect.storageKey);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredCampaignProgress>;
      if (Array.isArray(parsed.clearedStages)) {
        for (const id of parsed.clearedStages) {
          if (typeof id === 'string' && ALL_STAGE_IDS.has(id)) {
            this.clearedStages.add(id as StageId);
          }
        }
      }
      if (parsed.bestClearTimesSec && typeof parsed.bestClearTimesSec === 'object') {
        for (const [id, val] of Object.entries(parsed.bestClearTimesSec)) {
          if (
            ALL_STAGE_IDS.has(id) &&
            typeof val === 'number' &&
            Number.isFinite(val) &&
            val >= 0
          ) {
            this.bestClearTimesSec.set(id as StageId, val);
          }
        }
      }
    } catch {
      // Ignore malformed storage or private-browsing errors cleanly
    }
  }

  private saveToStorage(): void {
    try {
      const bestClearTimesObj: Partial<Record<StageId, number>> = {};
      for (const [id, val] of this.bestClearTimesSec.entries()) {
        bestClearTimesObj[id] = val;
      }
      const payload: StoredCampaignProgress = {
        clearedStages: Array.from(this.clearedStages),
        bestClearTimesSec: bestClearTimesObj,
      };
      window.localStorage.setItem(
        GAME_CONFIG.stageSelect.storageKey,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage quota or private-browsing errors cleanly
    }
  }
}
