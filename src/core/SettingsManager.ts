import { GAME_CONFIG, type TankColorId } from '../config/gameConfig';

export type { TankColorId };

export type KeyAction =
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight'
  | 'dash'
  | 'activeSkill'
  | 'pause';

export interface AudioSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  auraVolume: number;
  muted: boolean;
  soundSubtitles: boolean;
  muteOnMinimize: boolean;
}

export interface GraphicsSettings {
  effectsIntensity: number;
  hudBrightness: number;
  screenShake: boolean;
  showFps: boolean;
}

export interface AccessibilitySettings {
  aoeClarity: number;
  reducedFlash: boolean;
}

export type KeybindingsConfig = Record<KeyAction, string>;

export interface GameSettings {
  tankColor: TankColorId;
  tankName: string;
  tankNumber: number;
  audio: AudioSettings;
  graphics: GraphicsSettings;
  accessibility: AccessibilitySettings;
  keybindings: KeybindingsConfig;
}

const VALID_TANK_COLORS = new Set<string>(
  GAME_CONFIG.garage.tankColors.map((c) => c.id)
);

export const KEY_ACTION_LIST: ReadonlyArray<{ action: KeyAction; label: string }> = [
  { action: 'moveUp', label: 'Di chuyển Lên' },
  { action: 'moveDown', label: 'Di chuyển Xuống' },
  { action: 'moveLeft', label: 'Di chuyển Trái' },
  { action: 'moveRight', label: 'Di chuyển Phải' },
  { action: 'dash', label: 'Kỹ năng Dash' },
  { action: 'activeSkill', label: 'Kỹ năng Hỏa lực 3' },
  { action: 'pause', label: 'Tạm dừng' },
];

type SettingsListener = (settings: GameSettings) => void;

/**
 * Persists audio preferences and customizable keybindings in localStorage.
 * Pure TypeScript — zero Three.js dependencies.
 */
export class SettingsManager {
  private settings: GameSettings;
  private readonly listeners: SettingsListener[] = [];

  constructor() {
    this.settings = this.loadFromStorage();
  }

  public getSettings(): GameSettings {
    return {
      tankColor: this.settings.tankColor,
      tankName: this.settings.tankName,
      tankNumber: this.settings.tankNumber,
      audio: { ...this.settings.audio },
      graphics: { ...this.settings.graphics },
      accessibility: { ...this.settings.accessibility },
      keybindings: { ...this.settings.keybindings },
    };
  }

  public getSelectedTankColor(): TankColorId {
    return this.settings.tankColor;
  }

  public setSelectedTankColor(colorId: TankColorId): void {
    if (!VALID_TANK_COLORS.has(colorId) || this.settings.tankColor === colorId) {
      return;
    }
    this.settings.tankColor = colorId;
    this.saveAndNotify();
  }

  public getTankName(): string {
    return this.settings.tankName;
  }

  public setTankName(rawName: string): void {
    const normalized = SettingsManager.sanitizeTankName(rawName, false);
    if (this.settings.tankName === normalized) {
      return;
    }
    this.settings.tankName = normalized;
    this.saveAndNotify();
  }

  public getTankNumber(): number {
    return this.settings.tankNumber;
  }

  public getFormattedTankNumber(): string {
    return SettingsManager.formatTankNumber(this.settings.tankNumber);
  }

  public setTankNumber(num: number): void {
    const clamped = SettingsManager.clampTankNumber(num);
    if (this.settings.tankNumber === clamped) {
      return;
    }
    this.settings.tankNumber = clamped;
    this.saveAndNotify();
  }

  public static sanitizeTankName(raw: string, allowEmpty = false): string {
    const maxLen = GAME_CONFIG.garage.identity.maxNameLength;
    const upper = raw
      .replace(/[\r\n\t]+/g, ' ')
      .toLocaleUpperCase('vi-VN')
      .slice(0, maxLen);
    if (allowEmpty) {
      return upper;
    }
    const trimmed = upper.trim();
    return trimmed.length > 0 ? trimmed : GAME_CONFIG.garage.identity.defaultName;
  }

  public static clampTankNumber(raw: number): number {
    const { minNumber, maxNumber, defaultNumber } = GAME_CONFIG.garage.identity;
    if (!Number.isFinite(raw)) {
      return defaultNumber;
    }
    return Math.max(minNumber, Math.min(maxNumber, Math.round(raw)));
  }

  public static formatTankNumber(num: number): string {
    return String(SettingsManager.clampTankNumber(num)).padStart(2, '0');
  }

  public static deriveTankCallsign(tankName: string, tankNumber: number): string {
    const clean = SettingsManager.sanitizeTankName(tankName, false);
    const words = clean.split(/\s+/).filter((w) => w.length > 0);
    let prefix = '';
    if (words.length >= 2) {
      prefix = `${words[0][0]}${words[1][0]}`;
    } else if (words.length === 1) {
      prefix = words[0].slice(0, 2);
    } else {
      prefix = 'RT';
    }
    const asciiPrefix = prefix
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/Đ/g, 'D')
      .toUpperCase();
    return `${asciiPrefix}${SettingsManager.formatTankNumber(tankNumber)}`;
  }

  public getKeyCode(action: KeyAction): string {
    return this.settings.keybindings[action];
  }

  public onChange(listener: SettingsListener): () => void {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx >= 0) {
        this.listeners.splice(idx, 1);
      }
    };
  }

  public setMasterVolume(volume: number, persist = true): void {
    this.settings.audio.masterVolume = Math.max(0, Math.min(1, volume));
    this.commitOrPreview(persist);
  }

  public setMusicVolume(volume: number, persist = true): void {
    this.settings.audio.musicVolume = Math.max(0, Math.min(1, volume));
    this.commitOrPreview(persist);
  }

  public setSfxVolume(volume: number, persist = true): void {
    this.settings.audio.sfxVolume = Math.max(0, Math.min(1, volume));
    this.commitOrPreview(persist);
  }

  public setAuraVolume(volume: number, persist = true): void {
    this.settings.audio.auraVolume = Math.max(0, Math.min(1, volume));
    this.commitOrPreview(persist);
  }

  public setMuted(muted: boolean, persist = true): void {
    this.settings.audio.muted = muted;
    this.commitOrPreview(persist);
  }

  public setSoundSubtitles(enabled: boolean, persist = true): void {
    this.settings.audio.soundSubtitles = enabled;
    this.commitOrPreview(persist);
  }

  public setMuteOnMinimize(enabled: boolean, persist = true): void {
    this.settings.audio.muteOnMinimize = enabled;
    this.commitOrPreview(persist);
  }

  public setEffectsIntensity(value: number, persist = true): void {
    this.settings.graphics.effectsIntensity = Math.max(0, Math.min(1, value));
    this.commitOrPreview(persist);
  }

  public setHudBrightness(value: number, persist = true): void {
    this.settings.graphics.hudBrightness = Math.max(0.5, Math.min(1, value));
    this.commitOrPreview(persist);
  }

  public setScreenShake(enabled: boolean, persist = true): void {
    this.settings.graphics.screenShake = enabled;
    this.commitOrPreview(persist);
  }

  public setShowFps(enabled: boolean, persist = true): void {
    this.settings.graphics.showFps = enabled;
    this.commitOrPreview(persist);
  }

  public setAoeClarity(value: number, persist = true): void {
    this.settings.accessibility.aoeClarity = Math.max(0.5, Math.min(1, value));
    this.commitOrPreview(persist);
  }

  public setReducedFlash(enabled: boolean, persist = true): void {
    this.settings.accessibility.reducedFlash = enabled;
    this.commitOrPreview(persist);
  }

  /**
   * Assigns a new KeyboardEvent.code to an action.
   * If another action already uses `code`, swaps them so no action becomes unbound.
   */
  public setKeybinding(action: KeyAction, code: string, persist = true): void {
    const previousCode = this.settings.keybindings[action];
    if (previousCode === code) {
      return;
    }

    for (const entry of KEY_ACTION_LIST) {
      if (entry.action !== action && this.settings.keybindings[entry.action] === code) {
        this.settings.keybindings[entry.action] = previousCode;
        break;
      }
    }

    this.settings.keybindings[action] = code;
    this.commitOrPreview(persist);
  }

  public resetDefaults(persist = true): void {
    const preservedColor = this.settings.tankColor;
    const preservedName = this.settings.tankName;
    const preservedNumber = this.settings.tankNumber;
    this.settings = this.createDefaultSettings();
    this.settings.tankColor = preservedColor;
    this.settings.tankName = preservedName;
    this.settings.tankNumber = preservedNumber;
    this.commitOrPreview(persist);
  }

  /** Restores a previously captured snapshot (used when clicking QUAY LẠI [ESC] without saving) */
  public restoreSnapshot(snapshot: GameSettings, persist = false): void {
    this.settings = {
      tankColor: snapshot.tankColor,
      tankName: snapshot.tankName,
      tankNumber: snapshot.tankNumber,
      audio: { ...snapshot.audio },
      graphics: { ...snapshot.graphics },
      accessibility: { ...snapshot.accessibility },
      keybindings: { ...snapshot.keybindings },
    };
    this.commitOrPreview(persist);
  }

  /** Explicitly saves the current live settings into localStorage */
  public persistCurrentSettings(): void {
    this.saveAndNotify();
  }

  private commitOrPreview(persist: boolean): void {
    if (persist) {
      this.saveAndNotify();
    } else {
      this.notifyOnly();
    }
  }

  public static formatKeyCode(code: string): string {
    if (code.startsWith('Key')) {
      return code.slice(3);
    }
    if (code.startsWith('Digit')) {
      return code.slice(5);
    }
    switch (code) {
      case 'Space':
        return 'SPACE';
      case 'Escape':
        return 'ESC';
      case 'ShiftLeft':
        return 'L-SHIFT';
      case 'ShiftRight':
        return 'R-SHIFT';
      case 'ControlLeft':
        return 'L-CTRL';
      case 'ControlRight':
        return 'R-CTRL';
      case 'AltLeft':
        return 'L-ALT';
      case 'AltRight':
        return 'R-ALT';
      case 'ArrowUp':
        return '↑';
      case 'ArrowDown':
        return '↓';
      case 'ArrowLeft':
        return '←';
      case 'ArrowRight':
        return '→';
      case 'Enter':
        return 'ENTER';
      case 'Tab':
        return 'TAB';
      default:
        return code.toUpperCase();
    }
  }

  private createDefaultSettings(): GameSettings {
    const def = GAME_CONFIG.defaultSettings;
    return {
      tankColor: def.tankColor,
      tankName: SettingsManager.sanitizeTankName(def.tankName, false),
      tankNumber: SettingsManager.clampTankNumber(def.tankNumber),
      audio: {
        masterVolume: def.audio.masterVolume,
        musicVolume: def.audio.musicVolume,
        sfxVolume: def.audio.sfxVolume,
        auraVolume: def.audio.auraVolume,
        muted: def.audio.muted,
        soundSubtitles: def.audio.soundSubtitles,
        muteOnMinimize: def.audio.muteOnMinimize,
      },
      graphics: {
        effectsIntensity: def.graphics.effectsIntensity,
        hudBrightness: def.graphics.hudBrightness,
        screenShake: def.graphics.screenShake,
        showFps: def.graphics.showFps,
      },
      accessibility: {
        aoeClarity: def.accessibility.aoeClarity,
        reducedFlash: def.accessibility.reducedFlash,
      },
      keybindings: {
        moveUp: def.keybindings.moveUp,
        moveDown: def.keybindings.moveDown,
        moveLeft: def.keybindings.moveLeft,
        moveRight: def.keybindings.moveRight,
        dash: def.keybindings.dash,
        activeSkill: def.keybindings.activeSkill,
        pause: def.keybindings.pause,
      },
    };
  }

  private loadFromStorage(): GameSettings {
    const fallback = this.createDefaultSettings();
    try {
      const raw = window.localStorage.getItem(GAME_CONFIG.defaultSettings.storageKey);
      if (!raw) {
        return fallback;
      }
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      const savedColor =
        typeof parsed.tankColor === 'string' && VALID_TANK_COLORS.has(parsed.tankColor)
          ? (parsed.tankColor as TankColorId)
          : fallback.tankColor;
      const savedName =
        typeof parsed.tankName === 'string'
          ? SettingsManager.sanitizeTankName(parsed.tankName, false)
          : fallback.tankName;
      const savedNumber =
        typeof parsed.tankNumber === 'number'
          ? SettingsManager.clampTankNumber(parsed.tankNumber)
          : fallback.tankNumber;
      return {
        tankColor: savedColor,
        tankName: savedName,
        tankNumber: savedNumber,
        audio: {
          masterVolume:
            typeof parsed.audio?.masterVolume === 'number'
              ? Math.max(0, Math.min(1, parsed.audio.masterVolume))
              : fallback.audio.masterVolume,
          musicVolume:
            typeof parsed.audio?.musicVolume === 'number'
              ? Math.max(0, Math.min(1, parsed.audio.musicVolume))
              : fallback.audio.musicVolume,
          sfxVolume:
            typeof parsed.audio?.sfxVolume === 'number'
              ? Math.max(0, Math.min(1, parsed.audio.sfxVolume))
              : fallback.audio.sfxVolume,
          auraVolume:
            typeof parsed.audio?.auraVolume === 'number'
              ? Math.max(0, Math.min(1, parsed.audio.auraVolume))
              : fallback.audio.auraVolume,
          muted:
            typeof parsed.audio?.muted === 'boolean'
              ? parsed.audio.muted
              : fallback.audio.muted,
          soundSubtitles:
            typeof parsed.audio?.soundSubtitles === 'boolean'
              ? parsed.audio.soundSubtitles
              : fallback.audio.soundSubtitles,
          muteOnMinimize:
            typeof parsed.audio?.muteOnMinimize === 'boolean'
              ? parsed.audio.muteOnMinimize
              : fallback.audio.muteOnMinimize,
        },
        graphics: {
          effectsIntensity:
            typeof parsed.graphics?.effectsIntensity === 'number'
              ? Math.max(0, Math.min(1, parsed.graphics.effectsIntensity))
              : fallback.graphics.effectsIntensity,
          hudBrightness:
            typeof parsed.graphics?.hudBrightness === 'number'
              ? Math.max(0.5, Math.min(1, parsed.graphics.hudBrightness))
              : fallback.graphics.hudBrightness,
          screenShake:
            typeof parsed.graphics?.screenShake === 'boolean'
              ? parsed.graphics.screenShake
              : fallback.graphics.screenShake,
          showFps:
            typeof parsed.graphics?.showFps === 'boolean'
              ? parsed.graphics.showFps
              : fallback.graphics.showFps,
        },
        accessibility: {
          aoeClarity:
            typeof parsed.accessibility?.aoeClarity === 'number'
              ? Math.max(0.5, Math.min(1, parsed.accessibility.aoeClarity))
              : fallback.accessibility.aoeClarity,
          reducedFlash:
            typeof parsed.accessibility?.reducedFlash === 'boolean'
              ? parsed.accessibility.reducedFlash
              : fallback.accessibility.reducedFlash,
        },
        keybindings: {
          moveUp: parsed.keybindings?.moveUp || fallback.keybindings.moveUp,
          moveDown: parsed.keybindings?.moveDown || fallback.keybindings.moveDown,
          moveLeft: parsed.keybindings?.moveLeft || fallback.keybindings.moveLeft,
          moveRight: parsed.keybindings?.moveRight || fallback.keybindings.moveRight,
          dash: parsed.keybindings?.dash || fallback.keybindings.dash,
          activeSkill:
            parsed.keybindings?.activeSkill || fallback.keybindings.activeSkill,
          pause: parsed.keybindings?.pause || fallback.keybindings.pause,
        },
      };
    } catch {
      return fallback;
    }
  }

  private notifyOnly(): void {
    const snapshot = this.getSettings();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private saveAndNotify(): void {
    try {
      window.localStorage.setItem(
        GAME_CONFIG.defaultSettings.storageKey,
        JSON.stringify(this.settings)
      );
    } catch {
      // Ignore storage quota or private-browsing errors cleanly
    }

    this.notifyOnly();
  }
}
