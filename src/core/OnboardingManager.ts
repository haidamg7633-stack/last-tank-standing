import { GAME_CONFIG } from '../config/gameConfig';

export interface OnboardingState {
  garageIntroDone: boolean;
  mapSelectDone: boolean;
  combatTutorialDone: boolean;
  endingSeen: boolean;
}

/**
 * Persists Progressive Onboarding & Story progression flags under a single
 * localStorage key (`lts_onboarding_state`). Pure TypeScript — zero DOM/Three.js.
 */
export class OnboardingManager {
  private state: OnboardingState;

  constructor() {
    this.state = this.loadFromStorage();
  }

  public getState(): OnboardingState {
    return { ...this.state };
  }

  public isGarageIntroDone(): boolean {
    return this.state.garageIntroDone;
  }

  public markGarageIntroDone(): void {
    if (this.state.garageIntroDone) {
      return;
    }
    this.state.garageIntroDone = true;
    this.saveToStorage();
  }

  public isMapSelectDone(): boolean {
    return this.state.mapSelectDone;
  }

  public markMapSelectDone(): void {
    if (this.state.mapSelectDone) {
      return;
    }
    this.state.mapSelectDone = true;
    this.saveToStorage();
  }

  public isCombatTutorialDone(): boolean {
    return this.state.combatTutorialDone;
  }

  public markCombatTutorialDone(): void {
    if (this.state.combatTutorialDone) {
      return;
    }
    this.state.combatTutorialDone = true;
    this.saveToStorage();
  }

  public isEndingSeen(): boolean {
    return this.state.endingSeen;
  }

  public markEndingSeen(): void {
    if (this.state.endingSeen) {
      return;
    }
    this.state.endingSeen = true;
    this.saveToStorage();
  }

  /** Resets all onboarding/story flags back to `false` for fresh testing or live demo */
  public resetAll(): void {
    this.state = OnboardingManager.createDefaultState();
    this.saveToStorage();
  }

  private static createDefaultState(): OnboardingState {
    return {
      garageIntroDone: false,
      mapSelectDone: false,
      combatTutorialDone: false,
      endingSeen: false,
    };
  }

  private loadFromStorage(): OnboardingState {
    const fallback = OnboardingManager.createDefaultState();
    try {
      const raw = window.localStorage.getItem(
        GAME_CONFIG.dialogue.onboardingStorageKey
      );
      if (!raw) {
        return fallback;
      }
      const parsed = JSON.parse(raw) as Partial<OnboardingState>;
      return {
        garageIntroDone: parsed.garageIntroDone === true,
        mapSelectDone: parsed.mapSelectDone === true,
        combatTutorialDone: parsed.combatTutorialDone === true,
        endingSeen: parsed.endingSeen === true,
      };
    } catch {
      return fallback;
    }
  }

  private saveToStorage(): void {
    try {
      window.localStorage.setItem(
        GAME_CONFIG.dialogue.onboardingStorageKey,
        JSON.stringify(this.state)
      );
    } catch {
      // Ignore storage quota or private-browsing errors cleanly
    }
  }
}
