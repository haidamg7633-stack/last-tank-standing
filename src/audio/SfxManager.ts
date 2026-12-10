import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';
import type { AudioSettings, SettingsManager } from '../core/SettingsManager';

export type SfxSampleKey = keyof typeof GAME_CONFIG.audioEngine.sfxManifest;

export interface PlaySampleOptions {
  /** Target playback duration in seconds (used by `fit-fade` & `fit-stretch` to match VFX/transitions) */
  duration?: number;
  /** Scales gain & subtle pitch variation for explosions / impacts (e.g. 0.6..1.25) */
  intensity?: number;
  /** Explicit base playbackRate multiplier */
  rate?: number;
  /** Optional gain multiplier override (e.g. 0.28 for subtle UI hover) */
  gainMult?: number;
  /** Optional maxDuration override in seconds */
  maxDurationOverride?: number;
  /** Allows bypassing soft global voice cap */
  highPriority?: boolean;
  /** If true and maxConcurrent === 1, cleanly fades out previous instance to play the new one */
  replaceExisting?: boolean;
}

interface ActiveSampleHandle {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface AmbientLoopHandles {
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  gainNode: GainNode;
}

interface TankEngineLoop {
  source: AudioBufferSourceNode;
  subOsc: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  subGain: GainNode;
}

interface DesertStormLoop {
  windSource: AudioBufferSourceNode;
  windFilter: BiquadFilterNode;
  windGain: GainNode;
  grainSource: AudioBufferSourceNode;
  grainFilter: BiquadFilterNode;
  grainGain: GainNode;
}

interface ZoneBoundaryLoop {
  source: AudioBufferSourceNode;
  osc: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

/**
 * 100% Procedural Web Audio SFX Engine (ZERO external audio files, ZERO BGM / melody loops).
 *
 * Architecture:
 *   combatBus ─┐
 *   uiBus     ─┼─► masterGain ─► DynamicsCompressorNode ─► destination
 *   ambientBus─┘
 *
 * Strictly decoupled from `*Logic.ts`: invoked exclusively from GameEngine, UI overlays,
 * and Visual callbacks. All tuning values live in `GAME_CONFIG.audioEngine`.
 */
export class SfxManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private combatBus: GainNode | null = null;
  private combatToneNodes: AudioNode[] = [];
  private combatSlapback: ConvolverNode | null = null;
  private combatSlapbackWet: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private auraBus: GainNode | null = null;
  private uiAuraToneNodes: AudioNode[] = [];
  private ambientBus: GainNode | null = null;

  // Pre-generated DSP caches (allocated ONCE on init -> 60 FPS safe)
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private softClipCurve: Float32Array<ArrayBuffer> | null = null;
  private hardCrunchCurve: Float32Array<ArrayBuffer> | null = null;
  private combatGlueCurve: Float32Array<ArrayBuffer> | null = null;

  // 10 MP3 sample cache (fetched non-blocking at boot, decoded & RMS-normalized on unlock)
  private readonly rawSampleBytes = new Map<SfxSampleKey, ArrayBuffer>();
  private readonly sampleBuffers = new Map<SfxSampleKey, AudioBuffer>();
  private readonly decodingKeys = new Set<SfxSampleKey>();
  private readonly activeSampleInstances = new Map<SfxSampleKey, ActiveSampleHandle[]>();
  private preloadStarted = false;

  private audioSettings: AudioSettings;
  private readonly unsubSettings: () => void;

  // Anti-spam throttling & polyphony voice limiting
  private readonly lastPlayedMs = new Map<string, number>();
  private activeVoices = 0;

  // EXP pickup combo pitch escalation
  private expStreak = 0;
  private lastExpPickupMs = 0;

  // Managed continuous ambient / foley loops
  private mapAmbientLoop: AmbientLoopHandles | null = null;
  private activeAmbientMapId: MapId | null = null;
  private garageLoop: AmbientLoopHandles | null = null;
  private tankEngineLoop: TankEngineLoop | null = null;
  private desertStormLoop: DesertStormLoop | null = null;
  private zoneBoundaryLoop: ZoneBoundaryLoop | null = null;

  // Timers for organic micro-foley inside loops
  private garageFlickerTimer = 0;
  private jungleInsectTimer = 0;
  private mudSquelchCooldown = 0;
  private bossPhase2Active = false;
  private bossPhase2SparkTimer = 0;
  private bossPhase2PulseTimer = 0;

  // Deferred ambient restoration if triggered before first user gesture unlocks AudioContext
  private desiredMode: 'none' | 'garage' | 'map' = 'none';
  private desiredMapId: MapId | null = null;

  private readonly onFirstGestureBound: () => void;
  private readonly onVisibilityChangeBound: () => void;
  private readonly onWindowBlurBound: () => void;
  private readonly onWindowFocusBound: () => void;
  private windowHiddenMuted = false;
  private subtitleListener: ((tag: string) => void) | null = null;
  private gestureListenersAttached = false;
  private disposed = false;

  constructor(settingsManager: SettingsManager, autoPreload = true) {
    this.audioSettings = settingsManager.getSettings().audio;
    this.unsubSettings = settingsManager.onChange((settings) => {
      this.audioSettings = { ...settings.audio };
      if (!this.audioSettings.muteOnMinimize && this.windowHiddenMuted) {
        this.windowHiddenMuted = false;
        this.ctx?.resume().catch(() => {});
      }
      this.applyBusGains();
    });

    this.onFirstGestureBound = () => {
      this.unlock();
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
    this.attachGestureUnlockListeners();
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
      window.addEventListener('blur', this.onWindowBlurBound);
      window.addEventListener('focus', this.onWindowFocusBound);
    }

    // Optional immediate non-blocking MP3 fetch (disabled when BootLoadingUI + AssetManager drives Phase 3 preload)
    if (autoPreload) {
      void this.preloadAllSamples();
    }
  }

  /**
   * Injects raw binary MP3 ArrayBuffers preloaded centrally by `AssetManager` during Boot Loading
   * so SFX files are fetched strictly ONCE across the entire session (respecting browser Autoplay Policy).
   */
  public hydratePreloadedSamples(
    samples: ReadonlyMap<SfxSampleKey, ArrayBuffer>
  ): void {
    if (this.disposed) {
      return;
    }
    this.preloadStarted = true;
    samples.forEach((bytes, key) => {
      if (!this.rawSampleBytes.has(key)) {
        this.rawSampleBytes.set(key, bytes);
      }
      if (this.ctx && !this.sampleBuffers.has(key) && !this.decodingKeys.has(key)) {
        void this.decodeAndCacheSample(this.ctx, key, bytes);
      }
    });
  }

  /**
   * Preloads all 10 MP3 SFX samples in parallel using `Promise.allSettled`.
   * Fetching raw ArrayBuffers never blocks on browser Autoplay Policy; buffers are
   * decoded & preprocessed (Auto-Trim + RMS Normalization) as soon as AudioContext unlocks.
   */
  public async preloadAllSamples(): Promise<void> {
    if (this.preloadStarted || this.disposed || typeof fetch === 'undefined') {
      return;
    }
    this.preloadStarted = true;
    const manifest = GAME_CONFIG.audioEngine.sfxManifest;
    const keys = Object.keys(manifest) as SfxSampleKey[];

    await Promise.allSettled(
      keys.map(async (key) => {
        const entry = manifest[key];
        try {
          const resp = await fetch(entry.path);
          if (!resp.ok) {
            return;
          }
          const bytes = await resp.arrayBuffer();
          if (this.disposed) {
            return;
          }
          this.rawSampleBytes.set(key, bytes);
          if (this.ctx) {
            void this.decodeAndCacheSample(this.ctx, key, bytes);
          }
        } catch {
          // Graceful fallback to procedural SFX if fetch fails
        }
      })
    );
  }

  private decodeAllPendingSamples(ctx: AudioContext): void {
    this.rawSampleBytes.forEach((bytes, key) => {
      if (!this.sampleBuffers.has(key) && !this.decodingKeys.has(key)) {
        void this.decodeAndCacheSample(ctx, key, bytes);
      }
    });
  }

  private async decodeAndCacheSample(
    ctx: AudioContext,
    key: SfxSampleKey,
    rawBytes: ArrayBuffer
  ): Promise<void> {
    if (this.disposed || this.sampleBuffers.has(key) || this.decodingKeys.has(key)) {
      return;
    }
    this.decodingKeys.add(key);
    try {
      const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
      if (this.disposed) {
        return;
      }
      const processed = this.preprocessAudioBuffer(ctx, decoded);
      this.sampleBuffers.set(key, processed);
    } catch {
      // Graceful fallback to procedural SFX if decode fails
    } finally {
      this.decodingKeys.delete(key);
    }
  }

  /**
   * Automatic 2-stage AudioBuffer preprocessor (runs ONCE per file right after decode):
   * 1) Auto-Trim Silence: removes MP3 encoder head padding (> 0.015) with ~2ms anti-click fade-in,
   *    and strips trailing silence (< 0.008) for frame-accurate shot/click/explosion response.
   * 2) Auto RMS Loudness Normalization: brings all 10 heterogeneous MP3 files to the same
   *    baseline loudness (`targetRms = 0.20`) with soft-clamped peak limiting (`<= 0.95`).
   */
  private preprocessAudioBuffer(
    ctx: AudioContext,
    source: AudioBuffer
  ): AudioBuffer {
    const prep = GAME_CONFIG.audioEngine.preprocess;
    const sr = source.sampleRate;
    const chCount = source.numberOfChannels;
    const totalLen = source.length;
    if (totalLen <= 0 || chCount <= 0) {
      return source;
    }

    const channels: Float32Array[] = [];
    for (let c = 0; c < chCount; c++) {
      channels.push(source.getChannelData(c));
    }

    // 1. Scan for first sample exceeding start threshold & last sample exceeding end threshold
    let startIdx = 0;
    let foundStart = false;
    for (let i = 0; i < totalLen; i++) {
      for (let c = 0; c < chCount; c++) {
        if (Math.abs(channels[c][i]) > prep.trimStartThreshold) {
          startIdx = i;
          foundStart = true;
          break;
        }
      }
      if (foundStart) {
        break;
      }
    }

    let endIdx = totalLen - 1;
    let foundEnd = false;
    for (let i = totalLen - 1; i >= startIdx; i--) {
      for (let c = 0; c < chCount; c++) {
        if (Math.abs(channels[c][i]) > prep.trimEndThreshold) {
          endIdx = i;
          foundEnd = true;
          break;
        }
      }
      if (foundEnd) {
        break;
      }
    }

    if (!foundStart || !foundEnd || endIdx <= startIdx) {
      return source;
    }

    const fadeInSamples = Math.max(1, Math.floor(sr * prep.trimFadeInSec));
    const fadeOutSamples = Math.max(1, Math.floor(sr * 0.004));
    const trimStart = Math.max(0, startIdx - Math.floor(fadeInSamples * 0.5));
    const trimEnd = Math.min(totalLen - 1, endIdx + fadeOutSamples);
    const trimmedLen = Math.max(1, trimEnd - trimStart + 1);

    // 2. Measure actual RMS over the trimmed active audio window
    let sumSq = 0;
    for (let c = 0; c < chCount; c++) {
      const data = channels[c];
      for (let i = trimStart; i <= trimEnd; i++) {
        const s = data[i];
        sumSq += s * s;
      }
    }
    const rms = Math.sqrt(sumSq / Math.max(1, trimmedLen * chCount));
    const normGain =
      rms > 0.0005
        ? Math.max(0.15, Math.min(6.0, prep.targetRms / rms))
        : 1.0;

    const out = ctx.createBuffer(chCount, trimmedLen, sr);
    const softKneeStart = prep.peakLimit * 0.86;
    const kneeRange = Math.max(0.01, prep.peakLimit - softKneeStart);

    for (let c = 0; c < chCount; c++) {
      const srcData = channels[c];
      const dstData = out.getChannelData(c);
      for (let i = 0; i < trimmedLen; i++) {
        let v = srcData[trimStart + i] * normGain;

        // Smooth soft-clamp limiting peak strictly <= 0.95
        const absV = Math.abs(v);
        if (absV > softKneeStart) {
          const excess = (absV - softKneeStart) / kneeRange;
          const shaped = softKneeStart + kneeRange * Math.tanh(excess);
          v = Math.sign(v) * Math.min(prep.peakLimit, shaped);
        }

        // Anti-click 2ms fade-in & 4ms fade-out at trimmed boundaries
        if (i < fadeInSamples) {
          v *= i / fadeInSamples;
        }
        const rem = trimmedLen - 1 - i;
        if (rem < fadeOutSamples) {
          v *= rem / fadeOutSamples;
        }

        dstData[i] = v;
      }
    }

    return out;
  }

  public setSubtitleListener(listener: ((tag: string) => void) | null): void {
    this.subtitleListener = listener;
  }

  public emitImportantSubtitle(tag: string): void {
    if (!this.audioSettings.soundSubtitles || !this.subtitleListener) {
      return;
    }
    this.subtitleListener(tag);
  }

  private syncMinimizeMuteState(isBackgrounded: boolean): void {
    if (!this.audioSettings.muteOnMinimize) {
      if (this.windowHiddenMuted) {
        this.windowHiddenMuted = false;
        this.applyBusGains();
        this.ctx?.resume().catch(() => {});
      }
      return;
    }
    this.windowHiddenMuted = isBackgrounded;
    this.applyBusGains();
    if (this.ctx) {
      if (isBackgrounded && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
        this.attachGestureUnlockListeners();
      } else if (!isBackgrounded && this.ctx.state === 'suspended') {
        this.attachGestureUnlockListeners();
        this.ctx
          .resume()
          .then(() => {
            if (this.ctx && this.ctx.state === 'running') {
              this.decodeAllPendingSamples(this.ctx);
              this.restoreDeferredLoops();
            }
          })
          .catch(() => {});
      }
    }
  }

  private attachGestureUnlockListeners(): void {
    if (this.gestureListenersAttached || typeof window === 'undefined') {
      return;
    }
    this.gestureListenersAttached = true;
    window.addEventListener('pointerdown', this.onFirstGestureBound, true);
    window.addEventListener('keydown', this.onFirstGestureBound, true);
  }

  private detachGestureUnlockListeners(): void {
    if (!this.gestureListenersAttached || typeof window === 'undefined') {
      return;
    }
    this.gestureListenersAttached = false;
    window.removeEventListener('pointerdown', this.onFirstGestureBound, true);
    window.removeEventListener('keydown', this.onFirstGestureBound, true);
  }

  /**
   * Initializes / resumes the AudioContext safely under browser Autoplay policies.
   */
  public unlock(): void {
    if (this.disposed) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended') {
      this.attachGestureUnlockListeners();
      ctx
        .resume()
        .then(() => {
          if (this.disposed) {
            return;
          }
          this.decodeAllPendingSamples(ctx);
          this.restoreDeferredLoops();
          if (ctx.state === 'running') {
            this.detachGestureUnlockListeners();
          }
        })
        .catch(() => {
          // Will retry on next user interaction
        });
    } else if (ctx.state === 'running') {
      this.detachGestureUnlockListeners();
      this.decodeAllPendingSamples(ctx);
      this.restoreDeferredLoops();
    }
  }

  private restoreDeferredLoops(): void {
    if (this.desiredMode === 'garage' && !this.garageLoop) {
      this.startGarageAmbient();
    } else if (
      this.desiredMode === 'map' &&
      this.desiredMapId &&
      this.activeAmbientMapId !== this.desiredMapId
    ) {
      this.startMapAmbient(this.desiredMapId);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }

    const AudioCtxCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtxCtor) {
      return null;
    }

    try {
      const ctx = new AudioCtxCtor();
      const cfg = GAME_CONFIG.audioEngine;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(cfg.compressor.thresholdDb, ctx.currentTime);
      compressor.knee.setValueAtTime(cfg.compressor.kneeDb, ctx.currentTime);
      compressor.ratio.setValueAtTime(cfg.compressor.ratio, ctx.currentTime);
      compressor.attack.setValueAtTime(cfg.compressor.attackSec, ctx.currentTime);
      compressor.release.setValueAtTime(cfg.compressor.releaseSec, ctx.currentTime);

      const masterGain = ctx.createGain();
      const combatBus = ctx.createGain();
      const uiBus = ctx.createGain();
      const auraBus = ctx.createGain();
      const ambientBus = ctx.createGain();

      this.softClipCurve = this.makeDistortionCurve(cfg.dsp.softClipDrive, false);
      this.hardCrunchCurve = this.makeDistortionCurve(cfg.dsp.hardCrunchDrive, true);
      this.combatGlueCurve = this.makeDistortionCurve(cfg.dsp.combatGlueDrive, false);

      // Unified Military Sci-Fi Tone Glue Chain — combatBus:
      // combatBus -> HP 45Hz -> LowShelf 110Hz (+2.5dB) -> LP 7500Hz -> gentle softClip
      //   ├─► dry (100%) ────────────────────────► masterGain
      //   └─► ConvolverNode (0.18s slapback) -> wet (12%) ─┘
      const combatHp = ctx.createBiquadFilter();
      combatHp.type = 'highpass';
      combatHp.frequency.setValueAtTime(cfg.dsp.combatHighpassHz, ctx.currentTime);

      const combatShelf = ctx.createBiquadFilter();
      combatShelf.type = 'lowshelf';
      combatShelf.frequency.setValueAtTime(cfg.dsp.lowShelfFreqHz, ctx.currentTime);
      combatShelf.gain.setValueAtTime(cfg.dsp.lowShelfGainDb, ctx.currentTime);

      const combatLp = ctx.createBiquadFilter();
      combatLp.type = 'lowpass';
      combatLp.frequency.setValueAtTime(cfg.dsp.combatLowpassHz, ctx.currentTime);

      const combatGlue = ctx.createWaveShaper();
      combatGlue.curve = this.combatGlueCurve;
      combatGlue.oversample = 'none';

      const combatSlapback = ctx.createConvolver();
      combatSlapback.buffer = this.buildSlapbackImpulseResponse(
        ctx,
        cfg.dsp.slapbackDurationSec,
        cfg.dsp.slapbackDecayRate
      );
      const combatSlapbackWet = ctx.createGain();
      combatSlapbackWet.gain.setValueAtTime(cfg.dsp.slapbackWetGain, ctx.currentTime);

      combatBus.connect(combatHp);
      combatHp.connect(combatShelf);
      combatShelf.connect(combatLp);
      combatLp.connect(combatGlue);
      combatGlue.connect(masterGain);
      combatGlue.connect(combatSlapback);
      combatSlapback.connect(combatSlapbackWet);
      combatSlapbackWet.connect(masterGain);

      // Unified Military Sci-Fi Tone Glue Chain — uiBus & auraBus (clean, crisp, no mud):
      // uiBus / auraBus -> HP 90Hz -> LP 9500Hz -> Peaking 2200Hz (+1.5dB) -> masterGain
      const uiHp = ctx.createBiquadFilter();
      uiHp.type = 'highpass';
      uiHp.frequency.setValueAtTime(cfg.dsp.uiHighpassHz, ctx.currentTime);

      const uiLp = ctx.createBiquadFilter();
      uiLp.type = 'lowpass';
      uiLp.frequency.setValueAtTime(cfg.dsp.uiLowpassHz, ctx.currentTime);

      const uiPeak = ctx.createBiquadFilter();
      uiPeak.type = 'peaking';
      uiPeak.frequency.setValueAtTime(cfg.dsp.uiPeakingHz, ctx.currentTime);
      uiPeak.gain.setValueAtTime(cfg.dsp.uiPeakingGainDb, ctx.currentTime);
      uiPeak.Q.setValueAtTime(cfg.dsp.uiPeakingQ, ctx.currentTime);

      uiBus.connect(uiHp);
      auraBus.connect(uiHp);
      uiHp.connect(uiLp);
      uiLp.connect(uiPeak);
      uiPeak.connect(masterGain);

      combatBus.gain.setValueAtTime(cfg.buses.combatGain, ctx.currentTime);
      uiBus.gain.setValueAtTime(cfg.buses.uiGain, ctx.currentTime);
      auraBus.gain.setValueAtTime(cfg.buses.uiGain, ctx.currentTime);
      ambientBus.gain.setValueAtTime(cfg.buses.ambientGain, ctx.currentTime);

      ambientBus.connect(masterGain);
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      ctx.onstatechange = () => {
        if (this.disposed || !this.ctx) {
          return;
        }
        if (this.ctx.state === 'suspended' && !this.windowHiddenMuted) {
          this.attachGestureUnlockListeners();
        } else if (this.ctx.state === 'running') {
          this.decodeAllPendingSamples(this.ctx);
          this.restoreDeferredLoops();
        }
      };
      this.compressor = compressor;
      this.masterGain = masterGain;
      this.combatBus = combatBus;
      this.combatToneNodes = [combatHp, combatShelf, combatLp, combatGlue];
      this.combatSlapback = combatSlapback;
      this.combatSlapbackWet = combatSlapbackWet;
      this.uiBus = uiBus;
      this.auraBus = auraBus;
      this.uiAuraToneNodes = [uiHp, uiLp, uiPeak];
      this.ambientBus = ambientBus;

      this.buildNoiseBuffers(ctx);
      this.applyBusGains();
      this.decodeAllPendingSamples(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  /** Pre-computes soft warm saturation or hard gritty crunch transfer curve once */
  private makeDistortionCurve(
    drive: number,
    hardCrunch: boolean
  ): Float32Array<ArrayBuffer> {
    const samples = 2048;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const normSoft = Math.tanh(drive) || 1;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      if (hardCrunch) {
        // Asymmetric aggressive crunch with crisp clipping knee
        const driven = x * drive + 0.14 * x * x * drive;
        curve[i] = Math.max(-0.96, Math.min(0.96, Math.tanh(driven) * 1.12));
      } else {
        // Warm analog-style saturation for cannon body, engine & steel hull hits
        curve[i] = Math.tanh(x * drive) / normSoft;
      }
    }
    return curve;
  }

  /** Procedural 0.22s stereo exponential-decay slapback impulse response for battlefield space */
  private buildSlapbackImpulseResponse(
    ctx: AudioContext,
    durationSec: number,
    decayRate: number
  ): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.max(256, Math.floor(sr * durationSec));
    const ir = ctx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Brief early-reflection slapback gap + fast exponential decay
        const env = Math.pow(1 - t, decayRate);
        const earlyBump = i > sr * 0.018 && i < sr * 0.036 ? 1.35 : 1.0;
        const white = Math.random() * 2 - 1;
        // Mildly low-passed room reflection so highs never ring harshly
        prev = prev * 0.45 + white * 0.55;
        data[i] = prev * env * earlyBump;
      }
    }
    return ir;
  }

  private createShaper(ctx: AudioContext, mode: 'soft' | 'hard'): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    shaper.curve = mode === 'hard' ? this.hardCrunchCurve : this.softClipCurve;
    shaper.oversample = mode === 'hard' ? '2x' : 'none';
    return shaper;
  }

  private buildNoiseBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;
    const bufSec = GAME_CONFIG.audioEngine.dsp.noiseBufferDurationSec;
    const len = Math.floor(sr * bufSec);

    // 1. White noise (2.0s cached)
    const whiteBuf = ctx.createBuffer(1, len, sr);
    const whiteData = whiteBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = whiteBuf;

    // 2. Pink noise (2.0s cached — thick low-mid body for blasts & cannon tail)
    const pinkBuf = ctx.createBuffer(1, len, sr);
    const pinkData = pinkBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      pinkData[i] = Math.max(-1, Math.min(1, sample));
    }
    this.pinkNoiseBuffer = pinkBuf;

    // 3. Brown noise (2.0s cached — heavy sub-rumble for meteors & Boss impacts)
    const brownBuf = ctx.createBuffer(1, len, sr);
    const brownData = brownBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.024 * white) / 1.024;
      brownData[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
    }
    this.brownNoiseBuffer = brownBuf;
  }

  private getEffectiveMasterVolume(): number {
    if (this.audioSettings.muted || this.windowHiddenMuted) {
      return 0;
    }
    return Math.max(0, Math.min(1, this.audioSettings.masterVolume));
  }

  private applyBusGains(): void {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const cfg = GAME_CONFIG.audioEngine.buses;
    const now = this.ctx.currentTime;
    const master = this.getEffectiveMasterVolume();
    const sfx = Math.max(0, Math.min(1, this.audioSettings.sfxVolume));
    const aura = Math.max(0, Math.min(1, this.audioSettings.auraVolume));

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(master, now, 0.02);

    if (this.combatBus) {
      this.combatBus.gain.cancelScheduledValues(now);
      this.combatBus.gain.setTargetAtTime(cfg.combatGain * sfx, now, 0.02);
    }
    if (this.ambientBus) {
      this.ambientBus.gain.cancelScheduledValues(now);
      this.ambientBus.gain.setTargetAtTime(cfg.ambientGain * sfx, now, 0.02);
    }
    if (this.uiBus) {
      this.uiBus.gain.cancelScheduledValues(now);
      this.uiBus.gain.setTargetAtTime(cfg.uiGain * sfx, now, 0.02);
    }
    if (this.auraBus) {
      this.auraBus.gain.cancelScheduledValues(now);
      this.auraBus.gain.setTargetAtTime(cfg.uiGain * aura, now, 0.02);
    }
  }

  /**
   * Plays one of the 10 preloaded & RMS-normalized MP3 samples through its Unified Tone Glue Bus.
   * Returns `true` if the MP3 sample played, or `false` if not yet decoded/available so callers
   * seamlessly fall back to procedural synthesis without ever throwing.
   */
  public playSample(key: SfxSampleKey, options?: PlaySampleOptions): boolean {
    const ctx = this.getReadyContext();
    if (!ctx) {
      return false;
    }
    const buffer = this.sampleBuffers.get(key);
    if (!buffer) {
      return false;
    }

    const entry = GAME_CONFIG.audioEngine.sfxManifest[key];
    const prep = GAME_CONFIG.audioEngine.preprocess;
    const destBus =
      entry.bus === 'combat'
        ? this.combatBus
        : entry.bus === 'aura'
          ? this.auraBus
          : this.uiBus;
    if (!destBus) {
      return false;
    }

    const throttleKey = `sample:${key}`;
    const highPriority =
      options?.highPriority ?? (entry.bus === 'aura' || entry.maxConcurrent <= 1);
    if (!this.canPlay(throttleKey, entry.cooldownMs, highPriority)) {
      return true; // Intentionally throttled; don't double-fire procedural fallback
    }

    let activeList = this.activeSampleInstances.get(key);
    if (!activeList) {
      activeList = [];
      this.activeSampleInstances.set(key, activeList);
    }
    if (activeList.length >= entry.maxConcurrent) {
      if (options?.replaceExisting || entry.maxConcurrent === 1) {
        this.fadeOutSample(key, 0.06);
        activeList = this.activeSampleInstances.get(key) ?? [];
      } else {
        return true; // Concurrency cap hit cleanly
      }
    }

    const now = ctx.currentTime;
    const targetDuration =
      options?.duration ?? options?.maxDurationOverride ?? entry.maxDuration;

    let rate = options?.rate ?? 1.0;
    if (entry.fitMode === 'fit-stretch' && targetDuration > 0.04) {
      const stretchRatio = buffer.duration / targetDuration;
      rate = Math.max(
        prep.stretchRateMin,
        Math.min(prep.stretchRateMax, stretchRatio * rate)
      );
    }
    if (entry.pitchJitter > 0) {
      rate *= 1 + (Math.random() * 2 - 1) * entry.pitchJitter;
    }
    rate = Math.max(0.5, Math.min(2.0, rate));

    const stretchedDur = buffer.duration / rate;
    const effectiveDur =
      targetDuration > 0 ? Math.min(stretchedDur, targetDuration) : stretchedDur;
    const fadeOutSec = Math.min(entry.fadeOut, Math.max(0.012, effectiveDur * 0.45));

    const intensityScale =
      options?.intensity !== undefined
        ? Math.max(0.45, Math.min(1.35, 0.55 + options.intensity * 0.45))
        : 1.0;
    const gainMult = options?.gainMult ?? 1.0;
    const peakGain = Math.max(0.001, entry.gain * intensityScale * gainMult);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(rate, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(peakGain, now);
    const fadeStart = now + Math.max(0.005, effectiveDur - fadeOutSec);
    env.gain.setValueAtTime(peakGain, fadeStart);
    env.gain.linearRampToValueAtTime(0.0001, now + effectiveDur);

    source.connect(env);
    env.connect(destBus);

    const handle: ActiveSampleHandle = { source, gain: env };
    activeList.push(handle);
    this.trackVoice(effectiveDur);

    source.onended = () => {
      const list = this.activeSampleInstances.get(key);
      if (list) {
        const idx = list.indexOf(handle);
        if (idx >= 0) {
          list.splice(idx, 1);
        }
      }
      try {
        source.disconnect();
        env.disconnect();
      } catch {
        // already disconnected
      }
    };

    source.start(now);
    source.stop(now + effectiveDur + 0.02);
    return true;
  }

  /** Smoothly fades out any active playback of a specific sample key */
  public fadeOutSample(key: SfxSampleKey, fadeSec = 0.25): void {
    const ctx = this.ctx;
    const list = this.activeSampleInstances.get(key);
    if (!ctx || !list || list.length === 0) {
      return;
    }
    const now = ctx.currentTime;
    const stopAt = now + Math.max(0.02, fadeSec);
    const snapshot = list.slice();
    list.length = 0;

    for (let i = 0; i < snapshot.length; i++) {
      const { source, gain } = snapshot[i];
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.linearRampToValueAtTime(0.0001, stopAt);
        source.stop(stopAt + 0.015);
      } catch {
        // already stopped
      }
    }
  }

  /** Fades out victory.mp3 / defeat.mp3 cleanly when player clicks Restart / Menu early */
  public fadeOutOutcomeSamples(fadeSec = 0.25): void {
    this.fadeOutSample('victory', fadeSec);
    this.fadeOutSample('defeat', fadeSec);
  }

  /** Heavy mechanical 2-leaf blast door closing SFX (`closed-door.mp3` exclusively for DoorTransition) */
  public playDoorTransition(
    durationSec: number =
      (GAME_CONFIG.transitions.blastDoor.closeDurationMs +
        GAME_CONFIG.transitions.blastDoor.shakeDurationMs) /
      1000
  ): void {
    this.unlock();
    if (
      this.playSample('closed-door', {
        duration: durationSec,
        highPriority: true,
        replaceExisting: true,
      })
    ) {
      return;
    }
    // Procedural heavy blast-door slam fallback if closed-door.mp3 is unavailable
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('doorTransition', 140, true)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = Math.max(0.35, Math.min(1.0, durationSec));
    this.trackVoice(dur + 0.05);

    const slide = this.createNoiseSource(ctx, 'pink');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(260, now);
    filter.frequency.exponentialRampToValueAtTime(760, now + dur * 0.55);
    filter.frequency.exponentialRampToValueAtTime(180, now + dur);
    filter.Q.value = 1.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    slide.connect(filter);
    filter.connect(gain);
    gain.connect(this.uiBus);
    slide.start(now);
    slide.stop(now + dur + 0.03);

    const slamT = now + dur * 0.65;
    const slam = ctx.createOscillator();
    slam.type = 'triangle';
    slam.frequency.setValueAtTime(150, slamT);
    slam.frequency.exponentialRampToValueAtTime(42, slamT + 0.14);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, slamT);
    sGain.gain.linearRampToValueAtTime(0.26, slamT + 0.01);
    sGain.gain.exponentialRampToValueAtTime(0.0001, slamT + 0.16);
    slam.connect(sGain);
    sGain.connect(this.uiBus);
    slam.start(slamT);
    slam.stop(slamT + 0.18);
  }

  private getReadyContext(): AudioContext | null {
    if (this.disposed || this.getEffectiveMasterVolume() <= 0.0005) {
      return null;
    }
    const ctx = this.ctx;
    if (!ctx) {
      return null;
    }
    if (ctx.state !== 'running') {
      if (ctx.state === 'suspended' && !this.windowHiddenMuted) {
        this.attachGestureUnlockListeners();
        ctx.resume().catch(() => {});
      }
      return null;
    }
    return ctx;
  }

  /** Crisp tactical confirmation chime when saving Settings */
  public playSettingsSaved(): void {
    this.unlock();
    if (this.playSample('button', { rate: 1.12, gainMult: 1.05, highPriority: true })) {
      return;
    }
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('settingsSaved', 140, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.28);
    const notes = [587.33, 880];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.06;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2200;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.22);
    }
  }

  private canPlay(key: string, cooldownMs: number, highPriority = false): boolean {
    const now = performance.now();
    const last = this.lastPlayedMs.get(key) ?? -99999;
    if (now - last < cooldownMs) {
      return false;
    }
    const cap =
      GAME_CONFIG.audioEngine.maxSimultaneousVoices + (highPriority ? 6 : 0);
    if (this.activeVoices >= cap) {
      return false;
    }
    this.lastPlayedMs.set(key, now);
    return true;
  }

  private trackVoice(durationSec: number): void {
    this.activeVoices += 1;
    window.setTimeout(
      () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      },
      Math.max(40, Math.ceil(durationSec * 1000) + 40)
    );
  }

  private jitter(
    base: number,
    range: number = GAME_CONFIG.audioEngine.defaultPitchJitter
  ): number {
    return base * (1 + (Math.random() * 2 - 1) * range);
  }

  private createNoiseSource(
    ctx: AudioContext,
    kind: 'white' | 'pink' | 'brown',
    loop = false
  ): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer =
      kind === 'brown'
        ? this.brownNoiseBuffer
        : kind === 'pink'
          ? this.pinkNoiseBuffer
          : this.whiteNoiseBuffer;
    src.loop = loop;
    return src;
  }

  // ===========================================================================
  // PART 2: UI, TRANSITIONS & MICRO-FOLEY
  // ===========================================================================

  /** Smooth 2s low-pass filtered noise swell + sub-bass drop for Title -> Menu / Return to Menu */
  public playMenuTransitionFade(): void {
    this.unlock();
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('menuFade', 250, true)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 1.65;
    this.trackVoice(dur);

    // Filtered pink noise swell
    const noise = this.createNoiseSource(ctx, 'pink', true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(640, now + 0.55);
    filter.frequency.exponentialRampToValueAtTime(130, now + dur);
    filter.Q.value = 1.1;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.18, now + 0.45);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.uiBus);
    noise.start(now, Math.random() * 1.2);
    noise.stop(now + dur + 0.05);

    // Warm sub-bass grounding swell
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(86, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + dur);

    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.22, now + 0.18);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    sub.connect(sGain);
    sGain.connect(this.uiBus);
    sub.start(now);
    sub.stop(now + dur + 0.05);
  }

  /** Pause CRT TV shutoff: procedural 1.0s switch snap + rapid collapse whine + static fizzle */
  public playCrtPauseOff(): void {
    this.unlock();
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('crtPause', 250, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.45);

    // 1. Crisp mechanical power-switch snap
    const click = this.createNoiseSource(ctx, 'white');
    const clickFilter = ctx.createBiquadFilter();
    clickFilter.type = 'bandpass';
    clickFilter.frequency.setValueAtTime(2200, now);
    clickFilter.Q.value = 2.0;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(0.28, now + 0.004);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    click.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(this.uiBus);
    click.start(now);
    click.stop(now + 0.04);

    // 2. CRT flyback collapse whine (3000Hz -> 200Hz in 0.25s)
    const whine = ctx.createOscillator();
    whine.type = 'triangle';
    whine.frequency.setValueAtTime(3050, now + 0.015);
    whine.frequency.exponentialRampToValueAtTime(200, now + 0.265);
    const wFilter = ctx.createBiquadFilter();
    wFilter.type = 'lowpass';
    wFilter.frequency.setValueAtTime(3600, now + 0.015);
    wFilter.frequency.exponentialRampToValueAtTime(520, now + 0.27);
    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.0001, now);
    wGain.gain.linearRampToValueAtTime(0.11, now + 0.035);
    wGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    whine.connect(wFilter);
    wFilter.connect(wGain);
    wGain.connect(this.uiBus);
    whine.start(now + 0.01);
    whine.stop(now + 0.3);

    // 3. Brief CRT static fizzle cutting out
    const fizz = this.createNoiseSource(ctx, 'pink');
    const fizzFilter = ctx.createBiquadFilter();
    fizzFilter.type = 'bandpass';
    fizzFilter.frequency.setValueAtTime(2800, now + 0.02);
    fizzFilter.frequency.exponentialRampToValueAtTime(600, now + 0.34);
    fizzFilter.Q.value = 1.4;
    const fizzGain = ctx.createGain();
    fizzGain.gain.setValueAtTime(0.0001, now + 0.01);
    fizzGain.gain.linearRampToValueAtTime(0.11, now + 0.05);
    fizzGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    fizz.connect(fizzFilter);
    fizzFilter.connect(fizzGain);
    fizzGain.connect(this.uiBus);
    fizz.start(now + 0.01);
    fizz.stop(now + 0.38);
  }

  /** Resume CRT TV power-on: procedural 1.0s capacitor charge swell + midpoint relay snap */
  public playCrtPauseOn(): void {
    this.unlock();
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('crtResume', 250, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.85);

    // 1. Warm capacitor charge swell (0.0s -> 0.55s)
    const charge = ctx.createOscillator();
    charge.type = 'sine';
    charge.frequency.setValueAtTime(125, now);
    charge.frequency.exponentialRampToValueAtTime(920, now + 0.52);
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'lowpass';
    cFilter.frequency.setValueAtTime(1400, now);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.095, now + 0.38);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    charge.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.uiBus);
    charge.start(now);
    charge.stop(now + 0.65);

    // 2. Soft low-pass air bloom into reveal
    const bloom = this.createNoiseSource(ctx, 'pink');
    const bFilter = ctx.createBiquadFilter();
    bFilter.type = 'bandpass';
    bFilter.frequency.setValueAtTime(260, now);
    bFilter.frequency.exponentialRampToValueAtTime(1600, now + 0.5);
    bFilter.Q.value = 1.2;
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now);
    bGain.gain.linearRampToValueAtTime(0.09, now + 0.42);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    bloom.connect(bFilter);
    bFilter.connect(bGain);
    bGain.connect(this.uiBus);
    bloom.start(now);
    bloom.stop(now + 0.75);

    // 3. Crisp power-on relay click right at midpoint (0.48s)
    const snapT = now + 0.48;
    const snap = this.createNoiseSource(ctx, 'white');
    const sFilter = ctx.createBiquadFilter();
    sFilter.type = 'bandpass';
    sFilter.frequency.setValueAtTime(1950, snapT);
    sFilter.Q.value = 1.8;
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, snapT);
    sGain.gain.linearRampToValueAtTime(0.24, snapT + 0.005);
    sGain.gain.exponentialRampToValueAtTime(0.0001, snapT + 0.045);
    snap.connect(sFilter);
    sFilter.connect(sGain);
    sGain.connect(this.uiBus);
    snap.start(snapT);
    snap.stop(snapT + 0.055);
  }

  /** Military UI hover: ultra-soft pitched `button.mp3` tick (same material as click) or card rim glow */
  public playUiHover(variant: 'button' | 'card_stat' | 'card_module' = 'button'): void {
    if (variant === 'button') {
      if (
        this.playSample('button', {
          gainMult: 0.28,
          rate: 1.25,
          maxDurationOverride: 0.07,
          highPriority: false,
        })
      ) {
        return;
      }
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.uiHover;
    if (!ctx || !this.uiBus || !this.canPlay('uiHover', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.09);

    if (variant === 'button') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(this.jitter(820, 0.05), now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.028);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1500;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.uiBus);
      osc.start(now);
      osc.stop(now + 0.038);
      return;
    }

    // Upgrade card rim glow (stat vs rare module)
    const baseFreq = variant === 'card_module' ? 740 : 1080;
    const dur = variant === 'card_module' ? 0.085 : 0.055;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(baseFreq, 0.04), now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.24, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(
      variant === 'card_module' ? 0.09 : 0.065,
      now + 0.008
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + dur + 0.01);

    if (variant === 'card_module') {
      const overtone = ctx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(baseFreq * 1.5, now);
      overtone.frequency.exponentialRampToValueAtTime(baseFreq * 1.9, now + dur);
      const oFilter = ctx.createBiquadFilter();
      oFilter.type = 'lowpass';
      oFilter.frequency.value = 2600;
      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(0.0001, now);
      oGain.gain.linearRampToValueAtTime(0.05, now + 0.01);
      oGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      overtone.connect(oFilter);
      oFilter.connect(oGain);
      oGain.connect(this.uiBus);
      overtone.start(now);
      overtone.stop(now + dur + 0.01);
    }
  }

  /** Solid mechanical tactical switch latch (`button.mp3` with procedural fallback) */
  public playUiClick(): void {
    this.unlock();
    if (this.playSample('button', { highPriority: true })) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.uiClick;
    if (!ctx || !this.uiBus || !this.canPlay('uiClick', cd, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.08);

    // Body thock
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(this.jitter(235, 0.05), now);
    body.frequency.exponentialRampToValueAtTime(82, now + 0.048);
    const bFilter = ctx.createBiquadFilter();
    bFilter.type = 'lowpass';
    bFilter.frequency.value = 900;
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now);
    bGain.gain.linearRampToValueAtTime(0.24, now + 0.004);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    body.connect(bFilter);
    bFilter.connect(bGain);
    bGain.connect(this.uiBus);
    body.start(now);
    body.stop(now + 0.062);

    // Metallic latch click
    const click = this.createNoiseSource(ctx, 'white');
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.setValueAtTime(this.jitter(2500, 0.08), now);
    cFilter.Q.value = 2.4;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.18, now + 0.003);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    click.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.uiBus);
    click.start(now);
    click.stop(now + 0.032);
  }

  /** Tactical radar sonar lock ping when selecting a map */
  public playMapSelectPing(): void {
    this.unlock();
    this.playSample('button', {
      rate: 1.06,
      gainMult: 0.78,
      highPriority: true,
    });
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('mapPing', 80, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.36);

    const freqs = [1140, 1710];
    const gains = [0.14, 0.055];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(this.jitter(freqs[i], 0.02), now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gains[i], now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(now);
      osc.stop(now + 0.28);

      // Subtle sonar echo
      const echo = ctx.createOscillator();
      echo.type = 'sine';
      echo.frequency.setValueAtTime(freqs[i], now + 0.11);
      const eGain = ctx.createGain();
      eGain.gain.setValueAtTime(0.0001, now + 0.11);
      eGain.gain.linearRampToValueAtTime(gains[i] * 0.35, now + 0.12);
      eGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      echo.connect(eGain);
      eGain.connect(this.uiBus);
      echo.start(now + 0.11);
      echo.stop(now + 0.36);
    }
  }

  /** Pneumatic airbrush hiss + coating lock when switching among 6 tank paints in Garage */
  public playPaintSpray(): void {
    this.unlock();
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('paintSpray', 85, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.28);

    // Airbrush hiss
    const hiss = this.createNoiseSource(ctx, 'pink');
    const hFilter = ctx.createBiquadFilter();
    hFilter.type = 'bandpass';
    hFilter.frequency.setValueAtTime(this.jitter(2200, 0.08), now);
    hFilter.frequency.exponentialRampToValueAtTime(3600, now + 0.14);
    hFilter.frequency.exponentialRampToValueAtTime(1800, now + 0.23);
    hFilter.Q.value = 1.6;
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.0001, now);
    hGain.gain.linearRampToValueAtTime(0.22, now + 0.025);
    hGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    hiss.connect(hFilter);
    hFilter.connect(hGain);
    hGain.connect(this.uiBus);
    hiss.start(now);
    hiss.stop(now + 0.26);

    // Coating latch click at end
    const lockT = now + 0.15;
    const lock = ctx.createOscillator();
    lock.type = 'triangle';
    lock.frequency.setValueAtTime(620, lockT);
    lock.frequency.exponentialRampToValueAtTime(240, lockT + 0.055);
    const lGain = ctx.createGain();
    lGain.gain.setValueAtTime(0.0001, lockT);
    lGain.gain.linearRampToValueAtTime(0.14, lockT + 0.005);
    lGain.gain.exponentialRampToValueAtTime(0.0001, lockT + 0.065);
    lock.connect(lGain);
    lGain.connect(this.uiBus);
    lock.start(lockT);
    lock.stop(lockT + 0.075);
  }

  /** Soft military mechanical key tap for tank name / number edits */
  public playMechanicalKeyTap(): void {
    this.unlock();
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.uiKeyTap;
    if (!ctx || !this.uiBus || !this.canPlay('uiKeyTap', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.04);

    const click = this.createNoiseSource(ctx, 'white');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(this.jitter(2900, 0.1), now);
    filter.Q.value = 2.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    click.connect(filter);
    filter.connect(gain);
    gain.connect(this.uiBus);
    click.start(now);
    click.stop(now + 0.024);

    const thock = ctx.createOscillator();
    thock.type = 'sine';
    thock.frequency.setValueAtTime(this.jitter(360, 0.07), now);
    thock.frequency.exponentialRampToValueAtTime(140, now + 0.022);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, now);
    tGain.gain.linearRampToValueAtTime(0.1, now + 0.003);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    thock.connect(tGain);
    tGain.connect(this.uiBus);
    thock.start(now);
    thock.stop(now + 0.03);
  }

  /** Intentionally silent for LevelUpUI open (no door/closing SFX; card hover/click, ROLL, and levelup.mp3 remain active) */
  public playUpgradeModalOpen(): void {
    // No door/slide SFX on LevelUpUI open
  }

  /** Mechanical ratchet spin + crisp detent clack for LevelUpUI ROLL */
  public playUpgradeRoll(): void {
    this.unlock();
    this.playSample('button', {
      rate: 1.12,
      gainMult: 0.85,
      highPriority: true,
    });
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('upgradeRoll', 120, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.36);

    const tickOffsets = [0, 0.042, 0.088, 0.14, 0.2];
    for (let i = 0; i < tickOffsets.length; i++) {
      const t = now + tickOffsets[i];
      const tick = ctx.createOscillator();
      tick.type = 'triangle';
      const freq = 640 + i * 70;
      tick.frequency.setValueAtTime(freq, t);
      tick.frequency.exponentialRampToValueAtTime(freq * 0.45, t + 0.025);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
      tick.connect(gain);
      gain.connect(this.uiBus);
      tick.start(t);
      tick.stop(t + 0.032);
    }

    // Final detent clack
    const endT = now + 0.26;
    const clack = ctx.createOscillator();
    clack.type = 'sine';
    clack.frequency.setValueAtTime(520, endT);
    clack.frequency.exponentialRampToValueAtTime(160, endT + 0.065);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, endT);
    cGain.gain.linearRampToValueAtTime(0.22, endT + 0.005);
    cGain.gain.exponentialRampToValueAtTime(0.0001, endT + 0.075);
    clack.connect(cGain);
    cGain.connect(this.uiBus);
    clack.start(endT);
    clack.stop(endT + 0.082);
  }

  /** Energy lock-in confirmation on picking an upgrade card (`button.mp3` with richer pitch for modules) */
  public playUpgradeConfirm(isModule: boolean): void {
    this.unlock();
    if (
      this.playSample('button', {
        rate: isModule ? 0.92 : 1.05,
        gainMult: isModule ? 1.12 : 1.0,
        highPriority: true,
      })
    ) {
      return;
    }
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('upgradeConfirm', 120, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.32);

    // Mechanical bolt latch
    const bolt = ctx.createOscillator();
    bolt.type = 'triangle';
    bolt.frequency.setValueAtTime(isModule ? 185 : 230, now);
    bolt.frequency.exponentialRampToValueAtTime(75, now + 0.09);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now);
    bGain.gain.linearRampToValueAtTime(0.24, now + 0.006);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    bolt.connect(bGain);
    bGain.connect(this.uiBus);
    bolt.start(now);
    bolt.stop(now + 0.12);

    // Clean energy lock chord
    const tones = isModule ? [523.25, 783.99, 1046.5] : [587.33, 880];
    for (let i = 0; i < tones.length; i++) {
      const t = now + i * 0.032;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tones[i], t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11 / (i * 0.35 + 1), t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.26);
    }
  }

  /** Subtle Garage / Pause fluorescent ballast crackle synchronized with lamp dip */
  public playGarageFlickerCrackle(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.garageFlicker;
    if (!ctx || !this.ambientBus || !this.canPlay('garageFlicker', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.16);

    const bursts = [0, 0.038, 0.082];
    for (let i = 0; i < bursts.length; i++) {
      const t = now + bursts[i] + Math.random() * 0.012;
      const crackle = this.createNoiseSource(ctx, 'white');
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(this.jitter(3400, 0.18), t);
      filter.Q.value = 3.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.095 * (1 - i * 0.2), t + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
      crackle.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambientBus);
      crackle.start(t);
      crackle.stop(t + 0.03);
    }
  }

  // ===========================================================================
  // PART 3: PLAYER, WEAPONS & COMBAT INTERACTIONS
  // ===========================================================================

  /** Synchronized with 4-corner Level-Up Light Pillar VFX (`levelup.mp3` fit-stretched to exact pillar duration) */
  public playLevelUpPillar(
    isModule = false,
    durationSec: number = GAME_CONFIG.player.levelUpVfx.totalDurationSec
  ): void {
    if (
      this.playSample('levelup', {
        duration: durationSec,
        gainMult: isModule ? 1.08 : 1.0,
        highPriority: true,
      })
    ) {
      return;
    }
    const ctx = this.getReadyContext();
    if (!ctx || !this.combatBus || !this.canPlay('levelUpPillar', 180, true)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 0.68;
    this.trackVoice(dur);

    // Vertical rising resonant sweep
    const sweep = ctx.createOscillator();
    sweep.type = 'triangle';
    sweep.frequency.setValueAtTime(190, now);
    sweep.frequency.exponentialRampToValueAtTime(isModule ? 960 : 780, now + 0.52);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.exponentialRampToValueAtTime(1900, now + 0.52);
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    sweep.connect(filter);
    filter.connect(gain);
    gain.connect(this.combatBus);
    sweep.start(now);
    sweep.stop(now + dur + 0.02);

    // Airy shimmer layer
    const air = this.createNoiseSource(ctx, 'pink');
    const aFilter = ctx.createBiquadFilter();
    aFilter.type = 'bandpass';
    aFilter.frequency.setValueAtTime(900, now);
    aFilter.frequency.exponentialRampToValueAtTime(3200, now + 0.5);
    aFilter.Q.value = 1.6;
    const aGain = ctx.createGain();
    aGain.gain.setValueAtTime(0.0001, now);
    aGain.gain.linearRampToValueAtTime(0.11, now + 0.14);
    aGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    air.connect(aFilter);
    aFilter.connect(aGain);
    aGain.connect(this.combatBus);
    air.start(now);
    air.stop(now + dur + 0.02);

    // Mechanical module lock-in clank
    const lockT = now + 0.16;
    const lock = ctx.createOscillator();
    lock.type = 'sine';
    lock.frequency.setValueAtTime(isModule ? 320 : 280, lockT);
    lock.frequency.exponentialRampToValueAtTime(92, lockT + 0.11);
    const lGain = ctx.createGain();
    lGain.gain.setValueAtTime(0.0001, lockT);
    lGain.gain.linearRampToValueAtTime(isModule ? 0.28 : 0.19, lockT + 0.008);
    lGain.gain.exponentialRampToValueAtTime(0.0001, lockT + 0.14);
    lock.connect(lGain);
    lGain.connect(this.combatBus);
    lock.start(lockT);
    lock.stop(lockT + 0.15);
  }

  /**
   * 1. Main Tank Cannon (`cannon_fire`) — 3-Layer Multi-Layer Synthesis (~180ms total, ±6% jitter):
   *    - Layer 1 (Transient 0–12ms): whiteNoise -> highpass 1800Hz + bandpass 1100Hz breech hammer snap.
   *    - Layer 2 (Sub-Body 0–75ms): sine 210Hz -> 44Hz through softClipCurve for punchy recoil weight.
   *    - Layer 3 (Tail 0–140ms, full cutoff 180ms): pinkNoise lowpass 1400Hz -> 220Hz.
   */
  public playPrimaryCannon(): void {
    if (this.playSample('shot-fire')) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.cannonShot;
    if (!ctx || !this.combatBus || !this.canPlay('cannonShot', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.06);
    this.trackVoice(0.19);

    // Layer 1: Sharp 12ms metallic breech snap (highpass 1800Hz + bandpass 1100Hz)
    const snapA = this.createNoiseSource(ctx, 'white');
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1800 * pJit, now);
    const snapAGain = ctx.createGain();
    snapAGain.gain.setValueAtTime(0.0001, now);
    snapAGain.gain.linearRampToValueAtTime(0.36, now + 0.002);
    snapAGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
    snapA.connect(hp);
    hp.connect(snapAGain);
    snapAGain.connect(this.combatBus);
    snapA.start(now, Math.random() * 1.2);
    snapA.stop(now + 0.02);

    const snapB = this.createNoiseSource(ctx, 'white');
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100 * pJit, now);
    bp.Q.value = 1.6;
    const snapBGain = ctx.createGain();
    snapBGain.gain.setValueAtTime(0.0001, now);
    snapBGain.gain.linearRampToValueAtTime(0.42, now + 0.002);
    snapBGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    snapB.connect(bp);
    bp.connect(snapBGain);
    snapBGain.connect(this.combatBus);
    snapB.start(now, Math.random() * 1.2);
    snapB.stop(now + 0.024);

    // Layer 2: Punchy sub-body sine 210Hz -> 44Hz (75ms) through softClipCurve
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(210 * pJit, now);
    body.frequency.exponentialRampToValueAtTime(44 * pJit, now + 0.075);
    const bodyShaper = this.createShaper(ctx, 'soft');
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.46, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);
    body.connect(bodyShaper);
    bodyShaper.connect(bodyGain);
    bodyGain.connect(this.combatBus);
    body.start(now);
    body.stop(now + 0.12);

    // Layer 3: Compact blast tail (pinkNoise lowpass 1400Hz -> 220Hz over 140ms, cleanly cut by 180ms)
    const tail = this.createNoiseSource(ctx, 'pink');
    const tailFilter = ctx.createBiquadFilter();
    tailFilter.type = 'lowpass';
    tailFilter.frequency.setValueAtTime(1400 * pJit, now);
    tailFilter.frequency.exponentialRampToValueAtTime(220, now + 0.14);
    tailFilter.Q.value = 1.0;
    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0.0001, now);
    tailGain.gain.linearRampToValueAtTime(0.32, now + 0.005);
    tailGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.175);
    tail.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(this.combatBus);
    tail.start(now, Math.random() * 1.2);
    tail.stop(now + 0.185);
  }

  /**
   * 2. Missile Launch (`atk-02` & mini-missiles, ~220ms) — ZERO smooth wind:
   *    - Layer 1 (Ignition Pop 0–15ms): tight sub-pop 160Hz -> 50Hz + crisp igniter crack.
   *    - Layer 2 (Propellant Sputter 10–220ms): pinkNoise -> bandpass 950Hz AM-modulated at 45Hz -> softClipCurve.
   */
  public playMissileLaunch(isMini = false): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.missileLaunch;
    if (!ctx || !this.combatBus || !this.canPlay('missileLaunch', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = isMini ? 0.18 : 0.22;
    const pJit = this.jitter(1, 0.06);
    const scaleGain = isMini ? 0.72 : 1.0;
    this.trackVoice(dur + 0.02);

    // Layer 1: Ignition sub-pop 160Hz -> 50Hz (15ms) + igniter snap
    const pop = ctx.createOscillator();
    pop.type = 'sine';
    pop.frequency.setValueAtTime((isMini ? 200 : 160) * pJit, now);
    pop.frequency.exponentialRampToValueAtTime(50, now + 0.022);
    const popShaper = this.createShaper(ctx, 'soft');
    const popGain = ctx.createGain();
    popGain.gain.setValueAtTime(0.0001, now);
    popGain.gain.linearRampToValueAtTime(0.38 * scaleGain, now + 0.003);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    pop.connect(popShaper);
    popShaper.connect(popGain);
    popGain.connect(this.combatBus);
    pop.start(now);
    pop.stop(now + 0.042);

    const crack = this.createNoiseSource(ctx, 'white');
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'highpass';
    cFilter.frequency.setValueAtTime(2200, now);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.24 * scaleGain, now + 0.002);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.016);
    crack.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.combatBus);
    crack.start(now, Math.random());
    crack.stop(now + 0.022);

    // Layer 2: Gritty 45Hz AM-modulated propellant burn (bandpass 950Hz -> softClipCurve)
    const burn = this.createNoiseSource(ctx, 'pink', true);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((isMini ? 1150 : 950) * pJit, now + 0.008);
    bp.frequency.exponentialRampToValueAtTime(620, now + dur);
    bp.Q.value = 1.8;

    // 45Hz fast amplitude modulation creates crisp sputtering rocket exhaust texture
    const amGain = ctx.createGain();
    amGain.gain.setValueAtTime(0.65, now);
    const amOsc = ctx.createOscillator();
    amOsc.type = 'triangle';
    amOsc.frequency.setValueAtTime(45 * pJit, now);
    const amDepth = ctx.createGain();
    amDepth.gain.setValueAtTime(0.42, now);
    amOsc.connect(amDepth);
    amDepth.connect(amGain.gain);

    const shaper = this.createShaper(ctx, 'soft');
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now + 0.008);
    env.gain.linearRampToValueAtTime(0.34 * scaleGain, now + 0.028);
    env.gain.setValueAtTime(0.28 * scaleGain, now + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    burn.connect(bp);
    bp.connect(amGain);
    amGain.connect(shaper);
    shaper.connect(env);
    env.connect(this.combatBus);

    burn.start(now + 0.008, Math.random());
    amOsc.start(now + 0.008);
    burn.stop(now + dur + 0.02);
    amOsc.stop(now + dur + 0.02);
  }

  /** Medium missile detonation (`explosion.mp3` at intensity 0.65 / rate ~1.08 with procedural fallback) */
  public playMissileExplode(scale = 1): void {
    const intensity = Math.max(0.55, Math.min(1.0, 0.65 * scale));
    if (this.playSample('explosion', { intensity, rate: 1.08 })) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.missileExplode;
    if (!ctx || !this.combatBus || !this.canPlay('missileExplode', cd)) {
      return;
    }
    this.synthesizeMultiLayerExplosion(ctx, this.combatBus, 0.8 * scale);
  }

  /**
   * 3. Energy Laser (`atk-01` / Ghost Gunner, 240–300ms) — FM Synthesis (ZERO whoosh):
   *    - Layer 1 (0–20ms): Sharp square + highpass noise capacitor discharge snap.
   *    - Layer 2 (FM Body): Carrier sawtooth (140Hz -> 90Hz) FM-modulated by square 420Hz
   *      (strong initial mod index decaying rapidly) -> hardCrunchCurve -> bandpass 1200Hz.
   */
  public playLaserFire(durationSec?: number): void {
    const targetDur =
      durationSec ??
      (GAME_CONFIG.USE_EXPERIMENTAL_LASER_VFX
        ? 0.48
        : GAME_CONFIG.upgrades.firepower1.visualDuration);
    if (this.playSample('lazer', { duration: targetDur, highPriority: true })) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.laserFire;
    if (!ctx || !this.combatBus || !this.canPlay('laserFire', cd)) {
      return;
    }
    this.synthesizeFmEnergyDischarge(ctx, this.combatBus, 0.28, 1.0);
  }

  /** Heavy FM mechanical pressure build for `atk-03` Shockwave */
  public playShockwaveCharge(durationSec = 0.6): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.combatBus || !this.canPlay('shockCharge', 180, true)) {
      return;
    }
    this.synthesizeMechanicalFmCharge(
      ctx,
      this.combatBus,
      Math.max(0.25, Math.min(1.5, durationSec)),
      1.0
    );
  }

  /** Massive `atk-03` Energy Shockwave Detonation: `lazer.mp3` + `explosion.mp3` (with procedural fallback) */
  public playShockwaveDetonate(): void {
    const playedLaser = this.playSample('lazer', {
      duration: 0.72,
      rate: 0.88,
      gainMult: 1.05,
      highPriority: true,
    });
    const playedBlast = this.playSample('explosion', {
      intensity: 1.15,
      rate: 0.88,
      highPriority: true,
    });
    if (playedLaser || playedBlast) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.shockwave;
    if (!ctx || !this.combatBus || !this.canPlay('shockwave', cd, true)) {
      return;
    }
    this.synthesizeFmEnergyDischarge(ctx, this.combatBus, 0.32, 1.15);
    this.synthesizeMultiLayerExplosion(ctx, this.combatBus, 1.25);
  }

  /**
   * 4. Static / Lightning (`def-03`) — 5–7 crisp staggered electric arc bursts + 30ms sub jolt:
   *    - 5–7 ultra-short (4–10ms) whiteNoise impulses offset randomly by 8–22ms through Q=5 bandpass
   *      (2400Hz–6500Hz) pushed through hardCrunchCurve.
   *    - 30ms tight sub jolt (180Hz -> 60Hz) via softClipCurve.
   */
  public playElectricZap(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.electricZap;
    if (!ctx || !this.combatBus || !this.canPlay('electricZap', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const pulseCount = 5 + Math.floor(Math.random() * 3); // 5..7 crisp impulses
    let cursor = 0;

    for (let i = 0; i < pulseCount; i++) {
      const t = now + cursor;
      const pulseDur = 0.004 + Math.random() * 0.006; // 4–10ms
      const freq = 2400 + Math.random() * 4100; // 2400–6500Hz

      const arc = this.createNoiseSource(ctx, 'white');
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t);
      bp.Q.value = 5.0;

      const shaper = this.createShaper(ctx, 'hard');
      const gain = ctx.createGain();
      const peak = 0.24 * (0.72 + Math.random() * 0.45);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.0015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + pulseDur + 0.004);

      arc.connect(bp);
      bp.connect(shaper);
      shaper.connect(gain);
      gain.connect(this.combatBus);

      arc.start(t, Math.random() * 1.4);
      arc.stop(t + pulseDur + 0.008);

      cursor += 0.008 + Math.random() * 0.014; // 8–22ms stagger
    }

    // Ultra-tight 30ms electric sub jolt (180Hz -> 60Hz)
    const jolt = ctx.createOscillator();
    jolt.type = 'sine';
    jolt.frequency.setValueAtTime(this.jitter(180, 0.06), now);
    jolt.frequency.exponentialRampToValueAtTime(60, now + 0.03);
    const jShaper = this.createShaper(ctx, 'soft');
    const jGain = ctx.createGain();
    jGain.gain.setValueAtTime(0.0001, now);
    jGain.gain.linearRampToValueAtTime(0.28, now + 0.003);
    jGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    jolt.connect(jShaper);
    jShaper.connect(jGain);
    jGain.connect(this.combatBus);
    jolt.start(now);
    jolt.stop(now + 0.042);

    this.trackVoice(cursor + 0.03);
  }

  /**
   * 8a. Assault Dash (`dash_boost`) — Pneumatic valve click-burst + sub-punch + crisp 140ms turbine:
   *     No drawn-out wind tail.
   */
  public playDashBoost(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.dash;
    if (!ctx || !this.combatBus || !this.canPlay('dash', cd, true)) {
      return;
    }
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.05);
    this.trackVoice(0.18);

    // Layer 1 (0–15ms): Mechanical pneumatic valve click
    const click = this.createNoiseSource(ctx, 'white');
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.setValueAtTime(2400 * pJit, now);
    cFilter.Q.value = 2.6;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.32, now + 0.002);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    click.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.combatBus);
    click.start(now, Math.random());
    click.stop(now + 0.02);

    // Layer 2: Punchy thruster kick (120Hz -> 55Hz through softClipCurve)
    const punch = ctx.createOscillator();
    punch.type = 'sine';
    punch.frequency.setValueAtTime(120 * pJit, now + 0.004);
    punch.frequency.exponentialRampToValueAtTime(55, now + 0.09);
    const pShaper = this.createShaper(ctx, 'soft');
    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.0001, now + 0.004);
    pGain.gain.linearRampToValueAtTime(0.38, now + 0.01);
    pGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
    punch.connect(pShaper);
    pShaper.connect(pGain);
    pGain.connect(this.combatBus);
    punch.start(now + 0.004);
    punch.stop(now + 0.125);

    // Layer 3: Crisp 140ms pressurized turbine spool (tightly gated off)
    const turbOsc = ctx.createOscillator();
    turbOsc.type = 'sawtooth';
    turbOsc.frequency.setValueAtTime(150 * pJit, now + 0.012);
    turbOsc.frequency.exponentialRampToValueAtTime(540 * pJit, now + 0.145);
    const turbFilter = ctx.createBiquadFilter();
    turbFilter.type = 'bandpass';
    turbFilter.frequency.setValueAtTime(720, now + 0.012);
    turbFilter.frequency.exponentialRampToValueAtTime(1750, now + 0.145);
    turbFilter.Q.value = 1.9;
    const tShaper = this.createShaper(ctx, 'soft');
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, now + 0.012);
    tGain.gain.linearRampToValueAtTime(0.22, now + 0.032);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.155);
    turbOsc.connect(turbFilter);
    turbFilter.connect(tShaper);
    tShaper.connect(tGain);
    tGain.connect(this.combatBus);
    turbOsc.start(now + 0.012);
    turbOsc.stop(now + 0.165);

    // Short pneumatic vent hiss strictly coupled to the 140ms burst
    const vent = this.createNoiseSource(ctx, 'pink');
    const vFilter = ctx.createBiquadFilter();
    vFilter.type = 'bandpass';
    vFilter.frequency.setValueAtTime(1400, now + 0.01);
    vFilter.Q.value = 1.5;
    const vGain = ctx.createGain();
    vGain.gain.setValueAtTime(0.0001, now + 0.01);
    vGain.gain.linearRampToValueAtTime(0.22, now + 0.025);
    vGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    vent.connect(vFilter);
    vFilter.connect(vGain);
    vGain.connect(this.combatBus);
    vent.start(now + 0.01, Math.random());
    vent.stop(now + 0.16);
  }

  /** Crystalline EXP pickup with combo pitch escalation (resets after 0.5s idle) */
  public playExpPickup(tier: 'normal' | 'purple'): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.expPickup;
    if (!ctx || !this.combatBus || !this.canPlay('expPickup', cd)) {
      return;
    }
    const nowMs = performance.now();
    const comboCfg = GAME_CONFIG.audioEngine.expCombo;
    if (nowMs - this.lastExpPickupMs <= comboCfg.resetWindowSec * 1000) {
      this.expStreak = Math.min(comboCfg.maxStreakSteps, this.expStreak + 1);
    } else {
      this.expStreak = 0;
    }
    this.lastExpPickupMs = nowMs;

    const pitchMult = Math.pow(2, (this.expStreak * comboCfg.semitoneStep) / 12);
    const now = ctx.currentTime;
    const dur = tier === 'purple' ? 0.19 : 0.105;
    this.trackVoice(dur);

    const baseFreq = (tier === 'purple' ? 620 : 760) * pitchMult;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(baseFreq, 0.025), now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, now + dur * 0.7);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(tier === 'purple' ? 0.15 : 0.115, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(this.combatBus);
    osc.start(now);
    osc.stop(now + dur + 0.015);

    if (tier === 'purple') {
      // Thicker harmonic overtone for higher-value Purple EXP orb
      const harmonic = ctx.createOscillator();
      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(baseFreq * 1.5, now);
      const hFilter = ctx.createBiquadFilter();
      hFilter.type = 'lowpass';
      hFilter.frequency.value = 3200;
      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(0.0001, now);
      hGain.gain.linearRampToValueAtTime(0.085, now + 0.01);
      hGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      harmonic.connect(hFilter);
      hFilter.connect(hGain);
      hGain.connect(this.combatBus);
      harmonic.start(now);
      harmonic.stop(now + dur + 0.015);
    }
  }

  /**
   * 6b. Shield Absorb (`shield_hit`) — Sharp energy-field deflection (~90ms):
   *     Dual high triangle (880Hz + 1320Hz) pitching slightly upward + crisp impact spark.
   */
  public playShieldAbsorb(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.shieldHit;
    if (!ctx || !this.combatBus || !this.canPlay('shieldHit', cd, true)) {
      return;
    }
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.05);
    this.trackVoice(0.11);

    // Layer 1: Crisp 12ms energy spark transient
    const spark = this.createNoiseSource(ctx, 'white');
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2800, now);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.2, now + 0.002);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);
    spark.connect(hp);
    hp.connect(sGain);
    sGain.connect(this.combatBus);
    spark.start(now, Math.random());
    spark.stop(now + 0.02);

    // Layer 2: Dual high triangle oscillators (880Hz + 1320Hz) bouncing up briskly in 90ms
    const freqs = [880, 1320];
    const peaks = [0.22, 0.14];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i] * pJit, now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.14 * pJit, now + 0.045);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.92 * pJit, now + 0.09);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freqs[i] * 1.1, now);
      bp.Q.value = 1.8;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peaks[i], now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.092);

      osc.connect(bp);
      bp.connect(gain);
      gain.connect(this.combatBus);
      osc.start(now);
      osc.stop(now + 0.1);
    }
  }

  /**
   * 6c. Shield Shatter (`shield_break`) — 6–8 inharmonic energy-glass shards (1800–4200Hz)
   *     cascading across 200ms + sharp hard-crunched fracture crack.
   */
  public playShieldShatter(): void {
    this.emitImportantSubtitle('[VỠ GIÁP ẢO]');
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.shieldShatter;
    if (!ctx || !this.combatBus || !this.canPlay('shieldShatter', cd, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.28);

    // Layer 1: Sharp fracture transient through hardCrunchCurve
    const crack = this.createNoiseSource(ctx, 'white');
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2600, now);
    const shaper = this.createShaper(ctx, 'hard');
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.32, now + 0.003);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    crack.connect(hp);
    hp.connect(shaper);
    shaper.connect(cGain);
    cGain.connect(this.combatBus);
    crack.start(now, Math.random());
    crack.stop(now + 0.065);

    // Layer 2: 6–8 inharmonic metallic/glass shards (1800Hz – 4200Hz) scattered over 200ms
    const shardCount = 6 + Math.floor(Math.random() * 3);
    for (let i = 0; i < shardCount; i++) {
      const t = now + (i / shardCount) * 0.155 + Math.random() * 0.025;
      const baseF = 1800 + Math.random() * 2400;
      const dur = 0.045 + Math.random() * 0.06;

      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(baseF, t);
      osc.frequency.exponentialRampToValueAtTime(baseF * (0.62 + Math.random() * 0.2), t + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11 * (1 - i * 0.07), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(g);
      g.connect(this.combatBus);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    }
  }

  /** Smooth warm recharge tone when DEF-02 regenerates Virtual Shield */
  public playShieldRegen(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.shieldRegen;
    if (!ctx || !this.combatBus || !this.canPlay('shieldRegen', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.36);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.26);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    osc.connect(gain);
    gain.connect(this.combatBus);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  /**
   * 6a. Hull Hit (`hull_hit`) — Heavy steel armor denting:
   *     - Layer 1: Metallic crunch transient (0–18ms).
   *     - Layer 2: Two inharmonic metallic oscillators (185Hz & 261Hz, ratio 1:1.41, 110ms decay).
   *     - Layer 3: Heavy sub thud (130Hz -> 40Hz, 70ms) pushed through softClipCurve.
   */
  public playHullHit(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.hullHit;
    if (!ctx || !this.combatBus || !this.canPlay('hullHit', cd, true)) {
      return;
    }
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.05);
    this.trackVoice(0.16);

    // Layer 1: Metallic armor slap transient
    const slap = this.createNoiseSource(ctx, 'white');
    const sFilter = ctx.createBiquadFilter();
    sFilter.type = 'bandpass';
    sFilter.frequency.setValueAtTime(1250 * pJit, now);
    sFilter.Q.value = 2.0;
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.32, now + 0.002);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
    slap.connect(sFilter);
    sFilter.connect(sGain);
    sGain.connect(this.combatBus);
    slap.start(now, Math.random());
    slap.stop(now + 0.025);

    // Layer 2: Inharmonic steel ring pair (185Hz & 261Hz, ratio 1 : 1.41) through softClipCurve
    const shaper = this.createShaper(ctx, 'soft');
    const ringGain = ctx.createGain();
    ringGain.gain.setValueAtTime(0.0001, now);
    ringGain.gain.linearRampToValueAtTime(0.3, now + 0.004);
    ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    shaper.connect(ringGain);
    ringGain.connect(this.combatBus);

    const metalFreqs = [185, 261];
    for (let i = 0; i < metalFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(metalFreqs[i] * pJit, now);
      osc.frequency.exponentialRampToValueAtTime(metalFreqs[i] * 0.78 * pJit, now + 0.11);
      osc.connect(shaper);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // Layer 3: Heavy sub thud (130Hz -> 40Hz in 70ms) through softClipCurve
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(130 * pJit, now);
    thud.frequency.exponentialRampToValueAtTime(40, now + 0.07);
    const tShaper = this.createShaper(ctx, 'soft');
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.0001, now);
    tGain.gain.linearRampToValueAtTime(0.46, now + 0.004);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
    thud.connect(tShaper);
    tShaper.connect(tGain);
    tGain.connect(this.combatBus);
    thud.start(now);
    thud.stop(now + 0.13);
  }

  /** Bright, warm repair chime when Silver (`m-bac`) heals +1 HP on upgrade pick */
  public playRepairHeal(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.heal;
    if (!ctx || !this.combatBus || !this.canPlay('heal', cd, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.28);

    const notes = [523.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(gain);
      gain.connect(this.combatBus);
      osc.start(t);
      osc.stop(t + 0.22);
    }
  }

  // ===========================================================================
  // PART 4: ENEMIES, OBSTACLES & BOSS-01
  // ===========================================================================

  /** `quai-02` ranged enemy charging purple energy orb */
  public playEnemyRangedCharge(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.enemyRangedCharge;
    if (!ctx || !this.combatBus || !this.canPlay('rangedCharge', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.2);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(this.jitter(270), now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.17);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.combatBus);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** `quai-02` firing deep punchy plasma bolt (multi-layer pop + saturated pulse) */
  public playEnemyRangedShoot(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.enemyRangedShoot;
    if (!ctx || !this.combatBus || !this.canPlay('rangedShoot', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.06);
    this.trackVoice(0.14);

    // Transient plasma snap
    const snap = this.createNoiseSource(ctx, 'white');
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900 * pJit, now);
    bp.Q.value = 2.4;
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.0001, now);
    sGain.gain.linearRampToValueAtTime(0.16, now + 0.002);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    snap.connect(bp);
    bp.connect(sGain);
    sGain.connect(this.combatBus);
    snap.start(now, Math.random());
    snap.stop(now + 0.024);

    // Saturated body pulse
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360 * pJit, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.1);
    const shaper = this.createShaper(ctx, 'soft');
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    osc.connect(shaper);
    shaper.connect(gain);
    gain.connect(this.combatBus);
    osc.start(now);
    osc.stop(now + 0.135);
  }

  /**
   * 8b. `quai-03` Drill Engine Charge (`quai03_drill`) — Mechanical FM growl:
   *     Sawtooth carrier modulated by 28–60Hz modulator for gritty mechanical rumble.
   */
  public playEnemyChargerCharge(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.enemyChargerCharge;
    if (!ctx || !this.combatBus || !this.canPlay('chargerCharge', cd)) {
      return;
    }
    this.synthesizeMechanicalFmCharge(ctx, this.combatBus, 0.48, 0.78);
  }

  /** `quai-03` high-speed drill rush launch (tight punch + drill bite, zero wind drag) */
  public playEnemyChargerDash(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.enemyChargerDash;
    if (!ctx || !this.combatBus || !this.canPlay('chargerDash', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.06);
    this.trackVoice(0.19);

    // Sub launch kick
    const kick = ctx.createOscillator();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(140 * pJit, now);
    kick.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    const shaper = this.createShaper(ctx, 'soft');
    const kGain = ctx.createGain();
    kGain.gain.setValueAtTime(0.0001, now);
    kGain.gain.linearRampToValueAtTime(0.26, now + 0.005);
    kGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    kick.connect(shaper);
    shaper.connect(kGain);
    kGain.connect(this.combatBus);
    kick.start(now);
    kick.stop(now + 0.13);

    // Gritty metallic drill tear
    const grind = this.createNoiseSource(ctx, 'pink');
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(980 * pJit, now);
    bp.frequency.exponentialRampToValueAtTime(440, now + 0.16);
    bp.Q.value = 2.0;
    const gShaper = this.createShaper(ctx, 'hard');
    const gGain = ctx.createGain();
    gGain.gain.setValueAtTime(0.0001, now);
    gGain.gain.linearRampToValueAtTime(0.2, now + 0.01);
    gGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
    grind.connect(bp);
    bp.connect(gShaper);
    gShaper.connect(gGain);
    gGain.connect(this.combatBus);
    grind.start(now, Math.random());
    grind.stop(now + 0.18);
  }

  /**
   * 5. Stylized Enemy Explosion — Unified Multi-Stage Explosion Engine:
   *    Maps enemy scale cleanly to intensity (`0.4` small -> `0.85` heavy).
   */
  public playStylizedExplosion(scale = 1.0): void {
    // Smaller enemies play slightly brighter pitch (~1.08); larger enemies slightly deeper (~0.90)
    const rate = Math.max(0.86, Math.min(1.14, 1.14 - scale * 0.16));
    const sampleIntensity = Math.max(0.55, Math.min(1.1, 0.6 + scale * 0.3));
    if (this.playSample('enemy-destroy', { rate, intensity: sampleIntensity })) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.enemyExplosion;
    if (!ctx || !this.combatBus || !this.canPlay('enemyExplosion', cd)) {
      return;
    }
    const intensity = Math.max(0.38, Math.min(1.05, 0.36 + scale * 0.34));
    this.synthesizeMultiLayerExplosion(ctx, this.combatBus, intensity);
  }

  /**
   * 7. Material-Specific Obstacle Destruction (`obstacle_break`):
   *    - `mat-trang` / `sa-mac`: 5–7 crisp rock-clack impacts (10–18ms, bandpass Q=6, 1200–4000Hz) over 180ms.
   *    - `rung-ram`: 2 sharp wood-trunk snaps (bandpass 450Hz & 720Hz, 22ms via softClipCurve) + 180ms foliage burst.
   */
  public playObstacleBreak(mapId: MapId): void {
    // Layer medium-light `explosion.mp3` for obstacle destruction punch alongside material debris
    this.playSample('explosion', { intensity: 0.6, rate: 1.08 });
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.obstacleBreak;
    if (!ctx || !this.combatBus || !this.canPlay('obstacleBreak', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.26);

    if (mapId === 'rung-ram') {
      // 2 crisp wood-trunk snaps (450Hz & 720Hz, 22ms pulses through softClipCurve)
      const woodFreqs = [450, 720];
      const woodOffsets = [0, 0.036];
      for (let i = 0; i < woodFreqs.length; i++) {
        const t = now + woodOffsets[i];
        const snap = this.createNoiseSource(ctx, 'white');
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(this.jitter(woodFreqs[i], 0.07), t);
        bp.Q.value = 3.2;
        const shaper = this.createShaper(ctx, 'soft');
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.42, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
        snap.connect(bp);
        bp.connect(shaper);
        shaper.connect(g);
        g.connect(this.combatBus);
        snap.start(t, Math.random());
        snap.stop(t + 0.03);
      }

      // Tight 180ms foliage rustle burst
      const leaves = this.createNoiseSource(ctx, 'pink');
      const lFilter = ctx.createBiquadFilter();
      lFilter.type = 'bandpass';
      lFilter.frequency.setValueAtTime(2400, now + 0.015);
      lFilter.frequency.exponentialRampToValueAtTime(1250, now + 0.195);
      lFilter.Q.value = 1.3;
      const lGain = ctx.createGain();
      lGain.gain.setValueAtTime(0.0001, now + 0.015);
      lGain.gain.linearRampToValueAtTime(0.24, now + 0.035);
      lGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.195);
      leaves.connect(lFilter);
      lFilter.connect(lGain);
      lGain.connect(this.combatBus);
      leaves.start(now + 0.015, Math.random());
      leaves.stop(now + 0.21);
      return;
    }

    // Moon / Desert: 5–7 sharp rock-shatter & gravel clacks scattered over 180ms (Q=6, 1200–4000Hz)
    const rockCount = 5 + Math.floor(Math.random() * 3);
    for (let i = 0; i < rockCount; i++) {
      const t = now + (i / rockCount) * 0.155 + Math.random() * 0.022;
      const pulseDur = 0.01 + Math.random() * 0.008; // 10–18ms
      const freq = 1200 + Math.random() * 2800; // 1200–4000Hz

      const rock = this.createNoiseSource(ctx, 'white');
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t);
      bp.Q.value = 6.0;
      const shaper = this.createShaper(ctx, 'soft');
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32 * (1 - i * 0.08), t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + pulseDur + 0.006);

      rock.connect(bp);
      bp.connect(shaper);
      shaper.connect(g);
      g.connect(this.combatBus);
      rock.start(t, Math.random());
      rock.stop(t + pulseDur + 0.012);
    }
  }

  /** Tactical warning klaxon (`alert.mp3` on auraBus, max 1 concurrent, 800ms cooldown) */
  public playZoneAlarm(pulses = 2): void {
    this.emitImportantSubtitle(
      pulses >= 3 ? '[BOSS SẮP XUẤT HIỆN]' : '[VÒNG BO KÍCH HOẠT]'
    );
    if (this.playSample('alert', { highPriority: true })) {
      return;
    }
    const ctx = this.getReadyContext();
    if (!ctx || !this.combatBus || !this.canPlay('zoneAlarm', 500, true)) {
      return;
    }
    const now = ctx.currentTime;
    const count = Math.max(1, Math.min(3, pulses));
    this.trackVoice(count * 0.48 + 0.2);

    for (let i = 0; i < count; i++) {
      const t = now + i * 0.45;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(430, t);
      osc.frequency.linearRampToValueAtTime(360, t + 0.32);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.2, t + 0.035);
      gain.gain.setValueAtTime(0.18, t + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.combatBus);
      osc.start(t);
      osc.stop(t + 0.38);
    }
  }

  /** Heavy seismic rumble + `alert.mp3` AURA tactical warning on Boss entrance */
  public playBossSpawn(): void {
    this.emitImportantSubtitle('[BOSS XUẤT HIỆN]');
    this.playSample('alert', { highPriority: true });
    const ctx = this.getReadyContext();
    if (!ctx || !this.combatBus || !this.canPlay('bossSpawn', 600, true)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 1.2;
    this.trackVoice(dur);

    // Seismic brown noise rumble
    const rumble = this.createNoiseSource(ctx, 'brown', true);
    const rFilter = ctx.createBiquadFilter();
    rFilter.type = 'lowpass';
    rFilter.frequency.setValueAtTime(140, now);
    rFilter.frequency.exponentialRampToValueAtTime(65, now + dur);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.0001, now);
    rGain.gain.linearRampToValueAtTime(0.4, now + 0.15);
    rGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    rumble.connect(rFilter);
    rFilter.connect(rGain);
    rGain.connect(this.combatBus);
    rumble.start(now);
    rumble.stop(now + dur + 0.05);

    // Heavy hydraulic turbine boot-up
    const mech = ctx.createOscillator();
    mech.type = 'sawtooth';
    mech.frequency.setValueAtTime(62, now + 0.08);
    mech.frequency.exponentialRampToValueAtTime(175, now + 0.65);
    mech.frequency.exponentialRampToValueAtTime(98, now + dur);
    const mFilter = ctx.createBiquadFilter();
    mFilter.type = 'lowpass';
    mFilter.frequency.setValueAtTime(320, now + 0.08);
    mFilter.frequency.exponentialRampToValueAtTime(760, now + 0.65);
    mFilter.frequency.exponentialRampToValueAtTime(240, now + dur);
    const mGain = ctx.createGain();
    mGain.gain.setValueAtTime(0.0001, now + 0.08);
    mGain.gain.linearRampToValueAtTime(0.22, now + 0.35);
    mGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    mech.connect(mFilter);
    mFilter.connect(mGain);
    mGain.connect(this.combatBus);
    mech.start(now + 0.08);
    mech.stop(now + dur + 0.05);
  }

  /**
   * 8c. Boss Attack Charge (`boss_charge`) — Heavy FM mechanical growl synced to
   *     exact telegraph duration (respects camouflage slow) and gated sharply at launch.
   */
  public playBossTelegraph(durationSec: number): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.bossTelegraph;
    if (!ctx || !this.combatBus || !this.canPlay('bossTelegraph', cd)) {
      return;
    }
    const dur = Math.max(0.35, Math.min(2.6, durationSec));
    this.synthesizeMechanicalFmCharge(ctx, this.combatBus, dur, 1.05);
  }

  /** Boss attack bursts: missile launch, FM laser discharge, multi-stage heavy explosions */
  public playBossAttackBurst(
    kind:
      | 'missile_launch'
      | 'missile_explode'
      | 'artillery_impact'
      | 'laser_fire'
      | 'carpet_burst'
      | 'boss_death_mini'
      | 'boss_death_final'
  ): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.combatBus) {
      return;
    }
    const cdMap = GAME_CONFIG.audioEngine.cooldownMs;

    switch (kind) {
      case 'missile_launch':
        if (this.canPlay('bossMissileLaunch', 90)) {
          this.playMissileLaunch(false);
        }
        break;
      case 'laser_fire':
        if (
          this.playSample('lazer', {
            duration: GAME_CONFIG.boss.attack3GoldLaser.beamDurationSec,
            rate: 0.86,
            gainMult: 1.1,
            highPriority: true,
          })
        ) {
          break;
        }
        if (this.canPlay('bossLaser', 140, true)) {
          this.synthesizeFmEnergyDischarge(ctx, this.combatBus, 0.42, 1.35);
        }
        break;
      case 'artillery_impact':
      case 'carpet_burst':
      case 'missile_explode': {
        const intensity = kind === 'artillery_impact' ? 1.15 : 0.95;
        const rate = kind === 'artillery_impact' ? 0.88 : 0.96;
        if (this.playSample('explosion', { intensity, rate, highPriority: true })) {
          break;
        }
        if (this.canPlay('bossImpact', cdMap.bossImpact, true)) {
          this.synthesizeMultiLayerExplosion(ctx, this.combatBus, intensity);
        }
        break;
      }
      case 'boss_death_mini':
        if (this.playSample('explosion', { intensity: 0.92, rate: 0.98, highPriority: true })) {
          break;
        }
        if (this.canPlay('bossDeathMini', cdMap.bossDeathMini, true)) {
          this.synthesizeMultiLayerExplosion(ctx, this.combatBus, 0.92);
        }
        break;
      case 'boss_death_final':
        if (this.playSample('explosion', { intensity: 1.25, rate: 0.84, highPriority: true })) {
          break;
        }
        if (this.canPlay('bossDeathFinal', 300, true)) {
          this.synthesizeMultiLayerExplosion(ctx, this.combatBus, 1.45);
        }
        break;
    }
  }

  /** Boss Phase 2 (< 25% HP) overload AURA alert + electrical surge */
  public playBossPhase2Activate(): void {
    this.emitImportantSubtitle('[BOSS QUÁ TẢI]');
    this.playSample('alert', { rate: 1.06, highPriority: true });
    const ctx = this.getReadyContext();
    if (!ctx || !this.combatBus || !this.canPlay('bossP2', 500, true)) {
      return;
    }
    this.synthesizeMechanicalFmCharge(ctx, this.combatBus, 0.72, 1.35);
    this.playElectricZap();
  }

  /** Short heavy sub-bass slam synced to the 0.18s Victory/Defeat Impact Typography strike */
  public playOutcomeSlamImpact(outcome: 'VICTORY' | 'DEFEAT'): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.auraBus) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.35);

    const osc = ctx.createOscillator();
    osc.type = outcome === 'VICTORY' ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(outcome === 'VICTORY' ? 135 : 105, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(outcome === 'VICTORY' ? 420 : 310, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.auraBus);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Victory fanfare (`victory.mp3` on auraBus; cleanly faded out if Restart/Menu clicked early) */
  public playVictoryCue(): void {
    this.fadeOutSample('defeat', 0.15);
    if (
      this.playSample('victory', {
        highPriority: true,
        replaceExisting: true,
      })
    ) {
      return;
    }
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('victoryCue', 600, true)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.9);

    const freqs = [392.0, 523.25, 659.25];
    const starts = [0, 0.14, 0.28];
    const durs = [0.22, 0.22, 0.54];
    for (let i = 0; i < freqs.length; i++) {
      const t = now + starts[i];
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], t);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + durs[i]);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + durs[i] + 0.02);
    }
  }

  /** Defeat / Game Over cue (`defeat.mp3` on auraBus; cleanly faded out if Restart/Menu clicked early) */
  public playGameOverPowerDown(): void {
    this.fadeOutSample('victory', 0.15);
    if (
      this.playSample('defeat', {
        highPriority: true,
        replaceExisting: true,
      })
    ) {
      return;
    }
    const ctx = this.getReadyContext();
    if (!ctx || !this.uiBus || !this.canPlay('gameOver', 600, true)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 1.25;
    this.trackVoice(dur);

    const turbine = ctx.createOscillator();
    turbine.type = 'triangle';
    turbine.frequency.setValueAtTime(320, now);
    turbine.frequency.exponentialRampToValueAtTime(36, now + dur);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    turbine.connect(filter);
    filter.connect(gain);
    gain.connect(this.uiBus);
    turbine.start(now);
    turbine.stop(now + dur + 0.05);

    // Dying electrical hiss
    const hiss = this.createNoiseSource(ctx, 'pink');
    const hFilter = ctx.createBiquadFilter();
    hFilter.type = 'lowpass';
    hFilter.frequency.setValueAtTime(900, now);
    hFilter.frequency.exponentialRampToValueAtTime(140, now + dur);
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.0001, now);
    hGain.gain.linearRampToValueAtTime(0.14, now + 0.06);
    hGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    hiss.connect(hFilter);
    hFilter.connect(hGain);
    hGain.connect(this.uiBus);
    hiss.start(now);
    hiss.stop(now + dur + 0.05);
  }

  // ===========================================================================
  // PART 5: MAP MICRO-FOLEY & METEOR SHOWER SFX
  // ===========================================================================

  /** Moon meteor descending whistle during 1.5s red AOE telegraph */
  public playMeteorTelegraph(durationSec = 1.5): void {
    this.emitImportantSubtitle('[THIÊN THẠCH RƠI]');
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.meteorTelegraph;
    if (!ctx || !this.combatBus || !this.canPlay('meteorTelegraph', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = Math.max(0.5, Math.min(2.6, durationSec));
    this.trackVoice(dur);

    const wind = this.createNoiseSource(ctx, 'pink', true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1650, now + dur * 0.88);
    filter.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + dur * 0.85);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    wind.connect(filter);
    filter.connect(gain);
    gain.connect(this.combatBus);
    wind.start(now, Math.random());
    wind.stop(now + dur + 0.03);
  }

  /** Deep cratering impact boom when a Moon meteor strikes (`explosion.mp3` pitch 0.88 / intensity 1.15) */
  public playMeteorImpact(): void {
    if (
      this.playSample('explosion', {
        intensity: 1.15,
        rate: 0.88,
        highPriority: true,
      })
    ) {
      return;
    }
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.meteorImpact;
    if (!ctx || !this.combatBus || !this.canPlay('meteorImpact', cd, true)) {
      return;
    }
    this.synthesizeMultiLayerExplosion(ctx, this.combatBus, 1.2);
  }

  /** Moon cold lunar vent gas hiss */
  public playLunarVent(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.lunarVent;
    if (!ctx || !this.ambientBus || !this.canPlay('lunarVent', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 0.5;
    this.trackVoice(dur);

    const hiss = this.createNoiseSource(ctx, 'pink');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(this.jitter(1450, 0.12), now);
    filter.frequency.exponentialRampToValueAtTime(720, now + dur);
    filter.Q.value = 1.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    hiss.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBus);
    hiss.start(now, Math.random() * 0.8);
    hiss.stop(now + dur + 0.02);
  }

  /** Moon shooting star subtle cosmic high-frequency shimmer whoosh */
  public playShootingStar(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.shootingStar;
    if (!ctx || !this.ambientBus || !this.canPlay('shootingStar', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 0.42;
    this.trackVoice(dur);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(2950, 0.08), now);
    osc.frequency.exponentialRampToValueAtTime(1450, now + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.ambientBus);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    const air = this.createNoiseSource(ctx, 'white');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3600, now);
    filter.frequency.exponentialRampToValueAtTime(1800, now + dur);
    filter.Q.value = 2.6;
    const aGain = ctx.createGain();
    aGain.gain.setValueAtTime(0.0001, now);
    aGain.gain.linearRampToValueAtTime(0.06, now + 0.1);
    aGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    air.connect(filter);
    filter.connect(aGain);
    aGain.connect(this.ambientBus);
    air.start(now);
    air.stop(now + dur + 0.02);
  }

  /** Jungle soft wet mud bubble pop */
  public playMudBubble(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.mudBubble;
    if (!ctx || !this.ambientBus || !this.canPlay('mudBubble', cd)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.11);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const base = this.jitter(165, 0.14);
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.85, now + 0.075);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.ambientBus);
    osc.start(now);
    osc.stop(now + 0.105);
  }

  /** Jungle whisper-soft crystalline shimmer near dense fireflies */
  public playFireflyShimmer(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.fireflyShimmer;
    if (!ctx || !this.ambientBus || !this.canPlay('fireflyShimmer', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 0.24;
    this.trackVoice(dur);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.jitter(2250, 0.12), now);
    osc.frequency.exponentialRampToValueAtTime(2650, now + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.ambientBus);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  /** Jungle wet mud tread squelch while rolling through mud */
  public playMudSquelch(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.mudSquelch;
    if (!ctx || !this.ambientBus || !this.canPlay('mudSquelch', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 0.14;
    this.trackVoice(dur);

    const mud = this.createNoiseSource(ctx, 'pink');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(this.jitter(290, 0.15), now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.06);
    filter.frequency.exponentialRampToValueAtTime(210, now + dur);
    filter.Q.value = 2.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    mud.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBus);
    mud.start(now, Math.random() * 0.8);
    mud.stop(now + dur + 0.02);
  }

  /** Desert swirling dust devil pass-by whoosh */
  public playDustDevil(): void {
    const ctx = this.getReadyContext();
    const cd = GAME_CONFIG.audioEngine.cooldownMs.dustDevil;
    if (!ctx || !this.ambientBus || !this.canPlay('dustDevil', cd)) {
      return;
    }
    const now = ctx.currentTime;
    const dur = 0.68;
    this.trackVoice(dur);

    const swirl = this.createNoiseSource(ctx, 'pink');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(260, now);
    filter.frequency.exponentialRampToValueAtTime(560, now + dur * 0.48);
    filter.frequency.exponentialRampToValueAtTime(210, now + dur);
    filter.Q.value = 2.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    swirl.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBus);
    swirl.start(now, Math.random() * 0.8);
    swirl.stop(now + dur + 0.02);
  }

  // ===========================================================================
  // CONTINUOUS AMBIENT & FOLEY LOOP MANAGEMENT (ZERO LEAKS / ZERO OVERLAP)
  // ===========================================================================

  /** Starts gentle 58Hz fluorescent workshop hum in Garage (+ periodic subtle flicker) */
  public startGarageAmbient(): void {
    this.desiredMode = 'garage';
    this.desiredMapId = null;
    this.stopMapAmbient(0.18);
    this.stopTankEngine(0.12);
    this.stopZoneBoundary(0.12);
    this.bossPhase2Active = false;

    if (this.garageLoop) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx || !this.ambientBus || ctx.state !== 'running') {
      return;
    }
    const now = ctx.currentTime;
    const cfg = GAME_CONFIG.audioEngine.loops;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(cfg.garageHumGain, now + 0.35);
    gainNode.connect(this.ambientBus);

    // Warm 58Hz + soft 116Hz harmonic ballast hum (heavily lowpass filtered)
    const hum1 = ctx.createOscillator();
    hum1.type = 'sine';
    hum1.frequency.setValueAtTime(58, now);

    const hum2 = ctx.createOscillator();
    hum2.type = 'triangle';
    hum2.frequency.setValueAtTime(116, now);

    const hum2Gain = ctx.createGain();
    hum2Gain.gain.value = 0.25;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 210;

    // Tiny room-tone air floor
    const room = this.createNoiseSource(ctx, 'brown', true);
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 180;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.32;

    hum1.connect(filter);
    hum2.connect(hum2Gain);
    hum2Gain.connect(filter);
    filter.connect(gainNode);

    room.connect(roomFilter);
    roomFilter.connect(roomGain);
    roomGain.connect(gainNode);

    hum1.start(now);
    hum2.start(now);
    room.start(now);

    this.garageLoop = {
      nodes: [filter, hum2Gain, roomFilter, roomGain, gainNode],
      sources: [hum1, hum2, room],
      gainNode,
    };
    this.garageFlickerTimer =
      cfg.garageFlickerMinSec +
      Math.random() * (cfg.garageFlickerMaxSec - cfg.garageFlickerMinSec);
  }

  /** Per-frame update while in Garage so random subtle lamp crackles happen organically */
  public updateGarageAmbient(dt: number): void {
    if (!this.garageLoop || dt <= 0) {
      return;
    }
    this.garageFlickerTimer -= dt;
    if (this.garageFlickerTimer <= 0) {
      const cfg = GAME_CONFIG.audioEngine.loops;
      this.garageFlickerTimer =
        cfg.garageFlickerMinSec +
        Math.random() * (cfg.garageFlickerMaxSec - cfg.garageFlickerMinSec);
      this.playGarageFlickerCrackle();
    }
  }

  /** Starts map-specific ambient soundscape (NO music) + tank engine loop */
  public startMapAmbient(mapId: MapId): void {
    this.desiredMode = 'map';
    this.desiredMapId = mapId;
    this.stopGarageAmbient(0.18);

    const ctx = this.ctx;
    if (!ctx || !this.ambientBus || ctx.state !== 'running') {
      return;
    }

    if (this.activeAmbientMapId === mapId && this.mapAmbientLoop) {
      this.ensureTankEngineLoop(ctx);
      return;
    }

    this.stopMapAmbient(0.15);
    this.activeAmbientMapId = mapId;
    const now = ctx.currentTime;
    const loopsCfg = GAME_CONFIG.audioEngine.loops;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.connect(this.ambientBus);

    const nodes: AudioNode[] = [gainNode];
    const sources: AudioScheduledSourceNode[] = [];

    if (mapId === 'mat-trang') {
      // Deep space vacuum radio-static whisper + ultra-low sub drift
      gainNode.gain.linearRampToValueAtTime(loopsCfg.moonAmbientGain, now + 0.5);

      const space = this.createNoiseSource(ctx, 'brown', true);
      const sFilter = ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.setValueAtTime(140, now);
      sFilter.Q.value = 1.6;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.09, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 55;
      lfo.connect(lfoGain);
      lfoGain.connect(sFilter.frequency);

      // Subtle vacuum radio static bed
      const radio = this.createNoiseSource(ctx, 'pink', true);
      const rFilter = ctx.createBiquadFilter();
      rFilter.type = 'bandpass';
      rFilter.frequency.value = 1150;
      rFilter.Q.value = 4.2;
      const rGain = ctx.createGain();
      rGain.gain.value = 0.08;

      space.connect(sFilter);
      sFilter.connect(gainNode);
      radio.connect(rFilter);
      rFilter.connect(rGain);
      rGain.connect(gainNode);

      space.start(now);
      radio.start(now, 0.7);
      lfo.start(now);

      nodes.push(sFilter, lfoGain, rFilter, rGain);
      sources.push(space, radio, lfo);
    } else if (mapId === 'rung-ram') {
      // Soft rustling forest canopy breeze
      gainNode.gain.linearRampToValueAtTime(loopsCfg.jungleAmbientGain, now + 0.5);

      const wind = this.createNoiseSource(ctx, 'pink', true);
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.setValueAtTime(620, now);
      wFilter.Q.value = 0.9;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.14, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(wFilter.frequency);

      wind.connect(wFilter);
      wFilter.connect(gainNode);
      wind.start(now);
      lfo.start(now);

      nodes.push(wFilter, lfoGain);
      sources.push(wind, lfo);
      this.jungleInsectTimer = 2.5 + Math.random() * 3.5;
    } else {
      // Desert dry wind blowing through sandstone corridors
      gainNode.gain.linearRampToValueAtTime(loopsCfg.desertAmbientGain, now + 0.5);

      const wind = this.createNoiseSource(ctx, 'pink', true);
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.setValueAtTime(420, now);
      wFilter.Q.value = 2.1;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.11, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 175;
      lfo.connect(lfoGain);
      lfoGain.connect(wFilter.frequency);

      wind.connect(wFilter);
      wFilter.connect(gainNode);
      wind.start(now);
      lfo.start(now);

      nodes.push(wFilter, lfoGain);
      sources.push(wind, lfo);

      this.ensureDesertStormLoop(ctx);
    }

    this.mapAmbientLoop = { nodes, sources, gainNode };
    this.ensureTankEngineLoop(ctx);
  }

  private ensureTankEngineLoop(ctx: AudioContext): void {
    if (this.tankEngineLoop || !this.ambientBus) {
      return;
    }
    const now = ctx.currentTime;
    const cfg = GAME_CONFIG.audioEngine.loops;

    const source = this.createNoiseSource(ctx, 'brown', true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(110, now);
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(cfg.tankEngineBaseFreq, now);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBus);

    subOsc.connect(subGain);
    subGain.connect(this.ambientBus);

    source.start(now);
    subOsc.start(now);

    this.tankEngineLoop = { source, subOsc, filter, gain, subGain };
  }

  private ensureDesertStormLoop(ctx: AudioContext): void {
    if (this.desertStormLoop || !this.ambientBus) {
      return;
    }
    const now = ctx.currentTime;

    // Howling sandstorm wind layer
    const windSource = this.createNoiseSource(ctx, 'pink', true);
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(480, now);
    windFilter.Q.value = 1.7;
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.0001, now);
    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.ambientBus);

    // Fine sand grains pattering against tank steel armor
    const grainSource = this.createNoiseSource(ctx, 'white', true);
    const grainFilter = ctx.createBiquadFilter();
    grainFilter.type = 'highpass';
    grainFilter.frequency.setValueAtTime(4600, now);
    const grainGain = ctx.createGain();
    grainGain.gain.setValueAtTime(0.0001, now);
    grainSource.connect(grainFilter);
    grainFilter.connect(grainGain);
    grainGain.connect(this.ambientBus);

    windSource.start(now, 0.3);
    grainSource.start(now, 1.1);

    this.desertStormLoop = {
      windSource,
      windFilter,
      windGain,
      grainSource,
      grainFilter,
      grainGain,
    };
  }

  private ensureZoneBoundaryLoop(ctx: AudioContext): void {
    if (this.zoneBoundaryLoop || !this.ambientBus) {
      return;
    }
    const now = ctx.currentTime;
    const source = this.createNoiseSource(ctx, 'white', true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920, now);
    filter.Q.value = 3.6;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);

    source.connect(filter);
    filter.connect(gain);
    osc.connect(gain);
    gain.connect(this.ambientBus);

    source.start(now);
    osc.start(now);

    this.zoneBoundaryLoop = { source, osc, filter, gain };
  }

  /** Per-frame update during active PLAYING combat */
  public updateCombatLoops(params: {
    dt: number;
    mapId: MapId;
    speedRatio: number;
    isInMudOrMuddy: boolean;
    sandstormIntensity: number;
    distanceToZoneWallM: number | null;
    isBossPhase2: boolean;
  }): void {
    const {
      dt,
      mapId,
      speedRatio,
      isInMudOrMuddy,
      sandstormIntensity,
      distanceToZoneWallM,
      isBossPhase2,
    } = params;
    const ctx = this.getReadyContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    const loopsCfg = GAME_CONFIG.audioEngine.loops;

    // 1. Tank engine & tread rumble (quiet when still, gentle low rumble while moving)
    this.ensureTankEngineLoop(ctx);
    if (this.tankEngineLoop) {
      const s = Math.max(0, Math.min(1, speedRatio));
      const targetGain =
        loopsCfg.tankEngineIdleGain +
        (loopsCfg.tankEngineMoveGain - loopsCfg.tankEngineIdleGain) * s;
      const targetFreq =
        loopsCfg.tankEngineBaseFreq +
        (loopsCfg.tankEngineMoveFreq - loopsCfg.tankEngineBaseFreq) * s;

      this.tankEngineLoop.gain.gain.setTargetAtTime(targetGain, now, 0.08);
      this.tankEngineLoop.subGain.gain.setTargetAtTime(targetGain * 0.55, now, 0.08);
      this.tankEngineLoop.subOsc.frequency.setTargetAtTime(targetFreq, now, 0.1);
      this.tankEngineLoop.filter.frequency.setTargetAtTime(95 + s * 115, now, 0.08);
    }

    // 2. Jungle wet mud tread squelches when moving in mud (or within 2s muddy tread trail)
    this.mudSquelchCooldown = Math.max(0, this.mudSquelchCooldown - dt);
    if (isInMudOrMuddy && speedRatio > 0.18 && this.mudSquelchCooldown <= 0) {
      this.playMudSquelch();
      this.mudSquelchCooldown = 0.28 + Math.random() * 0.16;
    }

    // 3. Jungle sparse distant forest insects (natural, quiet, non-musical)
    if (mapId === 'rung-ram') {
      this.jungleInsectTimer -= dt;
      if (this.jungleInsectTimer <= 0) {
        this.jungleInsectTimer = 4.2 + Math.random() * 5.8;
        this.playDistantJungleInsect(ctx);
      }
    }

    // 4. Desert sandstorm dynamic wind swell + sand grains pattering on hull armor
    if (mapId === 'sa-mac') {
      this.ensureDesertStormLoop(ctx);
      if (this.desertStormLoop) {
        const clamped = Math.max(0, Math.min(1, sandstormIntensity));
        const windTarget = Math.max(0.0001, clamped * loopsCfg.desertStormMaxGain);
        const grainTarget = Math.max(
          0.0001,
          Math.pow(clamped, 1.35) * loopsCfg.desertSandGrainMaxGain
        );
        this.desertStormLoop.windGain.gain.setTargetAtTime(windTarget, now, 0.12);
        this.desertStormLoop.windFilter.frequency.setTargetAtTime(
          420 + clamped * 560,
          now,
          0.15
        );
        this.desertStormLoop.grainGain.gain.setTargetAtTime(grainTarget, now, 0.12);
      }
    }

    // 5. Red Zone boundary static hum when Player nears outer wall
    if (
      distanceToZoneWallM !== null &&
      distanceToZoneWallM <= loopsCfg.zoneBoundaryTriggerDistM
    ) {
      this.ensureZoneBoundaryLoop(ctx);
      if (this.zoneBoundaryLoop) {
        const proximity =
          1 - Math.max(0, distanceToZoneWallM) / loopsCfg.zoneBoundaryTriggerDistM;
        const target = Math.max(
          0.0001,
          proximity * proximity * loopsCfg.zoneBoundaryMaxGain
        );
        this.zoneBoundaryLoop.gain.gain.setTargetAtTime(target, now, 0.08);
      }
    } else if (this.zoneBoundaryLoop) {
      this.zoneBoundaryLoop.gain.gain.setTargetAtTime(0.0001, now, 0.12);
    }

    // 6. Boss Phase 2 (< 25% HP): subtle intermittent arc leaks + quiet warning pulse
    this.bossPhase2Active = isBossPhase2;
    if (this.bossPhase2Active) {
      this.bossPhase2SparkTimer -= dt;
      if (this.bossPhase2SparkTimer <= 0) {
        this.bossPhase2SparkTimer = 0.75 + Math.random() * 1.15;
        this.playBossPhase2LeakSpark(ctx);
      }

      this.bossPhase2PulseTimer -= dt;
      if (this.bossPhase2PulseTimer <= 0) {
        this.bossPhase2PulseTimer = 1.15;
        this.playBossPhase2WarningPulse(ctx);
      }
    }
  }

  private playDistantJungleInsect(ctx: AudioContext): void {
    if (!this.ambientBus || !this.canPlay('jungleInsect', 1500)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.35);

    const chirps = 2 + Math.floor(Math.random() * 2);
    const baseFreq = 3850 + Math.random() * 650;
    for (let i = 0; i < chirps; i++) {
      const t = now + i * 0.085;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, t + 0.055);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.028, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.062);
      osc.connect(gain);
      gain.connect(this.ambientBus);
      osc.start(t);
      osc.stop(t + 0.07);
    }
  }

  private playBossPhase2LeakSpark(ctx: AudioContext): void {
    if (!this.ambientBus || !this.canPlay('bossP2Spark', 320)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.11);

    const noise = this.createNoiseSource(ctx, 'white');
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(this.jitter(3200, 0.2), now);
    filter.Q.value = 3.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBus);
    noise.start(now, Math.random() * 0.6);
    noise.stop(now + 0.095);
  }

  private playBossPhase2WarningPulse(ctx: AudioContext): void {
    if (!this.ambientBus || !this.canPlay('bossP2Pulse', 500)) {
      return;
    }
    const now = ctx.currentTime;
    this.trackVoice(0.32);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(78, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.26);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(
      GAME_CONFIG.audioEngine.loops.bossPhase2PulseGain,
      now + 0.04
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.ambientBus);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Smoothly fades out and tears down all looping ambient/engine/storm/zone sounds */
  public fadeOutAmbient(
    durationSec: number = GAME_CONFIG.audioEngine.ambientFadeOutSec
  ): void {
    this.desiredMode = 'none';
    this.desiredMapId = null;
    this.bossPhase2Active = false;
    this.stopGarageAmbient(durationSec);
    this.stopMapAmbient(durationSec);
    this.stopTankEngine(durationSec);
    this.stopZoneBoundary(durationSec);
  }

  /** Immediately stops and disconnects all looping SFX (Pause / Restart / Map Change / Menu) */
  public stopAllLoops(): void {
    this.fadeOutAmbient(0.08);
  }

  private stopGarageAmbient(fadeSec: number): void {
    if (!this.garageLoop) {
      return;
    }
    this.teardownLoopHandles(this.garageLoop, fadeSec);
    this.garageLoop = null;
  }

  private stopMapAmbient(fadeSec: number): void {
    this.activeAmbientMapId = null;
    if (this.mapAmbientLoop) {
      this.teardownLoopHandles(this.mapAmbientLoop, fadeSec);
      this.mapAmbientLoop = null;
    }
    if (this.desertStormLoop && this.ctx) {
      const loop = this.desertStormLoop;
      this.desertStormLoop = null;
      const now = this.ctx.currentTime;
      const stopAt = now + Math.max(0.03, fadeSec);
      loop.windGain.gain.cancelScheduledValues(now);
      loop.windGain.gain.setValueAtTime(
        Math.max(0.0001, loop.windGain.gain.value),
        now
      );
      loop.windGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
      loop.grainGain.gain.cancelScheduledValues(now);
      loop.grainGain.gain.setValueAtTime(
        Math.max(0.0001, loop.grainGain.gain.value),
        now
      );
      loop.grainGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
      try {
        loop.windSource.stop(stopAt + 0.02);
        loop.grainSource.stop(stopAt + 0.02);
      } catch {
        // already stopped
      }
      window.setTimeout(() => {
        loop.windSource.disconnect();
        loop.windFilter.disconnect();
        loop.windGain.disconnect();
        loop.grainSource.disconnect();
        loop.grainFilter.disconnect();
        loop.grainGain.disconnect();
      }, Math.ceil((fadeSec + 0.06) * 1000));
    }
  }

  private stopTankEngine(fadeSec: number): void {
    if (!this.tankEngineLoop || !this.ctx) {
      return;
    }
    const loop = this.tankEngineLoop;
    this.tankEngineLoop = null;
    const now = this.ctx.currentTime;
    const stopAt = now + Math.max(0.03, fadeSec);
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setValueAtTime(Math.max(0.0001, loop.gain.gain.value), now);
    loop.gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    loop.subGain.gain.cancelScheduledValues(now);
    loop.subGain.gain.setValueAtTime(Math.max(0.0001, loop.subGain.gain.value), now);
    loop.subGain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    try {
      loop.source.stop(stopAt + 0.02);
      loop.subOsc.stop(stopAt + 0.02);
    } catch {
      // already stopped
    }
    window.setTimeout(() => {
      loop.source.disconnect();
      loop.filter.disconnect();
      loop.gain.disconnect();
      loop.subOsc.disconnect();
      loop.subGain.disconnect();
    }, Math.ceil((fadeSec + 0.06) * 1000));
  }

  private stopZoneBoundary(fadeSec: number): void {
    if (!this.zoneBoundaryLoop || !this.ctx) {
      return;
    }
    const loop = this.zoneBoundaryLoop;
    this.zoneBoundaryLoop = null;
    const now = this.ctx.currentTime;
    const stopAt = now + Math.max(0.03, fadeSec);
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setValueAtTime(Math.max(0.0001, loop.gain.gain.value), now);
    loop.gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    try {
      loop.source.stop(stopAt + 0.02);
      loop.osc.stop(stopAt + 0.02);
    } catch {
      // already stopped
    }
    window.setTimeout(() => {
      loop.source.disconnect();
      loop.osc.disconnect();
      loop.filter.disconnect();
      loop.gain.disconnect();
    }, Math.ceil((fadeSec + 0.06) * 1000));
  }

  private teardownLoopHandles(loop: AmbientLoopHandles, fadeSec: number): void {
    if (!this.ctx) {
      return;
    }
    const now = this.ctx.currentTime;
    const stopAt = now + Math.max(0.03, fadeSec);
    loop.gainNode.gain.cancelScheduledValues(now);
    loop.gainNode.gain.setValueAtTime(
      Math.max(0.0001, loop.gainNode.gain.value),
      now
    );
    loop.gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);
    for (let i = 0; i < loop.sources.length; i++) {
      try {
        loop.sources[i].stop(stopAt + 0.02);
      } catch {
        // already stopped
      }
    }
    window.setTimeout(() => {
      for (let i = 0; i < loop.sources.length; i++) {
        loop.sources[i].disconnect();
      }
      for (let i = 0; i < loop.nodes.length; i++) {
        loop.nodes[i].disconnect();
      }
    }, Math.ceil((fadeSec + 0.06) * 1000));
  }

  /**
   * 3-Stage FM Energy Discharge (Laser / Boss Laser / Shockwave core):
   * - 0–20ms: sharp square + highpass noise capacitor snap
   * - Body: Carrier sawtooth (140Hz -> 90Hz) FM-modulated by square 420Hz (high initial index)
   *   pushed through hardCrunchCurve -> bandpass 1200Hz.
   */
  private synthesizeFmEnergyDischarge(
    ctx: AudioContext,
    dest: AudioNode,
    durationSec: number,
    powerScale: number
  ): void {
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.05);
    this.trackVoice(durationSec + 0.03);

    // Layer 1 (0–20ms): Sharp square + highpass noise snap
    const snapOsc = ctx.createOscillator();
    snapOsc.type = 'square';
    snapOsc.frequency.setValueAtTime(920 * pJit, now);
    snapOsc.frequency.exponentialRampToValueAtTime(240, now + 0.02);
    const snapHp = ctx.createBiquadFilter();
    snapHp.type = 'highpass';
    snapHp.frequency.setValueAtTime(1100, now);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.0001, now);
    snapGain.gain.linearRampToValueAtTime(0.24 * powerScale, now + 0.002);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    snapOsc.connect(snapHp);
    snapHp.connect(snapGain);
    snapGain.connect(dest);
    snapOsc.start(now);
    snapOsc.stop(now + 0.026);

    const crack = this.createNoiseSource(ctx, 'white');
    const cHp = ctx.createBiquadFilter();
    cHp.type = 'highpass';
    cHp.frequency.setValueAtTime(2600, now);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.0001, now);
    cGain.gain.linearRampToValueAtTime(0.28 * powerScale, now + 0.002);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    crack.connect(cHp);
    cHp.connect(cGain);
    cGain.connect(dest);
    crack.start(now, Math.random());
    crack.stop(now + 0.028);

    // Layer 2: Heavy FM Plasma Body (Carrier sawtooth 140Hz -> 90Hz, Modulator square 420Hz)
    const carrier = ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(140 * pJit, now);
    carrier.frequency.exponentialRampToValueAtTime(90 * pJit, now + durationSec);

    const mod = ctx.createOscillator();
    mod.type = 'square';
    mod.frequency.setValueAtTime(420 * pJit, now);

    const modDepth = ctx.createGain();
    modDepth.gain.setValueAtTime(760 * powerScale, now);
    modDepth.gain.exponentialRampToValueAtTime(65, now + durationSec * 0.85);
    mod.connect(modDepth);
    modDepth.connect(carrier.frequency);

    const shaper = this.createShaper(ctx, 'hard');
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1200 * pJit, now);
    bp.frequency.exponentialRampToValueAtTime(740, now + durationSec);
    bp.Q.value = 1.65;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.32 * powerScale, now + 0.01);
    env.gain.setValueAtTime(0.26 * powerScale, now + durationSec * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    carrier.connect(shaper);
    shaper.connect(bp);
    bp.connect(env);
    env.connect(dest);

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + durationSec + 0.02);
    mod.stop(now + durationSec + 0.02);
  }

  /**
   * Mechanical FM Growl Charge (`quai03_drill`, `boss_charge`, `shockwave_charge`):
   * Sawtooth carrier modulated by 28–60Hz modulator -> softClipCurve -> lowpass,
   * rising steadily in pitch/intensity and cutting off sharply at release.
   */
  private synthesizeMechanicalFmCharge(
    ctx: AudioContext,
    dest: AudioNode,
    durationSec: number,
    intensity: number
  ): void {
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.04);
    this.trackVoice(durationSec + 0.03);

    const carrier = ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(74 * pJit, now);
    carrier.frequency.exponentialRampToValueAtTime(195 * pJit, now + durationSec * 0.94);

    const mod = ctx.createOscillator();
    mod.type = 'square';
    mod.frequency.setValueAtTime(28 * pJit, now);
    mod.frequency.exponentialRampToValueAtTime(60 * pJit, now + durationSec * 0.94);

    const modDepth = ctx.createGain();
    modDepth.gain.setValueAtTime(55 * intensity, now);
    modDepth.gain.linearRampToValueAtTime(145 * intensity, now + durationSec * 0.9);
    mod.connect(modDepth);
    modDepth.connect(carrier.frequency);

    const shaper = this.createShaper(ctx, 'soft');
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(360, now);
    lp.frequency.exponentialRampToValueAtTime(1350, now + durationSec * 0.94);
    lp.Q.value = 2.1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.18 * intensity, now + durationSec * 0.25);
    env.gain.linearRampToValueAtTime(0.24 * intensity, now + durationSec * 0.92);
    // Sharp cutoff right as the attack triggers
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    carrier.connect(shaper);
    shaper.connect(lp);
    lp.connect(env);
    env.connect(dest);

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + durationSec + 0.02);
    mod.stop(now + durationSec + 0.02);
  }

  /**
   * 5. Unified 4-Stage Multi-Layer Explosion Engine (`intensity`: 0.4 small, 0.8 medium, 1.2+ heavy):
   *    - 0ms (Flash Crack): whiteNoise -> bandpass 1600Hz, sharp 25ms decay.
   *    - 10ms (Sub Boom): sine 150Hz -> 28Hz (160–320ms) -> hardCrunchCurve.
   *    - 20ms (Rumble Core): brown + pink noise lowpass 900Hz -> 110Hz -> softClipCurve (260–650ms).
   *    - 40–220ms (Debris Crackles): 3–5 randomized micro-shrapnel crackles.
   */
  private synthesizeMultiLayerExplosion(
    ctx: AudioContext,
    dest: AudioNode,
    rawIntensity: number
  ): void {
    const intensity = Math.max(0.35, Math.min(1.5, rawIntensity));
    const norm = Math.max(0, Math.min(1, (intensity - 0.4) / 0.85));
    const now = ctx.currentTime;
    const pJit = this.jitter(1, 0.06);

    const subDur = 0.16 + norm * 0.16; // 160ms – 320ms
    const coreDur = 0.26 + norm * 0.39; // 260ms – 650ms
    this.trackVoice(coreDur + 0.06);

    // Stage 1 (0ms): Flash Crack — sharp air-rip snap (whiteNoise bandpass 1600Hz, 25ms)
    const flash = this.createNoiseSource(ctx, 'white');
    const fBp = ctx.createBiquadFilter();
    fBp.type = 'bandpass';
    fBp.frequency.setValueAtTime(1600 * pJit, now);
    fBp.Q.value = 1.4;
    const fGain = ctx.createGain();
    fGain.gain.setValueAtTime(0.0001, now);
    fGain.gain.linearRampToValueAtTime(0.36 + norm * 0.16, now + 0.002);
    fGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);
    flash.connect(fBp);
    fBp.connect(fGain);
    fGain.connect(dest);
    flash.start(now, Math.random());
    flash.stop(now + 0.032);

    // Stage 2 (10ms): Sub Boom — sine 150Hz -> 28Hz through hardCrunchCurve
    const subT = now + 0.01;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime((150 - norm * 16) * pJit, subT);
    sub.frequency.exponentialRampToValueAtTime(28, subT + subDur);
    const subShaper = this.createShaper(ctx, 'hard');
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.setValueAtTime(280, subT);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, subT);
    subGain.gain.linearRampToValueAtTime(0.38 + norm * 0.2, subT + 0.008);
    subGain.gain.exponentialRampToValueAtTime(0.0001, subT + subDur);
    sub.connect(subShaper);
    subShaper.connect(subLp);
    subLp.connect(subGain);
    subGain.connect(dest);
    sub.start(subT);
    sub.stop(subT + subDur + 0.02);

    // Stage 3 (20ms): Rumble Core — brown + pink noise blended through lowpass 900Hz -> 110Hz via softClipCurve
    const coreT = now + 0.02;
    const coreLp = ctx.createBiquadFilter();
    coreLp.type = 'lowpass';
    coreLp.frequency.setValueAtTime(900 * pJit, coreT);
    coreLp.frequency.exponentialRampToValueAtTime(110, coreT + coreDur);
    coreLp.Q.value = 1.0;

    const coreShaper = this.createShaper(ctx, 'soft');
    const coreGain = ctx.createGain();
    coreGain.gain.setValueAtTime(0.0001, coreT);
    coreGain.gain.linearRampToValueAtTime(0.32 + norm * 0.2, coreT + 0.014);
    coreGain.gain.exponentialRampToValueAtTime(0.0001, coreT + coreDur);

    const brown = this.createNoiseSource(ctx, 'brown', true);
    const pink = this.createNoiseSource(ctx, 'pink', true);
    const pinkMix = ctx.createGain();
    pinkMix.gain.value = 0.65;

    brown.connect(coreLp);
    pink.connect(pinkMix);
    pinkMix.connect(coreLp);
    coreLp.connect(coreShaper);
    coreShaper.connect(coreGain);
    coreGain.connect(dest);

    brown.start(coreT, Math.random());
    pink.start(coreT, Math.random());
    brown.stop(coreT + coreDur + 0.02);
    pink.stop(coreT + coreDur + 0.02);

    // Stage 4 (40–220ms): 3–5 randomized shrapnel / secondary debris crackles
    const crackleCount = 3 + Math.floor(norm * 2.4); // 3..5 crackles
    for (let i = 0; i < crackleCount; i++) {
      const t = now + 0.04 + Math.random() * 0.18;
      const cDur = 0.012 + Math.random() * 0.014;
      const cr = this.createNoiseSource(ctx, 'white');
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350 + Math.random() * 2400, t);
      bp.Q.value = 3.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime((0.14 + norm * 0.09) * (0.7 + Math.random() * 0.4), t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + cDur);
      cr.connect(bp);
      bp.connect(g);
      g.connect(dest);
      cr.start(t, Math.random());
      cr.stop(t + cDur + 0.006);
    }
  }

  public dispose(): void {
    this.stopAllLoops();
    this.fadeOutOutcomeSamples(0.05);
    this.disposed = true;
    this.detachGestureUnlockListeners();
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
      window.removeEventListener('blur', this.onWindowBlurBound);
      window.removeEventListener('focus', this.onWindowFocusBound);
    }
    this.subtitleListener = null;
    this.unsubSettings();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    for (let i = 0; i < this.combatToneNodes.length; i++) {
      this.combatToneNodes[i].disconnect();
    }
    this.combatToneNodes = [];
    for (let i = 0; i < this.uiAuraToneNodes.length; i++) {
      this.uiAuraToneNodes[i].disconnect();
    }
    this.uiAuraToneNodes = [];
    if (this.combatSlapback) {
      this.combatSlapback.disconnect();
      this.combatSlapback = null;
    }
    if (this.combatSlapbackWet) {
      this.combatSlapbackWet.disconnect();
      this.combatSlapbackWet = null;
    }
    if (this.compressor) {
      this.compressor.disconnect();
      this.compressor = null;
    }
    this.masterGain = null;
    this.combatBus = null;
    this.uiBus = null;
    this.auraBus = null;
    this.ambientBus = null;
    this.softClipCurve = null;
    this.hardCrunchCurve = null;
    this.combatGlueCurve = null;
    this.rawSampleBytes.clear();
    this.sampleBuffers.clear();
    this.activeSampleInstances.clear();
  }
}
