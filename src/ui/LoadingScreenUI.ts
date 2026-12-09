import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';

export type LoadingPhaseKey = 'terrain' | 'assets' | 'weapons' | 'ready';

/**
 * Military Deployment HUD Loading Screen (`LoadingScreenUI`):
 * - Industrial dark backdrop (`#070a0f`) with tactical corner reticles & faint grid.
 * - Center chamfered steel panel (`#353f4b` -> `#232a33`) with left sky-blue accent bar (`#5da9e9`).
 * - 28-segment illuminated progress bar (`#5da9e9` -> `#59cbb7`) + large `0% -> 100%` display.
 * - Smooth `requestAnimationFrame` lerp interpolation from real asset load hooks + clean 0.25s hold at 100%.
 */
export class LoadingScreenUI {
  private readonly root: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly stageTagEl: HTMLSpanElement;
  private readonly pctEl: HTMLSpanElement;
  private readonly statusEl: HTMLDivElement;
  private readonly segmentEls: HTMLSpanElement[];

  private active = false;
  private disposed = false;
  private rafId: number | null = null;
  private holdTimerId: number | null = null;
  private fadeTimerId: number | null = null;

  private lastFrameMs = 0;
  private displayedProgress = 0;
  private targetProgress = 0;
  private finishResolver: (() => void) | null = null;
  private completing = false;

  private readonly blockEventBound: (event: Event) => void;

  constructor(container: HTMLElement) {
    const segCount = GAME_CONFIG.loadingScreen.segmentsCount;
    const segmentsHtml = Array.from(
      { length: segCount },
      (_, idx) => `<span class="lds-seg" data-lds-seg="${idx}"></span>`
    ).join('');

    this.root = document.createElement('div');
    this.root.className = 'lds-overlay hidden';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.root.innerHTML = `
      <div class="lds-grid-bg" aria-hidden="true"></div>
      <span class="lds-corner lds-corner-tl" aria-hidden="true"></span>
      <span class="lds-corner lds-corner-tr" aria-hidden="true"></span>
      <span class="lds-corner lds-corner-bl" aria-hidden="true"></span>
      <span class="lds-corner lds-corner-br" aria-hidden="true"></span>

      <div class="lds-panel-shell">
        <div class="lds-panel-body">
          <span class="lds-panel-accent" aria-hidden="true"></span>

          <div class="lds-header">
            <div class="lds-title-group">
              <span class="lds-eyebrow">ASTERION // TRIỂN KHAI CHIẾN THUẬT</span>
              <h2 class="lds-title" data-lds="title">KHU VỰC: SA MẠC</h2>
            </div>
            <span class="lds-stage-badge" data-lds="stage">01-A</span>
          </div>

          <div class="lds-rule" aria-hidden="true"></div>

          <div class="lds-bar-row">
            <div class="lds-segments-track" data-lds="track">
              ${segmentsHtml}
              <span class="lds-scan-sheen" aria-hidden="true"></span>
            </div>
            <span class="lds-pct" data-lds="pct">0%</span>
          </div>

          <div class="lds-footer">
            <span class="lds-status-dot" aria-hidden="true"></span>
            <div class="lds-status" data-lds="status">${GAME_CONFIG.loadingScreen.statusMessages.terrain}</div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.titleEl = this.query<HTMLHeadingElement>('[data-lds="title"]');
    this.stageTagEl = this.query<HTMLSpanElement>('[data-lds="stage"]');
    this.pctEl = this.query<HTMLSpanElement>('[data-lds="pct"]');
    this.statusEl = this.query<HTMLDivElement>('[data-lds="status"]');
    this.segmentEls = Array.from(
      this.root.querySelectorAll<HTMLSpanElement>('[data-lds-seg]')
    );

    this.blockEventBound = (event: Event) => {
      if (!this.active) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };
  }

  public get isActive(): boolean {
    return this.active;
  }

  /** Shows the loading overlay cleanly at 0% and begins smooth visual progress ticking */
  public show(mapId: MapId, stageCode: string): void {
    if (this.disposed) {
      return;
    }
    this.clearTimers();
    this.finishResolver = null;
    this.completing = false;
    this.active = true;
    this.displayedProgress = 0;
    this.targetProgress = 0.08;

    const cfg = GAME_CONFIG.loadingScreen;
    this.titleEl.textContent = cfg.zoneTitles[mapId] ?? 'KHU VỰC CHIẾN ĐẤU';
    this.stageTagEl.textContent = stageCode;
    this.statusEl.textContent = cfg.statusMessages.terrain;

    this.root.classList.remove('hidden', 'is-fading-out');
    this.renderProgressDom(0);
    this.attachInputLock();
    this.startLoop();
  }

  /** Updates real loading progress target (`0..1`) and dynamic tactical status message */
  public setProgress(progress01: number, phase?: LoadingPhaseKey): void {
    if (!this.active || this.disposed) {
      return;
    }
    const clamped = Math.max(0, Math.min(1, progress01));
    if (clamped > this.targetProgress) {
      this.targetProgress = clamped;
    }
    if (phase) {
      this.statusEl.textContent = GAME_CONFIG.loadingScreen.statusMessages[phase];
    }
  }

  /**
   * Smoothly completes the bar to 100%, holds for `completeHoldMs` (~0.25s),
   * fades out cleanly, and resolves so the arena reveals with zero jump.
   */
  public finish(): Promise<void> {
    if (!this.active || this.disposed) {
      return Promise.resolve();
    }
    this.targetProgress = 1;
    this.completing = true;
    this.statusEl.textContent = GAME_CONFIG.loadingScreen.statusMessages.ready;

    return new Promise<void>((resolve) => {
      this.finishResolver = resolve;
    });
  }

  /** Immediately hides and cleans up input lock (used on Abort / Exit / Dispose) */
  public hideImmediately(): void {
    this.clearTimers();
    this.stopLoop();
    this.detachInputLock();
    this.active = false;
    this.completing = false;
    this.root.classList.add('hidden');
    this.root.classList.remove('is-fading-out');
    const resolver = this.finishResolver;
    this.finishResolver = null;
    resolver?.();
  }

  public dispose(): void {
    this.disposed = true;
    this.hideImmediately();
    this.root.remove();
  }

  private startLoop(): void {
    this.stopLoop();
    this.lastFrameMs = performance.now();
    const tick = (now: number): void => {
      if (!this.active || this.disposed) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;

      // Gentle synthetic crawl while heavy GLB is streaming so `%` never stalls statically at 0%
      if (!this.completing && this.targetProgress < 0.88) {
        this.targetProgress = Math.min(0.88, this.targetProgress + dt * 0.14);
      }

      const speed = this.completing
        ? GAME_CONFIG.loadingScreen.lerpSpeed * 2.1
        : GAME_CONFIG.loadingScreen.lerpSpeed;
      const alpha = 1 - Math.exp(-speed * dt);
      this.displayedProgress += (this.targetProgress - this.displayedProgress) * alpha;

      if (this.completing && this.displayedProgress >= 0.992) {
        this.displayedProgress = 1;
        this.renderProgressDom(1);
        this.stopLoop();
        this.beginCompleteHoldAndFade();
        return;
      }

      this.renderProgressDom(this.displayedProgress);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private beginCompleteHoldAndFade(): void {
    const cfg = GAME_CONFIG.loadingScreen;
    this.statusEl.textContent = cfg.statusMessages.ready;

    this.holdTimerId = window.setTimeout(() => {
      this.holdTimerId = null;
      if (this.disposed || !this.active) {
        return;
      }
      this.root.classList.add('is-fading-out');
      this.fadeTimerId = window.setTimeout(() => {
        this.fadeTimerId = null;
        this.hideImmediately();
      }, cfg.fadeOutMs);
    }, cfg.completeHoldMs);
  }

  private renderProgressDom(progress01: number): void {
    const pct = Math.max(0, Math.min(100, Math.round(progress01 * 100)));
    this.pctEl.textContent = `${pct}%`;

    const total = this.segmentEls.length;
    const litCount = Math.round((pct / 100) * total);
    for (let i = 0; i < total; i++) {
      this.segmentEls[i].classList.toggle('is-lit', i < litCount);
    }
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private clearTimers(): void {
    if (this.holdTimerId !== null) {
      window.clearTimeout(this.holdTimerId);
      this.holdTimerId = null;
    }
    if (this.fadeTimerId !== null) {
      window.clearTimeout(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  private attachInputLock(): void {
    window.addEventListener('keydown', this.blockEventBound, true);
    window.addEventListener('keyup', this.blockEventBound, true);
    window.addEventListener('pointerdown', this.blockEventBound, true);
    window.addEventListener('click', this.blockEventBound, true);
  }

  private detachInputLock(): void {
    window.removeEventListener('keydown', this.blockEventBound, true);
    window.removeEventListener('keyup', this.blockEventBound, true);
    window.removeEventListener('pointerdown', this.blockEventBound, true);
    window.removeEventListener('click', this.blockEventBound, true);
  }

  private query<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`LoadingScreenUI element missing: ${selector}`);
    }
    return el;
  }
}
