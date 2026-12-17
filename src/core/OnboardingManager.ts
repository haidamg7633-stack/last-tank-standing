import { GAME_CONFIG } from '../config/gameConfig';

export interface OnboardingState {
  garageIntroDone: boolean;
  mapSelectDone: boolean;
  combatTutorialDone: boolean;
  endingSeen: boolean;
}

/**
 * Tracks Progressive Onboarding & Story progression flags in memory for the
 * current game launch/boot session (resets cleanly on every page load or
 * tab reopen when the boot asset loader runs). Pure TypeScript — zero DOM/Three.js.
 */
export class OnboardingManager {
  private state: OnboardingState;

  constructor() {
    this.state = OnboardingManager.createDefaultState();
    this.clearLegacyStorage();
  }

  public getState(): OnboardingState {
    return { ...this.state };
  }

  public isGarageIntroDone(): boolean {
    return this.state.garageIntroDone;
  }

  public markGarageIntroDone(): void {
    this.state.garageIntroDone = true;
  }

  public isMapSelectDone(): boolean {
    return this.state.mapSelectDone;
  }

  public markMapSelectDone(): void {
    this.state.mapSelectDone = true;
  }

  public isCombatTutorialDone(): boolean {
    return this.state.combatTutorialDone;
  }

  public markCombatTutorialDone(): void {
    this.state.combatTutorialDone = true;
  }

  public isEndingSeen(): boolean {
    return this.state.endingSeen;
  }

  public markEndingSeen(): void {
    this.state.endingSeen = true;
  }

  /** Resets all onboarding/story flags back to `false` within the current session */
  public resetAll(): void {
    this.state = OnboardingManager.createDefaultState();
  }

  private static createDefaultState(): OnboardingState {
    return {
      garageIntroDone: false,
      mapSelectDone: false,
      combatTutorialDone: false,
      endingSeen: false,
    };
  }

  /** Removes any legacy persisted onboarding flag left from older builds */
  private clearLegacyStorage(): void {
    try {
      window.localStorage.removeItem(GAME_CONFIG.dialogue.onboardingStorageKey);
    } catch {
      // Ignore storage access errors in restricted/private environments cleanly
    }
  }
}
