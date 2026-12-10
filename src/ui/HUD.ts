import { GAME_CONFIG } from '../config/gameConfig';
import {
  BRANCH_TO_ICON_ID,
  getModuleBranchIconId,
  getModuleTier,
} from '../config/iconManifest';
import {
  AWAKENING_DEFINITIONS,
  BREAKTHROUGH_DEFINITIONS,
  SYNERGY_CONFIG,
  type AwakeningId,
} from '../config/synergyConfig';
import type {
  PendingAwakeningChoice,
  SynergyActivationToast,
  SynergySnapshot,
} from '../systems/SynergySystem';
import type {
  UpgradeCardDefinition,
  UpgradeCardId,
} from '../systems/UpgradeSystem';
import { SettingsManager, type GameSettings } from '../core/SettingsManager';
import {
  renderAwakeningTwinBadgeHTML,
  renderFramedIconHTML,
  renderIconHTML,
} from './IconRenderer';
import { LevelUpUI, type PlayerLoadoutSnapshot } from './LevelUpUI';
import { PauseUI, type PauseSnapshot } from './PauseUI';
import { SettingsUI, type SettingsContextInfo } from './SettingsUI';
import { SkillTreeUI } from './SkillTreeUI';
import { renderTacticalButtonHTML } from './TacticalButton';
import type { TurntableScreenAnchor } from '../world/PauseVisual';
import type { HudEnvironmentAlert } from '../logic/MapEnvironmentLogic';

export interface HUDState {
  hp: number;
  maxHp: number;
  currentShield: number;
  maxShield: number;
  shieldRegenRemaining: number;
  level: number;
  currentExp: number;
  expToNextLevel: number;
  elapsedSeconds: number;
  kills: number;
  // Dash skill (Assault 2/3)
  dashMaxCharges: number;
  dashChargesAvailable: number;
  dashNextRecharge: number;
  dashCooldownTotal: number;
  dashImmortalRemaining: number;
  // Active Shockwave skill (Firepower 3)
  activeSkillUnlocked: boolean;
  activeSkillCharging: boolean;
  activeSkillChargeProgress: number;
  activeSkillCooldown: number;
  activeSkillCooldownTotal: number;
  // 3-tier Synergy HUD dock snapshot
  synergySnapshot: SynergySnapshot;
  // Compact active map environment hazard tag (only shown during Desert sandstorm / Jungle mud)
  environmentAlert?: HudEnvironmentAlert | null;
}

export interface HUDCallbacks {
  onStartGame: () => void;
  onOpenGuide?: () => void;
  onRestart: () => void;
  onResumeGame: () => void;
  onTogglePause: () => void;
  onReturnToMenu: () => void;
  onReturnToTitle?: () => void;
  onExitGame: () => void;
  onSelectUpgrade: (choiceId: UpgradeCardId) => void;
  onRollUpgradeSlot?: (
    slotIndex: number,
    currentCardIds: readonly UpgradeCardId[]
  ) => UpgradeCardDefinition | null;
  onSelectAwakening: (awakeningId: AwakeningId) => void;
  onOpenSkillTree: () => void;
  onHoverUpgradeCard?: (isModule: boolean) => void;
  onTriggerActiveSkill: () => void;
  onKeyCaptureChange: (isCapturing: boolean) => void;
  onSettingsSaved?: () => void;
  onResetOnboarding?: () => void;
}

/**
 * Full HTML/CSS interface layer:
 * - Main Menu (Start / Settings / Exit) & Exit Notice Screen
 * - Settings Modal (Audio sliders + Mute, Vertical Keybindings rebind list, Reset Defaults)
 * - In-Game HUD (Segmented HP + Gray Shield below, EXP/Level, Timer + Pause button below, Kills, Skill dock)
 * - Pause Overlay (Resume / Settings / Main Menu)
 * - Level-Up Upgrade Card Modal & Game Over Modal
 */
export class HUD {
  private readonly root: HTMLDivElement;
  private readonly settingsManager: SettingsManager;
  private readonly callbacks: HUDCallbacks;

  private readonly gameplayLayerEl: HTMLDivElement;
  private readonly unitBadgeEl: HTMLDivElement;
  private readonly unitCallsignEl: HTMLSpanElement;
  private readonly unitNameEl: HTMLSpanElement;
  private readonly hpSegmentsEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly shieldRowEl: HTMLDivElement;
  private readonly shieldSegmentsEl: HTMLDivElement;
  private readonly shieldRegenEl: HTMLSpanElement;
  private readonly levelTextEl: HTMLSpanElement;
  private readonly expTextEl: HTMLSpanElement;
  private readonly expSegmentsEl: HTMLDivElement;
  private readonly expSegmentEls: HTMLSpanElement[] = [];
  private readonly timerEl: HTMLDivElement;
  private readonly zoneNameEl: HTMLDivElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly killsEl: HTMLDivElement;
  private readonly auraBannerEl: HTMLDivElement;
  private readonly auraTextEl: HTMLSpanElement;
  private readonly envAlertEl: HTMLDivElement;
  private readonly envAlertIconEl: HTMLSpanElement;
  private readonly envAlertDotEl: HTMLSpanElement;
  private readonly envAlertLabelEl: HTMLSpanElement;
  private readonly envAlertDetailEl: HTMLSpanElement;
  private zoneShrinkAlertRemaining = 0;

  private readonly skillsDockEl: HTMLDivElement;
  private readonly dashWidgetEl: HTMLDivElement;
  private readonly dashKeyEl: HTMLSpanElement;
  private readonly dashChargesEl: HTMLSpanElement;
  private readonly dashStatusEl: HTMLSpanElement;
  private readonly dashFillEl: HTMLDivElement;
  private readonly immortalBadgeEl: HTMLDivElement;

  private readonly activeSkillBtn: HTMLButtonElement;
  private readonly activeSkillKeyEl: HTMLSpanElement;
  private readonly activeSkillStatusEl: HTMLSpanElement;
  private readonly activeSkillFillEl: HTMLDivElement;
  private readonly controlsHintEl: HTMLDivElement;

  // Synergy HUD dock, Micro-Toasts & Floating Callouts
  private readonly synergyDockEl: HTMLDivElement;
  private readonly toastStackEl: HTMLDivElement;
  private readonly calloutLayerEl: HTMLDivElement;

  // Overlays & Dedicated Sub-UIs
  private readonly mainMenuOverlayEl: HTMLDivElement;
  private readonly mainMenuSpotConeEl: HTMLDivElement;
  private readonly mainMenuActionWraps: readonly HTMLDivElement[];
  private readonly guideOverlayEl: HTMLDivElement;
  private readonly exitOverlayEl: HTMLDivElement;
  private readonly awakeningPickerOverlayEl: HTMLDivElement;
  private readonly awakeningPickerOptionsEl: HTMLDivElement;
  private readonly gameOverEl: HTMLDivElement;
  private readonly finalStatsEl: HTMLParagraphElement;
  private readonly soundSubtitleEl: HTMLDivElement;
  private readonly pauseUI: PauseUI;
  private readonly settingsUI: SettingsUI;
  private readonly levelUpUI: LevelUpUI;
  private readonly skillTreeUI: SkillTreeUI;

  private lastSynergyDockKey = '';
  private soundSubtitleTimer: number | null = null;

  private readonly unsubSettings: () => void;
  private guideOpen = false;
  private dialogueOpen = false;
  private mainMenuOpen = false;
  private mainMenuFocusedIndex = 0;
  private mainMenuListenersAttached = false;
  private readonly onMainMenuKeyDownBound: (event: KeyboardEvent) => void;
  private activeAwakeningOptionIds: AwakeningId[] = [];
  private readonly onAwakeningKeyDownBound: (event: KeyboardEvent) => void;

  private lastMaxHp = -1;
  private lastHp = -1;
  private lastMaxShield = -1;
  private lastShield = -1;
  private lastExpFilledCount = -1;
  private lastAuraText = '';

  constructor(
    container: HTMLElement,
    settingsManager: SettingsManager,
    callbacks: HUDCallbacks
  ) {
    this.settingsManager = settingsManager;
    this.callbacks = callbacks;
    this.onAwakeningKeyDownBound = this.handleAwakeningKeyDown.bind(this);

    const hudCfg = GAME_CONFIG.hud;

    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    this.root.innerHTML = `
      <!-- IN-GAME HUD LAYER -->
      <div class="hud-gameplay-layer hidden" data-hud="gameplay-layer">
        <div class="hud-top-bar">
          <!-- TOP-LEFT: Chamfered Tactical Vitals Card + Synergy Dock -->
          <div class="hud-left-stack">
            <div class="hud-chamfer-shell hud-vitals-shell">
              <div class="hud-vitals-panel">
                <span class="hud-accent-bar" aria-hidden="true"></span>

                <div class="hud-hex-badge" data-hud="unit-badge" aria-label="${hudCfg.unitCallsign}">
                  <svg class="hud-hex-svg" viewBox="0 0 64 72" aria-hidden="true">
                    <polygon class="hud-hex-outer" points="32,2 61,18.5 61,53.5 32,70 3,53.5 3,18.5" />
                    <polygon class="hud-hex-ring" points="32,7.5 56,21 56,51 32,64.5 8,51 8,21" />
                    <polygon class="hud-hex-core" points="32,12.5 51.5,23.5 51.5,48.5 32,59.5 12.5,48.5 12.5,23.5" />
                  </svg>
                  <span class="hud-hex-code" data-hud="unit-callsign">${hudCfg.unitCallsign}</span>
                </div>

                <div class="hud-vitals-bars">
                  <div class="hud-unit-header">
                    <span class="hud-unit-name" data-hud="unit-name">${hudCfg.unitName}</span>
                    <span class="hud-hp-text" data-hud="hp-text">5 / 5</span>
                  </div>

                  <div class="hud-hp-row">
                    <div class="hud-segments hud-hp-segments" data-hud="hp-segments"></div>
                  </div>

                  <div class="hud-shield-row hidden" data-hud="shield-row">
                    <div class="hud-segments hud-shield-segments" data-hud="shield-segments"></div>
                    <span class="hud-shield-regen-pill hidden" data-hud="shield-regen"></span>
                  </div>

                  <div class="hud-exp-row">
                    <span class="hud-level-badge" data-hud="level-text">LV 1</span>
                    <div class="hud-exp-segments" data-hud="exp-segments"></div>
                    <span class="hud-exp-pct" data-hud="exp-text">0%</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="hud-synergy-dock hidden" data-hud="synergy-dock"></div>
          </div>

          <!-- TOP-CENTER: Compact Chamfered Pause Button + Optional Environmental Hazard Tag -->
          <div class="hud-center-stack">
            <div class="hud-chamfer-shell hud-pause-shell">
              <button class="hud-pause-btn" data-hud="pause-btn" type="button" title="Tạm dừng">
                <span class="hud-pause-bars" aria-hidden="true"><span></span><span></span></span>
                <span class="hud-pause-label">Tạm dừng</span>
              </button>
            </div>
            <div class="hud-env-alert hidden" data-hud="env-alert" role="status" aria-live="polite">
              <span class="hud-env-alert-icon hidden" data-hud="env-alert-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                  <path d="M12 3L22 20H2L12 3Z" stroke="#ef4444" stroke-width="2.2" fill="rgba(239,68,68,0.22)" />
                  <path d="M12 9.2V14.2" stroke="#ffffff" stroke-width="2.2" stroke-linecap="square" />
                  <circle cx="12" cy="17.2" r="1.25" fill="#ffffff" />
                </svg>
              </span>
              <span class="hud-env-alert-dot" data-hud="env-alert-dot" aria-hidden="true"></span>
              <div class="hud-env-alert-copy">
                <span class="hud-env-alert-label" data-hud="env-alert-label"></span>
                <span class="hud-env-alert-detail" data-hud="env-alert-detail"></span>
              </div>
            </div>
          </div>

          <!-- TOP-RIGHT: Chamfered Zone / Timer / Kills Card + AURA Signal Strip -->
          <div class="hud-right-stack">
            <div class="hud-chamfer-shell hud-zone-shell">
              <div class="hud-zone-panel">
                <span class="hud-accent-bar" aria-hidden="true"></span>
                <div class="hud-zone-name" data-hud="zone-name">${hudCfg.zoneName}</div>
                <div class="hud-zone-metrics">
                  <div class="hud-timer" data-hud="timer">00:00</div>
                  <div class="hud-kills-value" data-hud="kills">HẠ 0</div>
                </div>
              </div>
            </div>

            <div class="hud-aura-shell" data-hud="aura-banner">
              <div class="hud-aura-banner">
                <span class="hud-aura-dot" aria-hidden="true"></span>
                <span class="hud-aura-text" data-hud="aura-text">${hudCfg.defaultAuraMessage}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="hud-toast-stack" data-hud="toast-stack"></div>
        <div class="hud-callout-layer" data-hud="callout-layer"></div>

        <div class="hud-immortal-badge hidden" data-hud="immortal-badge">
          BẤT TỬ · 3.0s
        </div>

        <div class="hud-skills-dock hidden" data-hud="skills-dock">
          <div class="hud-skill-card hidden" data-hud="dash-widget">
            <div class="hud-skill-top">
              <span class="hud-skill-key" data-hud="dash-key">SPACE</span>
              <span class="hud-skill-charges" data-hud="dash-charges">1/1</span>
            </div>
            <div class="hud-skill-title-row">
              <span class="hud-skill-icon-box" aria-hidden="true">${renderIconHTML('branch-spd', { size: 18 })}</span>
              <div class="hud-skill-name">DASH</div>
            </div>
            <div class="hud-skill-status" data-hud="dash-status">Sẵn sàng</div>
            <div class="hud-skill-bar-track">
              <div class="hud-skill-bar-fill hud-dash-fill" data-hud="dash-fill"></div>
            </div>
          </div>

          <button class="hud-skill-card hud-active-skill-btn hidden" data-hud="active-skill-btn" type="button">
            <div class="hud-skill-top">
              <span class="hud-skill-key" data-hud="active-skill-key">PHÍM E / CLICK</span>
              <span class="hud-skill-badge-fire">HỎA LỰC 3</span>
            </div>
            <div class="hud-skill-title-row">
              <span class="hud-skill-icon-box is-fire" aria-hidden="true">${renderIconHTML('branch-atk', { size: 18 })}</span>
              <div class="hud-skill-name">SÓNG HỦY DIỆT</div>
            </div>
            <div class="hud-skill-status" data-hud="active-skill-status">Sẵn sàng</div>
            <div class="hud-skill-bar-track">
              <div class="hud-skill-bar-fill hud-fire-fill" data-hud="active-skill-fill"></div>
            </div>
          </button>
        </div>

        <div class="hud-sound-subtitle" data-hud="sound-subtitle" aria-live="polite"></div>
        <div class="hud-controls-hint" data-hud="controls-hint"></div>
      </div>

      <!-- MAIN MENU OVERLAY (100% Mockup Layout + Live 3D Static Turntable Aperture + Overhead Spotlight Cone) -->
      <div class="mm-overlay" data-hud="main-menu">
        <!-- Stadium/Oval Spotlight Aperture carving pure #000000 around the right-bottom 3D tank -->
        <div class="mm-showcase-aperture" data-hud="menu-aperture" aria-hidden="true"></div>

        <!-- Single Wide Soft Volumetric Overhead Spotlight Cone (identical to Pause, synced to 5s/2s cycle) -->
        <div class="mm-spot-layer" aria-hidden="true">
          <div class="mm-spot-cone" data-hud="menu-spot-cone"></div>
        </div>

        <!-- Left Column: Brand Logo & Title, 4 Chamfered Menu Buttons, Bottom-Left Key Hint -->
        <div class="mm-left-column">
          <header class="mm-brand" aria-label="Last Tank Standing">
            <div class="mm-logo-wrap" aria-hidden="true">
              <svg class="mm-logo-svg" viewBox="0 0 460 245" fill="none" xmlns="http://www.w3.org/2000/svg">
                <!-- Upper white tank facing right -->
                <g fill="#FFFFFF">
                  <rect x="165" y="14" width="22" height="10" />
                  <polygon points="154,24 202,24 214,48 142,48" />
                  <rect x="206" y="30" width="76" height="8" />
                  <polygon points="118,48 242,48 264,84 256,94 102,94 94,84" />
                </g>
                <g fill="#000000">
                  <circle cx="128" cy="80" r="7.5" />
                  <circle cx="154" cy="80" r="7.5" />
                  <circle cx="180" cy="80" r="7.5" />
                  <circle cx="206" cy="80" r="7.5" />
                  <circle cx="232" cy="80" r="7.5" />
                </g>
                <!-- Crisp thin white horizontal divider line -->
                <line x1="2" y1="102" x2="458" y2="102" stroke="#FFFFFF" stroke-width="2.2" />
                <!-- Lower inverted reflection tank (#6b7a8c) facing right -->
                <g fill="#6b7a8c">
                  <polygon points="12,110 342,110 352,120 336,144 348,144 328,178 40,178 24,138 6,120" />
                  <polygon points="88,178 262,178 286,204 282,226 264,226 258,232 126,232 82,202" />
                  <polygon points="118,232 132,232 126,244" />
                  <polygon points="144,232 186,232 188,244 146,244" />
                  <polygon points="196,232 210,232 204,244" />
                  <polygon points="232,232 246,232 240,244" />
                  <rect x="276" y="206" width="150" height="12" />
                  <polygon points="424,196 452,196 456,226 428,226" />
                </g>
                <g fill="#000000">
                  <circle cx="48" cy="127" r="10" />
                  <circle cx="88" cy="127" r="10" />
                  <circle cx="128" cy="127" r="10" />
                  <circle cx="168" cy="127" r="10" />
                  <circle cx="208" cy="127" r="10" />
                  <circle cx="248" cy="127" r="10" />
                  <circle cx="288" cy="127" r="10" />
                </g>
              </svg>
            </div>
            <h1 class="mm-title">
              <span class="mm-title-line">LAST TANK</span>
              <span class="mm-title-divider" aria-hidden="true"></span>
              <span class="mm-title-line">STANDING</span>
            </h1>
          </header>

          <nav class="mm-nav-stack" aria-label="Menu chính">
            <div class="mm-btn-frame is-focused" data-mm-idx="0">
              ${renderTacticalButtonHTML({
                label: 'BẮT ĐẦU',
                variant: 'basic',
                size: 'md',
                keycap: 'ENTER',
                dataAttr: 'data-hud="menu-start"',
                extraClass: 'mm-action-btn',
              })}
            </div>
            <div class="mm-btn-frame" data-mm-idx="1">
              ${renderTacticalButtonHTML({
                label: 'HƯỚNG DẪN',
                variant: 'basic',
                size: 'md',
                keycap: 'F1',
                dataAttr: 'data-hud="menu-guide"',
                extraClass: 'mm-action-btn',
              })}
            </div>
            <div class="mm-btn-frame" data-mm-idx="2">
              ${renderTacticalButtonHTML({
                label: 'CÀI ĐẶT',
                variant: 'basic',
                size: 'md',
                keycap: 'S',
                dataAttr: 'data-hud="menu-settings"',
                extraClass: 'mm-action-btn',
              })}
            </div>
            <div class="mm-btn-frame" data-mm-idx="3">
              ${renderTacticalButtonHTML({
                label: 'THOÁT GAME',
                variant: 'basic',
                size: 'md',
                keycap: 'ESC',
                dataAttr: 'data-hud="menu-exit"',
                extraClass: 'mm-action-btn',
              })}
            </div>
          </nav>

          <footer class="mm-footer-hint">
            <span class="mm-keycap-hint">ENTER</span>
            <span class="mm-hint-text">xác nhận</span>
          </footer>
        </div>
      </div>

      <!-- GUIDE / HƯỚNG DẪN MODAL (F1) -->
      <div class="hud-modal-overlay hidden" data-hud="guide-overlay" role="dialog" aria-modal="true" aria-labelledby="hud-guide-title">
        <div class="hud-settings-card hud-guide-card">
          <div class="hud-settings-header">
            <h2 class="hud-settings-title" id="hud-guide-title">HƯỚNG DẪN CHIẾN ĐẤU</h2>
            <button class="hud-icon-close-btn" data-hud="guide-close-x" type="button" aria-label="Đóng">
              ✕
            </button>
          </div>
          <div class="hud-settings-body hud-guide-body">
            <section class="hud-settings-section">
              <h3 class="hud-settings-section-title">Điều khiển cơ bản</h3>
              <ul class="hud-guide-list">
                <li><strong>WASD / Phím mũi tên:</strong> Di chuyển xe tăng né đạn và địa hình.</li>
                <li><strong>Tự động ngắm &amp; bắn:</strong> Tháp pháo tự khóa và khai hỏa vào mục tiêu gần nhất trong tầm bắn.</li>
                <li><strong>SPACE:</strong> Kích hoạt <em>Dash</em> khi sở hữu Module Xung kích 2/3.</li>
                <li><strong>E:</strong> Tụ lực &amp; phóng <em>Sóng hủy diệt</em> khi sở hữu Module Hỏa lực 3.</li>
                <li><strong>ESC:</strong> Tạm dừng trận đấu, xem sơ đồ lõi hoặc điều chỉnh cài đặt.</li>
              </ul>
            </section>
            <section class="hud-settings-section">
              <h3 class="hud-settings-section-title">Tiến hóa, Lớp sơn &amp; Môi trường</h3>
              <ul class="hud-guide-list">
                <li><strong>3 Nhánh Module:</strong> Kết hợp <em>Hỏa lực</em>, <em>Thiết giáp</em> và <em>Xung kích</em> cùng lõi chỉ số để mở khóa Đột phá &amp; Thức tỉnh.</li>
                <li><strong>Sơn xe tại Garage:</strong> Mỗi màu sơn mang nội tại riêng và tương tác <em>Ngụy trang / Trung tính / Tương phản</em> theo từng bản đồ.</li>
                <li><strong>3 Bản đồ chiến thuật:</strong> Mặt Trăng (Mưa thiên thạch), Rừng Rậm (Vũng bùn làm chậm), Sa Mạc (Bão cát giảm tầm &amp; tốc bắn).</li>
                <li><strong>Mốc 500 Kills:</strong> Vòng bo tĩnh điện thu hẹp và triệu hồi <strong>Boss-01</strong> (Quá tải Phase 2 dưới 25% máu).</li>
              </ul>
            </section>
          </div>
          <div class="hud-settings-footer">
            ${renderTacticalButtonHTML({
              label: 'Đóng',
              variant: 'basic',
              size: 'sm',
              keycap: 'ESC',
              dataAttr: 'data-hud="guide-close"',
            })}
          </div>
        </div>
      </div>

      <!-- EXIT NOTICE SCREEN -->
      <div class="hud-modal-overlay hidden" data-hud="exit-overlay">
        <div class="hud-exit-card">
          <h2 class="hud-exit-title">Hẹn gặp lại!</h2>
          <p class="hud-exit-message">
            Cảm ơn bạn đã chơi game! Bạn có thể đóng tab trình duyệt này.
          </p>
          <div class="hud-exit-actions">
            ${renderTacticalButtonHTML({
              label: 'Quay lại Menu',
              variant: 'basic',
              size: 'sm',
              dataAttr: 'data-hud="exit-back"',
            })}
          </div>
        </div>
      </div>

      <!-- 2-2-2 -> 3-2-2 TACTICAL AWAKENING SECONDARY CORE PICKER -->
      <div class="hud-modal-overlay aw-picker-overlay hidden" data-hud="awakening-picker-overlay">
        <div class="hud-awakening-picker">
          <span class="tac-corner is-tl" aria-hidden="true"></span>
          <span class="tac-corner is-tr" aria-hidden="true"></span>
          <span class="tac-corner is-bl" aria-hidden="true"></span>
          <span class="tac-corner is-br" aria-hidden="true"></span>
          <div class="aw-top-beam" aria-hidden="true"></div>

          <div class="aw-header">
            <span class="hud-awakening-tag">
              ${renderIconHTML('ui-awakening', { size: 14, color: '#14191f' })}
              <span>KHE THỨC TỈNH DUY NHẤT</span>
            </span>
            <h2 class="hud-awakening-title">CHỌN LÕI PHỤ THỨC TỈNH</h2>
            <div class="aw-title-rule" aria-hidden="true"></div>
          </div>

          <div class="hud-awakening-options" data-hud="awakening-picker-options"></div>

          <div class="aw-footer-hint">
            <span class="lu-keycap-mini">1</span>
            <span class="lu-keycap-mini">2</span>
            <span class="aw-footer-label">hoặc bấm trực tiếp để khóa Thức Tỉnh</span>
          </div>
        </div>
      </div>

      <!-- GAME OVER MODAL -->
      <div class="hud-modal-overlay hidden" data-hud="gameover">
        <div class="hud-gameover-card">
          <h1 class="hud-gameover-title">GAME OVER</h1>
          <p class="hud-gameover-stats" data-hud="final-stats"></p>
          <div class="hud-gameover-actions">
            ${renderTacticalButtonHTML({
              label: 'Chơi lại',
              variant: 'special',
              keycap: 'ENTER',
              dataAttr: 'data-hud="restart-btn"',
            })}
            ${renderTacticalButtonHTML({
              label: 'Về Menu chính',
              variant: 'special',
              dataAttr: 'data-hud="gameover-menu-btn"',
            })}
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    // Gameplay HUD refs
    this.gameplayLayerEl = this.query<HTMLDivElement>('[data-hud="gameplay-layer"]');
    this.unitBadgeEl = this.query<HTMLDivElement>('[data-hud="unit-badge"]');
    this.unitCallsignEl = this.query<HTMLSpanElement>('[data-hud="unit-callsign"]');
    this.unitNameEl = this.query<HTMLSpanElement>('[data-hud="unit-name"]');
    this.hpSegmentsEl = this.query<HTMLDivElement>('[data-hud="hp-segments"]');
    this.hpTextEl = this.query<HTMLSpanElement>('[data-hud="hp-text"]');
    this.shieldRowEl = this.query<HTMLDivElement>('[data-hud="shield-row"]');
    this.shieldSegmentsEl = this.query<HTMLDivElement>('[data-hud="shield-segments"]');
    this.shieldRegenEl = this.query<HTMLSpanElement>('[data-hud="shield-regen"]');
    this.levelTextEl = this.query<HTMLSpanElement>('[data-hud="level-text"]');
    this.expTextEl = this.query<HTMLSpanElement>('[data-hud="exp-text"]');
    this.expSegmentsEl = this.query<HTMLDivElement>('[data-hud="exp-segments"]');
    this.timerEl = this.query<HTMLDivElement>('[data-hud="timer"]');
    this.zoneNameEl = this.query<HTMLDivElement>('[data-hud="zone-name"]');
    this.pauseBtn = this.query<HTMLButtonElement>('[data-hud="pause-btn"]');
    this.killsEl = this.query<HTMLDivElement>('[data-hud="kills"]');
    this.auraBannerEl = this.query<HTMLDivElement>('[data-hud="aura-banner"]');
    this.auraTextEl = this.query<HTMLSpanElement>('[data-hud="aura-text"]');
    this.envAlertEl = this.query<HTMLDivElement>('[data-hud="env-alert"]');
    this.envAlertIconEl = this.query<HTMLSpanElement>('[data-hud="env-alert-icon"]');
    this.envAlertDotEl = this.query<HTMLSpanElement>('[data-hud="env-alert-dot"]');
    this.envAlertLabelEl = this.query<HTMLSpanElement>('[data-hud="env-alert-label"]');
    this.envAlertDetailEl = this.query<HTMLSpanElement>('[data-hud="env-alert-detail"]');

    // Pre-build 20 slim vertical EXP segments once (zero per-frame DOM churn)
    for (let i = 0; i < hudCfg.expSegmentCount; i++) {
      const seg = document.createElement('span');
      seg.className = 'hud-exp-seg';
      this.expSegmentsEl.appendChild(seg);
      this.expSegmentEls.push(seg);
    }

    this.skillsDockEl = this.query<HTMLDivElement>('[data-hud="skills-dock"]');
    this.dashWidgetEl = this.query<HTMLDivElement>('[data-hud="dash-widget"]');
    this.dashKeyEl = this.query<HTMLSpanElement>('[data-hud="dash-key"]');
    this.dashChargesEl = this.query<HTMLSpanElement>('[data-hud="dash-charges"]');
    this.dashStatusEl = this.query<HTMLSpanElement>('[data-hud="dash-status"]');
    this.dashFillEl = this.query<HTMLDivElement>('[data-hud="dash-fill"]');
    this.immortalBadgeEl = this.query<HTMLDivElement>('[data-hud="immortal-badge"]');

    this.activeSkillBtn = this.query<HTMLButtonElement>('[data-hud="active-skill-btn"]');
    this.activeSkillKeyEl = this.query<HTMLSpanElement>('[data-hud="active-skill-key"]');
    this.activeSkillStatusEl = this.query<HTMLSpanElement>('[data-hud="active-skill-status"]');
    this.activeSkillFillEl = this.query<HTMLDivElement>('[data-hud="active-skill-fill"]');
    this.controlsHintEl = this.query<HTMLDivElement>('[data-hud="controls-hint"]');

    this.synergyDockEl = this.query<HTMLDivElement>('[data-hud="synergy-dock"]');
    this.toastStackEl = this.query<HTMLDivElement>('[data-hud="toast-stack"]');
    this.calloutLayerEl = this.query<HTMLDivElement>('[data-hud="callout-layer"]');

    // Overlays
    this.mainMenuOverlayEl = this.query<HTMLDivElement>('[data-hud="main-menu"]');
    this.mainMenuSpotConeEl = this.query<HTMLDivElement>('[data-hud="menu-spot-cone"]');
    const mmBeam = GAME_CONFIG.mainMenuShowcase.spotlightBeam;
    this.mainMenuOverlayEl.style.setProperty(
      '--mm-spot-x',
      `${(mmBeam.centerXNorm * 100).toFixed(2)}%`
    );
    this.mainMenuOverlayEl.style.setProperty('--mm-spot-top', `${mmBeam.topOffsetVh}vh`);
    this.mainMenuOverlayEl.style.setProperty('--mm-spot-width', `${mmBeam.widthVh}vh`);
    this.mainMenuOverlayEl.style.setProperty('--mm-spot-height', `${mmBeam.heightVh}vh`);
    this.mainMenuOverlayEl.style.setProperty('--mm-spot-blur', `${mmBeam.blurPx}px`);
    this.mainMenuActionWraps = [0, 1, 2, 3].map((idx) =>
      this.query<HTMLDivElement>(`[data-mm-idx="${idx}"]`)
    );
    this.guideOverlayEl = this.query<HTMLDivElement>('[data-hud="guide-overlay"]');
    this.exitOverlayEl = this.query<HTMLDivElement>('[data-hud="exit-overlay"]');
    this.soundSubtitleEl = this.query<HTMLDivElement>('[data-hud="sound-subtitle"]');
    this.awakeningPickerOverlayEl = this.query<HTMLDivElement>(
      '[data-hud="awakening-picker-overlay"]'
    );
    this.awakeningPickerOptionsEl = this.query<HTMLDivElement>(
      '[data-hud="awakening-picker-options"]'
    );
    this.gameOverEl = this.query<HTMLDivElement>('[data-hud="gameover"]');
    this.finalStatsEl = this.query<HTMLParagraphElement>('[data-hud="final-stats"]');

    // Dedicated Pause Showroom UI, Hangar Settings UI, Level-Up UI & 3-Tab Skill Tree Modal
    this.pauseUI = new PauseUI(this.root, {
      onResume: () => this.callbacks.onResumeGame(),
      onOpenSettings: () => this.openSettings(),
      onOpenSkillTree: () => this.callbacks.onOpenSkillTree(),
      onReturnToMenu: () => this.callbacks.onReturnToMenu(),
      canHandleInput: () =>
        !this.isSettingsOpen && !this.isSkillTreeOpen && !this.dialogueOpen,
    });
    this.settingsUI = new SettingsUI(this.root, this.settingsManager, {
      onKeyCaptureChange: (isCapturing) => this.callbacks.onKeyCaptureChange(isCapturing),
      onSaved: () => this.callbacks.onSettingsSaved?.(),
      onResetOnboarding: () => this.callbacks.onResetOnboarding?.(),
    });
    this.levelUpUI = new LevelUpUI(this.root, {
      onSelectUpgrade: (choiceId) => this.callbacks.onSelectUpgrade(choiceId),
      onRollUpgradeSlot: (slotIndex, currentCardIds) =>
        this.callbacks.onRollUpgradeSlot
          ? this.callbacks.onRollUpgradeSlot(slotIndex, currentCardIds)
          : null,
      onOpenSkillTree: () => this.callbacks.onOpenSkillTree(),
      onHoverCard: (isModule) => this.callbacks.onHoverUpgradeCard?.(isModule),
      canHandleShortcut: () =>
        !this.isSkillTreeOpen && !this.isSettingsOpen && !this.dialogueOpen,
    });
    this.skillTreeUI = new SkillTreeUI(this.root);

    // Wire Main Menu hover focus + click listeners
    this.onMainMenuKeyDownBound = this.handleMainMenuKeyDown.bind(this);
    this.mainMenuActionWraps.forEach((wrap, idx) => {
      wrap.addEventListener('pointerenter', () => {
        if (
          this.mainMenuOpen &&
          !this.isSettingsOpen &&
          !this.guideOpen &&
          !this.dialogueOpen
        ) {
          this.setMainMenuFocus(idx);
        }
      });
      const btn = wrap.querySelector<HTMLButtonElement>('button');
      btn?.addEventListener('click', () => {
        if (this.dialogueOpen) {
          return;
        }
        this.setMainMenuFocus(idx);
        this.executeMainMenuAction(idx);
      });
    });

    // Guide modal close listeners
    this.query<HTMLButtonElement>('[data-hud="guide-close"]').addEventListener(
      'click',
      () => this.closeGuide()
    );
    this.query<HTMLButtonElement>('[data-hud="guide-close-x"]').addEventListener(
      'click',
      () => this.closeGuide()
    );
    this.guideOverlayEl.addEventListener('click', (event) => {
      if (event.target === this.guideOverlayEl && this.guideOpen) {
        this.closeGuide();
      }
    });

    this.pauseBtn.addEventListener('click', () => this.callbacks.onTogglePause());

    this.query<HTMLButtonElement>('[data-hud="exit-back"]').addEventListener(
      'click',
      () => this.callbacks.onReturnToMenu()
    );

    this.query<HTMLButtonElement>('[data-hud="restart-btn"]').addEventListener(
      'click',
      () => this.callbacks.onRestart()
    );
    this.query<HTMLButtonElement>('[data-hud="gameover-menu-btn"]').addEventListener(
      'click',
      () => this.callbacks.onReturnToMenu()
    );

    this.activeSkillBtn.addEventListener('click', () =>
      this.callbacks.onTriggerActiveSkill()
    );

    // Subscribe to settings changes to keep HUD key hints & tank identity badge live
    this.unsubSettings = this.settingsManager.onChange((settings) => {
      this.syncHudFromSettings(settings);
    });
    this.syncHudFromSettings(this.settingsManager.getSettings());
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`HUD element missing: ${selector}`);
    }
    return el;
  }

  public setZoneName(label: string): void {
    this.zoneNameEl.textContent = label;
  }

  public get isSettingsOpen(): boolean {
    return this.settingsUI.isOpen;
  }

  public get isSkillTreeOpen(): boolean {
    return this.skillTreeUI.isOpen;
  }

  public openSkillTree(loadout: PlayerLoadoutSnapshot): void {
    this.skillTreeUI.open(loadout);
  }

  public closeSkillTree(): void {
    this.skillTreeUI.close();
  }

  public setSettingsContext(info: Partial<SettingsContextInfo>): void {
    this.settingsUI.setContextInfo(info);
  }

  public openSettings(): void {
    this.settingsUI.open('audio');
  }

  public closeSettings(): void {
    this.settingsUI.cancelAndClose();
  }

  public showSoundSubtitle(tag: string): void {
    this.soundSubtitleEl.textContent = tag;
    this.soundSubtitleEl.classList.add('is-visible');
    if (this.soundSubtitleTimer !== null) {
      window.clearTimeout(this.soundSubtitleTimer);
    }
    this.soundSubtitleTimer = window.setTimeout(() => {
      this.soundSubtitleEl.classList.remove('is-visible');
      this.soundSubtitleTimer = null;
    }, 2200);
  }

  private syncHudFromSettings(settings: GameSettings): void {
    // Sync Garage-customized tank name & unit number onto top-left HUD badge
    const formattedNum = SettingsManager.formatTankNumber(settings.tankNumber);
    const callsign = SettingsManager.deriveTankCallsign(
      settings.tankName,
      settings.tankNumber
    );
    this.unitBadgeEl.setAttribute('aria-label', callsign);
    this.unitCallsignEl.textContent = callsign;
    this.unitNameEl.textContent = `${settings.tankName} ${formattedNum}`;

    // Sync HUD brightness setting smoothly
    this.gameplayLayerEl.style.opacity = String(
      Math.max(0.5, Math.min(1, settings.graphics.hudBrightness))
    );

    // Update dynamic keybind labels in Gameplay HUD
    const k = settings.keybindings;
    const fmt = SettingsManager.formatKeyCode;
    this.dashKeyEl.textContent = fmt(k.dash);
    this.activeSkillKeyEl.textContent = `PHÍM ${fmt(k.activeSkill)} / CLICK`;
    this.pauseBtn.title = `Tạm dừng (${fmt(k.pause)})`;
    this.controlsHintEl.textContent = `${fmt(k.moveUp)}/${fmt(k.moveLeft)}/${fmt(
      k.moveDown
    )}/${fmt(k.moveRight)}: Di chuyển · ${fmt(k.pause)}: Tạm dừng · Tự động ngắm & bắn`;
  }

  public hideAllOverlays(): void {
    this.closeSkillTree();
    this.closeSettings();
    this.closeGuide();
    this.setMainMenuOpen(false);
    this.gameplayLayerEl.classList.add('hidden');
    this.mainMenuOverlayEl.classList.add('hidden');
    this.pauseUI.hide();
    this.exitOverlayEl.classList.add('hidden');
    this.hideUpgradeModal();
    this.hideAwakeningPicker();
    this.gameOverEl.classList.add('hidden');
    this.clearTransientAlerts();
  }

  public showMainMenu(): void {
    this.closeSkillTree();
    this.closeSettings();
    this.closeGuide();
    this.gameplayLayerEl.classList.add('hidden');
    this.pauseUI.hide();
    this.exitOverlayEl.classList.add('hidden');
    this.hideUpgradeModal();
    this.hideAwakeningPicker();
    this.gameOverEl.classList.add('hidden');
    this.clearTransientAlerts();
    this.setMainMenuFocus(0);
    this.setMainMenuSpotlightFactor(1, false);
    this.mainMenuOverlayEl.classList.remove('hidden');
    this.setMainMenuOpen(true);
  }

  /** Synchronizes the 2D volumetric overhead spotlight cone with MainMenuVisual's 5s/2s light cycle */
  public setMainMenuSpotlightFactor(factor: number, isBlackout: boolean): void {
    const peak = GAME_CONFIG.mainMenuShowcase.spotlightBeam.peakOpacity;
    const opacity = isBlackout ? 0 : Math.max(0, Math.min(1, factor)) * peak;
    this.mainMenuSpotConeEl.style.opacity = opacity.toFixed(3);
  }

  public showGameplay(): void {
    this.closeSkillTree();
    this.closeSettings();
    this.closeGuide();
    this.setMainMenuOpen(false);
    this.mainMenuOverlayEl.classList.add('hidden');
    this.pauseUI.hide();
    this.exitOverlayEl.classList.add('hidden');
    this.hideUpgradeModal();
    this.hideAwakeningPicker();
    this.gameOverEl.classList.add('hidden');
    this.gameplayLayerEl.classList.remove('hidden');
  }

  public getPauseDragSurface(): HTMLElement {
    return this.pauseUI.getDragSurfaceElement();
  }

  public setPauseSpotlightFlicker(factor: number): void {
    this.pauseUI.setSpotlightFlicker(factor);
  }

  public updatePauseTurntableAnchor(anchor: TurntableScreenAnchor): void {
    this.pauseUI.updateTurntableAnchor(anchor);
  }

  public showPauseMenu(snapshot: PauseSnapshot): void {
    this.gameplayLayerEl.classList.add('hidden');
    this.pauseUI.show(snapshot);
  }

  public hidePauseMenu(): void {
    this.closeSkillTree();
    this.closeSettings();
    this.pauseUI.hide();
  }

  public get isAbandonConfirmOpen(): boolean {
    return this.pauseUI.isAbandonConfirmOpen;
  }

  public closeAbandonConfirm(): void {
    this.pauseUI.closeAbandonConfirm();
  }

  public clearTransientAlerts(): void {
    if (this.toastStackEl) {
      this.toastStackEl.innerHTML = '';
    }
    if (this.calloutLayerEl) {
      this.calloutLayerEl.innerHTML = '';
    }
    this.lastSynergyDockKey = '';
    this.lastExpFilledCount = -1;
    this.lastAuraText = '';
    this.zoneShrinkAlertRemaining = 0;
    if (this.envAlertEl) {
      this.envAlertEl.classList.add('hidden');
      this.envAlertEl.classList.remove('is-entering', 'is-exiting', 'is-pulsing');
      delete this.envAlertEl.dataset.tone;
    }
  }

  /**
   * Displays the high-priority 500-kill Red Zone Shrink warning in the shared top-center
   * tactical alert slot (same position as Sandstorm alert, zero overlapping banners).
   */
  public showZoneShrinkAlert(
    durationSec: number = GAME_CONFIG.zoneShrinkAlert.durationSec
  ): void {
    this.zoneShrinkAlertRemaining = Math.max(0.5, durationSec);
    const cfg = GAME_CONFIG.zoneShrinkAlert;
    this.envAlertEl.dataset.tone = 'zone';
    this.envAlertEl.classList.remove('hidden', 'is-exiting', 'is-entering');
    this.envAlertEl.classList.add('is-pulsing');
    this.envAlertIconEl.classList.remove('hidden');
    this.envAlertDotEl.classList.add('hidden');
    this.envAlertLabelEl.textContent = cfg.title;
    this.envAlertDetailEl.textContent = cfg.subtitle;
    this.envAlertDetailEl.classList.remove('hidden');
    // Force reflow so slide-in animation triggers cleanly
    void this.envAlertEl.offsetWidth;
    this.envAlertEl.classList.add('is-entering');
  }

  /** Advances timed HUD alert banners (e.g. 4.0s Zone Shrink warning) */
  public updateTransientAlerts(dt: number): void {
    if (this.zoneShrinkAlertRemaining <= 0 || dt <= 0) {
      return;
    }
    this.zoneShrinkAlertRemaining = Math.max(0, this.zoneShrinkAlertRemaining - dt);
    if (this.zoneShrinkAlertRemaining <= 0.35 && this.zoneShrinkAlertRemaining > 0) {
      this.envAlertEl.classList.add('is-exiting');
    }
    if (this.zoneShrinkAlertRemaining <= 0) {
      this.envAlertEl.classList.remove('is-entering', 'is-exiting', 'is-pulsing');
      this.envAlertEl.classList.add('hidden');
      if (this.envAlertEl.dataset.tone === 'zone') {
        delete this.envAlertEl.dataset.tone;
      }
    }
  }

  public get isGuideOpen(): boolean {
    return this.guideOpen;
  }

  public setDialogueOpen(open: boolean): void {
    this.dialogueOpen = open;
  }

  public openGuide(): void {
    this.closeSettings();
    this.guideOpen = true;
    this.guideOverlayEl.classList.remove('hidden');
  }

  public closeGuide(): void {
    if (!this.guideOpen && this.guideOverlayEl.classList.contains('hidden')) {
      return;
    }
    this.guideOpen = false;
    this.guideOverlayEl.classList.add('hidden');
  }

  private setMainMenuOpen(open: boolean): void {
    this.mainMenuOpen = open;
    if (open && !this.mainMenuListenersAttached) {
      this.mainMenuListenersAttached = true;
      window.addEventListener('keydown', this.onMainMenuKeyDownBound, true);
    } else if (!open && this.mainMenuListenersAttached) {
      this.mainMenuListenersAttached = false;
      window.removeEventListener('keydown', this.onMainMenuKeyDownBound, true);
    }
  }

  private setMainMenuFocus(index: number): void {
    const count = this.mainMenuActionWraps.length;
    this.mainMenuFocusedIndex = ((index % count) + count) % count;
    for (let i = 0; i < count; i++) {
      this.mainMenuActionWraps[i].classList.toggle(
        'is-focused',
        i === this.mainMenuFocusedIndex
      );
    }
  }

  private executeMainMenuAction(index: number): void {
    if (!this.mainMenuOpen) {
      return;
    }
    switch (index) {
      case 0:
        this.callbacks.onStartGame();
        break;
      case 1:
        if (this.callbacks.onOpenGuide) {
          this.closeSettings();
          this.closeGuide();
          this.callbacks.onOpenGuide();
        } else {
          this.openGuide();
        }
        break;
      case 2:
        this.openSettings();
        break;
      case 3:
        this.callbacks.onExitGame();
        break;
    }
  }

  private handleMainMenuKeyDown(event: KeyboardEvent): void {
    if (!this.mainMenuOpen || this.dialogueOpen) {
      return;
    }

    if (this.guideOpen) {
      if (event.code === 'Escape' || event.code === 'F1') {
        event.preventDefault();
        event.stopPropagation();
        this.closeGuide();
      }
      return;
    }

    if (this.isSettingsOpen) {
      return;
    }

    if (
      event.repeat &&
      (event.code === 'Enter' ||
        event.code === 'NumpadEnter' ||
        event.code === 'F1' ||
        event.code === 'KeyS' ||
        event.code === 'Escape')
    ) {
      return;
    }

    switch (event.code) {
      case 'ArrowUp':
        event.preventDefault();
        event.stopPropagation();
        this.setMainMenuFocus(this.mainMenuFocusedIndex - 1);
        break;
      case 'ArrowDown':
        event.preventDefault();
        event.stopPropagation();
        this.setMainMenuFocus(this.mainMenuFocusedIndex + 1);
        break;
      case 'Enter':
      case 'NumpadEnter':
        event.preventDefault();
        event.stopPropagation();
        this.executeMainMenuAction(this.mainMenuFocusedIndex);
        break;
      case 'F1':
        event.preventDefault();
        event.stopPropagation();
        this.setMainMenuFocus(1);
        this.executeMainMenuAction(1);
        break;
      case 'KeyS':
        event.preventDefault();
        event.stopPropagation();
        this.setMainMenuFocus(2);
        this.executeMainMenuAction(2);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        this.callbacks.onReturnToTitle?.();
        break;
      default:
        break;
    }
  }

  public showExitScreen(): void {
    this.closeSkillTree();
    this.closeSettings();
    this.closeGuide();
    this.setMainMenuOpen(false);
    this.gameplayLayerEl.classList.add('hidden');
    this.mainMenuOverlayEl.classList.add('hidden');
    this.pauseUI.hide();
    this.hideUpgradeModal();
    this.hideAwakeningPicker();
    this.gameOverEl.classList.add('hidden');
    this.exitOverlayEl.classList.remove('hidden');
  }

  public update(state: HUDState): void {
    // 1. Segmented HP
    if (state.hp !== this.lastHp || state.maxHp !== this.lastMaxHp) {
      this.renderHpSegments(state.hp, state.maxHp);
      this.lastHp = state.hp;
      this.lastMaxHp = state.maxHp;
    }
    this.hpTextEl.textContent = `${state.hp} / ${state.maxHp}`;

    // 2. Segmented Silver/Gray Virtual Shield directly below HP
    if (state.maxShield > 0) {
      this.shieldRowEl.classList.remove('hidden');
      if (state.currentShield !== this.lastShield || state.maxShield !== this.lastMaxShield) {
        this.renderShieldSegments(state.currentShield, state.maxShield);
        this.lastShield = state.currentShield;
        this.lastMaxShield = state.maxShield;
      }
      if (state.currentShield < state.maxShield && state.shieldRegenRemaining > 0) {
        this.shieldRegenEl.classList.remove('hidden');
        this.shieldRegenEl.textContent = `+1 · ${Math.ceil(state.shieldRegenRemaining)}s`;
      } else {
        this.shieldRegenEl.classList.add('hidden');
        this.shieldRegenEl.textContent = '';
      }
    } else {
      this.shieldRowEl.classList.add('hidden');
      this.shieldRegenEl.classList.add('hidden');
      this.lastMaxShield = 0;
      this.lastShield = 0;
    }

    // 3. Level & 20-segment EXP progress bar
    this.levelTextEl.textContent = `LV ${state.level}`;
    const expRatio =
      state.expToNextLevel > 0
        ? Math.max(0, Math.min(1, state.currentExp / state.expToNextLevel))
        : 0;
    const expPct = Math.round(expRatio * 100);
    this.expTextEl.textContent = `${expPct}%`;
    this.expSegmentsEl.title = `${state.currentExp} / ${state.expToNextLevel} EXP`;

    const segTotal = this.expSegmentEls.length;
    const filledCount = Math.min(segTotal, Math.round(expRatio * segTotal));
    if (filledCount !== this.lastExpFilledCount) {
      for (let i = 0; i < segTotal; i++) {
        this.expSegmentEls[i].classList.toggle('is-filled', i < filledCount);
      }
      this.lastExpFilledCount = filledCount;
    }

    // 4. Timer, Kills & Tactical AURA signal strip
    this.timerEl.textContent = this.formatTime(state.elapsedSeconds);
    this.killsEl.textContent = `HẠ ${state.kills}`;

    const lockedAw = state.synergySnapshot?.awakening?.locked;
    const auraMsg =
      state.dashImmortalRemaining > 0
        ? `AURA · BẤT TỬ ${state.dashImmortalRemaining.toFixed(1)}s`
        : lockedAw
          ? `AURA · ${lockedAw.name.toUpperCase()}`
          : GAME_CONFIG.hud.defaultAuraMessage;
    if (auraMsg !== this.lastAuraText) {
      this.lastAuraText = auraMsg;
      this.auraTextEl.textContent = auraMsg;
      this.auraBannerEl.classList.toggle('is-alert', state.dashImmortalRemaining > 0);
    }

    // 5. Assault 3 Immortality Banner
    if (state.dashImmortalRemaining > 0) {
      this.immortalBadgeEl.classList.remove('hidden');
      this.immortalBadgeEl.textContent = `BẤT TỬ · ${state.dashImmortalRemaining.toFixed(1)}s`;
    } else {
      this.immortalBadgeEl.classList.add('hidden');
    }

    // 6. Dash Skill Card
    if (state.dashMaxCharges > 0) {
      this.dashWidgetEl.classList.remove('hidden');
      this.dashChargesEl.textContent = `${state.dashChargesAvailable}/${state.dashMaxCharges}`;
      const isReady = state.dashChargesAvailable > 0;
      this.dashWidgetEl.classList.toggle('is-ready', isReady);

      if (state.dashNextRecharge > 0) {
        const progress =
          1 - Math.min(1, state.dashNextRecharge / state.dashCooldownTotal);
        this.dashFillEl.style.width = `${(progress * 100).toFixed(1)}%`;
        this.dashStatusEl.textContent = isReady
          ? `Sẵn sàng (+1 sau ${state.dashNextRecharge.toFixed(1)}s)`
          : `Hồi: ${state.dashNextRecharge.toFixed(1)}s`;
      } else {
        this.dashFillEl.style.width = '100%';
        this.dashStatusEl.textContent = 'Sẵn sàng';
      }
    } else {
      this.dashWidgetEl.classList.add('hidden');
    }

    // 7. Firepower 3 Active Skill Button
    if (state.activeSkillUnlocked) {
      this.activeSkillBtn.classList.remove('hidden');
      const isCharging = state.activeSkillCharging;
      const isReady = !isCharging && state.activeSkillCooldown <= 0;
      this.activeSkillBtn.disabled = !isReady;
      this.activeSkillBtn.classList.toggle('is-ready', isReady);

      if (isCharging) {
        this.activeSkillStatusEl.textContent = 'ĐANG TỤ LỰC...';
        this.activeSkillFillEl.style.width = `${(
          Math.min(1, Math.max(0, state.activeSkillChargeProgress)) * 100
        ).toFixed(1)}%`;
      } else if (isReady) {
        this.activeSkillStatusEl.textContent = 'SẴN SÀNG KÍCH NỔ';
        this.activeSkillFillEl.style.width = '100%';
      } else {
        const progress =
          1 - Math.min(1, state.activeSkillCooldown / state.activeSkillCooldownTotal);
        this.activeSkillStatusEl.textContent = `Hồi chiêu: ${Math.ceil(
          state.activeSkillCooldown
        )}s`;
        this.activeSkillFillEl.style.width = `${(progress * 100).toFixed(1)}%`;
      }
    } else {
      this.activeSkillBtn.classList.add('hidden');
    }

    this.skillsDockEl.classList.toggle(
      'hidden',
      state.dashMaxCharges === 0 && !state.activeSkillUnlocked
    );

    // 8. Compact HUD Synergy Dock (Awakening emblem + icon-only active Breakthroughs/Circuits)
    this.renderHudSynergyDock(state.synergySnapshot);

    // 9. Unified Top-Center Tactical Alert Slot (500-kill Zone Shrink priority > Sandstorm / Mud / Meteor)
    if (this.zoneShrinkAlertRemaining > 0) {
      const cfg = GAME_CONFIG.zoneShrinkAlert;
      this.envAlertEl.classList.remove('hidden');
      this.envAlertEl.dataset.tone = 'zone';
      this.envAlertEl.classList.add('is-pulsing');
      this.envAlertIconEl.classList.remove('hidden');
      this.envAlertDotEl.classList.add('hidden');
      this.envAlertLabelEl.textContent = cfg.title;
      this.envAlertDetailEl.textContent = cfg.subtitle;
      this.envAlertDetailEl.classList.remove('hidden');
    } else {
      const envAlert = state.environmentAlert ?? null;
      if (envAlert) {
        this.envAlertEl.classList.remove('hidden', 'is-exiting');
        this.envAlertEl.dataset.tone = envAlert.tone;
        this.envAlertEl.classList.toggle('is-pulsing', envAlert.pulsing);
        this.envAlertIconEl.classList.add('hidden');
        this.envAlertDotEl.classList.remove('hidden');
        this.envAlertLabelEl.textContent = envAlert.label;
        this.envAlertDetailEl.textContent = envAlert.detail;
        this.envAlertDetailEl.classList.toggle('hidden', !envAlert.detail);
      } else {
        this.envAlertEl.classList.add('hidden');
        this.envAlertEl.classList.remove('is-entering', 'is-exiting', 'is-pulsing');
      }
    }
  }

  private renderHudSynergyDock(snapshot: SynergySnapshot | null | undefined): void {
    if (!snapshot || !this.synergyDockEl) {
      return;
    }
    const lockedId = snapshot.awakening?.locked?.id ?? '';
    const activeBts = (snapshot.breakthroughs ?? []).filter((b) => b.isActive);
    const activeCirs = (snapshot.circuits ?? []).filter((c) => c.isActive);
    const cacheKey = `${lockedId}|${activeBts.map((b) => b.def.id).join(',')}|${activeCirs
      .map((c) => c.def.id)
      .join(',')}`;

    if (cacheKey === this.lastSynergyDockKey) {
      return;
    }
    this.lastSynergyDockKey = cacheKey;

    if (!snapshot.awakening.locked && activeBts.length === 0 && activeCirs.length === 0) {
      this.synergyDockEl.classList.add('hidden');
      this.synergyDockEl.innerHTML = '';
      return;
    }

    this.synergyDockEl.classList.remove('hidden');
    const parts: string[] = [];

    if (snapshot.awakening.locked) {
      const aw = snapshot.awakening.locked;
      const twinIcon = renderAwakeningTwinBadgeHTML(
        BRANCH_TO_ICON_ID[aw.primaryBranch],
        BRANCH_TO_ICON_ID[aw.secondaryBranch],
        { boxSize: 20, accentColor: aw.accentColor }
      );
      parts.push(
        `<span class="hud-syn-emblem" style="--syn-color:${aw.accentColor}" title="${aw.name}: ${aw.formula}">${twinIcon}<span>${aw.name}</span></span>`
      );
    }

    if (activeBts.length > 0 || activeCirs.length > 0) {
      const icons: string[] = [];
      for (const bt of activeBts) {
        const framedMod = renderFramedIconHTML(
          getModuleBranchIconId(bt.def.targetModule),
          {
            tier: getModuleTier(bt.def.targetModule),
            boxSize: 24,
            iconSize: 13,
            color: '#facc15',
            title: `${bt.def.name}: ${bt.def.formula}`,
          }
        );
        icons.push(framedMod);
      }
      for (const cir of activeCirs) {
        const cirIcon = renderIconHTML('ui-circuit', {
          size: 14,
          color: cir.def.accentColor,
        });
        icons.push(
          `<span class="hud-syn-mini-icon is-cir" style="--syn-color:${cir.def.accentColor}" title="${cir.def.name}: ${cir.def.formula}">${cirIcon}</span>`
        );
      }
      parts.push(`<div class="hud-syn-icon-row">${icons.join('')}</div>`);
    }

    this.synergyDockEl.innerHTML = parts.join('');
  }

  private renderToastVisualIcon(toast: SynergyActivationToast): string {
    if (toast.kind === 'awakening') {
      const aw = AWAKENING_DEFINITIONS.find((a) => a.id === toast.id);
      if (aw) {
        return renderAwakeningTwinBadgeHTML(
          BRANCH_TO_ICON_ID[aw.primaryBranch],
          BRANCH_TO_ICON_ID[aw.secondaryBranch],
          { boxSize: 22, accentColor: aw.accentColor }
        );
      }
      return renderIconHTML('ui-awakening', { size: 18, color: toast.accentColor });
    }
    if (toast.kind === 'breakthrough') {
      const bt = BREAKTHROUGH_DEFINITIONS.find((b) => b.id === toast.id);
      if (bt) {
        return renderFramedIconHTML(getModuleBranchIconId(bt.targetModule), {
          tier: getModuleTier(bt.targetModule),
          boxSize: 24,
          iconSize: 14,
          color: '#facc15',
        });
      }
      return renderIconHTML('ui-breakthrough', { size: 18, color: '#facc15' });
    }
    return renderIconHTML('ui-circuit', { size: 18, color: toast.accentColor });
  }

  /**
   * Slides a sleek 2.2s Micro-Toast at top-center whenever an Awakening, Breakthrough,
   * or Synergy Circuit activates (never obscures the player tank, zero OS emojis).
   */
  public showSynergyToast(toast: SynergyActivationToast): void {
    if (!toast || !this.toastStackEl) {
      return;
    }
    const el = document.createElement('div');
    el.className = `hud-micro-toast hud-toast-${toast.kind}`;
    el.style.setProperty('--toast-accent', toast.accentColor);

    const badgeIconId =
      toast.kind === 'awakening'
        ? 'ui-awakening'
        : toast.kind === 'breakthrough'
          ? 'ui-breakthrough'
          : 'ui-circuit';
    const badgeLabel =
      toast.kind === 'awakening'
        ? 'THỨC TỈNH'
        : toast.kind === 'breakthrough'
          ? 'ĐỘT PHÁ'
          : 'MẠCH';

    el.innerHTML = `
      <span class="hud-toast-icon">${this.renderToastVisualIcon(toast)}</span>
      <span class="hud-toast-badge">${renderIconHTML(badgeIconId, { size: 11, color: toast.accentColor })}<span>${badgeLabel}</span></span>
      <strong class="hud-toast-name">${toast.title}</strong>
      <span class="hud-toast-sep">•</span>
      <span class="hud-toast-formula">${toast.formula}</span>
    `;
    this.toastStackEl.appendChild(el);

    window.setTimeout(() => {
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 240);
    }, SYNERGY_CONFIG.toastDurationMs);
  }

  /**
   * Spawns a crisp floating micro-callout (`+1 HP`, `+1 SHIELD`, `-CD`) drifting gently above center.
   */
  public showFloatingCallout(text: string, colorHex: string): void {
    if (!this.calloutLayerEl) {
      return;
    }
    const el = document.createElement('span');
    el.className = 'hud-float-callout';
    el.textContent = text;
    el.style.color = colorHex;
    const jitterX = (Math.random() - 0.5) * 64;
    el.style.setProperty('--callout-x', `${jitterX.toFixed(0)}px`);
    this.calloutLayerEl.appendChild(el);

    window.setTimeout(() => {
      el.remove();
    }, SYNERGY_CONFIG.floatingTextDurationMs);
  }

  private renderHpSegments(hp: number, maxHp: number): void {
    this.hpSegmentsEl.innerHTML = '';
    const ratio = maxHp > 0 ? hp / maxHp : 0;
    const fillClass =
      ratio > 0.5 ? 'seg-hp-high' : ratio > 0.25 ? 'seg-hp-mid' : 'seg-hp-low';

    for (let i = 0; i < maxHp; i++) {
      const seg = document.createElement('div');
      seg.className = `hud-segment ${i < hp ? fillClass : 'seg-empty'}`;
      this.hpSegmentsEl.appendChild(seg);
    }
  }

  private renderShieldSegments(currentShield: number, maxShield: number): void {
    this.shieldSegmentsEl.innerHTML = '';
    for (let i = 0; i < maxShield; i++) {
      const seg = document.createElement('div');
      seg.className = `hud-segment ${i < currentShield ? 'seg-shield' : 'seg-empty'}`;
      this.shieldSegmentsEl.appendChild(seg);
    }
  }

  public showUpgradeModal(
    choices: readonly UpgradeCardDefinition[],
    level: number,
    loadout: PlayerLoadoutSnapshot
  ): void {
    this.levelUpUI.show(choices, level, loadout);
  }

  /**
   * Tactical 2-card Awakening Secondary Core Picker shown in the `2-2-2 -> 3-2-2` case.
   * Supports both direct card click and `1` / `2` keyboard hotkeys.
   */
  public showAwakeningPicker(choice: PendingAwakeningChoice): void {
    this.awakeningPickerOptionsEl.innerHTML = '';
    this.activeAwakeningOptionIds = choice.options.map((o) => o.id);

    for (let idx = 0; idx < choice.options.length; idx++) {
      const opt = choice.options[idx];
      const keyNum = String(idx + 1);
      const priIconId = BRANCH_TO_ICON_ID[opt.primaryBranch];
      const secIconId = BRANCH_TO_ICON_ID[opt.secondaryBranch];

      const primaryFrame = renderFramedIconHTML(priIconId, {
        tier: 3,
        boxSize: 48,
        iconSize: 28,
        color: '#ffffff',
        extraClass: 'aw-core-sq-frame',
      });
      const secondaryFrame = renderFramedIconHTML(secIconId, {
        tier: 2,
        boxSize: 48,
        iconSize: 28,
        color: '#ffffff',
        extraClass: 'aw-core-sq-frame',
      });
      const ctaBar = renderTacticalButtonHTML({
        label: 'CHỌN',
        variant: 'basic',
        size: 'sm',
        keycap: keyNum,
        asDiv: true,
        extraClass: 'aw-card-cta-btn',
      });

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-awakening-option-btn';
      btn.style.setProperty('--aw-accent', opt.accentColor);
      btn.innerHTML = `
        <div class="aw-card-inner">
          <div class="aw-card-header">
            <span class="aw-card-name">${opt.name}</span>
            <span class="aw-card-keybox">${keyNum}</span>
          </div>

          <div class="aw-card-viewport">
            <span class="tac-corner is-tl" aria-hidden="true"></span>
            <span class="tac-corner is-tr" aria-hidden="true"></span>
            <span class="tac-corner is-bl" aria-hidden="true"></span>
            <span class="tac-corner is-br" aria-hidden="true"></span>
            <div class="aw-card-pair">
              ${primaryFrame}
              <span class="aw-pair-plus">+</span>
              ${secondaryFrame}
            </div>
          </div>

          <p class="hud-aw-opt-formula">${opt.formula}</p>

          <div class="aw-card-cta-wrap">
            ${ctaBar}
          </div>
        </div>
      `;
      btn.addEventListener('click', () => {
        this.callbacks.onSelectAwakening(opt.id);
      });
      this.awakeningPickerOptionsEl.appendChild(btn);
    }

    this.awakeningPickerOverlayEl.classList.remove('hidden');
    window.addEventListener('keydown', this.onAwakeningKeyDownBound, true);
  }

  public hideAwakeningPicker(): void {
    window.removeEventListener('keydown', this.onAwakeningKeyDownBound, true);
    this.activeAwakeningOptionIds = [];
    this.awakeningPickerOverlayEl.classList.add('hidden');
    this.awakeningPickerOptionsEl.innerHTML = '';
  }

  private handleAwakeningKeyDown(event: KeyboardEvent): void {
    if (this.activeAwakeningOptionIds.length === 0) {
      return;
    }
    let idx = -1;
    if (event.code === 'Digit1' || event.code === 'Numpad1' || event.key === '1') {
      idx = 0;
    } else if (
      event.code === 'Digit2' ||
      event.code === 'Numpad2' ||
      event.key === '2'
    ) {
      idx = 1;
    }
    if (idx >= 0 && idx < this.activeAwakeningOptionIds.length) {
      event.preventDefault();
      event.stopPropagation();
      const chosenId = this.activeAwakeningOptionIds[idx];
      this.callbacks.onSelectAwakening(chosenId);
    }
  }

  public hideUpgradeModal(): void {
    this.closeSkillTree();
    this.levelUpUI.hide();
  }

  public showGameOver(elapsedSeconds: number, kills: number, level: number): void {
    this.finalStatsEl.textContent = `Level ${level}  ·  Thời gian: ${this.formatTime(
      elapsedSeconds
    )}  ·  Quái tiêu diệt: ${kills}`;
    this.gameOverEl.classList.remove('hidden');
  }

  public hideGameOver(): void {
    this.gameOverEl.classList.add('hidden');
  }

  private formatTime(totalSeconds: number): string {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(clamped / 60);
    const seconds = clamped % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  public dispose(): void {
    if (this.soundSubtitleTimer !== null) {
      window.clearTimeout(this.soundSubtitleTimer);
      this.soundSubtitleTimer = null;
    }
    this.setMainMenuOpen(false);
    this.hideAwakeningPicker();
    this.unsubSettings();
    this.pauseUI.dispose();
    this.settingsUI.dispose();
    this.levelUpUI.dispose();
    this.skillTreeUI.dispose();
    this.root.remove();
  }
}
