import { GAME_CONFIG } from '../config/gameConfig';

/**
 * Fullscreen screen-transition controller with strict input locking:
 * 1. `playBlackFade`: 2.0s smooth fade to black -> midpoint scene swap -> 2.0s fade in
 *    (used for Title -> Main Menu and every Return to Main Menu path).
 * 2. `playCrtPause`: 1.0s total CRT TV shutoff + blackout -> midpoint Pause/Play swap ->
 *    CRT reveal (used symmetrically for both Playing -> Pause and Pause -> Resume).
 */
export class ScreenTransitionOverlay {
  private readonly root: HTMLDivElement;
  private readonly blackoutEl: HTMLDivElement;
  private readonly crtLayerEl: HTMLDivElement;
  private readonly timers: number[] = [];
  private active = false;
  private disposed = false;

  private readonly blockKeyBound: (e: KeyboardEvent) => void;
  private readonly blockPointerBound: (e: PointerEvent) => void;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'screen-transition-root hidden';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = `
      <div class="screen-transition-blackout" data-tr="blackout"></div>
      <div class="screen-transition-crt" data-tr="crt">
        <div class="crt-shutter crt-shutter-top"></div>
        <div class="crt-shutter crt-shutter-bottom"></div>
        <div class="crt-beam-line"></div>
        <div class="crt-flash-dot"></div>
      </div>
    `;
    container.appendChild(this.root);

    this.blackoutEl = this.root.querySelector<HTMLDivElement>('[data-tr="blackout"]')!;
    this.crtLayerEl = this.root.querySelector<HTMLDivElement>('[data-tr="crt"]')!;

    this.blockKeyBound = (e: KeyboardEvent) => {
      if (this.active) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    this.blockPointerBound = (e: PointerEvent) => {
      if (this.active) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
  }

  public get isTransitioning(): boolean {
    return this.active;
  }

  /**
   * 2.0s fade-to-black -> `onMidpoint()` -> 2.0s fade-from-black.
   * Ignores re-entrant calls while another transition is already active.
   */
  public playBlackFade(onMidpoint: () => void, onComplete?: () => void): boolean {
    if (this.active || this.disposed) {
      return false;
    }

    const { menuFadeOutMs, menuFadeInMs } = GAME_CONFIG.transitions;
    this.beginLock();

    this.root.classList.remove('hidden', 'mode-crt', 'is-crt-off', 'is-crt-on');
    this.root.classList.add('mode-fade');
    this.crtLayerEl.classList.remove('is-active');

    this.blackoutEl.style.transition = 'none';
    this.blackoutEl.style.opacity = '0';
    // Force layout flush before applying transition
    void this.blackoutEl.offsetWidth;

    this.blackoutEl.style.transition = `opacity ${menuFadeOutMs}ms cubic-bezier(0.4, 0, 0.2, 1)`;
    this.blackoutEl.style.opacity = '1';

    this.schedule(() => {
      if (this.disposed) {
        return;
      }
      onMidpoint();

      // Hold 1 animation frame so destination DOM & WebGL frame paint cleanly under pitch black
      window.requestAnimationFrame(() => {
        if (this.disposed) {
          return;
        }
        this.blackoutEl.style.transition = `opacity ${menuFadeInMs}ms cubic-bezier(0.22, 0.61, 0.36, 1)`;
        this.blackoutEl.style.opacity = '0';
      });
    }, menuFadeOutMs);

    this.schedule(() => {
      if (this.disposed) {
        return;
      }
      this.finishLock();
      onComplete?.();
    }, menuFadeOutMs + menuFadeInMs + 24);

    return true;
  }

  /**
   * Exact 1.0s CRT TV Shutoff + Blackout transition (500ms shutoff -> midpoint -> 500ms reveal).
   * Symmetric for both Playing -> Pause and Pause -> Resume.
   */
  public playCrtPause(onMidpoint: () => void, onComplete?: () => void): boolean {
    if (this.active || this.disposed) {
      return false;
    }

    const { pauseCrtHalfMs, pauseCrtTotalMs } = GAME_CONFIG.transitions;
    this.beginLock();

    this.root.style.setProperty('--crt-half-ms', `${pauseCrtHalfMs}ms`);
    this.root.classList.remove('hidden', 'mode-fade', 'is-crt-off', 'is-crt-on');
    this.root.classList.add('mode-crt');
    this.crtLayerEl.classList.add('is-active');

    this.blackoutEl.style.transition = 'none';
    this.blackoutEl.style.opacity = '0';
    void this.root.offsetWidth;

    // Phase 1 (0..500ms): Vertical CRT squeeze -> thin white line -> collapsing dot -> black
    this.root.classList.add('is-crt-off');

    this.schedule(() => {
      if (this.disposed) {
        return;
      }
      onMidpoint();

      // Phase 2 (500..1000ms): CRT power-on flash -> vertical shutter open + fade reveal
      this.root.classList.remove('is-crt-off');
      void this.root.offsetWidth;
      this.root.classList.add('is-crt-on');
    }, pauseCrtHalfMs);

    this.schedule(() => {
      if (this.disposed) {
        return;
      }
      this.finishLock();
      onComplete?.();
    }, pauseCrtTotalMs);

    return true;
  }

  private beginLock(): void {
    this.clearTimers();
    this.active = true;
    window.addEventListener('keydown', this.blockKeyBound, true);
    window.addEventListener('pointerdown', this.blockPointerBound, true);
  }

  private finishLock(): void {
    this.clearTimers();
    this.active = false;
    window.removeEventListener('keydown', this.blockKeyBound, true);
    window.removeEventListener('pointerdown', this.blockPointerBound, true);
    this.root.classList.add('hidden');
    this.root.classList.remove('mode-fade', 'mode-crt', 'is-crt-off', 'is-crt-on');
    this.crtLayerEl.classList.remove('is-active');
    this.blackoutEl.style.transition = 'none';
    this.blackoutEl.style.opacity = '0';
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

  public dispose(): void {
    this.disposed = true;
    this.finishLock();
    this.root.remove();
  }
}
