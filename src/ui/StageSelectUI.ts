import { UI_ASSETS_MANIFEST, type MapId } from '../config/assetsManifest';
import {
  GAME_CONFIG,
  TANK_TREAD_ROUTE_CONFIG,
  type StageDefinition,
  type StageId,
} from '../config/gameConfig';
import type { CampaignProgressManager } from '../core/CampaignProgressManager';
import { renderTacticalButtonHTML } from './TacticalButton';
import { buildStraightTankTreadSegmentSvg } from './TankTreadRouteSvg';

export interface StageSelectUICallbacks {
  onChangeMap: (mapId: MapId) => void;
  onSelectStage: (stageId: StageId) => void;
  onLaunchStage: (mapId: MapId, stageId: StageId) => void;
  onBackToMapSelect: () => void;
  /** Returns false while slide or blast-door transitions are active */
  canHandleInput: () => boolean;
}

const LOCK_ICON_SVG = `
  <svg class="stage-lock-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
    <path d="M7.5 10.5V7.5a4.5 4.5 0 0 1 9 0v3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
    <rect x="4.5" y="10.5" width="15" height="10.5" rx="1.8" fill="currentColor" />
    <circle cx="12" cy="15.5" r="1.4" fill="#232933" />
  </svg>
`;

/**
 * Tactical Stage Selection screen (`STAGE_SELECT`) sliding smoothly over the shared
 * briefing board backdrop from `MapSelectUI`:
 * - Top bar: `CHỌN MÀN · [TÊN MAP]` header + `[Q] [RỪNG RẬM] [SA MẠC] [MẶT TRĂNG] [E]` switcher.
 * - Left frame: Dark map-tinted tactical placeholder canvas with 3 hexagonal stage nodes
 *   connected by dashed route lines (`1-1`..`3-3`), highlight ring & padlock states.
 * - Right panel: Selected stage detail card (`MÀN X-Y`, big uppercase name, `MỤC TIÊU`,
 *   `KỶ LỤC THỜI GIAN NGẮN NHẤT`, `TIẾN ĐỘ MAP`, stage description, and unlock condition).
 * - Bottom bar: Keycap hints + `QUAY LẠI [ESC]` (basic) & `XUẤT KÍCH [ENTER]` (special).
 */
export class StageSelectUI {
  private readonly root: HTMLDivElement;
  private readonly containerEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly mapTabBtns = new Map<MapId, HTMLButtonElement>();

  private readonly mapCanvasEl: HTMLDivElement;
  private readonly mapContoursEl: HTMLDivElement;
  private readonly mapRouteSvgEl: SVGSVGElement;
  private readonly mapNodesLayerEl: HTMLDivElement;

  private readonly detailCodeEl: HTMLSpanElement;
  private readonly detailMapNameEl: HTMLSpanElement;
  private readonly detailStageNameEl: HTMLHeadingElement;
  private readonly detailObjectiveEl: HTMLSpanElement;
  private readonly detailRecordEl: HTMLSpanElement;
  private readonly detailProgressEl: HTMLSpanElement;
  private readonly detailDescEl: HTMLParagraphElement;
  private readonly detailLockBannerEl: HTMLDivElement;
  private readonly detailLockTextEl: HTMLSpanElement;

  private readonly launchFrameEl: HTMLDivElement;
  private readonly launchBtnEl: HTMLButtonElement;

  private readonly progress: CampaignProgressManager;
  private readonly callbacks: StageSelectUICallbacks;

  private currentMapId: MapId = GAME_CONFIG.mapSelect.defaultMapId;
  private currentStageId: StageId = GAME_CONFIG.stageSelect.defaultStageId;
  private visible = false;
  private listenersAttached = false;
  private slideTimerId: number | null = null;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;

  constructor(
    container: HTMLElement,
    progress: CampaignProgressManager,
    callbacks: StageSelectUICallbacks
  ) {
    this.progress = progress;
    this.callbacks = callbacks;
    this.onKeyDownBound = this.handleKeyDown.bind(this);

    const sCfg = GAME_CONFIG.stageSelect;

    const mapTabsHtml = GAME_CONFIG.mapSelect.maps
      .map(
        (m) => `
          <button
            type="button"
            class="stage-map-tab"
            data-stage-map-tab="${m.id}"
            aria-pressed="false"
          >
            <span class="stage-map-tab-label">${m.name}</span>
          </button>
        `
      )
      .join('');

    this.root = document.createElement('div');
    this.root.className = 'stage-select-root hidden';
    this.root.dataset.stageSelect = 'root';
    this.root.innerHTML = `
      <div class="stage-select-container" data-stage="container">
        <!-- Top Row: Left Header + Right Quick Map Switcher [Q] [RỪNG RẬM] [SA MẠC] [MẶT TRĂNG] [E] -->
        <header class="stage-top-bar">
          <div class="stage-header-left">
            <h1 class="stage-select-title" data-stage="title">CHỌN MÀN · RỪNG RẬM</h1>
            <div class="stage-select-rule" aria-hidden="true"></div>
            <p class="stage-select-subtitle" data-stage="subtitle">
              Map 01 · ${sCfg.subtitleSuffix}
            </p>
          </div>

          <nav class="stage-map-switcher" aria-label="Đổi nhanh map">
            <button
              type="button"
              class="stage-switch-keybtn"
              data-stage="map-prev"
              title="Map trước (Q)"
              aria-label="Map trước"
            >Q</button>
            <div class="stage-map-tabs" role="tablist" aria-label="Danh sách map">
              ${mapTabsHtml}
            </div>
            <button
              type="button"
              class="stage-switch-keybtn"
              data-stage="map-next"
              title="Map tiếp theo (E)"
              aria-label="Map tiếp theo"
            >E</button>
          </nav>
        </header>

        <!-- Main Split: Left Stage Map Placeholder (with 3 Connected Nodes) + Right Stage Details -->
        <main class="stage-main-split">
          <!-- Left Tactical Map Frame -->
          <section class="stage-map-shell" aria-label="Bản đồ các màn chơi">
            <div class="stage-map-canvas" data-stage="map-canvas">
              <div class="stage-map-grid" aria-hidden="true"></div>
              <div class="stage-map-contours" data-stage="map-contours" aria-hidden="true"></div>
              <svg
                class="stage-map-route-svg"
                data-stage="map-route"
                viewBox="0 0 640 420"
                preserveAspectRatio="none"
                aria-hidden="true"
              ></svg>
              <div class="stage-nodes-layer" data-stage="nodes-layer" role="radiogroup" aria-label="Chọn màn chơi"></div>
            </div>
          </section>

          <!-- Right Stage Details Card -->
          <aside class="stage-detail-shell" aria-label="Thông tin chi tiết màn chơi">
            <div class="stage-detail-card">
              <img
                class="stage-detail-tape"
                src="${UI_ASSETS_MANIFEST.cardTape}"
                alt=""
                aria-hidden="true"
                decoding="async"
                draggable="false"
              />
              <span class="stage-detail-accent" aria-hidden="true"></span>

              <div class="stage-detail-header">
                <span class="stage-detail-code" data-stage="detail-code">MÀN 1-1</span>
                <span class="stage-detail-mapname" data-stage="detail-mapname">RỪNG RẬM</span>
              </div>

              <div class="stage-detail-title-row">
                <h2 class="stage-detail-name" data-stage="detail-name">BÌA RỪNG</h2>
              </div>

              <div class="stage-detail-metrics">
                <div class="stage-metric-row">
                  <span class="stage-metric-label">${sCfg.labels.objective}</span>
                  <span class="stage-metric-value is-text" data-stage="detail-objective">Đang cập nhật...</span>
                </div>
                <div class="stage-metric-row">
                  <span class="stage-metric-label">${sCfg.labels.bestClearTime}</span>
                  <span class="stage-metric-value is-num" data-stage="detail-record">--:--</span>
                </div>
                <div class="stage-metric-row">
                  <span class="stage-metric-label">${sCfg.labels.mapProgress}</span>
                  <span class="stage-metric-value is-num" data-stage="detail-progress">0 / 3</span>
                </div>
              </div>

              <div class="stage-detail-desc-box">
                <p class="stage-detail-desc" data-stage="detail-desc"></p>
              </div>

              <div class="stage-lock-banner" data-stage="lock-banner">
                <span class="stage-lock-banner-icon" data-stage="lock-icon">${LOCK_ICON_SVG}</span>
                <span class="stage-lock-banner-text" data-stage="lock-text"></span>
              </div>
            </div>
          </aside>
        </main>

        <!-- Bottom Navigation Bar: Left Hotkeys + Right QUAY LẠI / XUẤT KÍCH -->
        <footer class="stage-bottom-bar">
          <div class="stage-footer-hints">
            <span class="stage-hint-pair">
              <span class="stage-keycap-hint">1 2 3</span>
              <span class="stage-hint-text">chọn màn</span>
            </span>
            <span class="stage-hint-pair">
              <span class="stage-keycap-hint">Q E</span>
              <span class="stage-hint-text">đổi map</span>
            </span>
            <span class="stage-hint-pair">
              <span class="stage-keycap-hint">ESC</span>
              <span class="stage-hint-text">về chọn map</span>
            </span>
          </div>

          <div class="stage-bottom-actions">
            ${renderTacticalButtonHTML({
              label: 'QUAY LẠI',
              variant: 'basic',
              size: 'md',
              keycap: 'ESC',
              dataAttr: 'data-stage="back"',
              extraClass: 'stage-action-btn stage-back-btn',
            })}
            <div class="stage-primary-btn-frame" data-stage="launch-frame">
              ${renderTacticalButtonHTML({
                label: 'XUẤT KÍCH',
                variant: 'special',
                size: 'md',
                keycap: 'ENTER',
                dataAttr: 'data-stage="launch"',
                extraClass: 'stage-action-btn stage-launch-btn',
              })}
            </div>
          </div>
        </footer>
      </div>
    `;

    container.appendChild(this.root);

    this.containerEl = this.query<HTMLDivElement>('[data-stage="container"]');
    this.titleEl = this.query<HTMLHeadingElement>('[data-stage="title"]');
    this.subtitleEl = this.query<HTMLParagraphElement>('[data-stage="subtitle"]');
    this.mapCanvasEl = this.query<HTMLDivElement>('[data-stage="map-canvas"]');
    this.mapContoursEl = this.query<HTMLDivElement>('[data-stage="map-contours"]');
    this.mapRouteSvgEl = this.root.querySelector<SVGSVGElement>(
      '[data-stage="map-route"]'
    )!;
    this.mapNodesLayerEl = this.query<HTMLDivElement>('[data-stage="nodes-layer"]');

    this.detailCodeEl = this.query<HTMLSpanElement>('[data-stage="detail-code"]');
    this.detailMapNameEl = this.query<HTMLSpanElement>(
      '[data-stage="detail-mapname"]'
    );
    this.detailStageNameEl = this.query<HTMLHeadingElement>(
      '[data-stage="detail-name"]'
    );
    this.detailObjectiveEl = this.query<HTMLSpanElement>(
      '[data-stage="detail-objective"]'
    );
    this.detailRecordEl = this.query<HTMLSpanElement>('[data-stage="detail-record"]');
    this.detailProgressEl = this.query<HTMLSpanElement>(
      '[data-stage="detail-progress"]'
    );
    this.detailDescEl = this.query<HTMLParagraphElement>('[data-stage="detail-desc"]');
    this.detailLockBannerEl = this.query<HTMLDivElement>('[data-stage="lock-banner"]');
    this.detailLockTextEl = this.query<HTMLSpanElement>('[data-stage="lock-text"]');

    this.launchFrameEl = this.query<HTMLDivElement>('[data-stage="launch-frame"]');
    this.launchBtnEl = this.query<HTMLButtonElement>('[data-stage="launch"]');

    // Wire quick map switcher tabs & Q/E buttons
    for (const mapDef of GAME_CONFIG.mapSelect.maps) {
      const tabBtn = this.query<HTMLButtonElement>(
        `[data-stage-map-tab="${mapDef.id}"]`
      );
      tabBtn.addEventListener('click', () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.switchMap(mapDef.id);
        }
      });
      this.mapTabBtns.set(mapDef.id, tabBtn);
    }

    this.query<HTMLButtonElement>('[data-stage="map-prev"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.stepMap(-1);
        }
      }
    );
    this.query<HTMLButtonElement>('[data-stage="map-next"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.stepMap(1);
        }
      }
    );

    // Wire bottom navigation buttons
    this.query<HTMLButtonElement>('[data-stage="back"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.callbacks.onBackToMapSelect();
        }
      }
    );
    this.launchBtnEl.addEventListener('click', () => {
      if (!this.visible || !this.callbacks.canHandleInput()) {
        return;
      }
      if (this.progress.isStageUnlocked(this.currentStageId)) {
        this.callbacks.onLaunchStage(this.currentMapId, this.currentStageId);
      }
    });

    this.renderForMap(this.currentMapId, this.currentStageId);
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`StageSelectUI element missing: ${selector}`);
    }
    return el;
  }

  public getCurrentMapId(): MapId {
    return this.currentMapId;
  }

  public getCurrentStageId(): StageId {
    return this.currentStageId;
  }

  /**
   * Slides the entire Stage Select UI smoothly up from the bottom of the screen
   * over the shared tactical briefing board.
   */
  public slideInFromBottom(
    mapId: MapId,
    preferredStageId?: StageId,
    onDone?: () => void
  ): void {
    this.clearSlideTimer();
    this.renderForMap(mapId, preferredStageId);

    const { slideInDurationMs, slideInEasing } = GAME_CONFIG.transitions.stageSlide;
    this.visible = true;
    this.root.classList.remove('hidden');

    this.containerEl.style.transition = 'none';
    this.containerEl.style.transform = 'translate3d(0, 110vh, 0)';
    void this.containerEl.offsetWidth;
    // Re-sync tank tread SVG aspect ratio once layout box is measurable
    this.renderTankTreadRoute(this.progress.getStagesForMap(this.currentMapId));

    this.containerEl.style.transition = `transform ${slideInDurationMs}ms ${slideInEasing}`;
    this.containerEl.style.transform = 'translate3d(0, 0, 0)';

    this.slideTimerId = window.setTimeout(() => {
      this.slideTimerId = null;
      this.containerEl.style.transition = 'none';
      this.containerEl.style.transform = '';
      this.attachListeners();
      onDone?.();
    }, slideInDurationMs + 16);
  }

  /**
   * Slides the entire Stage Select UI smoothly down off the bottom of the screen
   * before `MapSelectUI` slides back up.
   */
  public slideOutToBottom(onDone: () => void): void {
    this.clearSlideTimer();
    this.visible = false;
    this.detachListeners();

    const { slideOutDurationMs, slideOutEasing } = GAME_CONFIG.transitions.stageSlide;
    this.containerEl.style.transition = `transform ${slideOutDurationMs}ms ${slideOutEasing}`;
    this.containerEl.style.transform = 'translate3d(0, 110vh, 0)';

    this.slideTimerId = window.setTimeout(() => {
      this.slideTimerId = null;
      this.root.classList.add('hidden');
      this.containerEl.style.transition = 'none';
      this.containerEl.style.transform = 'translate3d(0, 0, 0)';
      onDone();
    }, slideOutDurationMs + 16);
  }

  public setVisible(visible: boolean): void {
    this.clearSlideTimer();
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
    this.containerEl.style.transition = 'none';
    this.containerEl.style.transform = '';
    if (visible) {
      this.renderForMap(this.currentMapId, this.currentStageId);
      this.attachListeners();
    } else {
      this.detachListeners();
    }
  }

  private stepMap(delta: number): void {
    const maps = GAME_CONFIG.mapSelect.maps;
    const curIdx = maps.findIndex((m) => m.id === this.currentMapId);
    const nextIdx = (curIdx + delta + maps.length) % maps.length;
    this.switchMap(maps[nextIdx].id);
  }

  private switchMap(mapId: MapId): void {
    if (mapId === this.currentMapId) {
      return;
    }
    this.renderForMap(mapId);
    this.callbacks.onChangeMap(this.currentMapId);
    this.callbacks.onSelectStage(this.currentStageId);
  }

  private renderForMap(mapId: MapId, preferredStageId?: StageId): void {
    this.currentMapId = mapId;
    const mapDef =
      GAME_CONFIG.mapSelect.maps.find((m) => m.id === mapId) ??
      GAME_CONFIG.mapSelect.maps[0];
    const stages = this.progress.getStagesForMap(mapDef.id);

    // Choose preferred stage if it belongs to this map and is unlocked; otherwise default to the map's unlocked Stage 3
    const matchedPreferred = preferredStageId
      ? stages.find(
          (s) => s.id === preferredStageId && this.progress.isStageUnlocked(s.id)
        )
      : undefined;
    this.currentStageId = matchedPreferred
      ? matchedPreferred.id
      : this.progress.getDefaultUnlockedStageForMap(mapDef.id).id;

    // 1. Update Header & Map Tabs
    this.titleEl.textContent = `CHỌN MÀN · ${mapDef.name}`;
    this.subtitleEl.textContent = `Map ${mapDef.index} · ${GAME_CONFIG.stageSelect.subtitleSuffix}`;
    for (const [id, btn] of this.mapTabBtns.entries()) {
      const active = id === mapDef.id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    // 2. Apply subtle per-map placeholder theme to the left stage map canvas
    const theme = GAME_CONFIG.stageSelect.mapThemes[mapDef.id];
    this.mapCanvasEl.style.setProperty('--stage-map-bg-top', theme.bgTop);
    this.mapCanvasEl.style.setProperty('--stage-map-bg-bottom', theme.bgBottom);
    this.mapCanvasEl.style.setProperty('--stage-map-grid', theme.gridColor);
    this.mapCanvasEl.style.setProperty('--stage-map-accent', theme.accentColor);
    this.mapCanvasEl.style.setProperty('--stage-map-contour', theme.contourColor);
    this.mapContoursEl.innerHTML = this.buildPlaceholderContoursSVG(mapDef.id);

    // 3. Draw crisp vector SVG military tank-tread route connecting the 3 stage nodes
    this.renderTankTreadRoute(stages);

    // 4. Build the 3 interactive stage nodes
    this.renderStageNodes(stages);

    // 5. Sync right detail panel & Launch button state
    this.syncSelectedStageDetails();
  }

  private buildPlaceholderContoursSVG(mapId: MapId): string {
    switch (mapId) {
      case 'rung-ram':
        return `
          <svg viewBox="0 0 600 420" preserveAspectRatio="none" class="stage-contour-svg">
            <path d="M-20,220 Q160,185 320,218 T620,196" fill="none" stroke="var(--stage-map-contour)" stroke-width="2" stroke-dasharray="6 6" />
            <ellipse cx="145" cy="120" rx="110" ry="64" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.4" />
            <ellipse cx="475" cy="300" rx="125" ry="72" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.4" />
          </svg>
        `;
      case 'sa-mac':
        return `
          <svg viewBox="0 0 600 420" preserveAspectRatio="none" class="stage-contour-svg">
            <path d="M-20,110 Q150,70 300,112 T620,96" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.8" />
            <path d="M-20,235 Q180,195 350,238 T620,215" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.8" />
            <path d="M-20,340 Q160,305 330,348 T620,324" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.6" />
          </svg>
        `;
      case 'mat-trang':
      default:
        return `
          <svg viewBox="0 0 600 420" preserveAspectRatio="none" class="stage-contour-svg">
            <circle cx="135" cy="128" r="68" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.6" />
            <circle cx="135" cy="128" r="42" fill="none" stroke="var(--stage-map-contour)" stroke-width="1" stroke-dasharray="4 5" />
            <circle cx="485" cy="285" r="82" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.6" />
            <circle cx="465" cy="105" r="34" fill="none" stroke="var(--stage-map-contour)" stroke-width="1.3" />
          </svg>
        `;
    }
  }

  private renderTankTreadRoute(stages: readonly StageDefinition[]): void {
    if (stages.length < 2) {
      this.mapRouteSvgEl.innerHTML = '';
      return;
    }

    // Match viewBox aspect ratio to actual rendered canvas box so tread lugs stay 100% proportional
    const rect = this.mapCanvasEl.getBoundingClientRect();
    const vbW = rect.width > 60 ? Math.round(rect.width) : 640;
    const vbH = rect.height > 60 ? Math.round(rect.height) : 420;
    this.mapRouteSvgEl.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);

    const treadCfg = TANK_TREAD_ROUTE_CONFIG.stageSelect;
    const defsParts: string[] = [];
    const markupParts: string[] = [];

    for (let i = 0; i < stages.length - 1; i++) {
      const fromStage = stages[i];
      const toStage = stages[i + 1];

      const p0 = {
        x: (fromStage.nodePosition.xPct / 100) * vbW,
        y: (fromStage.nodePosition.yPct / 100) * vbH,
      };
      const p1 = {
        x: (toStage.nodePosition.xPct / 100) * vbW,
        y: (toStage.nodePosition.yPct / 100) * vbH,
      };

      const targetUnlocked = this.progress.isStageUnlocked(toStage.id);
      const touchesSelected =
        targetUnlocked &&
        (fromStage.id === this.currentStageId || toStage.id === this.currentStageId);

      const stateClass = !targetUnlocked
        ? 'is-locked'
        : touchesSelected
          ? 'is-selected'
          : 'is-unlocked';
      const opacity = !targetUnlocked
        ? treadCfg.lockedOpacity
        : touchesSelected
          ? treadCfg.selectedOpacity
          : treadCfg.unlockedOpacity;
      const fillColor = !targetUnlocked
        ? treadCfg.lockedColor
        : 'var(--stage-map-accent, #7cc0ff)';

      const seg = buildStraightTankTreadSegmentSvg(
        p0,
        p1,
        treadCfg.nodeEndTrimPx,
        {
          id: `stage-seg-${this.currentMapId}-${i}`,
          className: stateClass,
          trackSeparation: treadCfg.trackSeparationPx,
          treadWidth: treadCfg.treadWidthPx,
          treadPitch: treadCfg.treadPitchPx,
          endFadeRatio: treadCfg.endFadeRatio,
          fillColor,
          shadowColor: treadCfg.shadowColor,
          opacity,
        }
      );

      defsParts.push(seg.defs);
      markupParts.push(seg.markup);
    }

    this.mapRouteSvgEl.innerHTML = `
      <defs>${defsParts.join('')}</defs>
      ${markupParts.join('')}
    `;
  }

  private renderStageNodes(stages: readonly StageDefinition[]): void {
    this.mapNodesLayerEl.innerHTML = '';

    for (const stage of stages) {
      const unlocked = this.progress.isStageUnlocked(stage.id);
      const cleared = this.progress.isStageCleared(stage.id);
      const selected = stage.id === this.currentStageId;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stage-node-btn';
      btn.dataset.stageNode = stage.id;
      btn.style.left = `${stage.nodePosition.xPct}%`;
      btn.style.top = `${stage.nodePosition.yPct}%`;
      btn.classList.toggle('is-unlocked', unlocked);
      btn.classList.toggle('is-locked', !unlocked);
      btn.classList.toggle('is-cleared', cleared);
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
      btn.setAttribute(
        'aria-label',
        `${stage.code} ${stage.name}${unlocked ? '' : ' (Đã khóa)'}`
      );

      const badgeInner = unlocked
        ? `<span class="stage-node-num">${stage.stageIndex}</span>`
        : `<span class="stage-node-lock">${LOCK_ICON_SVG}</span>`;

      btn.innerHTML = `
        <span class="stage-node-hex-wrap">
          <svg class="stage-node-hex-svg" viewBox="0 0 72 80" aria-hidden="true">
            <polygon class="stage-hex-halo" points="36,2 70,21 70,59 36,78 2,59 2,21" />
            <polygon class="stage-hex-outer" points="36,7 65,23.5 65,56.5 36,73 7,56.5 7,23.5" />
            <polygon class="stage-hex-inner" points="36,13 59,26 59,54 36,67 13,54 13,26" />
          </svg>
          ${badgeInner}
        </span>
        <span class="stage-node-label">${stage.code} ${stage.name.toLocaleUpperCase('vi-VN')}</span>
      `;

      btn.addEventListener('click', () => {
        if (!this.visible || !this.callbacks.canHandleInput()) {
          return;
        }
        this.selectStage(stage.id);
      });

      this.mapNodesLayerEl.appendChild(btn);
    }
  }

  private selectStage(stageId: StageId): void {
    if (this.currentStageId === stageId) {
      return;
    }
    this.currentStageId = stageId;

    const nodes = this.mapNodesLayerEl.querySelectorAll<HTMLButtonElement>(
      '.stage-node-btn'
    );
    nodes.forEach((btn) => {
      const selected = btn.dataset.stageNode === stageId;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    });

    this.renderTankTreadRoute(this.progress.getStagesForMap(this.currentMapId));
    this.syncSelectedStageDetails();
    this.callbacks.onSelectStage(stageId);
  }

  private syncSelectedStageDetails(): void {
    const stage = this.progress.getStageDefinition(this.currentStageId);
    const mapDef =
      GAME_CONFIG.mapSelect.maps.find((m) => m.id === stage.mapId) ??
      GAME_CONFIG.mapSelect.maps[0];
    const unlocked = this.progress.isStageUnlocked(stage.id);
    const clearedCount = this.progress.getMapClearedCount(mapDef.id);
    const defaultUnlocked = this.progress.getDefaultUnlockedStageForMap(mapDef.id);

    this.detailCodeEl.textContent = `MÀN ${stage.code}`;
    this.detailMapNameEl.textContent = mapDef.name;
    this.detailStageNameEl.textContent = stage.name.toLocaleUpperCase('vi-VN');
    this.detailObjectiveEl.textContent = stage.objective;
    this.detailRecordEl.textContent = this.progress.getBestClearTimeFormatted(
      stage.id
    );
    this.detailProgressEl.textContent = `${clearedCount} / ${mapDef.totalStages}`;
    this.detailDescEl.innerHTML = mapDef.envDetailDesc;

    const lockIconEl = this.detailLockBannerEl.querySelector<HTMLSpanElement>(
      '[data-stage="lock-icon"]'
    );

    if (!unlocked) {
      this.detailLockTextEl.textContent = `Màn ${stage.code} đang khóa · Chọn màn ${defaultUnlocked.code} để tiêu diệt Boss.`;
      this.detailLockBannerEl.classList.remove('hidden', 'is-ready');
      this.detailLockBannerEl.classList.add('is-locked');
      lockIconEl?.classList.remove('hidden');
    } else {
      this.detailLockTextEl.textContent = 'Màn đã mở khóa · Sẵn sàng xuất kích.';
      this.detailLockBannerEl.classList.remove('hidden', 'is-locked');
      this.detailLockBannerEl.classList.add('is-ready');
      lockIconEl?.classList.add('hidden');
    }

    this.launchBtnEl.disabled = !unlocked;
    this.launchBtnEl.classList.toggle('is-disabled', !unlocked);
    this.launchFrameEl.classList.toggle('is-disabled', !unlocked);
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.visible || !this.callbacks.canHandleInput() || event.repeat) {
      return;
    }

    const stages = this.progress.getStagesForMap(this.currentMapId);

    switch (event.code) {
      case 'Digit1':
      case 'Numpad1':
        if (stages[0]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectStage(stages[0].id);
        }
        break;
      case 'Digit2':
      case 'Numpad2':
        if (stages[1]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectStage(stages[1].id);
        }
        break;
      case 'Digit3':
      case 'Numpad3':
        if (stages[2]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectStage(stages[2].id);
        }
        break;
      case 'ArrowUp': {
        event.preventDefault();
        event.stopPropagation();
        const curIdx = stages.findIndex((s) => s.id === this.currentStageId);
        const nextIdx = Math.min(stages.length - 1, curIdx + 1);
        this.selectStage(stages[nextIdx].id);
        break;
      }
      case 'ArrowDown': {
        event.preventDefault();
        event.stopPropagation();
        const curIdx = stages.findIndex((s) => s.id === this.currentStageId);
        const prevIdx = Math.max(0, curIdx - 1);
        this.selectStage(stages[prevIdx].id);
        break;
      }
      case 'KeyQ':
        event.preventDefault();
        event.stopPropagation();
        this.stepMap(-1);
        break;
      case 'KeyE':
        event.preventDefault();
        event.stopPropagation();
        this.stepMap(1);
        break;
      case 'Enter':
      case 'NumpadEnter':
        event.preventDefault();
        event.stopPropagation();
        if (this.progress.isStageUnlocked(this.currentStageId)) {
          this.callbacks.onLaunchStage(this.currentMapId, this.currentStageId);
        }
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.callbacks.onBackToMapSelect();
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

  private clearSlideTimer(): void {
    if (this.slideTimerId !== null) {
      window.clearTimeout(this.slideTimerId);
      this.slideTimerId = null;
    }
  }

  public dispose(): void {
    this.setVisible(false);
    this.root.remove();
  }
}
