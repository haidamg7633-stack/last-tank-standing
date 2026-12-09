import { GAME_CONFIG } from '../config/gameConfig';
import {
  BRANCH_TO_ICON_ID,
  ICON_MANIFEST,
  STAT_LINE_TO_ICON_ID,
} from '../config/iconManifest';
import { BRANCH_META } from '../config/synergyConfig';
import { SettingsManager, type TankColorId } from '../core/SettingsManager';
import type { MatchModifiers } from '../logic/MatchModifiers';
import type { ModuleBranchCode, ModuleId } from '../systems/UpgradeSystem';
import type { TurntableScreenAnchor } from '../world/PauseVisual';
import { renderIconHTML } from './IconRenderer';
import type { PlayerLoadoutSnapshot } from './LevelUpUI';
import { renderTacticalButtonHTML } from './TacticalButton';

export interface PauseSnapshot {
  readonly elapsedSeconds: number;
  readonly tankColorId: TankColorId;
  readonly tankName?: string;
  readonly tankNumber?: number;
  readonly stageName?: string;
  readonly matchModifiers?: MatchModifiers;
  readonly loadout: PlayerLoadoutSnapshot;
  readonly turntableAnchor: TurntableScreenAnchor;
}

export interface PauseUICallbacks {
  onResume: () => void;
  onOpenSettings: () => void;
  onOpenSkillTree: () => void;
  onReturnToMenu: () => void;
  /** Returns false while Settings or SkillTree modal is open so Pause hotkeys stay locked */
  canHandleInput: () => boolean;
}

/** Exact branch display order matching Figma design: Thiết giáp · Xung kích · Hỏa lực */
const PAUSE_BRANCH_ORDER: readonly ModuleBranchCode[] = ['def', 'spd', 'atk'];

const BRANCH_TIERS: Record<ModuleBranchCode, readonly [ModuleId, ModuleId, ModuleId]> = {
  def: ['armor_1', 'armor_2', 'armor_3'],
  spd: ['assault_1', 'assault_2', 'assault_3'],
  atk: ['firepower_1', 'firepower_2', 'firepower_3'],
};

/**
 * Tactical Showroom Pause Screen overlay paired with `PauseVisual.ts`:
 * - Left half: Header (`TẠM DỪNG` + live `MM:SS` + stage name), synchronized 2D volumetric spotlight cone,
 *   360-degree turntable drag surface, tilted cream tank nameplate, and `[ENTER]/[ESC]` keycap hints.
 * - Right half: `NÂNG CẤP ĐÃ CHỌN` summary panel (3 main branches + owned secondary stats) and
 *   4 vertical tactical buttons with mouse hover + `↑/↓` + `ENTER` + direct `S / H / Q` shortcuts.
 */
export class PauseUI {
  private readonly root: HTMLDivElement;
  private readonly spotConeEl: HTMLDivElement;
  private readonly dragZoneEl: HTMLDivElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly tankPlateEl: HTMLDivElement;
  private readonly branchesRowEl: HTMLDivElement;
  private readonly statsRowEl: HTMLDivElement;
  private readonly coatingStripEl: HTMLDivElement;
  private readonly actionWraps: readonly HTMLDivElement[];
  private readonly confirmBackdropEl: HTMLDivElement;
  private readonly confirmActionWraps: readonly HTMLDivElement[];
  private readonly callbacks: PauseUICallbacks;

  private openState = false;
  private confirmOpen = false;
  private focusedIndex = 0;
  private confirmFocusedIndex = 0;
  private listenersAttached = false;
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;

  constructor(container: HTMLElement, callbacks: PauseUICallbacks) {
    this.callbacks = callbacks;
    this.onKeyDownBound = this.handleKeyDown.bind(this);

    const cfg = GAME_CONFIG.pauseScreen;

    this.root = document.createElement('div');
    this.root.className = 'pause-screen-overlay hidden';
    this.root.dataset.hud = 'pause-overlay';
    this.root.innerHTML = `
      <!-- Subtle dark vignette framing the 3D showroom -->
      <div class="pause-vignette" aria-hidden="true"></div>

      <!-- Single Wide Soft Volumetric Spotlight Beam (driven live by PauseVisual 5s double-flicker) -->
      <div class="pause-spot-layer" aria-hidden="true">
        <div class="pause-spot-cone" data-pause="spot-cone"></div>
      </div>

      <!-- Tilted Cream Tank Nameplate aligned strictly on the 3D turntable axis -->
      <div class="pause-tank-plate" data-pause="tank-plate">
        ${cfg.tankDisplayName} · ${cfg.tankCode} · Xanh rừng
      </div>

      <!-- Full-Viewport Split Container pinning Left Header/Footer & Right Controls to outer edges -->
      <div class="pause-safe-container">
        <div class="pause-left-col">
          <!-- Top-Left Showroom Header -->
          <header class="pause-header">
            <h1 class="pause-title">TẠM DỪNG</h1>
            <div class="pause-title-rule" aria-hidden="true"></div>
            <p class="pause-subtitle" data-pause="subtitle">
              Trận đang dừng · 00:00 · ${cfg.currentStageName}
            </p>
          </header>

          <!-- Interactive 360-degree Turntable Drag Surface confined cleanly to the left column -->
          <div class="pause-drag-zone" data-pause="drag-zone" title="Giữ và kéo để xoay xe tăng 360°"></div>

          <!-- Bottom-Left Keycap Footer -->
          <footer class="pause-footer-hints">
            <span class="pause-hint-pair">
              <span class="pause-keycap-hint">ENTER</span>
              <span class="pause-hint-text">xác nhận</span>
            </span>
            <span class="pause-hint-pair">
              <span class="pause-keycap-hint">ESC</span>
              <span class="pause-hint-text">tiếp tục</span>
            </span>
          </footer>
        </div>

        <!-- Right Column: Owned Upgrades Panel + 4 Vertical Tactical Action Buttons -->
        <aside class="pause-right-column">
          <section class="pause-upgrades-shell" aria-label="Nâng cấp đã chọn">
            <div class="pause-upgrades-panel">
              <span class="pause-panel-accent" aria-hidden="true"></span>
              <h2 class="pause-panel-title">NÂNG CẤP ĐÃ CHỌN</h2>
              <div class="pause-branches-row" data-pause="branches-row"></div>
              <div class="pause-stats-row" data-pause="stats-row"></div>
              <div class="pause-coating-strip" data-pause="coating-strip"></div>
            </div>
          </section>

          <nav class="pause-actions-stack" aria-label="Menu tạm dừng">
            <div class="pause-btn-frame is-focused" data-pause-idx="0">
              ${renderTacticalButtonHTML({
                label: 'TIẾP TỤC',
                variant: 'basic',
                size: 'md',
                keycap: 'ESC',
                dataAttr: 'data-hud="pause-resume"',
                extraClass: 'pause-action-btn',
              })}
            </div>
            <div class="pause-btn-frame" data-pause-idx="1">
              ${renderTacticalButtonHTML({
                label: 'CÀI ĐẶT',
                variant: 'basic',
                size: 'md',
                keycap: 'S',
                dataAttr: 'data-hud="pause-settings"',
                extraClass: 'pause-action-btn',
              })}
            </div>
            <div class="pause-btn-frame" data-pause-idx="2">
              ${renderTacticalButtonHTML({
                label: 'SƠ ĐỒ LÕI',
                variant: 'basic',
                size: 'md',
                keycap: 'H',
                dataAttr: 'data-hud="pause-skilltree"',
                extraClass: 'pause-action-btn',
              })}
            </div>
            <div class="pause-btn-frame" data-pause-idx="3">
              ${renderTacticalButtonHTML({
                label: 'BỎ TRẬN...',
                variant: 'special',
                size: 'md',
                keycap: 'Q',
                dataAttr: 'data-hud="pause-menu"',
                extraClass: 'pause-action-btn',
              })}
            </div>
          </nav>
        </aside>
      </div>

      <!-- Abandon Match Confirmation Pop-up (matching Military-Steel Chamfered UI) -->
      <div
        class="pause-confirm-backdrop hidden"
        data-pause="confirm-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-confirm-title"
      >
        <div class="pause-confirm-shell" data-pause="confirm-dialog">
          <div class="pause-confirm-panel">
            <span class="pause-confirm-accent" aria-hidden="true"></span>
            <div class="pause-confirm-eyebrow">XÁC NHẬN RÚT LUI</div>
            <h2 class="pause-confirm-title" id="pause-confirm-title">
              BỎ TRẬN ĐẤU HIỆN TẠI?
            </h2>
            <div class="pause-confirm-rule" aria-hidden="true"></div>
            <p class="pause-confirm-desc">
              Tiến trình trận đấu, cấp độ và toàn bộ nâng cấp đã chọn trong lượt này sẽ không được lưu.
            </p>
            <div class="pause-confirm-actions">
              <div class="pause-btn-frame pause-confirm-btn-frame is-focused" data-pause-confirm-idx="0">
                ${renderTacticalButtonHTML({
                  label: 'QUAY LẠI',
                  variant: 'basic',
                  size: 'md',
                  keycap: 'ESC',
                  dataAttr: 'data-hud="pause-abandon-cancel"',
                  extraClass: 'pause-confirm-btn',
                })}
              </div>
              <div class="pause-btn-frame pause-confirm-btn-frame" data-pause-confirm-idx="1">
                ${renderTacticalButtonHTML({
                  label: 'BỎ TRẬN',
                  variant: 'special',
                  size: 'md',
                  keycap: 'Q',
                  dataAttr: 'data-hud="pause-abandon-confirm"',
                  extraClass: 'pause-confirm-btn',
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    // Apply data-driven single spotlight cone geometry from GAME_CONFIG
    const beam = cfg.spotlightBeam;
    this.root.style.setProperty('--pause-spot-top', `${beam.topOffsetVh}vh`);
    this.root.style.setProperty('--pause-spot-width', `${beam.widthVh}vh`);
    this.root.style.setProperty('--pause-spot-height', `${beam.heightVh}vh`);
    this.root.style.setProperty('--pause-spot-blur', `${beam.blurPx}px`);

    this.spotConeEl = this.query<HTMLDivElement>('[data-pause="spot-cone"]');
    this.dragZoneEl = this.query<HTMLDivElement>('[data-pause="drag-zone"]');
    this.subtitleEl = this.query<HTMLParagraphElement>('[data-pause="subtitle"]');
    this.tankPlateEl = this.query<HTMLDivElement>('[data-pause="tank-plate"]');
    this.branchesRowEl = this.query<HTMLDivElement>('[data-pause="branches-row"]');
    this.statsRowEl = this.query<HTMLDivElement>('[data-pause="stats-row"]');
    this.coatingStripEl = this.query<HTMLDivElement>('[data-pause="coating-strip"]');
    this.actionWraps = [0, 1, 2, 3].map((idx) =>
      this.query<HTMLDivElement>(`[data-pause-idx="${idx}"]`)
    );
    this.confirmBackdropEl = this.query<HTMLDivElement>('[data-pause="confirm-backdrop"]');
    this.confirmActionWraps = [0, 1].map((idx) =>
      this.query<HTMLDivElement>(`[data-pause-confirm-idx="${idx}"]`)
    );

    // Wire clicks & hover focus tracking
    this.actionWraps.forEach((wrap, idx) => {
      wrap.addEventListener('pointerenter', () => {
        if (this.openState && !this.confirmOpen && this.callbacks.canHandleInput()) {
          this.setFocusedIndex(idx);
        }
      });
      const btn = wrap.querySelector<HTMLButtonElement>('button');
      btn?.addEventListener('click', () => {
        if (this.confirmOpen) return;
        this.setFocusedIndex(idx);
        this.executeAction(idx);
      });
    });

    // Wire confirmation popup interactions
    this.confirmBackdropEl.addEventListener('click', (event) => {
      if (event.target === this.confirmBackdropEl && this.confirmOpen) {
        this.closeAbandonConfirm();
      }
    });
    this.confirmActionWraps.forEach((wrap, idx) => {
      wrap.addEventListener('pointerenter', () => {
        if (this.openState && this.confirmOpen && this.callbacks.canHandleInput()) {
          this.setConfirmFocusedIndex(idx);
        }
      });
      const btn = wrap.querySelector<HTMLButtonElement>('button');
      btn?.addEventListener('click', () => {
        if (!this.confirmOpen) return;
        this.setConfirmFocusedIndex(idx);
        this.executeConfirmAction(idx);
      });
    });
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`PauseUI element missing: ${selector}`);
    }
    return el;
  }

  /** Exposed so GameEngine binds PauseVisual's 360-degree drag strictly to the left turntable region */
  public getDragSurfaceElement(): HTMLElement {
    return this.dragZoneEl;
  }

  public show(snapshot: PauseSnapshot): void {
    const cfg = GAME_CONFIG.pauseScreen;
    this.openState = true;

    // 1. Header match time & stage name
    const timeStr = this.formatTime(snapshot.elapsedSeconds);
    const stageName = snapshot.stageName?.trim() || cfg.currentStageName;
    this.subtitleEl.textContent = `Trận đang dừng · ${timeStr} · ${stageName}`;

    // 2. Tilted cream nameplate `<TankName> · <Code> · <ColorName>`
    const colorName = cfg.colorDisplayNames[snapshot.tankColorId] ?? 'Rừng rậm';
    const displayName = snapshot.tankName?.trim() || cfg.tankDisplayName;
    const displayCode =
      typeof snapshot.tankNumber === 'number'
        ? SettingsManager.formatTankNumber(snapshot.tankNumber)
        : cfg.tankCode;
    this.tankPlateEl.textContent = `${displayName} · ${displayCode} · ${colorName}`;

    // 3. Align 2D volumetric spotlight & nameplate with projected 3D turntable anchor
    this.updateTurntableAnchor(snapshot.turntableAnchor);
    this.setSpotlightFlicker(1);

    // 4. Populate `NÂNG CẤP ĐÃ CHỌN` (3 main branches + owned secondary stats) + Active Coating / Visual Synergy strip
    this.renderOwnedUpgrades(snapshot.loadout);
    this.renderCoatingSynergyStrip(snapshot.matchModifiers);

    // 5. Reset any lingering confirmation modal & default focus to `TIẾP TỤC` (index 0)
    this.closeAbandonConfirm();
    this.setFocusedIndex(0);

    this.root.classList.remove('hidden');
    this.attachListeners();
  }

  public hide(): void {
    this.closeAbandonConfirm();
    this.openState = false;
    this.detachListeners();
    this.root.classList.add('hidden');
  }

  public get isAbandonConfirmOpen(): boolean {
    return this.openState && this.confirmOpen;
  }

  public openAbandonConfirm(): void {
    if (!this.openState) {
      return;
    }
    this.confirmOpen = true;
    this.setConfirmFocusedIndex(0);
    this.confirmBackdropEl.classList.remove('hidden');
  }

  public closeAbandonConfirm(): void {
    if (!this.confirmOpen && this.confirmBackdropEl.classList.contains('hidden')) {
      return;
    }
    this.confirmOpen = false;
    this.confirmBackdropEl.classList.add('hidden');
  }

  public updateTurntableAnchor(anchor: TurntableScreenAnchor): void {
    const xPct = (anchor.centerXNorm * 100).toFixed(2);
    const yPct = (anchor.centerYNorm * 100).toFixed(2);
    const plateYPct = (anchor.plateTopYNorm * 100).toFixed(2);
    this.root.style.setProperty('--pause-spot-x', `${xPct}%`);
    this.root.style.setProperty('--pause-spot-y', `${yPct}%`);
    this.root.style.setProperty('--pause-plate-y', `${plateYPct}%`);
  }

  /** Synchronized directly with PauseVisual's 3D SpotLight 5-second double-flicker */
  public setSpotlightFlicker(factor: number): void {
    const peak = GAME_CONFIG.pauseScreen.spotlightBeam.peakOpacity;
    const clamped = Math.max(0, Math.min(1, factor)) * peak;
    this.spotConeEl.style.opacity = clamped.toFixed(3);
  }

  private renderOwnedUpgrades(loadout: PlayerLoadoutSnapshot): void {
    // Row 1: 3 Main Module Branches in exact Figma order (`def`, `spd`, `atk`)
    this.branchesRowEl.innerHTML = PAUSE_BRANCH_ORDER.map((branch) => {
      const tiers = BRANCH_TIERS[branch];
      let level = 0;
      for (let i = 0; i < tiers.length; i++) {
        if (loadout.unlockedModules.has(tiers[i])) {
          level = i + 1;
        }
      }
      const iconId = BRANCH_TO_ICON_ID[branch];
      const meta = BRANCH_META[branch];
      const stateClass = level > 0 ? `is-owned is-tier-${level}` : 'is-unowned';

      return `
        <div class="pause-branch-slot ${stateClass}" title="${meta.name} · Bậc ${level}">
          <div class="pause-branch-box">
            ${renderIconHTML(iconId, { size: 32, color: '#ffffff' })}
          </div>
          <span class="pause-branch-badge">${level}</span>
        </div>
      `;
    }).join('');

    // Row 2: Owned Secondary Stat Upgrades
    const ownedStats = loadout.synergy.breakthroughs.filter(
      (bt) => bt.currentStatLevel > 0
    );

    if (ownedStats.length === 0) {
      this.statsRowEl.innerHTML = '';
      this.statsRowEl.classList.add('is-empty');
      return;
    }

    this.statsRowEl.classList.remove('is-empty');
    this.statsRowEl.innerHTML = ownedStats
      .map((bt) => {
        const iconId = STAT_LINE_TO_ICON_ID[bt.def.statLine];
        const tier = Math.min(3, Math.max(1, bt.currentStatLevel));
        const label = `${ICON_MANIFEST[iconId].name} (${bt.currentStatLevel}/${bt.maxStatLevel})`;
        const tierTag =
          bt.currentStatLevel > 1
            ? `<span class="pause-stat-lv">${bt.currentStatLevel}</span>`
            : '';

        return `
          <div class="pause-stat-chip is-tier-${tier}" title="${label}">
            ${renderIconHTML(iconId, { size: 18, color: '#ffffff' })}
            ${tierTag}
          </div>
        `;
      })
      .join('');
  }

  private renderCoatingSynergyStrip(mods?: MatchModifiers): void {
    if (!mods) {
      this.coatingStripEl.classList.add('hidden');
      this.coatingStripEl.innerHTML = '';
      return;
    }
    this.coatingStripEl.classList.remove('hidden');
    this.coatingStripEl.style.setProperty('--pause-syn-accent', mods.synergy.accentColor);
    this.coatingStripEl.style.setProperty('--pause-syn-bg', mods.synergy.accentBg);
    this.coatingStripEl.innerHTML = `
      <div class="pause-coating-top">
        <span class="pause-coating-name">${mods.passive.coatingName.toLocaleUpperCase('vi-VN')}</span>
        <span class="pause-coating-dot" aria-hidden="true">·</span>
        <span class="pause-synergy-tag">[${mods.synergy.label}]</span>
      </div>
      <div class="pause-coating-sub">${mods.passive.shortDesc}</div>
    `;
  }

  private setFocusedIndex(index: number): void {
    const count = this.actionWraps.length;
    this.focusedIndex = ((index % count) + count) % count;
    for (let i = 0; i < count; i++) {
      this.actionWraps[i].classList.toggle('is-focused', i === this.focusedIndex);
    }
  }

  private setConfirmFocusedIndex(index: number): void {
    const count = this.confirmActionWraps.length;
    this.confirmFocusedIndex = ((index % count) + count) % count;
    for (let i = 0; i < count; i++) {
      this.confirmActionWraps[i].classList.toggle(
        'is-focused',
        i === this.confirmFocusedIndex
      );
    }
  }

  private executeConfirmAction(index: number): void {
    if (!this.openState || !this.confirmOpen) {
      return;
    }
    if (index === 0) {
      this.closeAbandonConfirm();
    } else {
      this.closeAbandonConfirm();
      this.callbacks.onReturnToMenu();
    }
  }

  private executeAction(index: number): void {
    if (!this.openState) {
      return;
    }
    switch (index) {
      case 0:
        this.callbacks.onResume();
        break;
      case 1:
        this.callbacks.onOpenSettings();
        break;
      case 2:
        this.callbacks.onOpenSkillTree();
        break;
      case 3:
        this.openAbandonConfirm();
        break;
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.openState || !this.callbacks.canHandleInput()) {
      return;
    }
    if (
      event.repeat &&
      (event.code === 'Enter' ||
        event.code === 'NumpadEnter' ||
        event.code === 'Escape' ||
        event.code === 'KeyS' ||
        event.code === 'KeyH' ||
        event.code === 'KeyQ')
    ) {
      return;
    }

    if (this.confirmOpen) {
      switch (event.code) {
        case 'Escape':
          event.preventDefault();
          event.stopPropagation();
          this.closeAbandonConfirm();
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          event.preventDefault();
          event.stopPropagation();
          this.setConfirmFocusedIndex(this.confirmFocusedIndex - 1);
          break;
        case 'ArrowRight':
        case 'ArrowDown':
          event.preventDefault();
          event.stopPropagation();
          this.setConfirmFocusedIndex(this.confirmFocusedIndex + 1);
          break;
        case 'Enter':
        case 'NumpadEnter':
          event.preventDefault();
          event.stopPropagation();
          this.executeConfirmAction(this.confirmFocusedIndex);
          break;
        case 'KeyQ':
          event.preventDefault();
          event.stopPropagation();
          this.setConfirmFocusedIndex(1);
          this.executeConfirmAction(1);
          break;
        default:
          break;
      }
      return;
    }

    switch (event.code) {
      case 'ArrowUp':
        event.preventDefault();
        event.stopPropagation();
        this.setFocusedIndex(this.focusedIndex - 1);
        break;
      case 'ArrowDown':
        event.preventDefault();
        event.stopPropagation();
        this.setFocusedIndex(this.focusedIndex + 1);
        break;
      case 'Enter':
      case 'NumpadEnter':
        event.preventDefault();
        event.stopPropagation();
        this.executeAction(this.focusedIndex);
        break;
      case 'KeyS':
        event.preventDefault();
        event.stopPropagation();
        this.setFocusedIndex(1);
        this.executeAction(1);
        break;
      case 'KeyH':
        event.preventDefault();
        event.stopPropagation();
        this.setFocusedIndex(2);
        this.executeAction(2);
        break;
      case 'KeyQ':
        event.preventDefault();
        event.stopPropagation();
        this.setFocusedIndex(3);
        this.executeAction(3);
        break;
      default:
        break;
    }
  }

  private attachListeners(): void {
    if (this.listenersAttached) {
      return;
    }
    this.listenersAttached = true;
    window.addEventListener('keydown', this.onKeyDownBound, true);
  }

  private detachListeners(): void {
    if (!this.listenersAttached) {
      return;
    }
    this.listenersAttached = false;
    window.removeEventListener('keydown', this.onKeyDownBound, true);
  }

  private formatTime(totalSeconds: number): string {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(clamped / 60);
    const seconds = clamped % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  public dispose(): void {
    this.hide();
    this.root.remove();
  }
}
