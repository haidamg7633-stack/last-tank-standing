import type { MapId } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  KEY_ACTION_LIST,
  SettingsManager,
  type GameSettings,
  type KeyAction,
} from '../core/SettingsManager';
import { renderTacticalButtonHTML } from './TacticalButton';

export type SettingsTabId = 'audio' | 'graphics' | 'controls' | 'accessibility';

export interface SettingsContextInfo {
  readonly mapId: MapId;
  readonly mapDisplayName: string;
  readonly unitBadgeCode: string;
}

export interface SettingsUICallbacks {
  onKeyCaptureChange: (isCapturing: boolean) => void;
  onSaved?: () => void;
  onClose?: () => void;
  onResetOnboarding?: () => void;
}

interface SegmentedSliderConfig {
  readonly key: string;
  readonly label: string;
  readonly variant: 'blue' | 'purple';
  readonly min: number;
  readonly max: number;
  readonly getValue: (s: GameSettings) => number;
  readonly setValue: (pct: number) => void;
}

const SEGMENTS_COUNT = GAME_CONFIG.defaultSettings.sliderSegments;

/**
 * Fullscreen Tactical Hangar Settings Screen (`cài đặt.jpg`):
 * - Industrial dark hangar backdrop with steel pillars, overhead light cones, and vertical cyan LED strips.
 * - Top-left `CÀI ĐẶT` title + glowing sky-blue horizontal underline.
 * - Left column (~28%): 4 chamfered category tabs (`ÂM THANH [1]`, `HÌNH ẢNH [2]`, `ĐIỀU KHIỂN [3]`, `TRỢ NĂNG [4]`)
 *   with active white chamfered outline + Tank Profile Card (hexagon unit badge + dynamic tank name/number/map).
 * - Right column (~68%): 2 stacked chamfered steel panels with `#7fa6c9` inner-left vertical accent line,
 *   interactive 24-segment sliders (click + drag), and teal/dark square `BẬT / TẮT` toggles.
 * - Bottom bar: `QUAY LẠI [ESC]` (revert unsaved & close), `ĐẶT LẠI [R]` (defaults), `LƯU [ENTER]` (persist & close).
 */
export class SettingsUI {
  private readonly root: HTMLDivElement;
  private readonly settingsManager: SettingsManager;
  private readonly callbacks: SettingsUICallbacks;

  private readonly tabFrames: Record<SettingsTabId, HTMLDivElement>;
  private readonly rightColEl: HTMLDivElement;
  private readonly badgeCodeEl: HTMLSpanElement;
  private readonly profileNameEl: HTMLDivElement;
  private readonly profileSubEl: HTMLDivElement;

  private openState = false;
  private activeTab: SettingsTabId = 'audio';
  private snapshotBeforeOpen: GameSettings | null = null;
  private resetOnboardingFeedbackTimerId: number | null = null;
  private capturingAction: KeyAction | null = null;
  private contextInfo: SettingsContextInfo = {
    mapId: 'rung-ram',
    mapDisplayName: 'Rừng rậm',
    unitBadgeCode: 'MT',
  };

  private readonly unsubSettings: () => void;
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onCaptureKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onFullscreenChangeBound: () => void;
  private listenersAttached = false;

  constructor(
    container: HTMLElement,
    settingsManager: SettingsManager,
    callbacks: SettingsUICallbacks
  ) {
    this.settingsManager = settingsManager;
    this.callbacks = callbacks;
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onCaptureKeyDownBound = this.handleKeyCapture.bind(this);
    this.onFullscreenChangeBound = () => {
      if (this.openState && this.activeTab === 'graphics') {
        this.syncFullscreenToggleDom();
      }
    };

    const ledStripHtml = Array.from({ length: 12 }, (_, idx) => {
      const lit = idx % 2 === 0 ? 'is-lit' : 'is-dim';
      return `<span class="stg-led-dot ${lit}"></span>`;
    }).join('');

    this.root = document.createElement('div');
    this.root.className = 'stg-overlay hidden';
    this.root.dataset.hud = 'settings-overlay';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'stg-main-title');
    this.root.innerHTML = `
      <!-- Industrial Hangar Backdrop: steel structure, overhead lights, bottom vignette, side LED columns -->
      <div class="stg-hangar-bg" aria-hidden="true">
        <div class="stg-hangar-pillars"></div>
        <div class="stg-ceiling-bar">
          <span class="stg-ceiling-lamp"></span>
          <span class="stg-ceiling-lamp"></span>
          <span class="stg-ceiling-lamp"></span>
        </div>
        <div class="stg-hangar-vignette"></div>
        <div class="stg-led-col stg-led-col-left">${ledStripHtml}</div>
        <div class="stg-led-col stg-led-col-right">${ledStripHtml}</div>
      </div>

      <div class="stg-safe-shell">
        <!-- Top-Left Title -->
        <header class="stg-header">
          <h1 class="stg-title" id="stg-main-title">CÀI ĐẶT</h1>
          <div class="stg-title-rule" aria-hidden="true"></div>
        </header>

        <!-- Asymmetric 2-Column Main Content (~28% Left / ~68% Right) -->
        <div class="stg-main-grid">
          <aside class="stg-left-col" aria-label="Danh mục cài đặt">
            <nav class="stg-tab-stack">
              <div class="stg-tab-frame is-active" data-stg-tab="audio">
                ${renderTacticalButtonHTML({
                  label: 'ÂM THANH',
                  variant: 'basic',
                  size: 'md',
                  keycap: '1',
                  dataAttr: 'data-stg-tab-btn="audio"',
                  extraClass: 'stg-tac-btn',
                })}
              </div>
              <div class="stg-tab-frame" data-stg-tab="graphics">
                ${renderTacticalButtonHTML({
                  label: 'HÌNH ẢNH',
                  variant: 'basic',
                  size: 'md',
                  keycap: '2',
                  dataAttr: 'data-stg-tab-btn="graphics"',
                  extraClass: 'stg-tac-btn',
                })}
              </div>
              <div class="stg-tab-frame" data-stg-tab="controls">
                ${renderTacticalButtonHTML({
                  label: 'ĐIỀU KHIỂN',
                  variant: 'basic',
                  size: 'md',
                  keycap: '3',
                  dataAttr: 'data-stg-tab-btn="controls"',
                  extraClass: 'stg-tac-btn',
                })}
              </div>
              <div class="stg-tab-frame" data-stg-tab="accessibility">
                ${renderTacticalButtonHTML({
                  label: 'TRỢ NĂNG',
                  variant: 'basic',
                  size: 'md',
                  keycap: '4',
                  dataAttr: 'data-stg-tab-btn="accessibility"',
                  extraClass: 'stg-tac-btn',
                })}
              </div>
            </nav>

            <!-- Bottom-Left Tank Profile Card (aligned strictly with 4 tabs above) -->
            <section class="stg-panel-shell stg-profile-shell" aria-label="Hồ sơ xe tăng">
              <div class="stg-panel-body stg-profile-body">
                <span class="stg-panel-accent" aria-hidden="true"></span>
                <div class="stg-hex-badge" aria-hidden="true">
                  <svg class="stg-hex-svg" viewBox="0 0 64 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <polygon
                      points="32,3 60,19 60,53 32,69 4,53 4,19"
                      fill="#141a22"
                      stroke="#60758c"
                      stroke-width="2.4"
                    />
                    <polygon
                      points="32,8 55,21.5 55,50.5 32,64 9,50.5 9,21.5"
                      fill="#1a222c"
                      stroke="#324152"
                      stroke-width="1.5"
                    />
                  </svg>
                  <span class="stg-hex-code" data-stg="badge-code">MT</span>
                </div>
                <div class="stg-profile-meta">
                  <div class="stg-profile-name" data-stg="profile-name">RÙA THÉP</div>
                  <div class="stg-profile-sub" data-stg="profile-sub">07 · Rừng rậm</div>
                </div>
              </div>
            </section>
          </aside>

          <!-- Right Column: 2 Stacked Chamfered Metallic Content Panels -->
          <main class="stg-right-col" data-stg="right-col"></main>
        </div>

        <!-- Bottom Action Bar: Left (QUAY LẠI) - Center (ĐẶT LẠI) - Right (LƯU) -->
        <footer class="stg-footer-bar">
          <div class="stg-footer-btn-wrap">
            ${renderTacticalButtonHTML({
              label: 'QUAY LẠI',
              variant: 'basic',
              size: 'md',
              keycap: 'ESC',
              dataAttr: 'data-stg-action="back"',
              extraClass: 'stg-tac-btn stg-footer-btn',
            })}
          </div>
          <div class="stg-footer-btn-wrap">
            ${renderTacticalButtonHTML({
              label: 'ĐẶT LẠI',
              variant: 'basic',
              size: 'md',
              keycap: 'R',
              dataAttr: 'data-stg-action="reset"',
              extraClass: 'stg-tac-btn stg-footer-btn',
            })}
          </div>
          <div class="stg-footer-btn-wrap">
            ${renderTacticalButtonHTML({
              label: 'LƯU',
              variant: 'basic',
              size: 'md',
              keycap: 'ENTER',
              dataAttr: 'data-stg-action="save"',
              extraClass: 'stg-tac-btn stg-footer-btn',
            })}
          </div>
        </footer>
      </div>
    `;

    container.appendChild(this.root);

    this.tabFrames = {
      audio: this.query<HTMLDivElement>('[data-stg-tab="audio"]'),
      graphics: this.query<HTMLDivElement>('[data-stg-tab="graphics"]'),
      controls: this.query<HTMLDivElement>('[data-stg-tab="controls"]'),
      accessibility: this.query<HTMLDivElement>('[data-stg-tab="accessibility"]'),
    };
    this.rightColEl = this.query<HTMLDivElement>('[data-stg="right-col"]');
    this.badgeCodeEl = this.query<HTMLSpanElement>('[data-stg="badge-code"]');
    this.profileNameEl = this.query<HTMLDivElement>('[data-stg="profile-name"]');
    this.profileSubEl = this.query<HTMLDivElement>('[data-stg="profile-sub"]');

    // Wire 4 category tabs
    (['audio', 'graphics', 'controls', 'accessibility'] as const).forEach((tabId) => {
      const btn = this.query<HTMLButtonElement>(`[data-stg-tab-btn="${tabId}"]`);
      btn.addEventListener('click', () => {
        this.selectTab(tabId);
      });
    });

    // Wire 3 footer buttons
    this.query<HTMLButtonElement>('[data-stg-action="back"]').addEventListener(
      'click',
      () => this.cancelAndClose()
    );
    this.query<HTMLButtonElement>('[data-stg-action="reset"]').addEventListener(
      'click',
      () => this.handleResetDefaults()
    );
    this.query<HTMLButtonElement>('[data-stg-action="save"]').addEventListener(
      'click',
      () => this.saveAndClose()
    );

    this.unsubSettings = this.settingsManager.onChange((settings) => {
      if (this.openState) {
        this.syncProfileCard(settings);
        this.syncRightPanelsValues(settings);
      }
    });

    document.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
    document.addEventListener(
      'webkitfullscreenchange',
      this.onFullscreenChangeBound
    );
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`SettingsUI element missing: ${selector}`);
    }
    return el;
  }

  public get isOpen(): boolean {
    return this.openState;
  }

  public get isCapturingKey(): boolean {
    return this.capturingAction !== null;
  }

  public setContextInfo(info: Partial<SettingsContextInfo>): void {
    this.contextInfo = {
      mapId: info.mapId ?? this.contextInfo.mapId,
      mapDisplayName: info.mapDisplayName ?? this.contextInfo.mapDisplayName,
      unitBadgeCode: info.unitBadgeCode ?? this.contextInfo.unitBadgeCode,
    };
    if (this.openState) {
      this.syncProfileCard(this.settingsManager.getSettings());
    }
  }

  public open(initialTab: SettingsTabId = 'audio'): void {
    this.snapshotBeforeOpen = this.settingsManager.getSettings();
    this.openState = true;
    this.activeTab = initialTab;
    this.cancelKeyCapture();
    this.syncProfileCard(this.snapshotBeforeOpen);
    this.updateTabFramesVisual();
    this.renderActiveTabContent(this.snapshotBeforeOpen);
    this.root.classList.remove('hidden');
    this.attachListeners();
  }

  /** Reverts unsaved changes back to the snapshot captured when opening, then closes */
  public cancelAndClose(): void {
    if (!this.openState && this.root.classList.contains('hidden')) {
      return;
    }
    this.cancelKeyCapture();
    if (this.snapshotBeforeOpen) {
      this.settingsManager.restoreSnapshot(this.snapshotBeforeOpen, false);
      this.snapshotBeforeOpen = null;
    }
    this.openState = false;
    this.detachListeners();
    this.root.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  /** Persists current settings into localStorage, plays confirmation cue, and closes */
  public saveAndClose(): void {
    if (!this.openState) {
      return;
    }
    this.cancelKeyCapture();
    this.settingsManager.persistCurrentSettings();
    this.snapshotBeforeOpen = null;
    this.openState = false;
    this.detachListeners();
    this.root.classList.add('hidden');
    this.callbacks.onSaved?.();
    this.callbacks.onClose?.();
  }

  /** Silent programmatic close (e.g. during scene transition) without losing persisted data */
  public forceClose(): void {
    if (!this.openState && this.root.classList.contains('hidden')) {
      return;
    }
    this.cancelKeyCapture();
    if (this.snapshotBeforeOpen) {
      this.settingsManager.restoreSnapshot(this.snapshotBeforeOpen, false);
      this.snapshotBeforeOpen = null;
    }
    this.openState = false;
    this.detachListeners();
    this.root.classList.add('hidden');
  }

  private handleResetDefaults(): void {
    this.cancelKeyCapture();
    this.settingsManager.resetDefaults(false);
    this.renderActiveTabContent(this.settingsManager.getSettings());
  }

  private selectTab(tabId: SettingsTabId): void {
    this.cancelKeyCapture();
    if (this.activeTab === tabId) {
      return;
    }
    this.activeTab = tabId;
    this.updateTabFramesVisual();
    this.renderActiveTabContent(this.settingsManager.getSettings());
  }

  private updateTabFramesVisual(): void {
    (['audio', 'graphics', 'controls', 'accessibility'] as const).forEach((id) => {
      this.tabFrames[id].classList.toggle('is-active', id === this.activeTab);
    });
  }

  private syncProfileCard(settings: GameSettings): void {
    this.badgeCodeEl.textContent = this.contextInfo.unitBadgeCode;
    this.profileNameEl.textContent = settings.tankName;
    const numStr = SettingsManager.formatTankNumber(settings.tankNumber);
    this.profileSubEl.textContent = `${numStr} · ${this.contextInfo.mapDisplayName}`;
  }

  private renderActiveTabContent(settings: GameSettings): void {
    if (this.activeTab === 'audio') {
      this.renderAudioTab(settings);
    } else if (this.activeTab === 'graphics') {
      this.renderGraphicsTab(settings);
    } else if (this.activeTab === 'controls') {
      this.renderControlsTab(settings);
    } else {
      this.renderAccessibilityTab(settings);
    }
  }

  private renderAudioTab(settings: GameSettings): void {
    const sliders: SegmentedSliderConfig[] = [
      {
        key: 'master',
        label: 'Âm lượng tổng',
        variant: 'blue',
        min: 0,
        max: 100,
        getValue: (s) => Math.round(s.audio.masterVolume * 100),
        setValue: (pct) => {
          if (pct > 0 && this.settingsManager.getSettings().audio.muted) {
            this.settingsManager.setMuted(false, false);
          }
          this.settingsManager.setMasterVolume(pct / 100, false);
        },
      },
      {
        key: 'music',
        label: 'Nhạc nền',
        variant: 'blue',
        min: 0,
        max: 100,
        getValue: (s) => Math.round(s.audio.musicVolume * 100),
        setValue: (pct) => this.settingsManager.setMusicVolume(pct / 100, false),
      },
      {
        key: 'sfx',
        label: 'Hiệu ứng',
        variant: 'blue',
        min: 0,
        max: 100,
        getValue: (s) => Math.round(s.audio.sfxVolume * 100),
        setValue: (pct) => this.settingsManager.setSfxVolume(pct / 100, false),
      },
      {
        key: 'aura',
        label: 'Thông báo hệ thống AURA',
        variant: 'purple',
        min: 0,
        max: 100,
        getValue: (s) => Math.round(s.audio.auraVolume * 100),
        setValue: (pct) => this.settingsManager.setAuraVolume(pct / 100, false),
      },
    ];

    this.rightColEl.innerHTML = `
      <section class="stg-panel-shell stg-panel-top">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">ÂM LƯỢNG</h2>
          </div>
          <div class="stg-sliders-list">
            ${sliders.map((cfg) => this.buildSliderRowMarkup(cfg, settings)).join('')}
          </div>
        </div>
      </section>

      <section class="stg-panel-shell stg-panel-bottom">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">ÂM THANH PHỤ TRỢ</h2>
            <span class="stg-panel-note">Thay đổi áp dụng ngay.</span>
          </div>
          <div class="stg-toggles-list">
            ${this.buildToggleRowMarkup(
              'subtitles',
              'Hiện phụ đề cho tiếng động quan trọng',
              settings.audio.soundSubtitles
            )}
            ${this.buildToggleRowMarkup(
              'mute-min',
              'Tắt tiếng khi thu nhỏ cửa sổ',
              settings.audio.muteOnMinimize
            )}
          </div>
        </div>
      </section>
    `;

    this.bindSegmentedSliders(sliders);
    this.bindToggleButton('subtitles', () => {
      const cur = this.settingsManager.getSettings().audio.soundSubtitles;
      this.settingsManager.setSoundSubtitles(!cur, false);
    });
    this.bindToggleButton('mute-min', () => {
      const cur = this.settingsManager.getSettings().audio.muteOnMinimize;
      this.settingsManager.setMuteOnMinimize(!cur, false);
    });
  }

  private renderGraphicsTab(settings: GameSettings): void {
    const sliders: SegmentedSliderConfig[] = [
      {
        key: 'vfx-intensity',
        label: 'Cường độ hiệu ứng chiến trường',
        variant: 'blue',
        min: 0,
        max: 100,
        getValue: (s) => Math.round(s.graphics.effectsIntensity * 100),
        setValue: (pct) => this.settingsManager.setEffectsIntensity(pct / 100, false),
      },
      {
        key: 'hud-bright',
        label: 'Độ rõ giao diện HUD',
        variant: 'blue',
        min: 50,
        max: 100,
        getValue: (s) => Math.round(s.graphics.hudBrightness * 100),
        setValue: (pct) => this.settingsManager.setHudBrightness(pct / 100, false),
      },
    ];

    this.rightColEl.innerHTML = `
      <section class="stg-panel-shell stg-panel-top">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">HIỂN THỊ &amp; HIỆU ỨNG</h2>
          </div>
          <div class="stg-sliders-list">
            ${sliders.map((cfg) => this.buildSliderRowMarkup(cfg, settings)).join('')}
          </div>
        </div>
      </section>

      <section class="stg-panel-shell stg-panel-bottom">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">TÙY CHỌN HÌNH ẢNH</h2>
            <span class="stg-panel-note">Thay đổi áp dụng ngay.</span>
          </div>
          <div class="stg-toggles-list">
            ${this.buildToggleRowMarkup(
              'fullscreen',
              'Toàn màn hình',
              this.isFullscreenActive()
            )}
            ${this.buildToggleRowMarkup(
              'screen-shake',
              'Rung màn hình khi nổ &amp; trúng đòn',
              settings.graphics.screenShake
            )}
            ${this.buildToggleRowMarkup(
              'show-fps',
              'Hiển thị bộ đếm khung hình (FPS)',
              settings.graphics.showFps
            )}
          </div>
        </div>
      </section>
    `;

    this.bindSegmentedSliders(sliders);
    this.syncFullscreenToggleDom();
    this.bindToggleButton('fullscreen', () => {
      this.toggleFullscreen();
    });
    this.bindToggleButton('screen-shake', () => {
      const cur = this.settingsManager.getSettings().graphics.screenShake;
      this.settingsManager.setScreenShake(!cur, false);
    });
    this.bindToggleButton('show-fps', () => {
      const cur = this.settingsManager.getSettings().graphics.showFps;
      this.settingsManager.setShowFps(!cur, false);
    });
  }

  private renderControlsTab(settings: GameSettings): void {
    const keyRowsHtml = KEY_ACTION_LIST.map((item) => {
      const isCapturing = this.capturingAction === item.action;
      const keyLabel = isCapturing
        ? 'NHẤN PHÍM...'
        : SettingsManager.formatKeyCode(settings.keybindings[item.action]);
      return `
        <div class="stg-key-row">
          <span class="stg-row-label">${item.label}</span>
          <button
            class="stg-key-btn ${isCapturing ? 'is-capturing' : ''}"
            data-stg-key-action="${item.action}"
            type="button"
          >${keyLabel}</button>
        </div>
      `;
    }).join('');

    this.rightColEl.innerHTML = `
      <section class="stg-panel-shell stg-panel-top">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">PHÍM TẮT CHIẾN ĐẤU</h2>
            <span class="stg-panel-note">Click vào ô phím để thay đổi.</span>
          </div>
          <div class="stg-keybinds-grid">
            ${keyRowsHtml}
          </div>
        </div>
      </section>

      <section class="stg-panel-shell stg-panel-bottom">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">HỖ TRỢ ĐIỀU KHIỂN</h2>
            <span class="stg-panel-note">Thay đổi áp dụng ngay.</span>
          </div>
          <p class="stg-info-copy">
            Tháp pháo xe tăng tự động khóa mục tiêu và khai hỏa vào kẻ địch gần nhất trong tầm bắn.
            Nhấn <strong>ĐẶT LẠI [R]</strong> bất kỳ lúc nào để khôi phục bộ phím mặc định.
          </p>
        </div>
      </section>
    `;

    KEY_ACTION_LIST.forEach((item) => {
      const btn = this.rightColEl.querySelector<HTMLButtonElement>(
        `[data-stg-key-action="${item.action}"]`
      );
      btn?.addEventListener('click', () => {
        if (this.capturingAction === item.action) {
          this.cancelKeyCapture();
        } else {
          this.startKeyCapture(item.action);
        }
      });
    });
  }

  private renderAccessibilityTab(settings: GameSettings): void {
    const sliders: SegmentedSliderConfig[] = [
      {
        key: 'aoe-clarity',
        label: 'Độ rõ vòng cảnh báo AOE nguy hiểm',
        variant: 'purple',
        min: 50,
        max: 100,
        getValue: (s) => Math.round(s.accessibility.aoeClarity * 100),
        setValue: (pct) => this.settingsManager.setAoeClarity(pct / 100, false),
      },
    ];

    this.rightColEl.innerHTML = `
      <section class="stg-panel-shell stg-panel-top">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">CẢNH BÁO &amp; TƯƠNG PHẢN</h2>
          </div>
          <div class="stg-sliders-list">
            ${sliders.map((cfg) => this.buildSliderRowMarkup(cfg, settings)).join('')}
          </div>
        </div>
      </section>

      <section class="stg-panel-shell stg-panel-bottom">
        <div class="stg-panel-body">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head">
            <h2 class="stg-panel-title">HỖ TRỢ THỊ GIÁC &amp; ÂM THANH</h2>
            <span class="stg-panel-note">Thay đổi áp dụng ngay.</span>
          </div>
          <div class="stg-toggles-list">
            ${this.buildToggleRowMarkup(
              'subtitles-acc',
              'Hiện phụ đề cho tiếng động quan trọng',
              settings.audio.soundSubtitles
            )}
            ${this.buildToggleRowMarkup(
              'reduced-flash',
              'Giảm chớp sáng màn hình khi chuyển cảnh &amp; Boss',
              settings.accessibility.reducedFlash
            )}
            <div class="stg-toggle-row">
              <span class="stg-row-label">Đặt lại hướng dẫn lần đầu</span>
              <button
                class="stg-toggle-btn is-off"
                data-stg-action="reset-onboarding"
                type="button"
              >
                ĐẶT LẠI
              </button>
            </div>
          </div>
        </div>
      </section>
    `;

    this.bindSegmentedSliders(sliders);
    this.bindToggleButton('subtitles-acc', () => {
      const cur = this.settingsManager.getSettings().audio.soundSubtitles;
      this.settingsManager.setSoundSubtitles(!cur, false);
    });
    this.bindToggleButton('reduced-flash', () => {
      const cur = this.settingsManager.getSettings().accessibility.reducedFlash;
      this.settingsManager.setReducedFlash(!cur, false);
    });
    const resetOnboardingBtn = this.rightColEl.querySelector<HTMLButtonElement>(
      '[data-stg-action="reset-onboarding"]'
    );
    resetOnboardingBtn?.addEventListener('click', () => {
      this.callbacks.onResetOnboarding?.();
      if (this.resetOnboardingFeedbackTimerId !== null) {
        window.clearTimeout(this.resetOnboardingFeedbackTimerId);
      }
      resetOnboardingBtn.classList.remove('is-off');
      resetOnboardingBtn.classList.add('is-on');
      resetOnboardingBtn.textContent = 'ĐÃ ĐẶT LẠI';
      this.resetOnboardingFeedbackTimerId = window.setTimeout(() => {
        this.resetOnboardingFeedbackTimerId = null;
        if (resetOnboardingBtn.isConnected) {
          resetOnboardingBtn.classList.remove('is-on');
          resetOnboardingBtn.classList.add('is-off');
          resetOnboardingBtn.textContent = 'ĐẶT LẠI';
        }
      }, 1800);
    });
  }

  private buildSliderRowMarkup(
    cfg: SegmentedSliderConfig,
    settings: GameSettings
  ): string {
    const val = Math.max(cfg.min, Math.min(cfg.max, cfg.getValue(settings)));
    const litCount = Math.round((val / 100) * SEGMENTS_COUNT);
    const barsHtml = Array.from({ length: SEGMENTS_COUNT }, (_, idx) => {
      const isLit = idx < litCount;
      return `<span class="stg-seg-bar ${isLit ? 'is-lit' : ''}" data-seg-idx="${idx}"></span>`;
    }).join('');

    return `
      <div class="stg-slider-row" data-stg-slider="${cfg.key}" data-variant="${cfg.variant}">
        <div class="stg-slider-header">
          <span class="stg-row-label">${cfg.label}</span>
          <span class="stg-slider-val" data-stg-slider-val="${cfg.key}">${val}</span>
        </div>
        <div
          class="stg-seg-track"
          data-stg-track="${cfg.key}"
          role="slider"
          aria-label="${cfg.label}"
          aria-valuemin="${cfg.min}"
          aria-valuemax="${cfg.max}"
          aria-valuenow="${val}"
          tabindex="0"
        >
          ${barsHtml}
        </div>
      </div>
    `;
  }

  private buildToggleRowMarkup(
    key: string,
    label: string,
    enabled: boolean
  ): string {
    return `
      <div class="stg-toggle-row">
        <span class="stg-row-label">${label}</span>
        <button
          class="stg-toggle-btn ${enabled ? 'is-on' : 'is-off'}"
          data-stg-toggle="${key}"
          type="button"
          aria-pressed="${enabled}"
        >
          ${enabled ? 'BẬT' : 'TẮT'}
        </button>
      </div>
    `;
  }

  private bindSegmentedSliders(sliders: readonly SegmentedSliderConfig[]): void {
    sliders.forEach((cfg) => {
      const track = this.rightColEl.querySelector<HTMLDivElement>(
        `[data-stg-track="${cfg.key}"]`
      );
      if (!track) {
        return;
      }

      const updateFromClientX = (clientX: number): void => {
        const rect = track.getBoundingClientRect();
        if (rect.width <= 0) {
          return;
        }
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const rawPct = Math.round(ratio * 100);
        const clamped = Math.max(cfg.min, Math.min(cfg.max, rawPct));
        cfg.setValue(clamped);
      };

      track.addEventListener('pointerdown', (event: PointerEvent) => {
        if (event.button !== 0) {
          return;
        }
        event.preventDefault();
        track.setPointerCapture(event.pointerId);
        updateFromClientX(event.clientX);
      });

      track.addEventListener('pointermove', (event: PointerEvent) => {
        if (!track.hasPointerCapture(event.pointerId)) {
          return;
        }
        updateFromClientX(event.clientX);
      });

      track.addEventListener('pointerup', (event: PointerEvent) => {
        if (track.hasPointerCapture(event.pointerId)) {
          track.releasePointerCapture(event.pointerId);
        }
      });

      track.addEventListener('keydown', (event: KeyboardEvent) => {
        const cur = cfg.getValue(this.settingsManager.getSettings());
        if (event.code === 'ArrowLeft') {
          event.preventDefault();
          event.stopPropagation();
          cfg.setValue(Math.max(cfg.min, cur - 5));
        } else if (event.code === 'ArrowRight') {
          event.preventDefault();
          event.stopPropagation();
          cfg.setValue(Math.min(cfg.max, cur + 5));
        }
      });
    });
  }

  private bindToggleButton(key: string, onToggle: () => void): void {
    const btn = this.rightColEl.querySelector<HTMLButtonElement>(
      `[data-stg-toggle="${key}"]`
    );
    btn?.addEventListener('click', onToggle);
  }

  private syncRightPanelsValues(settings: GameSettings): void {
    if (this.activeTab === 'controls') {
      this.renderControlsTab(settings);
      return;
    }

    const updateSliderDom = (key: string, pct: number): void => {
      const valEl = this.rightColEl.querySelector<HTMLSpanElement>(
        `[data-stg-slider-val="${key}"]`
      );
      const trackEl = this.rightColEl.querySelector<HTMLDivElement>(
        `[data-stg-track="${key}"]`
      );
      if (valEl) {
        valEl.textContent = String(pct);
      }
      if (trackEl) {
        trackEl.setAttribute('aria-valuenow', String(pct));
        const litCount = Math.round((pct / 100) * SEGMENTS_COUNT);
        const bars = trackEl.children;
        for (let i = 0; i < bars.length; i++) {
          bars[i].classList.toggle('is-lit', i < litCount);
        }
      }
    };

    const updateToggleDom = (key: string, on: boolean): void => {
      const btn = this.rightColEl.querySelector<HTMLButtonElement>(
        `[data-stg-toggle="${key}"]`
      );
      if (btn) {
        btn.classList.toggle('is-on', on);
        btn.classList.toggle('is-off', !on);
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = on ? 'BẬT' : 'TẮT';
      }
    };

    if (this.activeTab === 'audio') {
      updateSliderDom('master', Math.round(settings.audio.masterVolume * 100));
      updateSliderDom('music', Math.round(settings.audio.musicVolume * 100));
      updateSliderDom('sfx', Math.round(settings.audio.sfxVolume * 100));
      updateSliderDom('aura', Math.round(settings.audio.auraVolume * 100));
      updateToggleDom('subtitles', settings.audio.soundSubtitles);
      updateToggleDom('mute-min', settings.audio.muteOnMinimize);
    } else if (this.activeTab === 'graphics') {
      updateSliderDom(
        'vfx-intensity',
        Math.round(settings.graphics.effectsIntensity * 100)
      );
      updateSliderDom('hud-bright', Math.round(settings.graphics.hudBrightness * 100));
      this.syncFullscreenToggleDom();
      updateToggleDom('screen-shake', settings.graphics.screenShake);
      updateToggleDom('show-fps', settings.graphics.showFps);
    } else if (this.activeTab === 'accessibility') {
      updateSliderDom(
        'aoe-clarity',
        Math.round(settings.accessibility.aoeClarity * 100)
      );
      updateToggleDom('subtitles-acc', settings.audio.soundSubtitles);
      updateToggleDom('reduced-flash', settings.accessibility.reducedFlash);
    }
  }

  private startKeyCapture(action: KeyAction): void {
    this.cancelKeyCapture();
    this.capturingAction = action;
    this.callbacks.onKeyCaptureChange(true);
    this.renderControlsTab(this.settingsManager.getSettings());
    window.addEventListener('keydown', this.onCaptureKeyDownBound, true);
  }

  private cancelKeyCapture(): void {
    if (this.capturingAction !== null) {
      this.capturingAction = null;
      window.removeEventListener('keydown', this.onCaptureKeyDownBound, true);
      this.callbacks.onKeyCaptureChange(false);
      if (this.openState && this.activeTab === 'controls') {
        this.renderControlsTab(this.settingsManager.getSettings());
      }
    }
  }

  private handleKeyCapture(event: KeyboardEvent): void {
    if (!this.capturingAction) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const targetAction = this.capturingAction;
    if (event.code !== 'Escape' || targetAction === 'pause') {
      this.settingsManager.setKeybinding(targetAction, event.code, false);
    }
    this.cancelKeyCapture();
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.openState || this.capturingAction) {
      return;
    }
    if (event.repeat) {
      return;
    }

    switch (event.code) {
      case 'Digit1':
      case 'Numpad1':
        event.preventDefault();
        event.stopPropagation();
        this.selectTab('audio');
        break;
      case 'Digit2':
      case 'Numpad2':
        event.preventDefault();
        event.stopPropagation();
        this.selectTab('graphics');
        break;
      case 'Digit3':
      case 'Numpad3':
        event.preventDefault();
        event.stopPropagation();
        this.selectTab('controls');
        break;
      case 'Digit4':
      case 'Numpad4':
        event.preventDefault();
        event.stopPropagation();
        this.selectTab('accessibility');
        break;
      case 'KeyR':
        event.preventDefault();
        event.stopPropagation();
        this.handleResetDefaults();
        break;
      case 'Enter':
      case 'NumpadEnter':
        event.preventDefault();
        event.stopPropagation();
        this.saveAndClose();
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.cancelAndClose();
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

  private isFullscreenSupported(): boolean {
    if (typeof document === 'undefined') {
      return false;
    }
    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
    return Boolean(
      enabled &&
        (typeof el.requestFullscreen === 'function' ||
          typeof el.webkitRequestFullscreen === 'function')
    );
  }

  private isFullscreenActive(): boolean {
    if (typeof document === 'undefined') {
      return false;
    }
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  }

  private toggleFullscreen(): void {
    if (!this.isFullscreenSupported()) {
      this.syncFullscreenToggleDom();
      return;
    }
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (this.isFullscreenActive()) {
        const res =
          typeof doc.exitFullscreen === 'function'
            ? doc.exitFullscreen()
            : doc.webkitExitFullscreen?.();
        void Promise.resolve(res).catch(() => {
          this.syncFullscreenToggleDom();
        });
      } else {
        const res =
          typeof el.requestFullscreen === 'function'
            ? el.requestFullscreen()
            : el.webkitRequestFullscreen?.();
        void Promise.resolve(res).catch(() => {
          this.syncFullscreenToggleDom();
        });
      }
    } catch {
      this.syncFullscreenToggleDom();
    }
  }

  private syncFullscreenToggleDom(): void {
    const btn = this.rightColEl.querySelector<HTMLButtonElement>(
      '[data-stg-toggle="fullscreen"]'
    );
    if (!btn) {
      return;
    }
    const supported = this.isFullscreenSupported();
    const active = supported && this.isFullscreenActive();
    btn.disabled = !supported;
    btn.classList.toggle('is-on', active);
    btn.classList.toggle('is-off', !active);
    btn.setAttribute('aria-pressed', String(active));
    btn.textContent = !supported ? 'KHÔNG HỖ TRỢ' : active ? 'BẬT' : 'TẮT';
  }

  public dispose(): void {
    if (this.resetOnboardingFeedbackTimerId !== null) {
      window.clearTimeout(this.resetOnboardingFeedbackTimerId);
      this.resetOnboardingFeedbackTimerId = null;
    }
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    document.removeEventListener(
      'webkitfullscreenchange',
      this.onFullscreenChangeBound
    );
    this.forceClose();
    this.unsubSettings();
    this.root.remove();
  }
}
