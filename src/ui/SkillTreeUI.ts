import {
  BRANCH_TO_ICON_ID,
  getIconMeta,
  getModuleBranchIconId,
  getModuleTier,
  getTierRoman,
  ICON_MANIFEST,
  STAT_LINE_TO_ICON_ID,
  type IconId,
} from '../config/iconManifest';
import {
  AWAKENING_DEFINITIONS,
  BRANCH_META,
  BREAKTHROUGH_DEFINITIONS,
  CIRCUIT_DEFINITIONS,
  type BreakthroughDefinition,
  type CircuitRequirement,
} from '../config/synergyConfig';
import type {
  ModuleBranchCode,
  ModuleId,
  UpgradeTier,
} from '../systems/UpgradeSystem';
import {
  renderAwakeningTwinBadgeHTML,
  renderFramedIconHTML,
  renderIconHTML,
} from './IconRenderer';
import type { PlayerLoadoutSnapshot } from './LevelUpUI';
import { renderTacticalButtonHTML } from './TacticalButton';

type SkillTreeTab = 'modules' | 'awakenings' | 'circuits';

const COLUMNS: readonly {
  readonly branch: ModuleBranchCode;
  readonly modules: readonly [ModuleId, ModuleId, ModuleId];
}[] = [
  { branch: 'atk', modules: ['firepower_1', 'firepower_2', 'firepower_3'] },
  { branch: 'def', modules: ['armor_1', 'armor_2', 'armor_3'] },
  { branch: 'spd', modules: ['assault_1', 'assault_2', 'assault_3'] },
];

const BREAKTHROUGH_BY_MODULE = new Map<ModuleId, BreakthroughDefinition>(
  BREAKTHROUGH_DEFINITIONS.map((bt) => [bt.targetModule, bt])
);

/**
 * Fullscreen Unified Tactical Hangar "SƠ ĐỒ LÕI" (Skill Tree) Console.
 * Matches the visual DNA of Main Menu, SettingsUI, and PauseUI:
 * - Industrial dark hangar backdrop (steel pillars, overhead lamps, vignette, flanking teal LED strips).
 * - Top-left `SƠ ĐỒ LÕI` Big Shoulders Stencil title + glowing sky-blue rule + live telemetry badges.
 * - Asymmetric 2-column layout:
 *   - Left rail: 3 chamfered military tabs (`[1]`, `[2]`, `[3]`) with crisp white active focus border
 *     + Live Loadout Telemetry panel (3-branch tier progress blocks + Awakening & Circuit status).
 *   - Right stage: chamfered gunmetal-steel panels with `#7fa6c9` inner-left highlight stripe.
 * - Bottom bar: `QUAY LẠI [ESC]` military button + keycap hint bar.
 */
export class SkillTreeUI {
  private readonly overlayEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly summaryEl: HTMLDivElement;
  private readonly telemetryEl: HTMLDivElement;
  private readonly tabFrames = new Map<SkillTreeTab, HTMLDivElement>();
  private readonly tabButtons = new Map<SkillTreeTab, HTMLButtonElement>();

  private openState = false;
  private activeTab: SkillTreeTab = 'modules';
  private selectedModuleId: ModuleId = 'firepower_1';
  private currentLoadout: PlayerLoadoutSnapshot | null = null;
  private readonly onCloseCallback?: () => void;
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private listenersAttached = false;

  constructor(container: HTMLElement, onClose?: () => void) {
    this.onCloseCallback = onClose;
    this.onKeyDownBound = this.handleKeyDown.bind(this);

    const ledStripHtml = Array.from({ length: 12 }, (_, idx) => {
      const lit = idx % 2 === 0 ? 'is-lit' : 'is-dim';
      return `<span class="stg-led-dot ${lit}"></span>`;
    }).join('');

    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'st-overlay hidden';
    this.overlayEl.dataset.hud = 'skilltree-overlay';
    this.overlayEl.setAttribute('role', 'dialog');
    this.overlayEl.setAttribute('aria-modal', 'true');
    this.overlayEl.setAttribute('aria-labelledby', 'st-main-title');
    this.overlayEl.innerHTML = `
      <!-- Industrial Hangar Backdrop synced with SettingsUI -->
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

      <div class="st-safe-shell">
        <!-- Top Header Row -->
        <header class="st-top-header">
          <div class="st-header-title-wrap">
            <h1 class="st-title" id="st-main-title">SƠ ĐỒ LÕI</h1>
            <div class="st-title-rule" aria-hidden="true"></div>
            <p class="st-subtitle">Tra cứu nhánh Module, Đột Phá chỉ số, Thức Tỉnh & Mạch Cộng Hưởng</p>
          </div>
          <div class="st-header-telemetry" data-st="header-summary"></div>
        </header>

        <!-- Asymmetric 2-Column Main Console -->
        <div class="st-main-grid">
          <aside class="st-left-col" aria-label="Danh mục Sơ đồ Lõi">
            <nav class="stg-tab-stack st-tab-stack" role="tablist">
              <div class="stg-tab-frame is-active" data-st-tab-frame="modules">
                ${renderTacticalButtonHTML({
                  label: 'MODULE & ĐỘT PHÁ',
                  variant: 'basic',
                  size: 'md',
                  keycap: '1',
                  dataAttr: 'data-st-tab="modules"',
                  extraClass: 'stg-tac-btn st-nav-btn',
                })}
              </div>
              <div class="stg-tab-frame" data-st-tab-frame="awakenings">
                ${renderTacticalButtonHTML({
                  label: '6 THỨC TỈNH',
                  variant: 'basic',
                  size: 'md',
                  keycap: '2',
                  dataAttr: 'data-st-tab="awakenings"',
                  extraClass: 'stg-tac-btn st-nav-btn',
                })}
              </div>
              <div class="stg-tab-frame" data-st-tab-frame="circuits">
                ${renderTacticalButtonHTML({
                  label: '5 MẠCH CỘNG HƯỞNG',
                  variant: 'basic',
                  size: 'md',
                  keycap: '3',
                  dataAttr: 'data-st-tab="circuits"',
                  extraClass: 'stg-tac-btn st-nav-btn',
                })}
              </div>
            </nav>

            <!-- Bottom-Left Live Loadout Status Panel (flush with tabs above) -->
            <section class="stg-panel-shell st-telemetry-shell" aria-label="Trạng thái trang bị hiện tại">
              <div class="stg-panel-body st-telemetry-body">
                <span class="stg-panel-accent" aria-hidden="true"></span>
                <div class="st-telemetry-head">
                  <h2 class="st-telemetry-title">TRẠNG THÁI LÕI</h2>
                </div>
                <div class="st-telemetry-content" data-st="telemetry"></div>
              </div>
            </section>
          </aside>

          <!-- Right Content Stage -->
          <main class="st-right-col" data-st="body"></main>
        </div>

        <!-- Bottom Action Bar -->
        <footer class="st-footer-bar">
          <div class="st-footer-left">
            ${renderTacticalButtonHTML({
              label: 'QUAY LẠI',
              variant: 'basic',
              size: 'md',
              keycap: 'ESC',
              dataAttr: 'data-st="close"',
              extraClass: 'stg-action-btn st-close-btn',
            })}
          </div>
          <div class="st-footer-hints" aria-hidden="true">
            <span class="st-hint-item"><span class="st-hint-key">1</span><span class="st-hint-key">2</span><span class="st-hint-key">3</span> chuyển mục</span>
            <span class="st-hint-sep">·</span>
            <span class="st-hint-item"><span class="st-hint-key">ESC</span> đóng</span>
          </div>
        </footer>
      </div>
    `;

    container.appendChild(this.overlayEl);

    this.bodyEl = this.overlayEl.querySelector<HTMLDivElement>('[data-st="body"]')!;
    this.summaryEl = this.overlayEl.querySelector<HTMLDivElement>(
      '[data-st="header-summary"]'
    )!;
    this.telemetryEl = this.overlayEl.querySelector<HTMLDivElement>(
      '[data-st="telemetry"]'
    )!;

    const tabs: readonly SkillTreeTab[] = ['modules', 'awakenings', 'circuits'];
    for (const tab of tabs) {
      const frame = this.overlayEl.querySelector<HTMLDivElement>(
        `[data-st-tab-frame="${tab}"]`
      );
      const btn = this.overlayEl.querySelector<HTMLButtonElement>(
        `[data-st-tab="${tab}"]`
      );
      if (frame) {
        this.tabFrames.set(tab, frame);
      }
      if (btn) {
        btn.setAttribute('role', 'tab');
        this.tabButtons.set(tab, btn);
        btn.addEventListener('click', () => {
          this.setActiveTab(tab);
        });
      }
    }

    const closeBtn = this.overlayEl.querySelector<HTMLButtonElement>('[data-st="close"]');
    closeBtn?.addEventListener('click', () => this.close());
  }

  public get isOpen(): boolean {
    return this.openState;
  }

  public open(
    loadout: PlayerLoadoutSnapshot,
    initialTab: SkillTreeTab = 'modules'
  ): void {
    this.currentLoadout = loadout;
    this.openState = true;

    const firstUnlocked = COLUMNS.flatMap((c) => c.modules).find((m) =>
      loadout.unlockedModules.has(m)
    );
    this.selectedModuleId = firstUnlocked ?? 'firepower_1';

    this.renderLoadoutTelemetry(loadout);
    this.setActiveTab(initialTab);
    this.overlayEl.classList.remove('hidden');
    this.attachListeners();
  }

  public close(): void {
    if (!this.openState) {
      return;
    }
    this.openState = false;
    this.detachListeners();
    this.currentLoadout = null;
    this.overlayEl.classList.add('hidden');
    this.bodyEl.innerHTML = '';
    this.onCloseCallback?.();
  }

  public dispose(): void {
    this.openState = false;
    this.detachListeners();
    this.currentLoadout = null;
    this.overlayEl.remove();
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

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.openState) {
      return;
    }
    if (event.code === 'Digit1' || event.code === 'Numpad1' || event.key === '1') {
      event.preventDefault();
      event.stopPropagation();
      this.setActiveTab('modules');
    } else if (
      event.code === 'Digit2' ||
      event.code === 'Numpad2' ||
      event.key === '2'
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.setActiveTab('awakenings');
    } else if (
      event.code === 'Digit3' ||
      event.code === 'Numpad3' ||
      event.key === '3'
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.setActiveTab('circuits');
    }
  }

  private setActiveTab(tab: SkillTreeTab): void {
    this.activeTab = tab;
    for (const [key, frame] of this.tabFrames.entries()) {
      frame.classList.toggle('is-active', key === tab);
    }
    for (const [key, btn] of this.tabButtons.entries()) {
      const active = key === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    this.renderActiveTab();
  }

  private renderLoadoutTelemetry(loadout: PlayerLoadoutSnapshot): void {
    const ownedModules = loadout.unlockedModules.size;
    const activeBreakthroughs = loadout.synergy.breakthroughs.filter(
      (b) => b.isActive
    ).length;
    const totalBreakthroughs = BREAKTHROUGH_DEFINITIONS.length;
    const activeCircuits = loadout.synergy.circuits.filter(
      (c) => c.isActive
    ).length;
    const totalCircuits = CIRCUIT_DEFINITIONS.length;
    const lockedAw = loadout.synergy.awakening.locked;

    this.summaryEl.innerHTML = `
      <div class="st-stat-pill">
        <span class="st-stat-pill-label">MODULE</span>
        <strong class="st-stat-pill-val is-blue">${ownedModules}/9</strong>
      </div>
      <div class="st-stat-pill">
        <span class="st-stat-pill-label">ĐỘT PHÁ</span>
        <strong class="st-stat-pill-val is-gold">${activeBreakthroughs}/${totalBreakthroughs}</strong>
      </div>
      <div class="st-stat-pill">
        <span class="st-stat-pill-label">MẠCH</span>
        <strong class="st-stat-pill-val is-teal">${activeCircuits}/${totalCircuits}</strong>
      </div>
    `;

    const branchRowsHtml = COLUMNS.map((col) => {
      const meta = BRANCH_META[col.branch];
      const iconId = BRANCH_TO_ICON_ID[col.branch];
      const count = col.modules.filter((m) =>
        loadout.unlockedModules.has(m)
      ).length;
      const segs = col.modules
        .map((m, idx) => {
          const lit = loadout.unlockedModules.has(m);
          return `<span class="st-tel-seg ${lit ? 'is-lit' : ''}" title="${meta.name} Bậc ${getTierRoman((idx + 1) as UpgradeTier)}"></span>`;
        })
        .join('');
      return `
        <div class="st-tel-branch" style="--branch-color:${meta.color}">
          <span class="st-tel-branch-name">
            ${renderIconHTML(iconId, { size: 14, color: meta.color })}
            <span>${meta.name}</span>
          </span>
          <span class="st-tel-segs">${segs}</span>
          <span class="st-tel-count">${count}/3</span>
        </div>
      `;
    }).join('');

    this.telemetryEl.innerHTML = `
      <div class="st-tel-branches">${branchRowsHtml}</div>
      <div class="st-tel-divider"></div>
      <div class="st-tel-row">
        <span class="st-tel-row-label">THỨC TỈNH</span>
        <strong class="st-tel-row-val ${lockedAw ? 'is-gold' : 'is-muted'}">
          ${lockedAw ? lockedAw.name : 'Chưa kích hoạt'}
        </strong>
      </div>
      <div class="st-tel-row">
        <span class="st-tel-row-label">MẠCH CỘNG HƯỞNG</span>
        <strong class="st-tel-row-val ${activeCircuits > 0 ? 'is-teal' : 'is-muted'}">
          ${activeCircuits} / ${totalCircuits} đang bật
        </strong>
      </div>
    `;
  }

  private renderActiveTab(): void {
    if (!this.currentLoadout) {
      return;
    }
    if (this.activeTab === 'modules') {
      this.renderModulesTab(this.currentLoadout);
    } else if (this.activeTab === 'awakenings') {
      this.renderAwakeningsTab(this.currentLoadout);
    } else {
      this.renderCircuitsTab(this.currentLoadout);
    }
  }

  // ============================================================================
  // TAB 1: CÂY MODULE & ĐỘT PHÁ (3 Branch Columns + Bottom Detail Inspector)
  // ============================================================================
  private renderModulesTab(loadout: PlayerLoadoutSnapshot): void {
    const btSnapByMod = new Map(
      loadout.synergy.breakthroughs.map((b) => [b.def.targetModule, b])
    );

    const columnsHtml = COLUMNS.map((col) => {
      const meta = BRANCH_META[col.branch];
      const branchIconId = BRANCH_TO_ICON_ID[col.branch];
      const ownedCount = col.modules.filter((m) =>
        loadout.unlockedModules.has(m)
      ).length;

      const rowsHtml = col.modules
        .map((modId, tierIdx) => {
          const tier = (tierIdx + 1) as UpgradeTier;
          const isOwned = loadout.unlockedModules.has(modId);
          const prevOwned =
            tierIdx === 0 || loadout.unlockedModules.has(col.modules[tierIdx - 1]);
          const def = loadout.getDefinition(modId);
          const bt = BREAKTHROUGH_BY_MODULE.get(modId);
          const btSnap = btSnapByMod.get(modId);
          const isSelected = this.selectedModuleId === modId;

          const verticalLineHtml =
            tierIdx > 0
              ? `<div class="st-vert-line ${prevOwned && isOwned ? 'is-lit' : ''}" aria-hidden="true"></div>`
              : '';

          let statSideHtml = `<div class="st-stat-placeholder" aria-hidden="true"></div>`;
          if (bt && btSnap) {
            const statIconId = STAT_LINE_TO_ICON_ID[bt.statLine];
            const statOwned = btSnap.currentStatLevel > 0;
            const statMax = btSnap.hasStatMax;
            const btActive = btSnap.isActive;
            const statClass = [
              'st-stat-node',
              statOwned ? 'is-owned' : 'is-unowned',
              statMax ? 'is-max' : '',
              btActive ? 'is-bt-active' : '',
            ]
              .filter(Boolean)
              .join(' ');

            statSideHtml = `
              <button class="${statClass}" type="button" data-st-select="${modId}" title="${ICON_MANIFEST[statIconId].name} (${btSnap.currentStatLevel}/${btSnap.maxStatLevel})">
                <span class="st-stat-ic">
                  ${renderIconHTML(statIconId, {
                    size: 16,
                    color:
                      btActive || statMax
                        ? '#facc15'
                        : statOwned
                          ? ICON_MANIFEST[statIconId].color
                          : '#64748b',
                  })}
                </span>
                <span class="st-stat-count">${btSnap.currentStatLevel}/${btSnap.maxStatLevel}</span>
              </button>
              <svg class="st-horiz-link ${btActive ? 'is-bt-active' : statOwned && isOwned ? 'is-linked' : ''}" viewBox="0 0 24 12" aria-hidden="true">
                <line x1="1" y1="6" x2="19" y2="6" />
                <polyline points="15,2.5 20,6 15,9.5" />
              </svg>
            `;
          }

          const modNodeClass = [
            'st-mod-node',
            `st-tier-${tier}`,
            isOwned ? 'is-owned' : 'is-unowned',
            btSnap?.isActive ? 'is-bt-active' : '',
            isSelected ? 'is-selected' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const btStarBadge = btSnap?.isActive
            ? `<span class="st-mod-bt-star" aria-hidden="true">${renderIconHTML(
                'ui-breakthrough',
                { size: 11, color: '#facc15' }
              )}</span>`
            : '';

          return `
            <div class="st-tier-slot">
              ${verticalLineHtml}
              <div class="st-tier-row">
                <div class="st-stat-link-wrap">${statSideHtml}</div>
                <button class="${modNodeClass}" type="button" data-st-select="${modId}">
                  ${btStarBadge}
                  ${renderFramedIconHTML(branchIconId, {
                    tier,
                    boxSize: 34,
                    iconSize: 19,
                    color: isOwned ? meta.color : '#64748b',
                  })}
                  <span class="st-mod-meta">
                    <span class="st-mod-tier-tag">Bậc ${getTierRoman(tier)}</span>
                    <span class="st-mod-name">${def.title}</span>
                  </span>
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <div class="st-branch-col" style="--branch-color:${meta.color}">
          <div class="st-branch-header">
            <span class="st-branch-title-group">
              ${renderIconHTML(branchIconId, { size: 16, color: meta.color })}
              <span>${meta.name}</span>
            </span>
            <span class="st-branch-progress">${ownedCount}/3</span>
          </div>
          <div class="st-branch-nodes">${rowsHtml}</div>
        </div>
      `;
    }).join('');

    this.bodyEl.innerHTML = `
      <section class="stg-panel-shell st-stage-top">
        <div class="stg-panel-body st-panel-body-tree">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head st-panel-head-compact">
            <h2 class="stg-panel-title">CÂY MODULE 3 NHÁNH</h2>
            <span class="stg-panel-note">Di chuột hoặc bấm vào lõi để xem chi tiết & công thức Đột phá.</span>
          </div>
          <div class="st-modules-grid">${columnsHtml}</div>
        </div>
      </section>

      <section class="stg-panel-shell st-stage-bottom">
        <div class="stg-panel-body st-panel-body-inspector">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="st-inspector" data-st="inspector"></div>
        </div>
      </section>
    `;

    this.renderModuleInspector(loadout, this.selectedModuleId);

    const selectableNodes =
      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-st-select]');
    for (let i = 0; i < selectableNodes.length; i++) {
      const node = selectableNodes[i];
      const modId = node.dataset.stSelect as ModuleId;
      const selectNode = (): void => {
        if (this.selectedModuleId === modId) return;
        this.selectedModuleId = modId;
        this.updateSelectedNodeHighlight(modId);
        if (this.currentLoadout) {
          this.renderModuleInspector(this.currentLoadout, modId);
        }
      };
      node.addEventListener('pointerenter', selectNode);
      node.addEventListener('click', selectNode);
    }
  }

  private updateSelectedNodeHighlight(modId: ModuleId): void {
    const modNodes = this.bodyEl.querySelectorAll<HTMLElement>('.st-mod-node');
    for (let i = 0; i < modNodes.length; i++) {
      modNodes[i].classList.toggle(
        'is-selected',
        modNodes[i].dataset.stSelect === modId
      );
    }
  }

  private renderModuleInspector(
    loadout: PlayerLoadoutSnapshot,
    modId: ModuleId
  ): void {
    const inspectorEl = this.bodyEl.querySelector<HTMLDivElement>(
      '[data-st="inspector"]'
    );
    if (!inspectorEl) return;

    const def = loadout.getDefinition(modId);
    const branchIconId = getModuleBranchIconId(modId);
    const modTier = getModuleTier(modId);
    const isOwned = loadout.unlockedModules.has(modId);
    const bt = BREAKTHROUGH_BY_MODULE.get(modId);
    const btSnap = bt
      ? loadout.synergy.breakthroughs.find((b) => b.def.id === bt.id)
      : null;

    const statusBadge = btSnap?.isActive
      ? `<span class="st-badge is-gold">ĐỘT PHÁ ĐÃ KÍCH HOẠT</span>`
      : isOwned
        ? `<span class="st-badge is-owned">ĐÃ SỞ HỮU</span>`
        : `<span class="st-badge is-dim">CHƯA MỞ</span>`;

    let breakthroughSection = `
      <div class="st-insp-bt is-none">
        <span class="st-insp-label">ĐỘT PHÁ CHỈ SỐ</span>
        <span class="st-insp-value st-muted">Lõi cơ bản mở đường cho nhánh Xung Kích (không có cặp Đột phá chỉ số).</span>
      </div>
    `;

    if (bt && btSnap) {
      const statIconId = STAT_LINE_TO_ICON_ID[bt.statLine];
      const statMeta = ICON_MANIFEST[statIconId];
      const segsHtml = Array.from({ length: btSnap.maxStatLevel }, (_, idx) => {
        const filled = idx < btSnap.currentStatLevel;
        return `<span class="st-insp-seg ${filled ? 'is-lit' : ''} ${btSnap.isActive ? 'is-gold' : ''}"></span>`;
      }).join('');

      breakthroughSection = `
        <div class="st-insp-bt ${btSnap.isActive ? 'is-active' : ''}">
          <div class="st-insp-bt-head">
            <span class="st-insp-label">
              ${renderIconHTML('ui-breakthrough', { size: 13, color: '#facc15' })}
              ĐỘT PHÁ: ${bt.name}
            </span>
            <span class="st-insp-stat-req">
              ${renderIconHTML(statIconId, { size: 14 })}
              <span>Max ${statMeta.name}</span>
              <span class="st-insp-segs">${segsHtml}</span>
              <span class="st-insp-frac">${btSnap.currentStatLevel}/${btSnap.maxStatLevel}</span>
            </span>
          </div>
          <span class="st-insp-value">${bt.formula}</span>
        </div>
      `;
    }

    inspectorEl.innerHTML = `
      <div class="st-insp-main">
        ${renderFramedIconHTML(branchIconId, {
          tier: modTier,
          boxSize: 52,
          iconSize: 28,
        })}
        <div class="st-insp-info">
          <div class="st-insp-title-row">
            <strong>${def.title}</strong>
            ${statusBadge}
          </div>
          <div class="st-insp-base">
            <span class="st-insp-label">KỸ NĂNG GỐC:</span>
            <span>${def.description}</span>
          </div>
        </div>
      </div>
      ${breakthroughSection}
    `;
  }

  // ============================================================================
  // TAB 2: 6 THỨC TỈNH CHIẾN XA
  // ============================================================================
  private renderAwakeningsTab(loadout: PlayerLoadoutSnapshot): void {
    const lockedAw = loadout.synergy.awakening.locked;

    const cardsHtml = AWAKENING_DEFINITIONS.map((aw) => {
      const isActive = lockedAw?.id === aw.id;
      const isLockedOut = Boolean(lockedAw) && !isActive;
      const hasPrimary = loadout.unlockedModules.has(aw.primaryModule);
      const hasSecondary = loadout.unlockedModules.has(aw.secondaryModule);

      const priIconId = BRANCH_TO_ICON_ID[aw.primaryBranch];
      const secIconId = BRANCH_TO_ICON_ID[aw.secondaryBranch];

      const statusBadge = isActive
        ? `<span class="st-badge is-gold">ĐANG KÍCH HOẠT</span>`
        : isLockedOut
          ? `<span class="st-badge is-dim">ĐÃ KHÓA KHE</span>`
          : `<span class="st-badge is-neutral">CHƯA MỞ</span>`;

      return `
        <div class="st-aw-card ${isActive ? 'is-active' : ''} ${isLockedOut ? 'is-locked-out' : ''}"
             style="--aw-accent:${aw.accentColor}">
          <div class="st-card-head-strip">
            <strong class="st-card-head-title">${aw.name}</strong>
            ${statusBadge}
          </div>
          <div class="st-aw-card-body">
            ${renderAwakeningTwinBadgeHTML(priIconId, secIconId, {
              boxSize: 34,
              accentColor: aw.accentColor,
              primaryMet: hasPrimary,
              secondaryMet: hasSecondary,
            })}
            <p class="st-aw-formula">${aw.formula}</p>
          </div>
        </div>
      `;
    }).join('');

    this.bodyEl.innerHTML = `
      <section class="stg-panel-shell st-stage-full">
        <div class="stg-panel-body st-panel-body-scroll">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head st-panel-head-compact">
            <h2 class="stg-panel-title">6 THỨC TỈNH CHIẾN XA</h2>
            <span class="stg-panel-note">Kích hoạt tự động khi đạt cặp Nhánh Bậc III + Bậc II đầu tiên.</span>
          </div>
          <div class="st-rule-banner">
            ${renderIconHTML('ui-awakening', { size: 16, color: '#facc15' })}
            <span>Quy tắc: Xe tăng chỉ kích hoạt <strong>duy nhất 1 Thức Tỉnh</strong> cho cặp Nhánh Bậc III + Nhánh Bậc II đạt được đầu tiên.</span>
          </div>
          <div class="st-aw-grid">${cardsHtml}</div>
        </div>
      </section>
    `;
  }

  // ============================================================================
  // TAB 3: 5 MẠCH CỘNG HƯỞNG
  // ============================================================================
  private renderCircuitsTab(loadout: PlayerLoadoutSnapshot): void {
    const snapById = new Map(
      loadout.synergy.circuits.map((c) => [c.def.id, c])
    );

    const rowsHtml = CIRCUIT_DEFINITIONS.map((cir) => {
      const snap = snapById.get(cir.id);
      const isActive = Boolean(snap?.isActive);
      const metCount = snap?.metCount ?? 0;
      const totalCount = cir.requirements.length;

      const reqChipsHtml = cir.requirements
        .map((req, idx) => {
          const isMet = Boolean(snap?.requirementMet[idx]);
          const { iconId, tier, customBadge, tooltip } =
            this.resolveCircuitReqVisual(req);
          return renderFramedIconHTML(iconId, {
            tier,
            customBadge,
            boxSize: 34,
            iconSize: 18,
            color: isMet ? getIconMeta(iconId).color : '#64748b',
            extraClass: isMet ? 'is-st-met' : 'is-st-unmet',
            title: tooltip,
          });
        })
        .join('<span class="st-formula-op">+</span>');

      const statusBadge = isActive
        ? `<span class="st-badge is-owned">ĐÃ KÍCH HOẠT</span>`
        : `<span class="st-badge is-neutral">CHƯA MỞ · ${metCount}/${totalCount}</span>`;

      return `
        <div class="st-cir-row ${isActive ? 'is-active' : ''}" style="--cir-accent:${cir.accentColor}">
          <div class="st-card-head-strip">
            <strong class="st-card-head-title">${cir.name}</strong>
            ${statusBadge}
          </div>
          <div class="st-cir-body">
            <div class="st-cir-reqs">${reqChipsHtml}</div>
            <p class="st-cir-formula">${cir.formula}</p>
          </div>
        </div>
      `;
    }).join('');

    this.bodyEl.innerHTML = `
      <section class="stg-panel-shell st-stage-full">
        <div class="stg-panel-body st-panel-body-scroll">
          <span class="stg-panel-accent" aria-hidden="true"></span>
          <div class="stg-panel-head st-panel-head-compact">
            <h2 class="stg-panel-title">5 MẠCH CỘNG HƯỞNG</h2>
            <span class="stg-panel-note">Có thể kích hoạt đồng thời nhiều mạch cộng hưởng trong 1 trận.</span>
          </div>
          <div class="st-cir-list">${rowsHtml}</div>
        </div>
      </section>
    `;
  }

  private resolveCircuitReqVisual(req: CircuitRequirement): {
    iconId: IconId;
    tier: UpgradeTier | null;
    customBadge?: string;
    tooltip: string;
  } {
    if (req.kind === 'module' && req.id) {
      const modId = req.id as ModuleId;
      const iconId = getModuleBranchIconId(modId);
      const tier = getModuleTier(modId);
      return {
        iconId,
        tier,
        tooltip: `${ICON_MANIFEST[iconId].name} bậc ${getTierRoman(tier)}`,
      };
    }
    if (req.kind === 'stat' && req.statLine) {
      const iconId = STAT_LINE_TO_ICON_ID[req.statLine];
      const reqLv = Math.min(3, Math.max(1, req.requiredLevel ?? 1)) as UpgradeTier;
      return {
        iconId,
        tier: reqLv,
        customBadge: reqLv > 1 ? `≥${getTierRoman(reqLv)}` : 'I',
        tooltip: `${ICON_MANIFEST[iconId].name} bậc ≥ ${getTierRoman(reqLv)}`,
      };
    }
    return {
      iconId: 'any-tier2',
      tier: 2,
      customBadge: `×${req.minTier2Count ?? 2}`,
      tooltip: `Sở hữu ≥ ${req.minTier2Count ?? 2} Nhánh Bậc II`,
    };
  }
}
