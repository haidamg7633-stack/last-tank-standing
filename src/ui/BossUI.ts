import { GAME_CONFIG } from '../config/gameConfig';
import { renderTacticalButtonHTML } from './TacticalButton';

export interface BossUICallbacks {
  onRestart: () => void;
  onReturnToMenu: () => void;
}

/**
 * Dedicated tactical UI overlay for the 500-Kill Red Zone & Boss-01 Encounter:
 * - Red screen-edge damage vignette flash when standing outside the Red Zone.
 * - 3.0s full-width red military `WARNING · BOSS PHÁT HIỆN` banner (non-blocking).
 * - Top-center chamfered Boss HP bar during combat.
 * - Tactical `CHIẾN THẮNG` (Victory) overlay upon defeating `boss-01`.
 * Zero Three.js dependencies.
 */
export class BossUI {
  private readonly root: HTMLDivElement;
  private readonly phase2VignetteEl: HTMLDivElement;
  private readonly zoneFlashEl: HTMLDivElement;
  private readonly warningBannerEl: HTMLDivElement;
  private readonly warningSubEl: HTMLDivElement;
  private readonly hpShellEl: HTMLDivElement;
  private readonly hpTagEl: HTMLSpanElement;
  private readonly hpNameEl: HTMLSpanElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly hpValueEl: HTMLSpanElement;
  private readonly victoryOverlayEl: HTMLDivElement;
  private readonly victoryBadgeEl: HTMLSpanElement;
  private readonly victoryStatsEl: HTMLParagraphElement;

  private zoneFlashTimer: number | null = null;
  private warningHideTimer: number | null = null;
  private warningVisible = false;

  constructor(container: HTMLElement, callbacks: BossUICallbacks) {
    const bCfg = GAME_CONFIG.boss;

    this.root = document.createElement('div');
    this.root.className = 'boss-ui-root';
    this.root.innerHTML = `
      <!-- Subtle dark-crimson 4-corner vignette active during Boss Phase 2 (< 25% HP) -->
      <div class="boss-phase2-vignette" data-boss="phase2-vignette" aria-hidden="true"></div>

      <!-- Subtle crimson edge vignette pulse when Player takes outside-zone damage -->
      <div class="zone-damage-flash" data-boss="zone-flash" aria-hidden="true"></div>

      <!-- 3.0s Non-Blocking Military Warning Banner -->
      <div class="boss-warning-banner hidden" data-boss="warning-banner" role="alert">
        <div class="boss-warning-stripe is-top" aria-hidden="true"></div>
        <div class="boss-warning-inner">
          <div class="boss-warning-kicker">CẢNH BÁO TÍN HIỆU NGUY HIỂM CẤP ĐỘ ĐỎ</div>
          <div class="boss-warning-headline">WARNING · BOSS PHÁT HIỆN</div>
          <div class="boss-warning-sub" data-boss="warning-sub">${bCfg.code} · ${bCfg.displayName} ĐANG TIẾN VÀO TÂM VÒNG BO</div>
        </div>
        <div class="boss-warning-stripe is-bottom" aria-hidden="true"></div>
      </div>

      <!-- Top-Center Chamfered Boss HP Bar (visible once Boss reaches center) -->
      <div class="boss-hp-wrap hidden" data-boss="hp-shell">
        <div class="boss-hp-frame">
          <div class="boss-hp-panel">
            <div class="boss-hp-header">
              <span class="boss-hp-tag" data-boss="hp-tag">${bCfg.code}</span>
              <span class="boss-hp-name" data-boss="hp-name">${bCfg.displayName}</span>
              <span class="boss-hp-value" data-boss="hp-value">${bCfg.maxHp} / ${bCfg.maxHp}</span>
            </div>
            <div class="boss-hp-track">
              <div class="boss-hp-fill" data-boss="hp-fill"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Tactical Victory Screen -->
      <div class="boss-victory-overlay hidden" data-boss="victory-overlay">
        <div class="boss-victory-shell">
          <div class="boss-victory-card">
            <span class="boss-victory-badge" data-boss="victory-badge">NHIỆM VỤ HOÀN THÀNH · ${bCfg.code} ĐÃ BỊ TIÊU DIỆT</span>
            <h1 class="boss-victory-title">CHIẾN THẮNG</h1>
            <div class="boss-victory-rule" aria-hidden="true"></div>
            <p class="boss-victory-stats" data-boss="victory-stats"></p>
            <div class="boss-victory-actions">
              ${renderTacticalButtonHTML({
                label: 'CHƠI LẠI',
                variant: 'basic',
                size: 'md',
                dataAttr: 'data-boss="victory-restart"',
                extraClass: 'boss-victory-btn',
              })}
              ${renderTacticalButtonHTML({
                label: 'VỀ MENU',
                variant: 'special',
                size: 'md',
                dataAttr: 'data-boss="victory-menu"',
                extraClass: 'boss-victory-btn',
              })}
            </div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.phase2VignetteEl = this.query<HTMLDivElement>(
      '[data-boss="phase2-vignette"]'
    );
    this.phase2VignetteEl.style.setProperty(
      '--boss-p2-vignette-min',
      String(GAME_CONFIG.visualPolish.battleLighting.phase2VignetteMinOpacity)
    );
    this.phase2VignetteEl.style.setProperty(
      '--boss-p2-vignette-max',
      String(GAME_CONFIG.visualPolish.battleLighting.phase2VignetteMaxOpacity)
    );
    this.zoneFlashEl = this.query<HTMLDivElement>('[data-boss="zone-flash"]');
    this.warningBannerEl = this.query<HTMLDivElement>('[data-boss="warning-banner"]');
    this.warningSubEl = this.query<HTMLDivElement>('[data-boss="warning-sub"]');
    this.hpShellEl = this.query<HTMLDivElement>('[data-boss="hp-shell"]');
    this.hpTagEl = this.query<HTMLSpanElement>('[data-boss="hp-tag"]');
    this.hpNameEl = this.query<HTMLSpanElement>('[data-boss="hp-name"]');
    this.hpFillEl = this.query<HTMLDivElement>('[data-boss="hp-fill"]');
    this.hpValueEl = this.query<HTMLSpanElement>('[data-boss="hp-value"]');
    this.victoryOverlayEl = this.query<HTMLDivElement>('[data-boss="victory-overlay"]');
    this.victoryBadgeEl = this.query<HTMLSpanElement>('[data-boss="victory-badge"]');
    this.victoryStatsEl = this.query<HTMLParagraphElement>('[data-boss="victory-stats"]');

    this.query<HTMLButtonElement>('[data-boss="victory-restart"]').addEventListener(
      'click',
      () => callbacks.onRestart()
    );
    this.query<HTMLButtonElement>('[data-boss="victory-menu"]').addEventListener(
      'click',
      () => callbacks.onReturnToMenu()
    );
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`BossUI element missing: ${selector}`);
    }
    return el;
  }

  public setBossIdentity(code: string, displayName: string): void {
    this.warningSubEl.textContent = `${code} · ${displayName} ĐANG TIẾN VÀO TÂM VÒNG BO`;
    this.hpTagEl.textContent = code;
    this.hpNameEl.textContent = displayName;
    this.victoryBadgeEl.textContent = `NHIỆM VỤ HOÀN THÀNH · ${code} ĐÃ BỊ TIÊU DIỆT`;
  }

  public triggerZoneDamageFlash(): void {
    if (this.zoneFlashTimer !== null) {
      window.clearTimeout(this.zoneFlashTimer);
      this.zoneFlashTimer = null;
    }
    this.zoneFlashEl.classList.remove('is-active');
    void this.zoneFlashEl.offsetWidth;
    this.zoneFlashEl.classList.add('is-active');
    this.zoneFlashTimer = window.setTimeout(() => {
      this.zoneFlashEl.classList.remove('is-active');
      this.zoneFlashTimer = null;
    }, 420);
  }

  public showWarningBanner(): void {
    if (this.warningHideTimer !== null) {
      window.clearTimeout(this.warningHideTimer);
      this.warningHideTimer = null;
    }
    this.warningVisible = true;
    this.warningBannerEl.classList.remove('hidden', 'is-exiting');
    this.warningBannerEl.classList.add('is-visible');
  }

  public hideWarningBanner(): void {
    if (!this.warningVisible && this.warningBannerEl.classList.contains('hidden')) {
      return;
    }
    this.warningVisible = false;
    this.warningBannerEl.classList.remove('is-visible');
    this.warningBannerEl.classList.add('is-exiting');
    if (this.warningHideTimer !== null) {
      window.clearTimeout(this.warningHideTimer);
    }
    this.warningHideTimer = window.setTimeout(() => {
      this.warningBannerEl.classList.add('hidden');
      this.warningBannerEl.classList.remove('is-exiting');
      this.warningHideTimer = null;
    }, 320);
  }

  /**
   * Authoritative per-frame sync ensuring the 3.0s Warning Banner can never be skipped
   * or accidentally hidden while `ArenaZoneLogic.phase === 'BOSS_WARNING'`.
   */
  public syncWarningBanner(active: boolean): void {
    if (active && !this.warningVisible) {
      this.showWarningBanner();
    } else if (!active && this.warningVisible) {
      this.hideWarningBanner();
    }
  }

  /** Smoothly toggles the subtle 4-corner dark-red vignette during Boss Phase 2 Overload */
  public syncPhase2Vignette(active: boolean): void {
    this.phase2VignetteEl.classList.toggle('is-active', active);
  }

  public updateBossHealth(hp: number, maxHp: number, visible: boolean): void {
    this.hpShellEl.classList.toggle('hidden', !visible);
    if (!visible) {
      return;
    }
    const clampedHp = Math.max(0, Math.ceil(hp));
    const safeMax = Math.max(1, Math.ceil(maxHp));
    const pct = Math.max(0, Math.min(100, (hp / safeMax) * 100));
    this.hpFillEl.style.width = `${pct.toFixed(2)}%`;
    this.hpValueEl.textContent = `${clampedHp} / ${safeMax}`;
  }

  public showVictory(elapsedSeconds: number, kills: number, level: number): void {
    const mins = Math.floor(Math.max(0, elapsedSeconds) / 60);
    const secs = Math.floor(Math.max(0, elapsedSeconds) % 60);
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.victoryStatsEl.textContent = `Level ${level}  ·  Thời gian: ${timeStr}  ·  Quái tiêu diệt: ${kills}`;
    this.victoryOverlayEl.classList.remove('hidden');
  }

  public reset(): void {
    if (this.zoneFlashTimer !== null) {
      window.clearTimeout(this.zoneFlashTimer);
      this.zoneFlashTimer = null;
    }
    if (this.warningHideTimer !== null) {
      window.clearTimeout(this.warningHideTimer);
      this.warningHideTimer = null;
    }
    this.warningVisible = false;
    this.phase2VignetteEl.classList.remove('is-active');
    this.zoneFlashEl.classList.remove('is-active');
    this.warningBannerEl.classList.add('hidden');
    this.warningBannerEl.classList.remove('is-visible', 'is-exiting');
    this.hpShellEl.classList.add('hidden');
    this.victoryOverlayEl.classList.add('hidden');
  }

  public dispose(): void {
    this.reset();
    this.root.remove();
  }
}
