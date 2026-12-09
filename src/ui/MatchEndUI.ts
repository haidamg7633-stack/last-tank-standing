import { GAME_CONFIG } from '../config/gameConfig';
import type { IconId } from '../config/iconManifest';
import { SettingsManager } from '../core/SettingsManager';
import type { UpgradeTier } from '../systems/UpgradeSystem';
import { renderIconHTML } from './IconRenderer';
import { renderTacticalButtonHTML } from './TacticalButton';

export type MatchOutcome = 'VICTORY' | 'DEFEAT';

export interface MatchFinalUpgradeItem {
  readonly iconId: IconId;
  readonly name: string;
  readonly tier: UpgradeTier;
  readonly isModule: boolean;
}

export interface MatchUpgradeMilestone {
  readonly timeSec: number;
  readonly iconId: IconId;
  readonly name: string;
  readonly tier: UpgradeTier;
  readonly isModule: boolean;
}

export interface MatchEndReportData {
  readonly outcome: MatchOutcome;
  readonly tankName: string;
  readonly tankNumber: number;
  readonly mapName: string;
  readonly stageCode: string;
  readonly elapsedSeconds: number;
  readonly kills: number;
  readonly damageDealt: number;
  readonly totalUpgrades: number;
  readonly isNewRecord: boolean;
  readonly finalUpgrades: readonly MatchFinalUpgradeItem[];
  readonly upgradeTimeline: readonly MatchUpgradeMilestone[];
}

export interface MatchEndUICallbacks {
  onReturnToGarage: () => void;
  onReplay: () => void;
  canHandleInput: () => boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatClockMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function extractCallsignLetters(tankName: string, tankNumber: number): string {
  const full = SettingsManager.deriveTankCallsign(tankName, tankNumber);
  const letters = full.replace(/\d+$/, '');
  return letters || 'RT';
}

function sampleTimelineMilestones(
  all: readonly MatchUpgradeMilestone[],
  maxCards: number
): readonly MatchUpgradeMilestone[] {
  if (all.length <= maxCards) {
    return all;
  }

  const indexed = all.map((item, idx) => ({ item, idx }));
  const modules = indexed.filter((entry) => entry.item.isModule);
  const source = modules.length >= maxCards ? modules : indexed;

  if (source.length <= maxCards) {
    return source.map((entry) => entry.item);
  }

  const picked: MatchUpgradeMilestone[] = [];
  const lastIdx = source.length - 1;
  for (let i = 0; i < maxCards; i++) {
    const pos = Math.round((i / (maxCards - 1)) * lastIdx);
    picked.push(source[pos].item);
  }
  return picked;
}

const DEFEAT_END_ICON_SVG = `
  <svg class="me-end-marker-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" aria-hidden="true">
    <line x1="6" y1="6" x2="18" y2="18" />
    <line x1="18" y1="6" x2="6" y2="18" />
  </svg>
`;

const VICTORY_END_ICON_SVG = `
  <svg class="me-end-marker-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <line x1="6" y1="4" x2="6" y2="20" />
    <path d="M6 5.2H18.5L15.6 9.5L18.5 13.8H6Z" fill="currentColor" fill-opacity="0.28" />
  </svg>
`;

/**
 * Ruined industrial battlefield backdrop mounted strictly BEHIND the transparent
 * WebGL canvas (`z-index: 0`) so the real 3D tank & glowing blue turntable render
 * cleanly in front of the skyline and beneath the overhead volumetric spotlight cone.
 */
const BATTLEFIELD_SILHOUETTE_SVG = `
  <svg class="me-backdrop-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="me-sky" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#0f1317" />
        <stop offset="46%" stop-color="#1c2228" />
        <stop offset="68%" stop-color="#2c333c" />
        <stop offset="100%" stop-color="#15191e" />
      </linearGradient>
      <radialGradient id="me-stage-floor-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#5aa8f5" stop-opacity="0.22" />
        <stop offset="60%" stop-color="#38bdf8" stop-opacity="0.06" />
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Gunmetal dark sky -->
    <rect width="1600" height="900" fill="url(#me-sky)" />

    <!-- Distant industrial haze silhouettes -->
    <g fill="#232930" opacity="0.72">
      <polygon points="0,468 72,408 175,438 242,388 368,418 442,466 532,442 618,488 732,432 814,482 952,422 1094,458 1244,412 1384,452 1512,408 1600,442 1600,620 0,620" />
    </g>

    <!-- Midground ruined city & bunker facade -->
    <g fill="#191e24" stroke="#2c343d" stroke-width="2">
      <polygon points="0,335 72,388 168,360 220,382 288,332 372,380 412,345 480,385 520,575 0,575" />
      <polygon points="1030,432 1110,392 1165,415 1225,380 1300,424 1350,575 1010,575" />
      <polygon points="1390,346 1480,312 1545,352 1600,324 1600,575 1370,575" />
    </g>

    <!-- Ruined building window cutouts -->
    <g fill="#0e1216" opacity="0.86">
      <rect x="26" y="422" width="18" height="22" />
      <rect x="54" y="422" width="18" height="22" />
      <rect x="82" y="422" width="18" height="22" />
      <rect x="110" y="422" width="18" height="22" />
      <rect x="148" y="422" width="18" height="22" />
      <rect x="176" y="422" width="18" height="22" />
      <rect x="26" y="460" width="18" height="22" />
      <rect x="54" y="460" width="18" height="22" />
      <rect x="82" y="460" width="18" height="22" />
      <rect x="148" y="460" width="18" height="22" />
      <rect x="234" y="438" width="20" height="24" />
      <rect x="264" y="438" width="20" height="24" />
      <rect x="294" y="438" width="20" height="24" />
      <rect x="234" y="476" width="20" height="24" />
      <rect x="264" y="476" width="20" height="24" />
      <rect x="366" y="446" width="22" height="26" />
      <rect x="398" y="446" width="22" height="26" />
      <rect x="430" y="446" width="22" height="26" />
      <rect x="1438" y="392" width="20" height="26" />
      <rect x="1470" y="392" width="20" height="26" />
      <rect x="1502" y="392" width="20" height="26" />
      <rect x="1438" y="432" width="20" height="26" />
      <rect x="1470" y="432" width="20" height="26" />
    </g>

    <!-- Leaning utility poles & sagging wires -->
    <g stroke="#2a313a" stroke-width="5" stroke-linecap="round" fill="none">
      <line x1="836" y1="565" x2="862" y2="390" />
      <line x1="834" y1="418" x2="886" y2="425" stroke-width="4" />
      <line x1="830" y1="448" x2="880" y2="455" stroke-width="3.5" />

      <line x1="1088" y1="565" x2="1062" y2="408" />
      <line x1="1040" y1="434" x2="1090" y2="428" stroke-width="4" />
    </g>
    <g stroke="#39434f" stroke-width="2" fill="none" opacity="0.85">
      <path d="M 838 420 Q 950 474 1044 434" />
      <path d="M 884 425 Q 978 464 1088 428" />
      <path d="M 832 450 Q 960 488 1068 452" />
      <path d="M 1088 428 Q 1168 458 1264 400" />
    </g>

    <!-- Lattice radio / crane tower on right -->
    <g stroke="#2a323b" stroke-width="2.2" fill="none" opacity="0.9">
      <line x1="1246" y1="565" x2="1282" y2="270" />
      <line x1="1312" y1="565" x2="1282" y2="270" />
      <line x1="1256" y1="482" x2="1302" y2="482" />
      <line x1="1264" y1="412" x2="1296" y2="412" />
      <line x1="1272" y1="348" x2="1290" y2="348" />
      <line x1="1256" y1="482" x2="1296" y2="412" />
      <line x1="1302" y1="482" x2="1264" y2="412" />
      <line x1="1264" y1="412" x2="1290" y2="348" />
      <line x1="1296" y1="412" x2="1272" y2="348" />
    </g>

    <!-- Lower bunker deck floor -->
    <rect x="0" y="544" width="1600" height="356" fill="#171b20" />
    <line x1="0" y1="544" x2="1600" y2="544" stroke="#313942" stroke-width="2" />

    <!-- Soft ambient pool under the 3D turntable stage (left-center) -->
    <ellipse cx="350" cy="490" rx="260" ry="74" fill="url(#me-stage-floor-glow)" />
  </svg>
`;

/**
 * Full-screen Tactical Match End Report (`BIÊN BẢN TRẬN`) closely matching the
 * target design layout:
 * - Separate backdrop layer (`z-index: 0`) sits strictly behind the WebGL `<canvas>` (`z-index: 1`)
 *   so the live 3D final Player tank + glowing circular turntable (`MatchEndVisual`)
 *   renders inside the illuminated upper-left stage in front of the ruined skyline.
 * - Balanced generous top/bottom margins and uniform gaps across every panel.
 * - Gunmetal/slate-steel (`#2A2F35`, `#1E2226`) panels with corner rivets, chamfers,
 *   amber/cyan technical lines, and hazard stripes (ZERO purple).
 * - Bottom-left header displays real Player callsign abbreviation, tank name, and number.
 */
export class MatchEndUI {
  private readonly backdropLayerEl: HTMLDivElement;
  private readonly root: HTMLDivElement;
  private readonly callbacks: MatchEndUICallbacks;

  private readonly statusTagEl: HTMLSpanElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly turntableStageEl: HTMLDivElement;
  private readonly recordBadgeEl: HTMLDivElement;

  private readonly statTimeEl: HTMLDivElement;
  private readonly statKillsEl: HTMLDivElement;
  private readonly statDamageEl: HTMLDivElement;
  private readonly statUpgradesEl: HTMLDivElement;

  private readonly callsignCodeEl: HTMLSpanElement;
  private readonly tankNameEl: HTMLDivElement;
  private readonly tankNumberEl: HTMLDivElement;
  private readonly finalUpgradesEl: HTMLDivElement;

  private readonly timelineRailDotsEl: HTMLDivElement;
  private readonly timelineEndMarkerEl: HTMLDivElement;
  private readonly timelineEndTimeEl: HTMLSpanElement;
  private readonly timelineCardsEl: HTMLDivElement;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private visible = false;
  private listenersAttached = false;

  constructor(container: HTMLElement, callbacks: MatchEndUICallbacks) {
    this.callbacks = callbacks;
    this.onKeyDownBound = this.handleKeyDown.bind(this);

    const cfg = GAME_CONFIG.matchEnd;

    // 1. Backdrop Layer mounted strictly behind the transparent WebGL canvas (z-index: 0)
    this.backdropLayerEl = document.createElement('div');
    this.backdropLayerEl.className = 'me-backdrop-layer hidden';
    this.backdropLayerEl.setAttribute('aria-hidden', 'true');
    this.backdropLayerEl.innerHTML = `
      ${BATTLEFIELD_SILHOUETTE_SVG}
      <div class="me-vignette"></div>
    `;
    container.appendChild(this.backdropLayerEl);

    // 2. Transparent UI Overlay Layer sitting cleanly above the WebGL canvas (z-index: 960)
    this.root = document.createElement('div');
    this.root.className = 'match-end-overlay hidden';
    this.root.dataset.matchEnd = 'overlay';
    this.root.innerHTML = `
      <div class="me-shell">
        <!-- UPPER HALF: Left (Title + Open 3D Turntable Showcase) | Right (4 Battle Stat Cards) -->
        <section class="me-upper-grid">
          <div class="me-left-hero-col">
            <header class="me-header-block">
              <div class="me-title-row">
                <h1 class="me-title">${cfg.title}</h1>
                <span class="me-status-tag is-victory" data-me="status-tag">${cfg.victoryTag}</span>
              </div>
              <div class="me-title-rule" aria-hidden="true"></div>
              <p class="me-subtitle" data-me="subtitle">Xe RT-07 · Rùa Thép · Vùng Rừng rậm</p>
            </header>

            <!-- Live 3D Turntable Stage Window (WebGL MatchEndVisual renders strictly inside this rect) -->
            <div
              class="me-turntable-stage"
              data-me="turntable-stage"
              title="Kéo chuột ngang để xoay 360° mô hình xe cuối trận"
            >
              <span class="me-stage-drag-hint">Kéo để xoay 360°</span>
            </div>
          </div>

          <section class="me-stats-cluster" aria-label="${cfg.statsSectionTitle}">
            <!-- Floating Hexagonal New Record Badge (only shown when beating a record) -->
            <div class="me-record-badge hidden" data-me="record-badge" aria-label="${cfg.newRecordTop} ${cfg.newRecordBottom}">
              <svg class="me-record-hex-svg" viewBox="0 0 96 106" aria-hidden="true">
                <polygon class="me-record-hex-outer" points="48,3 92,28 92,78 48,103 4,78 4,28" />
                <polygon class="me-record-hex-ring" points="48,10 85,31.5 85,74.5 48,96 11,74.5 11,31.5" />
                <polygon class="me-record-hex-core" points="48,16 79,34.5 79,71.5 48,90 17,71.5 17,34.5" />
              </svg>
              <span class="me-record-text">
                <span class="me-record-top">${cfg.newRecordTop}</span>
                <span class="me-record-bottom">${cfg.newRecordBottom}</span>
              </span>
            </div>

            <div class="me-stats-heading">
              <span class="me-heading-dot" aria-hidden="true"></span>
              <span class="me-heading-label">${cfg.statsSectionTitle}</span>
              <span class="me-heading-line" aria-hidden="true"></span>
            </div>

            <div class="me-stats-grid">
              <div class="me-stat-card">
                <span class="me-rivet is-tl" aria-hidden="true"></span>
                <span class="me-rivet is-tr" aria-hidden="true"></span>
                <span class="me-rivet is-bl" aria-hidden="true"></span>
                <span class="me-rivet is-br" aria-hidden="true"></span>
                <div class="me-stat-label">${cfg.statLabels.time}</div>
                <div class="me-stat-divider" aria-hidden="true"></div>
                <div class="me-stat-value" data-me="stat-time">00:00</div>
              </div>

              <div class="me-stat-card">
                <span class="me-rivet is-tl" aria-hidden="true"></span>
                <span class="me-rivet is-tr" aria-hidden="true"></span>
                <span class="me-rivet is-bl" aria-hidden="true"></span>
                <span class="me-rivet is-br" aria-hidden="true"></span>
                <div class="me-stat-label">${cfg.statLabels.kills}</div>
                <div class="me-stat-divider" aria-hidden="true"></div>
                <div class="me-stat-value" data-me="stat-kills">0</div>
              </div>

              <div class="me-stat-card">
                <span class="me-rivet is-tl" aria-hidden="true"></span>
                <span class="me-rivet is-tr" aria-hidden="true"></span>
                <span class="me-rivet is-bl" aria-hidden="true"></span>
                <span class="me-rivet is-br" aria-hidden="true"></span>
                <div class="me-stat-label">${cfg.statLabels.damage}</div>
                <div class="me-stat-divider" aria-hidden="true"></div>
                <div class="me-stat-value" data-me="stat-damage">0</div>
              </div>

              <div class="me-stat-card">
                <span class="me-rivet is-tl" aria-hidden="true"></span>
                <span class="me-rivet is-tr" aria-hidden="true"></span>
                <span class="me-rivet is-bl" aria-hidden="true"></span>
                <span class="me-rivet is-br" aria-hidden="true"></span>
                <div class="me-stat-label">${cfg.statLabels.upgrades}</div>
                <div class="me-stat-divider" aria-hidden="true"></div>
                <div class="me-stat-value" data-me="stat-upgrades">0</div>
              </div>
            </div>
          </section>
        </section>

        <!-- LOWER HALF: Left (Player Callsign, Name, Number & Final Upgrades) | Right (Upgrade Timeline) -->
        <main class="me-lower-grid">
          <section class="me-panel me-vehicle-panel" aria-label="Thông tin xe và nâng cấp cuối trận">
            <span class="me-panel-accent" aria-hidden="true"></span>
            <span class="me-rivet is-tl" aria-hidden="true"></span>
            <span class="me-rivet is-tr" aria-hidden="true"></span>
            <span class="me-rivet is-bl" aria-hidden="true"></span>
            <span class="me-rivet is-br" aria-hidden="true"></span>

            <div class="me-vehicle-header">
              <div class="me-hex-rank" aria-hidden="true">
                <svg class="me-hex-rank-svg" viewBox="0 0 64 72">
                  <polygon class="me-hex-rank-outer" points="32,2 61,18.5 61,53.5 32,70 3,53.5 3,18.5" />
                  <polygon class="me-hex-rank-ring" points="32,7.5 56,21 56,51 32,64.5 8,51 8,21" />
                  <polygon class="me-hex-rank-core" points="32,12.5 51.5,23.5 51.5,48.5 32,59.5 12.5,48.5 12.5,23.5" />
                </svg>
                <span class="me-hex-rank-code" data-me="callsign-code">RT</span>
              </div>

              <div class="me-vehicle-identity">
                <div class="me-tank-name" data-me="tank-name">RÙA THÉP</div>
                <div class="me-tank-meta" data-me="tank-number">Số hiệu 07</div>
              </div>
            </div>

            <div class="me-panel-divider" aria-hidden="true"></div>

            <div class="me-final-upgrades-block">
              <div class="me-sub-heading">${cfg.finalUpgradesTitle}</div>
              <div class="me-final-upgrades-list" data-me="final-upgrades"></div>
            </div>

            <div class="me-hazard-bar is-bottom" aria-hidden="true"></div>
          </section>

          <section class="me-panel me-timeline-panel" aria-label="${cfg.timelineTitle}">
            <span class="me-panel-accent is-amber" aria-hidden="true"></span>
            <span class="me-rivet is-tl" aria-hidden="true"></span>
            <span class="me-rivet is-tr" aria-hidden="true"></span>
            <span class="me-rivet is-bl" aria-hidden="true"></span>
            <span class="me-rivet is-br" aria-hidden="true"></span>

            <div class="me-timeline-top">
              <div class="me-timeline-heading">${cfg.timelineTitle}</div>
              <span class="me-timeline-rule" aria-hidden="true"></span>
            </div>

            <div class="me-timeline-track-area">
              <div class="me-timeline-rail-wrap">
                <div class="me-timeline-rail" aria-hidden="true"></div>
                <div class="me-timeline-dots" data-me="timeline-dots"></div>
              </div>
              <div class="me-timeline-end-wrap">
                <div class="me-timeline-end-box" data-me="timeline-end-marker">${DEFEAT_END_ICON_SVG}</div>
                <span class="me-timeline-end-time" data-me="timeline-end-time">00:00</span>
              </div>
            </div>

            <div class="me-timeline-cards" data-me="timeline-cards"></div>
          </section>
        </main>

        <!-- BOTTOM NAVIGATION BAR -->
        <footer class="me-bottom-bar">
          <div class="me-footer-hints">
            <span class="me-hint-pair">
              <span class="me-keycap-hint">ESC</span>
              <span class="me-hint-text">về hầm</span>
            </span>
            <span class="me-hint-pair">
              <span class="me-keycap-hint">ENTER</span>
              <span class="me-hint-text">chơi lại</span>
            </span>
          </div>

          <div class="me-bottom-actions">
            ${renderTacticalButtonHTML({
              label: 'VỀ HẦM',
              variant: 'basic',
              size: 'md',
              keycap: 'ESC',
              dataAttr: 'data-me="return-garage"',
              extraClass: 'me-action-btn me-back-btn',
            })}
            <div class="me-primary-btn-frame">
              ${renderTacticalButtonHTML({
                label: 'CHƠI LẠI',
                variant: 'special',
                size: 'md',
                keycap: 'ENTER',
                dataAttr: 'data-me="replay"',
                extraClass: 'me-action-btn me-replay-btn',
              })}
            </div>
          </div>
        </footer>
      </div>
    `;

    container.appendChild(this.root);

    this.statusTagEl = this.query<HTMLSpanElement>('[data-me="status-tag"]');
    this.subtitleEl = this.query<HTMLParagraphElement>('[data-me="subtitle"]');
    this.turntableStageEl = this.query<HTMLDivElement>('[data-me="turntable-stage"]');
    this.recordBadgeEl = this.query<HTMLDivElement>('[data-me="record-badge"]');

    this.statTimeEl = this.query<HTMLDivElement>('[data-me="stat-time"]');
    this.statKillsEl = this.query<HTMLDivElement>('[data-me="stat-kills"]');
    this.statDamageEl = this.query<HTMLDivElement>('[data-me="stat-damage"]');
    this.statUpgradesEl = this.query<HTMLDivElement>('[data-me="stat-upgrades"]');

    this.callsignCodeEl = this.query<HTMLSpanElement>('[data-me="callsign-code"]');
    this.tankNameEl = this.query<HTMLDivElement>('[data-me="tank-name"]');
    this.tankNumberEl = this.query<HTMLDivElement>('[data-me="tank-number"]');
    this.finalUpgradesEl = this.query<HTMLDivElement>('[data-me="final-upgrades"]');

    this.timelineRailDotsEl = this.query<HTMLDivElement>('[data-me="timeline-dots"]');
    this.timelineEndMarkerEl = this.query<HTMLDivElement>('[data-me="timeline-end-marker"]');
    this.timelineEndTimeEl = this.query<HTMLSpanElement>('[data-me="timeline-end-time"]');
    this.timelineCardsEl = this.query<HTMLDivElement>('[data-me="timeline-cards"]');

    this.query<HTMLButtonElement>('[data-me="return-garage"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.callbacks.onReturnToGarage();
        }
      }
    );

    this.query<HTMLButtonElement>('[data-me="replay"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.callbacks.onReplay();
        }
      }
    );
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`MatchEndUI element missing: ${selector}`);
    }
    return el;
  }

  public getTurntableStageElement(): HTMLElement {
    return this.turntableStageEl;
  }

  public show(report: MatchEndReportData): void {
    const cfg = GAME_CONFIG.matchEnd;
    const isVictory = report.outcome === 'VICTORY';

    this.root.classList.toggle('is-victory', isVictory);
    this.root.classList.toggle('is-defeat', !isVictory);
    this.backdropLayerEl.classList.toggle('is-victory', isVictory);
    this.backdropLayerEl.classList.toggle('is-defeat', !isVictory);

    // 1. Header & Status Tag
    this.statusTagEl.textContent = isVictory ? cfg.victoryTag : cfg.defeatTag;
    this.statusTagEl.classList.toggle('is-victory', isVictory);
    this.statusTagEl.classList.toggle('is-defeat', !isVictory);

    const safeTankName =
      report.tankName.trim() || GAME_CONFIG.garage.identity.defaultName;
    const numStr = SettingsManager.formatTankNumber(report.tankNumber);
    const abbr = extractCallsignLetters(safeTankName, report.tankNumber);
    this.subtitleEl.textContent = `Xe ${abbr}-${numStr} · ${safeTankName} · Vùng ${report.mapName}`;

    // 2. New Record Badge
    this.recordBadgeEl.classList.toggle('hidden', !report.isNewRecord);

    // 3. 4 Stat Cards
    const endClock = formatClockMMSS(report.elapsedSeconds);
    this.statTimeEl.textContent = endClock;
    this.statKillsEl.textContent = String(Math.max(0, Math.floor(report.kills)));
    this.statDamageEl.textContent = String(Math.max(0, Math.round(report.damageDealt)));
    this.statUpgradesEl.textContent = String(Math.max(0, Math.floor(report.totalUpgrades)));

    // 4. Vehicle Identity (real player abbreviation, name, and number — no extra engineer text)
    this.callsignCodeEl.textContent = abbr;
    this.tankNameEl.textContent = safeTankName;
    this.tankNumberEl.textContent = `Số hiệu ${numStr}`;
    this.renderFinalUpgrades(report.finalUpgrades);

    // 5. Upgrade Timeline
    this.timelineEndMarkerEl.innerHTML = isVictory
      ? VICTORY_END_ICON_SVG
      : DEFEAT_END_ICON_SVG;
    this.timelineEndMarkerEl.classList.toggle('is-victory', isVictory);
    this.timelineEndMarkerEl.classList.toggle('is-defeat', !isVictory);
    this.timelineEndTimeEl.textContent = endClock;
    this.renderTimeline(report.upgradeTimeline);

    this.visible = true;
    this.backdropLayerEl.classList.remove('hidden');
    this.root.classList.remove('hidden');
    this.attachListeners();
  }

  public hide(): void {
    this.visible = false;
    this.backdropLayerEl.classList.add('hidden');
    this.root.classList.add('hidden');
    this.detachListeners();
  }

  public get isVisible(): boolean {
    return this.visible;
  }

  private renderFinalUpgrades(items: readonly MatchFinalUpgradeItem[]): void {
    if (items.length === 0) {
      this.finalUpgradesEl.innerHTML = `<div class="me-empty-note">${GAME_CONFIG.matchEnd.emptyUpgradesHint}</div>`;
      return;
    }

    this.finalUpgradesEl.innerHTML = items
      .map(
        (item) => `
          <div class="me-final-slot is-tier-${item.tier}" title="${escapeHtml(item.name)} · Bậc ${item.tier}">
            <div class="me-final-slot-box">
              ${renderIconHTML(item.iconId, { size: 34, className: 'me-final-icon-img' })}
            </div>
            <span class="me-final-tier-pill is-tier-${item.tier}">${item.tier}</span>
          </div>
        `
      )
      .join('');
  }

  private renderTimeline(allMilestones: readonly MatchUpgradeMilestone[]): void {
    const sampled = sampleTimelineMilestones(
      allMilestones,
      GAME_CONFIG.matchEnd.maxTimelineCards
    );

    if (sampled.length === 0) {
      this.timelineRailDotsEl.innerHTML = '';
      this.timelineCardsEl.innerHTML = `<div class="me-empty-note is-timeline">${GAME_CONFIG.matchEnd.emptyTimelineHint}</div>`;
      return;
    }

    this.timelineRailDotsEl.innerHTML = sampled
      .map(
        (m) => `
          <div class="me-timeline-dot-slot">
            <span class="me-timeline-dot is-tier-${m.tier}" aria-hidden="true"></span>
          </div>
        `
      )
      .join('');

    this.timelineCardsEl.innerHTML = sampled
      .map(
        (m, idx) => `
          <div class="me-milestone-card is-tier-${m.tier}" style="--me-card-tilt: ${
            idx % 2 === 0 ? '-0.8deg' : '0.6deg'
          }">
            <div class="me-milestone-time-plate">${formatClockMMSS(m.timeSec)}</div>
            <div class="me-milestone-body">
              <div class="me-milestone-icon-wrap is-tier-${m.tier}">
                ${renderIconHTML(m.iconId, { size: 28, className: 'me-milestone-icon-img' })}
              </div>
              <div class="me-milestone-name">${escapeHtml(m.name)}</div>
              <div class="me-milestone-level">cấp ${m.tier}</div>
            </div>
          </div>
        `
      )
      .join('');
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.visible || !this.callbacks.canHandleInput() || event.repeat) {
      return;
    }

    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onReturnToGarage();
    } else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onReplay();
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

  public dispose(): void {
    this.hide();
    this.backdropLayerEl.remove();
    this.root.remove();
  }
}
