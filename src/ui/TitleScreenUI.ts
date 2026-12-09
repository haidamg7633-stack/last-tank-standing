import { UI_ASSETS_MANIFEST } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';

interface FallingSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  flickerPhase: number;
}

interface PendingSparkSpawn {
  delayRemainingMs: number;
}

/**
 * Minimalist Startup Title / Splash Screen shown before `MENU`:
 * - Matte `#1C1C1C` fullscreen canvas with logo (`assetsManifest.ts` with inline SVG fallback),
 *   2-line `Big Shoulders Stencil` title (`LAST TANK / STANDING`), and `Be Vietnam Pro` prompt.
 * - Sequence (configured in `GAME_CONFIG.titleScreen`):
 *   1. Blank `#1C1C1C` -> slow 2s fade-in of Logo + Title.
 *   2. After logo finishes fading in -> `"NHẤN NÚT BẤT KỲ"` fades in & blinks smoothly on a 2s cycle.
 *   3. Every 5s of idle waiting -> releases a sparse, non-uniform cascade of warm yellow-orange
 *      sparks falling from the top screen edge on a lightweight 2D Canvas overlay.
 * - Any key press or mouse click transitions cleanly to `MENU`, tearing down all listeners,
 *   timers, and the 2D spark animation loop.
 */
export class TitleScreenUI {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly heroEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly onProceed: () => void;

  private isActive = false;
  private isExiting = false;
  private isDisposed = false;
  private acceptInputAt = 0;

  // Idle ceiling sparks simulation state
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private sparksActive = false;
  private idleSparkCountdownMs = 0;
  private sparks: FallingSpark[] = [];
  private pendingSpawns: PendingSparkSpawn[] = [];

  private readonly timeoutIds: number[] = [];
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onPointerDownBound: (event: PointerEvent) => void;
  private readonly onResizeBound: () => void;

  constructor(container: HTMLElement, onProceed: () => void) {
    this.onProceed = onProceed;

    const cfg = GAME_CONFIG.titleScreen;
    this.root = document.createElement('div');
    this.root.className = 'title-screen-root hidden';
    this.root.dataset.screen = 'title';
    this.root.style.setProperty('--title-bg', cfg.backgroundColor);
    this.root.style.setProperty('--title-fg', cfg.titleColor);
    this.root.style.setProperty('--title-prompt', cfg.promptColor);
    this.root.style.setProperty('--title-logo-fade', `${cfg.logoFadeInDurationMs}ms`);
    this.root.style.setProperty('--title-prompt-fade', `${cfg.promptFadeInDurationMs}ms`);
    this.root.style.setProperty('--title-prompt-blink', `${cfg.promptBlinkPeriodMs}ms`);
    this.root.style.setProperty('--title-exit-fade', `${cfg.exitTransitionDurationMs}ms`);

    this.root.innerHTML = `
      <canvas class="title-sparks-canvas" data-title="sparks-canvas" aria-hidden="true"></canvas>

      <div class="title-stage">
        <div class="title-hero" data-title="hero">
          <div class="title-logo-wrap" data-title="logo-wrap">
            <img
              class="title-logo-img"
              data-title="logo-img"
              src="${UI_ASSETS_MANIFEST.titleLogo}"
              alt="Last Tank Standing Logo"
              decoding="async"
            />
            <span class="title-logo-horizon" aria-hidden="true"></span>
          </div>

          <h1 class="title-game-name" aria-label="Last Tank Standing">
            <span class="title-line">LAST TANK</span>
            <span class="title-line">STANDING</span>
          </h1>
        </div>

        <div class="title-prompt" data-title="prompt">NHẤN NÚT BẤT KỲ</div>
      </div>
    `;

    container.appendChild(this.root);

    this.canvas = this.root.querySelector<HTMLCanvasElement>('[data-title="sparks-canvas"]')!;
    this.ctx = this.canvas.getContext('2d');
    this.heroEl = this.root.querySelector<HTMLDivElement>('[data-title="hero"]')!;
    this.promptEl = this.root.querySelector<HTMLDivElement>('[data-title="prompt"]')!;

    // Seamless fallback to faithful inline SVG if `/assets/textures/logo.png` is missing
    const logoWrap = this.root.querySelector<HTMLDivElement>('[data-title="logo-wrap"]')!;
    const logoImg = this.root.querySelector<HTMLImageElement>('[data-title="logo-img"]')!;
    logoImg.addEventListener('error', () => {
      logoWrap.innerHTML = this.buildFallbackLogoSvg(cfg.reflectionColor, cfg.backgroundColor);
    });

    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onResizeBound = this.resizeCanvas.bind(this);
  }

  public show(): void {
    if (this.isDisposed) {
      return;
    }

    this.stopLoopsAndListeners();

    const cfg = GAME_CONFIG.titleScreen;
    this.isActive = true;
    this.isExiting = false;
    this.sparksActive = false;
    this.sparks = [];
    this.pendingSpawns = [];
    this.idleSparkCountdownMs = cfg.sparks.idleIntervalMs;
    this.acceptInputAt = performance.now() + 180;

    // Reset animation classes to start strictly from blank #1C1C1C
    this.root.classList.remove('hidden', 'is-exiting');
    this.heroEl.classList.remove('is-visible');
    this.promptEl.classList.remove('is-visible', 'is-blinking');

    this.resizeCanvas();
    this.clearCanvas();

    window.addEventListener('keydown', this.onKeyDownBound, true);
    window.addEventListener('pointerdown', this.onPointerDownBound, true);
    window.addEventListener('resize', this.onResizeBound);

    // Next animation frame: begin smooth 2s fade-in of Logo + Title
    const rafStart = window.requestAnimationFrame(() => {
      if (!this.isActive || this.isExiting) {
        return;
      }
      this.heroEl.classList.add('is-visible');
    });
    // Track raf via a tiny cleanup-safe flag (cancelled naturally if hidden before paint)
    void rafStart;

    // After logo fade-in (2s): reveal "NHẤN NÚT BẤT KỲ" and start 5s idle ceiling spark timer
    const afterLogoTimer = window.setTimeout(() => {
      if (!this.isActive || this.isExiting) {
        return;
      }
      this.promptEl.classList.add('is-visible');
      this.startIdleSparkLoop();

      const startBlinkTimer = window.setTimeout(() => {
        if (!this.isActive || this.isExiting) {
          return;
        }
        this.promptEl.classList.add('is-blinking');
      }, cfg.promptFadeInDurationMs);
      this.timeoutIds.push(startBlinkTimer);
    }, cfg.logoFadeInDurationMs);
    this.timeoutIds.push(afterLogoTimer);
  }

  public hideImmediately(): void {
    this.stopLoopsAndListeners();
    this.isActive = false;
    this.isExiting = false;
    this.root.classList.add('hidden');
    this.root.classList.remove('is-exiting');
    this.heroEl.classList.remove('is-visible');
    this.promptEl.classList.remove('is-visible', 'is-blinking');
    this.clearCanvas();
  }

  public dispose(): void {
    this.isDisposed = true;
    this.stopLoopsAndListeners();
    this.root.remove();
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.isActive || this.isExiting) {
      return;
    }
    if (performance.now() < this.acceptInputAt) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.triggerProceedToMenu();
  }

  private handlePointerDown(event: PointerEvent): void {
    if (!this.isActive || this.isExiting) {
      return;
    }
    if (performance.now() < this.acceptInputAt) {
      return;
    }
    event.preventDefault();
    this.triggerProceedToMenu();
  }

  private triggerProceedToMenu(): void {
    if (this.isExiting) {
      return;
    }
    this.isExiting = true;

    // Detach input & stop spawning new sparks right away; GameEngine drives the 2s black fade -> 2s Menu reveal
    this.detachListeners();
    this.clearTimeouts();
    this.sparksActive = false;

    this.onProceed();
  }

  private startIdleSparkLoop(): void {
    if (this.sparksActive || this.isDisposed) {
      return;
    }
    this.sparksActive = true;
    this.idleSparkCountdownMs = GAME_CONFIG.titleScreen.sparks.idleIntervalMs;
    this.lastFrameTime = performance.now();

    const tick = (now: number): void => {
      if (!this.isActive || this.isDisposed) {
        this.rafId = null;
        return;
      }

      const rawDtMs = now - this.lastFrameTime;
      this.lastFrameTime = now;
      const dtMs = Math.min(Math.max(rawDtMs, 0), 50);
      const dtSec = dtMs / 1000;

      this.updateAndDrawSparks(dtMs, dtSec);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private queueCeilingSparkBurst(): void {
    const cfg = GAME_CONFIG.titleScreen.sparks;
    const count =
      cfg.burstCountMin +
      Math.floor(Math.random() * (cfg.burstCountMax - cfg.burstCountMin + 1));

    for (let i = 0; i < count; i++) {
      // Non-uniform staggered release so sparks fall organically, never in a rigid row
      const delayRemainingMs = Math.pow(Math.random(), 1.35) * cfg.staggerWindowMs;
      this.pendingSpawns.push({ delayRemainingMs });
    }
  }

  private spawnSingleCeilingSpark(): void {
    const cfg = GAME_CONFIG.titleScreen.sparks;
    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;

    // Non-uniform horizontal distribution across the top edge (with subtle clustered irregularity)
    const x = (0.04 + Math.random() * 0.92) * width;
    const vy =
      cfg.initialSpeedYMin +
      Math.random() * (cfg.initialSpeedYMax - cfg.initialSpeedYMin);
    const vx = (Math.random() - 0.5) * cfg.driftXRange;
    const radius =
      cfg.radiusMin + Math.pow(Math.random(), 1.4) * (cfg.radiusMax - cfg.radiusMin);
    const color = cfg.colors[Math.floor(Math.random() * cfg.colors.length)];

    // Estimate lifespan long enough to travel organically down across screen or burn out mid-air
    const maxLife = 1.15 + Math.random() * (1.2 + height / 900);

    this.sparks.push({
      x,
      y: -4 - Math.random() * 14,
      vx,
      vy,
      radius,
      alpha: 0.72 + Math.random() * 0.28,
      life: 0,
      maxLife,
      color,
      flickerPhase: Math.random() * Math.PI * 2,
    });
  }

  private updateAndDrawSparks(dtMs: number, dtSec: number): void {
    const cfg = GAME_CONFIG.titleScreen.sparks;

    // 1. Trigger a new sparse burst every 5s while waiting on the title screen
    if (this.sparksActive) {
      this.idleSparkCountdownMs -= dtMs;
      if (this.idleSparkCountdownMs <= 0) {
        this.idleSparkCountdownMs += cfg.idleIntervalMs;
        this.queueCeilingSparkBurst();
      }

      for (let i = this.pendingSpawns.length - 1; i >= 0; i--) {
        this.pendingSpawns[i].delayRemainingMs -= dtMs;
        if (this.pendingSpawns[i].delayRemainingMs <= 0) {
          this.pendingSpawns.splice(i, 1);
          this.spawnSingleCeilingSpark();
        }
      }
    }

    // 2. Render active falling sparks with soft amber-gold glow & velocity streaks
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;
    ctx.clearRect(0, 0, width, height);

    if (this.sparks.length === 0) {
      return;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    const surviving: FallingSpark[] = [];
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.life += dtSec;
      s.vy += cfg.gravity * dtSec;
      s.x += s.vx * dtSec;
      s.y += s.vy * dtSec;

      if (s.life >= s.maxLife || s.y > height + 28) {
        continue;
      }

      const progress = s.life / s.maxLife;
      const fadeOut = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
      const flicker = 0.78 + Math.sin(s.life * 26 + s.flickerPhase) * 0.22;
      const opacity = s.alpha * fadeOut * flicker;

      const tailX = s.x - s.vx * cfg.trailLengthFactor;
      const tailY = s.y - s.vy * cfg.trailLengthFactor;

      // Outer warm glow trail
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = opacity * 0.52;
      ctx.lineWidth = s.radius * 2.1;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();

      // Bright crisp streak core
      ctx.strokeStyle = '#fffbeb';
      ctx.globalAlpha = opacity * 0.92;
      ctx.lineWidth = Math.max(0.8, s.radius * 0.95);
      ctx.beginPath();
      ctx.moveTo(tailX + (s.x - tailX) * 0.35, tailY + (s.y - tailY) * 0.35);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();

      // Tiny hot spark head dot
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = opacity;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius * 0.85, 0, Math.PI * 2);
      ctx.fill();

      surviving.push(s);
    }

    ctx.restore();
    this.sparks = surviving;
  }

  private resizeCanvas(): void {
    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  private clearCanvas(): void {
    if (!this.ctx) {
      return;
    }
    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;
    this.ctx.clearRect(0, 0, width, height);
  }

  private detachListeners(): void {
    window.removeEventListener('keydown', this.onKeyDownBound, true);
    window.removeEventListener('pointerdown', this.onPointerDownBound, true);
    window.removeEventListener('resize', this.onResizeBound);
  }

  private clearTimeouts(): void {
    for (let i = 0; i < this.timeoutIds.length; i++) {
      window.clearTimeout(this.timeoutIds[i]);
    }
    this.timeoutIds.length = 0;
  }

  private stopLoopsAndListeners(): void {
    this.detachListeners();
    this.clearTimeouts();
    this.sparksActive = false;
    this.pendingSpawns = [];
    this.sparks = [];
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Exact geometric inline SVG fallback matching the minimalist dual-tank logo:
   * white tank facing right above, crisp thin white horizon line in the center,
   * larger inverted `#6E737B` tank reflection facing right underneath.
   */
  private buildFallbackLogoSvg(reflectionColor: string, bgColor: string): string {
    return `
      <svg class="title-logo-svg" viewBox="0 0 460 245" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Last Tank Standing Logo">
        <!-- Upper white tank facing right -->
        <g fill="#FFFFFF">
          <rect x="165" y="14" width="22" height="10" />
          <polygon points="154,24 202,24 214,48 142,48" />
          <rect x="206" y="30" width="76" height="8" />
          <polygon points="118,48 242,48 264,84 256,94 102,94 94,84" />
        </g>
        <g fill="${bgColor}">
          <circle cx="128" cy="80" r="7.5" />
          <circle cx="154" cy="80" r="7.5" />
          <circle cx="180" cy="80" r="7.5" />
          <circle cx="206" cy="80" r="7.5" />
          <circle cx="232" cy="80" r="7.5" />
        </g>

        <!-- Crisp thin white horizontal divider line -->
        <line x1="2" y1="102" x2="458" y2="102" stroke="#FFFFFF" stroke-width="1.6" />

        <!-- Lower larger inverted reflection tank facing right -->
        <g fill="${reflectionColor}">
          <polygon points="12,110 342,110 352,120 336,144 348,144 328,178 40,178 24,138 6,120" />
          <polygon points="88,178 262,178 286,204 282,226 264,226 258,232 126,232 82,202" />
          <polygon points="118,232 132,232 126,244" />
          <polygon points="144,232 186,232 188,244 146,244" />
          <polygon points="196,232 210,232 204,244" />
          <polygon points="232,232 246,232 240,244" />
          <rect x="276" y="206" width="150" height="12" />
          <polygon points="424,196 452,196 456,226 428,226" />
        </g>
        <g fill="${bgColor}">
          <circle cx="48" cy="127" r="10" />
          <circle cx="88" cy="127" r="10" />
          <circle cx="128" cy="127" r="10" />
          <circle cx="168" cy="127" r="10" />
          <circle cx="208" cy="127" r="10" />
          <circle cx="248" cy="127" r="10" />
          <circle cx="288" cy="127" r="10" />
        </g>
      </svg>
    `;
  }
}
