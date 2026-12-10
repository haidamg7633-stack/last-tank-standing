import { GAME_CONFIG } from '../config/gameConfig';

export type BootLoadingPhaseKey =
  | 'models'
  | 'textures'
  | 'audio'
  | 'warmup'
  | 'ready';

/**
 * Global Startup Boot Preloading Screen (`BootLoadingUI`):
 * - Hydrates the static `#boot-loading-root` shell embedded in `index.html` (or mounts
 *   one immediately if missing) so players NEVER see a blank flash or Main Menu pop-in
 *   before all 3D models, textures, procedural canvases, SFX/BGM, and GPU shaders are ready.
 * - Matches `LoadingScreenUI` 100%: `#070a0f` industrial backdrop, chamfered steel panel
 *   (`#353f4b -> #232a33`), `#5da9e9` sky-blue accent bar, `Big Shoulders Stencil` title
 *   & `%` readout, `Chakra Petch` / `Be Vietnam Pro` status messages, and 28-segment bar.
 * - Smooth `requestAnimationFrame` lerp interpolation from real weighted phases (`0% -> 100%`),
 *   clean ~0.25s hold at 100%, and smooth fade-out revealing the ready Main Menu.
 */
export class BootLoadingUI {
  private readonly root: HTMLDivElement;
  private readonly trackEl: HTMLDivElement;
  private readonly pctEl: HTMLSpanElement;
  private readonly statusEl: HTMLDivElement;
  private readonly segmentEls: HTMLSpanElement[];

  private active = true;
  private disposed = false;
  private completing = false;
  private rafId: number | null = null;
  private holdTimerId: number | null = null;
  private fadeTimerId: number | null = null;

  private lastFrameMs = 0;
  private displayedProgress = 0;
  private targetProgress = 0.01;
  private finishResolver: (() => void) | null = null;

  private readonly blockEventBound: (event: Event) => void;

  constructor(container: HTMLElement) {
    const cfg = GAME_CONFIG.bootLoading;
    const existing = document.getElementById('boot-loading-root') as HTMLDivElement | null;

    if (existing) {
      this.root = existing;
      const eyebrowEl = existing.querySelector<HTMLElement>('[data-boot="eyebrow"]');
      const titleEl = existing.querySelector<HTMLElement>('[data-boot="title"]');
      const badgeEl = existing.querySelector<HTMLElement>('[data-boot="badge"]');
      if (eyebrowEl) eyebrowEl.textContent = cfg.eyebrow;
      if (titleEl) titleEl.textContent = cfg.title;
      if (badgeEl) badgeEl.textContent = cfg.badge;
    } else {
      this.root = document.createElement('div');
      this.root.id = 'boot-loading-root';
      this.root.className = 'lds-overlay boot-lds-overlay';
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
                <span class="lds-eyebrow" data-boot="eyebrow">${cfg.eyebrow}</span>
                <h2 class="lds-title" data-boot="title">${cfg.title}</h2>
              </div>
              <span class="lds-stage-badge" data-boot="badge">${cfg.badge}</span>
            </div>

            <div class="lds-rule" aria-hidden="true"></div>

            <div class="lds-bar-row">
              <div class="lds-segments-track" data-boot="track"></div>
              <span class="lds-pct" data-boot="pct">0%</span>
            </div>

            <div class="lds-footer">
              <span class="lds-status-dot" aria-hidden="true"></span>
              <div class="lds-status" data-boot="status">${cfg.phases.models.message}</div>
            </div>
          </div>
        </div>
      `;
      container.appendChild(this.root);
    }

    this.trackEl = this.query<HTMLDivElement>('[data-boot="track"]');
    this.pctEl = this.query<HTMLSpanElement>('[data-boot="pct"]');
    this.statusEl = this.query<HTMLDivElement>('[data-boot="status"]');

    // Populate the 28 illuminated segments + scan sheen
    const segmentsHtml = Array.from(
      { length: cfg.segmentsCount },
      (_, idx) => `<span class="lds-seg" data-boot-seg="${idx}"></span>`
    ).join('');
    this.trackEl.innerHTML = `${segmentsHtml}<span class="lds-scan-sheen" aria-hidden="true"></span>`;
    this.segmentEls = Array.from(
      this.trackEl.querySelectorAll<HTMLSpanElement>('[data-boot-seg]')
    );

    this.blockEventBound = (event: Event) => {
      if (!this.active) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };

    this.root.classList.remove('hidden', 'is-fading-out');
    this.statusEl.textContent = cfg.phases.models.message;
    this.renderProgressDom(0);
    this.attachInputLock();
    this.startLoop();
  }

  public get isActive(): boolean {
    return this.active;
  }

  /**
   * Maps a phase's local progress (`0..1`) cleanly onto its configured global weight range
   * (`0-35%`, `35-60%`, `60-75%`, `75-95%`, `95-100%`) and updates the Vietnamese status text.
   */
  public setPhaseProgress(phase: BootLoadingPhaseKey, localProgress01: number): void {
    if (!this.active || this.disposed) {
      return;
    }
    const phaseCfg = GAME_CONFIG.bootLoading.phases[phase];
    const clampedLocal = Math.max(0, Math.min(1, localProgress01));
    const mapped = phaseCfg.start + (phaseCfg.end - phaseCfg.start) * clampedLocal;
    if (mapped > this.targetProgress) {
      this.targetProgress = mapped;
    }
    this.statusEl.textContent = phaseCfg.message;
  }

  /**
   * Smoothly lerps to 100%, holds for ~0.25s displaying `"Hệ thống LT-07 sẵn sàng!"`,
   * fades out smoothly over ~0.26s, unlocks input, and resolves.
   */
  public finish(): Promise<void> {
    if (!this.active || this.disposed) {
      return Promise.resolve();
    }
    this.targetProgress = 1;
    this.completing = true;
    this.statusEl.textContent = GAME_CONFIG.bootLoading.phases.ready.message;

    return new Promise<void>((resolve) => {
      this.finishResolver = resolve;
    });
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearTimers();
    this.stopLoop();
    this.detachInputLock();
    this.active = false;
    this.completing = false;
    const resolver = this.finishResolver;
    this.finishResolver = null;
    resolver?.();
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

      const cfg = GAME_CONFIG.bootLoading;
      const speed = this.completing ? cfg.lerpSpeed * 2.2 : cfg.lerpSpeed;
      const alpha = 1 - Math.exp(-speed * dt);
      this.displayedProgress += (this.targetProgress - this.displayedProgress) * alpha;
      if (this.completing) {
        // Guarantee crisp linear finish to 100% with zero lingering at 99% on low-FPS devices
        this.displayedProgress = Math.min(1, this.displayedProgress + dt * 0.45);
      }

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
    const cfg = GAME_CONFIG.bootLoading;
    this.statusEl.textContent = cfg.phases.ready.message;

    this.holdTimerId = window.setTimeout(() => {
      this.holdTimerId = null;
      if (this.disposed || !this.active) {
        return;
      }
      this.root.classList.add('is-fading-out');
      this.fadeTimerId = window.setTimeout(() => {
        this.fadeTimerId = null;
        this.active = false;
        this.completing = false;
        this.detachInputLock();
        this.root.classList.add('hidden');
        this.root.remove();
        const resolver = this.finishResolver;
        this.finishResolver = null;
        resolver?.();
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
      throw new Error(`BootLoadingUI element missing: ${selector}`);
    }
    return el;
  }
}
