import {
  BGM_ASSETS_MANIFEST,
  type BgmTrackKey,
  type MapId,
} from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';
import type { AudioSettings, SettingsManager } from '../core/SettingsManager';

export type BgmDuckMode = 'none' | 'upgrade' | 'pause';

export interface PlayBgmOptions {
  /** Restart from 0:00 even if this track is already active (e.g., new match replay) */
  restart?: boolean;
  /** Optional custom fade-in duration in seconds */
  fadeInSec?: number;
  /** Optional custom fade-out duration for any previously playing track */
  fadeOutOthersSec?: number;
  /** Initial ducking mode to apply alongside starting playback */
  duckMode?: BgmDuckMode;
}

interface BgmTrackState {
  readonly key: BgmTrackKey;
  readonly audio: HTMLAudioElement;
  fadeLevel: number;
  targetFade: number;
  fadeRate: number;
  stopOnZero: boolean;
}

/**
 * Streaming HTMLAudio BGM Manager (`public/assets/audio/*.m4a`).
 *
 * - Plays `main-bgm.m4a` exclusively on Garage, Map Select, and Stage Select screens
 *   (seamlessly continuing across transitions between those 3 screens).
 * - Plays map-specific BGM (`bgm-rung.m4a`, `bgm-samac.m4a`, `bgm-mtrang.m4a`) during matches.
 * - Syncs live with `SettingsManager` (`masterVolume`, `musicVolume`, `muted`, `muteOnMinimize`).
 * - Smoothly fades tracks in/out and ducks volume during Pause / Upgrade modals without restarting.
 */
export class BgmManager {
  private readonly tracks = new Map<BgmTrackKey, BgmTrackState>();
  private activeTrackKey: BgmTrackKey | null = null;

  private audioSettings: AudioSettings;
  private readonly unsubSettings: () => void;

  private currentDuckMult = 1.0;
  private targetDuckMult = 1.0;

  private windowHiddenMuted = false;
  private pendingUnlockRetry = false;
  private gestureListenersAttached = false;
  private disposed = false;

  private readonly onGestureRetryBound: () => void;
  private readonly onVisibilityChangeBound: () => void;
  private readonly onWindowBlurBound: () => void;
  private readonly onWindowFocusBound: () => void;

  constructor(settingsManager: SettingsManager) {
    this.audioSettings = { ...settingsManager.getSettings().audio };
    this.unsubSettings = settingsManager.onChange((settings) => {
      this.audioSettings = { ...settings.audio };
      if (!this.audioSettings.muteOnMinimize && this.windowHiddenMuted) {
        this.windowHiddenMuted = false;
      }
      this.applyAllTrackVolumes();
    });

    this.onGestureRetryBound = () => {
      this.retryPendingPlayback();
    };
    this.onVisibilityChangeBound = () => {
      this.syncMinimizeMuteState(typeof document !== 'undefined' && document.hidden);
    };
    this.onWindowBlurBound = () => {
      this.syncMinimizeMuteState(true);
    };
    this.onWindowFocusBound = () => {
      this.syncMinimizeMuteState(false);
    };

    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
      window.addEventListener('blur', this.onWindowBlurBound);
      window.addEventListener('focus', this.onWindowFocusBound);
    }
  }

  /** Starts buffering a specific BGM track ahead of playback (call on Launch click for instant start) */
  public preloadTrack(key: BgmTrackKey): void {
    if (this.disposed || typeof Audio === 'undefined') {
      return;
    }
    const track = this.getOrCreateTrack(key);
    if (track.audio.readyState === 0) {
      try {
        track.audio.load();
      } catch {
        // Ignore load errors cleanly
      }
    }
  }

  /** Plays the shared Garage / Map Select / Stage Select BGM (`main-bgm.m4a`) */
  public playMenuFlowBgm(options?: PlayBgmOptions): void {
    this.playTrack('main', options);
  }

  /** Plays the BGM corresponding to a gameplay map (`rung-ram`, `sa-mac`, `mat-trang`) */
  public playMapBgm(mapId: MapId, options?: PlayBgmOptions): void {
    this.playTrack(mapId, options);
  }

  /** Plays a specific BGM track by key with smooth crossfade from any other track */
  public playTrack(key: BgmTrackKey, options?: PlayBgmOptions): void {
    if (this.disposed || typeof Audio === 'undefined') {
      return;
    }

    const bgmCfg = GAME_CONFIG.audioEngine.bgm;
    const fadeInSec = options?.fadeInSec ?? bgmCfg.fadeInSec;
    const fadeOutOthersSec = options?.fadeOutOthersSec ?? bgmCfg.fadeOutSec;

    if (options?.duckMode !== undefined) {
      this.setDuckMode(options.duckMode);
    }

    // Fade out any other currently active or lingering tracks
    this.tracks.forEach((track, trackKey) => {
      if (trackKey !== key) {
        this.scheduleFadeOut(track, fadeOutOthersSec);
      }
    });

    const track = this.getOrCreateTrack(key);
    const isAlreadyActive = this.activeTrackKey === key && !options?.restart;
    this.activeTrackKey = key;

    if (options?.restart) {
      try {
        track.audio.currentTime = 0;
      } catch {
        // Ignore if audio metadata not yet loaded
      }
      track.fadeLevel = 0;
    }

    track.stopOnZero = false;
    track.targetFade = 1;
    track.fadeRate = 1 / Math.max(0.02, fadeInSec);

    if (!isAlreadyActive && track.audio.paused) {
      track.fadeLevel = Math.min(track.fadeLevel, 0.01);
    }

    this.applyTrackVolume(track);
    this.ensureAudioPlaying(track);
  }

  /** Smoothly ducks BGM during Upgrade / Pause overlays, or restores to full level */
  public setDuckMode(mode: BgmDuckMode): void {
    const bgmCfg = GAME_CONFIG.audioEngine.bgm;
    if (mode === 'upgrade') {
      this.targetDuckMult = bgmCfg.upgradeDuckGainMult;
    } else if (mode === 'pause') {
      this.targetDuckMult = bgmCfg.pauseDuckGainMult;
    } else {
      this.targetDuckMult = 1.0;
    }
  }

  /** Smoothly fades out and stops all playing BGM tracks */
  public stop(fadeOutSec: number = GAME_CONFIG.audioEngine.bgm.fadeOutSec): void {
    this.activeTrackKey = null;
    this.pendingUnlockRetry = false;
    this.targetDuckMult = 1.0;
    this.detachGestureRetryListeners();

    this.tracks.forEach((track) => {
      this.scheduleFadeOut(track, fadeOutSec);
    });
  }

  /** Advances smooth volume fade & ducking ramps (called every frame from GameEngine) */
  public update(dt: number): void {
    if (this.disposed || dt <= 0) {
      return;
    }

    const duckSec = Math.max(0.02, GAME_CONFIG.audioEngine.bgm.duckTransitionSec);
    const duckStep = dt / duckSec;
    let duckChanged = false;
    if (this.currentDuckMult !== this.targetDuckMult) {
      if (this.currentDuckMult < this.targetDuckMult) {
        this.currentDuckMult = Math.min(
          this.targetDuckMult,
          this.currentDuckMult + duckStep
        );
      } else {
        this.currentDuckMult = Math.max(
          this.targetDuckMult,
          this.currentDuckMult - duckStep
        );
      }
      duckChanged = true;
    }

    this.tracks.forEach((track) => {
      if (
        this.activeTrackKey === track.key &&
        track.targetFade > 0 &&
        !track.stopOnZero &&
        track.audio.paused &&
        !this.pendingUnlockRetry
      ) {
        this.ensureAudioPlaying(track);
      }

      let fadeChanged = false;
      if (track.fadeLevel !== track.targetFade) {
        const delta = track.fadeRate * dt;
        if (track.fadeLevel < track.targetFade) {
          track.fadeLevel = Math.min(track.targetFade, track.fadeLevel + delta);
        } else {
          track.fadeLevel = Math.max(track.targetFade, track.fadeLevel - delta);
        }
        fadeChanged = true;
      }

      if (fadeChanged || duckChanged) {
        this.applyTrackVolume(track);
      }

      if (track.stopOnZero && track.fadeLevel <= 0.0001) {
        track.fadeLevel = 0;
        track.stopOnZero = false;
        this.applyTrackVolume(track);
        if (!track.audio.paused) {
          track.audio.pause();
        }
        try {
          track.audio.currentTime = 0;
        } catch {
          // Ignore seek errors on unloaded media
        }
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.activeTrackKey = null;
    this.pendingUnlockRetry = false;
    this.detachGestureRetryListeners();
    this.unsubSettings();

    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
      window.removeEventListener('blur', this.onWindowBlurBound);
      window.removeEventListener('focus', this.onWindowFocusBound);
    }

    this.tracks.forEach((track) => {
      try {
        track.audio.pause();
        track.audio.removeAttribute('src');
        track.audio.load();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.tracks.clear();
  }

  private getOrCreateTrack(key: BgmTrackKey): BgmTrackState {
    const existing = this.tracks.get(key);
    if (existing) {
      return existing;
    }

    const path = BGM_ASSETS_MANIFEST[key];
    const audio = new Audio(path);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    audio.addEventListener('error', () => {
      const code = audio.error?.code ?? 'unknown';
      console.warn(
        `[BgmManager] Failed to load BGM "${key}" from "${path}" (MediaError code: ${code}).`
      );
    });

    const state: BgmTrackState = {
      key,
      audio,
      fadeLevel: 0,
      targetFade: 0,
      fadeRate: 1 / Math.max(0.02, GAME_CONFIG.audioEngine.bgm.fadeInSec),
      stopOnZero: false,
    };
    this.tracks.set(key, state);
    return state;
  }

  private scheduleFadeOut(track: BgmTrackState, fadeOutSec: number): void {
    if (fadeOutSec <= 0.01) {
      track.fadeLevel = 0;
      track.targetFade = 0;
      track.stopOnZero = false;
      this.applyTrackVolume(track);
      if (!track.audio.paused) {
        track.audio.pause();
      }
      try {
        track.audio.currentTime = 0;
      } catch {
        // Ignore seek errors
      }
      return;
    }

    track.targetFade = 0;
    track.fadeRate = 1 / Math.max(0.02, fadeOutSec);
    track.stopOnZero = true;
  }

  private ensureAudioPlaying(track: BgmTrackState): void {
    if (!track.audio.paused) {
      return;
    }

    try {
      const playPromise = track.audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise
          .then(() => {
            if (this.disposed || this.activeTrackKey !== track.key) {
              if (track.fadeLevel <= 0.0001 && !track.audio.paused) {
                track.audio.pause();
              }
              return;
            }
            this.pendingUnlockRetry = false;
            this.detachGestureRetryListeners();
          })
          .catch(() => {
            // Browser Autoplay Policy blocked playback: retry on next user gesture
            if (!this.disposed && this.activeTrackKey === track.key) {
              this.pendingUnlockRetry = true;
              this.attachGestureRetryListeners();
            }
          });
      }
    } catch {
      if (!this.disposed && this.activeTrackKey === track.key) {
        this.pendingUnlockRetry = true;
        this.attachGestureRetryListeners();
      }
    }
  }

  private retryPendingPlayback(): void {
    if (this.disposed || !this.pendingUnlockRetry || !this.activeTrackKey) {
      this.detachGestureRetryListeners();
      return;
    }
    const track = this.tracks.get(this.activeTrackKey);
    if (!track) {
      this.pendingUnlockRetry = false;
      this.detachGestureRetryListeners();
      return;
    }
    this.applyTrackVolume(track);
    this.ensureAudioPlaying(track);
  }

  private attachGestureRetryListeners(): void {
    if (this.gestureListenersAttached || typeof window === 'undefined') {
      return;
    }
    this.gestureListenersAttached = true;
    window.addEventListener('pointerdown', this.onGestureRetryBound, true);
    window.addEventListener('keydown', this.onGestureRetryBound, true);
  }

  private detachGestureRetryListeners(): void {
    if (!this.gestureListenersAttached || typeof window === 'undefined') {
      return;
    }
    this.gestureListenersAttached = false;
    window.removeEventListener('pointerdown', this.onGestureRetryBound, true);
    window.removeEventListener('keydown', this.onGestureRetryBound, true);
  }

  private syncMinimizeMuteState(isBackgrounded: boolean): void {
    if (!this.audioSettings.muteOnMinimize) {
      if (this.windowHiddenMuted) {
        this.windowHiddenMuted = false;
        this.applyAllTrackVolumes();
      }
      return;
    }
    this.windowHiddenMuted = isBackgrounded;
    this.applyAllTrackVolumes();
  }

  private getEffectiveBaseMusicVolume(): number {
    if (this.audioSettings.muted || this.windowHiddenMuted) {
      return 0;
    }
    const master = Math.max(0, Math.min(1, this.audioSettings.masterVolume));
    const music = Math.max(0, Math.min(1, this.audioSettings.musicVolume));
    const busGain = GAME_CONFIG.audioEngine.buses.musicGain;
    return master * music * busGain;
  }

  private applyAllTrackVolumes(): void {
    this.tracks.forEach((track) => {
      this.applyTrackVolume(track);
    });
  }

  private applyTrackVolume(track: BgmTrackState): void {
    const isMuted = this.audioSettings.muted || this.windowHiddenMuted;
    const trackGain = GAME_CONFIG.audioEngine.bgm.trackGains[track.key] ?? 1.0;
    const rawVolume =
      this.getEffectiveBaseMusicVolume() *
      trackGain *
      this.currentDuckMult *
      track.fadeLevel;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(rawVolume) ? rawVolume : 0));

    track.audio.muted = isMuted;
    track.audio.volume = clamped;
  }
}
