import { GAME_CONFIG } from '../config/gameConfig';
import type { MatchOutcome } from './MatchEndUI';

export interface OutcomeBannerPlayOptions {
  /** Called right at the `0.18s` slam strike moment (syncs heavy sub-bass slam SFX & camera shake) */
  readonly onSlamImpact?: () => void;
  /** Called when the `~1.7s` banner finishes fading out so `MatchEndUI` can open smoothly */
  readonly onComplete: () => void;
  /** Accessibility flag: skips flash strobe when user enabled Reduced Flash */
  readonly reducedFlash?: boolean;
  /** Accessibility/Graphics flag: skips screen shake when disabled */
  readonly screenShake?: boolean;
}

/**
 * Full-screen Impact Typography Overlay (`CHIẾN THẮNG` / `THẤT BẠI`) slammed onto
 * the battlefield before opening the Match End Summary (`MatchEndUI`):
 * - `0.00s – 0.18s`: launches from `scale(3.4) rotate(-5deg) blur(8px)` slamming to `scale(0.93)`.
 * - `0.18s – 0.45s`: elastic rebound `0.93 -> 1.04 -> 1.0`, full-frame shake (`0.25s`),
 *   brief flash, expanding shockwave ring + radial dust/spark burst.
 * - Locks accidental button presses during the first `0.6s`, then smoothly retracts at `~1.7s`.
 */
export class OutcomeBannerUI {
  private readonly root: HTMLDivElement;
  private readonly stageEl: HTMLDivElement;
  private readonly flashEl: HTMLDivElement;
  private readonly ringEl: HTMLDivElement;
  private readonly sparksEl: HTMLDivElement;
  private readonly slamBlockEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLDivElement;

  private active = false;
  private inputLocked = false;
  private disposed = false;
  private readonly timers: number[] = [];

  private readonly blockInputBound: (event: Event) => void;

  constructor(container: HTMLElement) {
    // 14 radial micro-sparks/dust streaks exploding behind typography right at the 0.18s slam strike
    const sparkCount = 14;
    const sparksHtml = Array.from({ length: sparkCount }, (_, idx) => {
      const angleDeg = (360 / sparkCount) * idx + (idx % 2 === 0 ? -6 : 6);
      const distPx = 180 + (idx % 3) * 58;
      const lenPx = 24 + (idx % 4) * 14;
      return `<span class="ob-spark" style="--ob-ang:${angleDeg}deg;--ob-dist:${distPx}px;--ob-len:${lenPx}px"></span>`;
    }).join('');

    this.root = document.createElement('div');
    this.root.className = 'ob-overlay hidden';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'assertive');
    this.root.innerHTML = `
      <div class="ob-backdrop" aria-hidden="true"></div>
      <div class="ob-flash" data-ob="flash" aria-hidden="true"></div>
      <div class="ob-stage" data-ob="stage">
        <div class="ob-impact-fx" aria-hidden="true">
          <div class="ob-shock-ring" data-ob="ring"></div>
          <div class="ob-sparks" data-ob="sparks">${sparksHtml}</div>
        </div>

        <div class="ob-slam-block" data-ob="slam-block">
          <div class="ob-bar ob-bar-top" aria-hidden="true"></div>
          <h1 class="ob-title" data-ob="title">CHIẾN THẮNG</h1>
          <div class="ob-bar ob-bar-bottom" aria-hidden="true"></div>
          <div class="ob-subtitle" data-ob="subtitle">KHU VỰC ĐÃ ĐƯỢC KIỂM SOÁT // ASTERION</div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.stageEl = this.query<HTMLDivElement>('[data-ob="stage"]');
    this.flashEl = this.query<HTMLDivElement>('[data-ob="flash"]');
    this.ringEl = this.query<HTMLDivElement>('[data-ob="ring"]');
    this.sparksEl = this.query<HTMLDivElement>('[data-ob="sparks"]');
    this.slamBlockEl = this.query<HTMLDivElement>('[data-ob="slam-block"]');
    this.titleEl = this.query<HTMLHeadingElement>('[data-ob="title"]');
    this.subtitleEl = this.query<HTMLDivElement>('[data-ob="subtitle"]');

    this.blockInputBound = (event: Event) => {
      if (!this.inputLocked) {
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

  public play(outcome: MatchOutcome, options: OutcomeBannerPlayOptions): void {
    if (this.disposed) {
      options.onComplete();
      return;
    }

    this.cancel();
    this.active = true;
    this.inputLocked = true;
    this.attachInputLock();

    const cfg = GAME_CONFIG.outcomeBanner;
    const isVictory = outcome === 'VICTORY';

    this.root.dataset.outcome = isVictory ? 'victory' : 'defeat';
    this.titleEl.textContent = isVictory ? cfg.victoryTitle : cfg.defeatTitle;
    this.subtitleEl.textContent = isVictory
      ? cfg.victorySubtitle
      : cfg.defeatSubtitle;

    this.root.classList.remove('hidden', 'is-exiting');
    this.stageEl.classList.remove('is-shaking');
    this.flashEl.classList.remove('is-firing');
    this.ringEl.classList.remove('is-bursting');
    this.sparksEl.classList.remove('is-bursting');
    this.slamBlockEl.classList.remove('is-slamming');

    // Force reflow so slam keyframes replay cleanly on every match end
    void this.slamBlockEl.offsetWidth;
    this.slamBlockEl.classList.add('is-slamming');

    // 1. Exact slam impact strike at `0.18s`
    this.schedule(() => {
      if (!this.active || this.disposed) {
        return;
      }
      if (options.screenShake !== false) {
        this.stageEl.classList.add('is-shaking');
      }
      if (!options.reducedFlash) {
        this.flashEl.classList.add('is-firing');
      }
      this.ringEl.classList.add('is-bursting');
      this.sparksEl.classList.add('is-bursting');
      options.onSlamImpact?.();
    }, cfg.slamImpactDelayMs);

    // 2. Release accidental-skip input lock after `0.6s`
    this.schedule(() => {
      this.inputLocked = false;
      this.detachInputLock();
    }, cfg.inputLockMs);

    // 3. Smooth exit retract before handing off to MatchEndUI
    this.schedule(() => {
      if (!this.active || this.disposed) {
        return;
      }
      this.root.classList.add('is-exiting');
    }, cfg.fadeOutStartMs);

    // 4. Finish & open MatchEndUI cleanly at `~1.7s`
    this.schedule(() => {
      if (!this.active || this.disposed) {
        return;
      }
      this.cancel();
      options.onComplete();
    }, cfg.totalDurationMs);
  }

  public cancel(): void {
    this.clearTimers();
    this.active = false;
    this.inputLocked = false;
    this.detachInputLock();
    this.root.classList.add('hidden');
    this.root.classList.remove('is-exiting');
    this.stageEl.classList.remove('is-shaking');
    this.flashEl.classList.remove('is-firing');
    this.ringEl.classList.remove('is-bursting');
    this.sparksEl.classList.remove('is-bursting');
    this.slamBlockEl.classList.remove('is-slamming');
  }

  public dispose(): void {
    this.disposed = true;
    this.cancel();
    this.root.remove();
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(fn, ms);
    this.timers.push(id);
  }

  private clearTimers(): void {
    for (let i = 0; i < this.timers.length; i++) {
      window.clearTimeout(this.timers[i]);
    }
    this.timers.length = 0;
  }

  private attachInputLock(): void {
    window.addEventListener('keydown', this.blockInputBound, true);
    window.addEventListener('pointerdown', this.blockInputBound, true);
    window.addEventListener('click', this.blockInputBound, true);
  }

  private detachInputLock(): void {
    window.removeEventListener('keydown', this.blockInputBound, true);
    window.removeEventListener('pointerdown', this.blockInputBound, true);
    window.removeEventListener('click', this.blockInputBound, true);
  }

  private query<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`OutcomeBannerUI element missing: ${selector}`);
    }
    return el;
  }
}
