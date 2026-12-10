import {
  UI_ASSETS_MANIFEST,
  type MapId,
} from '../config/assetsManifest';
import {
  GAME_CONFIG,
  TANK_TREAD_ROUTE_CONFIG,
  type MapDefinition,
  type TankColorId,
} from '../config/gameConfig';
import { getMatchModifiers } from '../logic/MatchModifiers';
import { renderTacticalButtonHTML } from './TacticalButton';
import { buildCurvedTankTreadSegmentSvg } from './TankTreadRouteSvg';

export interface MapSelectUICallbacks {
  onSelectMap: (mapId: MapId) => void;
  onConfirmMap: (mapId: MapId) => void;
  onBackToGarage: () => void;
  /** Returns false while a screen/blast-door transition is active so inputs remain locked */
  canHandleInput: () => boolean;
}

/**
 * Tactical War-Room Map Selection overlay (`MAP_SELECT`):
 * - Framed dark briefing board with tactical grid, twin overhead lamp beams, chalk zone marks,
 *   pinned notes, dashed route connecting the 3 map cards, and desk props at the bottom edge.
 * - 3 data-driven horizontal map cards from `GAME_CONFIG.mapSelect.maps` (`01 RỪNG RẬM`,
 *   `02 SA MẠC`, `03 MẶT TRĂNG`) with outer tilt, cream taped headers, map thumbnail previews
 *   (with manifest image + clean illustrated fallback), `MÀN ĐÃ QUA` progress, and descriptions.
 * - Supports mouse click, `1`/`2`/`3` & `←`/`→` map switching, `ENTER` confirm, and `ESC` back.
 */
export class MapSelectUI {
  private readonly root: HTMLDivElement;
  private readonly containerEl: HTMLDivElement;
  private readonly headerEl: HTMLElement;
  private readonly cardsStageEl: HTMLElement;
  private readonly bottomBarEl: HTMLElement;
  private readonly cardWraps = new Map<MapId, HTMLDivElement>();
  private readonly dioramaCanvases = new Map<MapId, HTMLCanvasElement>();
  private readonly progressCountEls = new Map<MapId, HTMLSpanElement>();
  private readonly synergyBadgeEls = new Map<MapId, HTMLSpanElement>();
  private readonly synergyHintEls = new Map<MapId, HTMLParagraphElement>();
  private readonly synergyBoxEls = new Map<MapId, HTMLDivElement>();
  private readonly routeSegmentEls: SVGGElement[] = [];
  private readonly callbacks: MapSelectUICallbacks;

  private selectedMapId: MapId;
  private currentTankColorId: TankColorId = GAME_CONFIG.defaultSettings.tankColor;
  private visible = false;
  private listenersAttached = false;
  private slideTimerId: number | null = null;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;

  constructor(
    container: HTMLElement,
    initialMapId: MapId,
    callbacks: MapSelectUICallbacks
  ) {
    this.callbacks = callbacks;
    this.selectedMapId = initialMapId;
    this.onKeyDownBound = this.handleKeyDown.bind(this);

    const cfg = GAME_CONFIG.mapSelect;
    const treadCfg = TANK_TREAD_ROUTE_CONFIG.mapSelect;

    // Build crisp twin-band SVG military tank tread routes linking Map 01 -> Map 02 -> Map 03
    const seg0 = buildCurvedTankTreadSegmentSvg(
      { x: 275, y: 245 },
      { x: 455, y: 312 },
      { x: 630, y: 288 },
      {
        id: 'map-seg-0',
        className: 'is-active',
        trackSeparation: treadCfg.trackSeparationPx,
        treadWidth: treadCfg.treadWidthPx,
        treadPitch: treadCfg.treadPitchPx,
        endFadeRatio: treadCfg.endFadeRatio,
        fillColor: treadCfg.activeColor,
        shadowColor: treadCfg.shadowColor,
        opacity: treadCfg.activeOpacity,
      }
    );
    const seg1 = buildCurvedTankTreadSegmentSvg(
      { x: 630, y: 288 },
      { x: 805, y: 264 },
      { x: 985, y: 215 },
      {
        id: 'map-seg-1',
        className: 'is-inactive',
        trackSeparation: treadCfg.trackSeparationPx,
        treadWidth: treadCfg.treadWidthPx,
        treadPitch: treadCfg.treadPitchPx,
        endFadeRatio: treadCfg.endFadeRatio,
        fillColor: treadCfg.inactiveColor,
        shadowColor: treadCfg.shadowColor,
        opacity: treadCfg.inactiveOpacity,
      }
    );

    this.root = document.createElement('div');
    this.root.className = 'map-select-root hidden';
    this.root.dataset.mapSelect = 'root';
    this.root.innerHTML = `
      <!-- Tactical Briefing Room Background Wall, Grid Board, Overhead Lamps & Desk Props -->
      <div class="map-board-backdrop" aria-hidden="true">
        <div class="map-board-frame">
          <div class="map-board-grid"></div>

          <!-- Twin Overhead Lamp Fixtures + Soft Volumetric Beams -->
          <div class="map-lamp map-lamp-left">
            <span class="map-lamp-bar"></span>
            <span class="map-lamp-beam"></span>
          </div>
          <div class="map-lamp map-lamp-right">
            <span class="map-lamp-bar"></span>
            <span class="map-lamp-beam"></span>
          </div>

          <!-- Tactical Chalk Zone Outlines & Crisp SVG Military Tank Tread Route Behind Cards -->
          <svg class="map-board-annotations" viewBox="0 0 1280 620" preserveAspectRatio="none">
            <defs>
              ${seg0.defs}
              ${seg1.defs}
            </defs>
            <!-- Green forest tactical zone outline behind Card 01 -->
            <ellipse cx="268" cy="186" rx="140" ry="72" fill="rgba(74, 114, 58, 0.14)" stroke="rgba(116, 166, 86, 0.42)" stroke-width="2" />
            <circle cx="215" cy="176" r="10" fill="none" stroke="rgba(116, 166, 86, 0.36)" stroke-width="1.5" />
            <circle cx="294" cy="164" r="14" fill="none" stroke="rgba(116, 166, 86, 0.36)" stroke-width="1.5" />

            <!-- White lunar crater outline behind Card 03 -->
            <circle cx="1012" cy="182" r="96" fill="rgba(226, 232, 240, 0.03)" stroke="rgba(226, 232, 240, 0.48)" stroke-width="2" />
            <circle cx="972" cy="158" r="19" fill="none" stroke="rgba(226, 232, 240, 0.34)" stroke-width="1.6" />
            <circle cx="1028" cy="136" r="9" fill="none" stroke="rgba(226, 232, 240, 0.34)" stroke-width="1.5" />

            <!-- Vector Military Tank Tread Tracks connecting Map 01 -> Map 02 -> Map 03 -->
            ${seg0.markup}
            ${seg1.markup}
          </svg>

          <!-- Pinned Briefing Sticky Note (Top Center) -->
          <div class="map-pinned-note">
            <span class="map-note-pin"></span>
            <span class="map-note-line"></span>
            <span class="map-note-line is-short"></span>
            <span class="map-note-line"></span>
            <span class="map-note-line is-mid"></span>
          </div>

          <!-- Secondary Note Tucked Behind Right Card -->
          <div class="map-side-note">
            <span class="map-note-line"></span>
            <span class="map-note-line is-mid"></span>
            <span class="map-note-line"></span>
          </div>
        </div>

        <!-- Bottom Briefing Desk & Props (Protractor, Notes, Mug) -->
        <div class="map-desk-surface">
          <div class="map-desk-protractor">
            <svg viewBox="0 0 120 64" width="114" height="60">
              <path d="M 6 60 A 54 54 0 0 1 114 60 Z" fill="#636b75" stroke="#0d1117" stroke-width="2.5" />
              <line x1="60" y1="6" x2="60" y2="17" stroke="#161c24" stroke-width="2" />
              <line x1="33" y1="14" x2="38" y2="23" stroke="#161c24" stroke-width="2" />
              <line x1="87" y1="14" x2="82" y2="23" stroke="#161c24" stroke-width="2" />
              <line x1="16" y1="33" x2="25" y2="38" stroke="#161c24" stroke-width="2" />
              <line x1="104" y1="33" x2="95" y2="38" stroke="#161c24" stroke-width="2" />
            </svg>
          </div>
          <div class="map-desk-papers">
            <div class="map-desk-paper is-back">
              <span class="map-note-line"></span>
              <span class="map-note-line is-mid"></span>
              <span class="map-note-line"></span>
            </div>
            <div class="map-desk-paper is-front">
              <span class="map-note-line"></span>
              <span class="map-note-line"></span>
              <span class="map-note-line is-short"></span>
            </div>
          </div>
          <div class="map-desk-mug">
            <span class="map-mug-body"></span>
            <span class="map-mug-handle"></span>
          </div>
        </div>
      </div>

      <!-- Foreground Safe Layout Container -->
      <div class="map-select-container">
        <header class="map-select-header">
          <h1 class="map-select-title">${cfg.title}</h1>
          <div class="map-select-rule" aria-hidden="true"></div>
          <p class="map-select-subtitle">${cfg.subtitle}</p>
        </header>

        <main class="map-cards-stage" aria-label="Danh sách map chiến dịch">
          <div class="map-cards-row" data-map-select="cards-row" role="radiogroup" aria-label="Chọn map"></div>
          <p class="map-synergy-footer-hint">${cfg.synergyFooterHint}</p>
        </main>

        <footer class="map-bottom-bar">
          <div class="map-footer-hints">
            <span class="map-hint-pair">
              <span class="map-keycap-hint">1 2 3</span>
              <span class="map-hint-text">chọn map</span>
            </span>
            <span class="map-hint-pair">
              <span class="map-keycap-hint">ENTER</span>
              <span class="map-hint-text">xem màn</span>
            </span>
            <span class="map-hint-pair">
              <span class="map-keycap-hint">ESC</span>
              <span class="map-hint-text">quay lại</span>
            </span>
          </div>

          <div class="map-bottom-actions">
            ${renderTacticalButtonHTML({
              label: 'QUAY LẠI',
              variant: 'basic',
              size: 'md',
              keycap: 'ESC',
              dataAttr: 'data-map="back"',
              extraClass: 'map-action-btn map-back-btn',
            })}
            <div class="map-primary-btn-frame">
              ${renderTacticalButtonHTML({
                label: 'CHỌN',
                variant: 'special',
                size: 'md',
                keycap: 'ENTER',
                dataAttr: 'data-map="confirm"',
                extraClass: 'map-action-btn map-confirm-btn',
              })}
            </div>
          </div>
        </footer>
      </div>
    `;

    container.appendChild(this.root);

    this.containerEl = this.query<HTMLDivElement>('.map-select-container');
    this.headerEl = this.query<HTMLElement>('.map-select-header');
    this.cardsStageEl = this.query<HTMLElement>('.map-cards-stage');
    this.bottomBarEl = this.query<HTMLElement>('.map-bottom-bar');

    this.root
      .querySelectorAll<SVGGElement>('[data-tread-segment]')
      .forEach((seg) => this.routeSegmentEls.push(seg));

    const cardsRowEl = this.query<HTMLDivElement>('[data-map-select="cards-row"]');
    for (const mapDef of cfg.maps) {
      const wrap = this.createMapCardElement(mapDef);
      cardsRowEl.appendChild(wrap);
      this.cardWraps.set(mapDef.id, wrap);
      const dioramaCanvas = wrap.querySelector<HTMLCanvasElement>('.map-thumb-diorama-canvas');
      if (dioramaCanvas) {
        this.dioramaCanvases.set(mapDef.id, dioramaCanvas);
      }
      const countEl = wrap.querySelector<HTMLSpanElement>('.map-progress-count');
      if (countEl) {
        this.progressCountEls.set(mapDef.id, countEl);
      }
      const badgeEl = wrap.querySelector<HTMLSpanElement>('.map-synergy-badge');
      if (badgeEl) {
        this.synergyBadgeEls.set(mapDef.id, badgeEl);
      }
      const hintEl = wrap.querySelector<HTMLParagraphElement>('.map-synergy-effect');
      if (hintEl) {
        this.synergyHintEls.set(mapDef.id, hintEl);
      }
      const boxEl = wrap.querySelector<HTMLDivElement>('.map-card-synergy');
      if (boxEl) {
        this.synergyBoxEls.set(mapDef.id, boxEl);
      }
    }
    this.setTankColor(this.currentTankColorId);

    this.query<HTMLButtonElement>('[data-map="back"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.callbacks.onBackToGarage();
        }
      }
    );
    this.query<HTMLButtonElement>('[data-map="confirm"]').addEventListener(
      'click',
      () => {
        if (this.visible && this.callbacks.canHandleInput()) {
          this.callbacks.onConfirmMap(this.selectedMapId);
        }
      }
    );

    this.setSelectedMap(initialMapId);
  }

  private createMapCardElement(mapDef: MapDefinition): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'map-card-wrap';
    wrap.dataset.mapId = mapDef.id;
    wrap.style.setProperty('--map-card-tilt', `${mapDef.tiltDeg}deg`);

    const fallbackSvg = this.buildFallbackTerrainSVG(mapDef.id);

    wrap.innerHTML = `
      <div class="map-card-select-frame" aria-hidden="true"></div>
      <button
        type="button"
        class="map-card-btn"
        data-map-card="${mapDef.id}"
        role="radio"
        aria-checked="false"
        aria-label="Map ${mapDef.index} ${mapDef.name}"
      >
        <div class="map-card-shell">
          <div class="map-card-body">
            <img
              class="map-card-tape"
              src="${UI_ASSETS_MANIFEST.cardTape}"
              alt=""
              aria-hidden="true"
              decoding="async"
              draggable="false"
            />
            <span class="map-card-accent" aria-hidden="true"></span>

            <div class="map-card-header">
              <div class="map-card-title-group">
                <span class="map-card-index">${mapDef.index}</span>
                <span class="map-card-name">${mapDef.name}</span>
              </div>
              <span class="map-card-keybox">${mapDef.keyNumber}</span>
            </div>

            <div class="map-thumb-frame">
              <div class="map-thumb-fallback">${fallbackSvg}</div>
              <canvas
                class="map-thumb-diorama-canvas"
                data-map-diorama="${mapDef.id}"
                aria-hidden="true"
              ></canvas>
              <div class="map-thumb-vignette" aria-hidden="true"></div>
            </div>

            <div class="map-card-progress">
              <span class="map-progress-label">${GAME_CONFIG.mapSelect.progressLabel}</span>
              <span class="map-progress-count">${mapDef.clearedStages} / ${mapDef.totalStages}</span>
            </div>

            <p class="map-card-env">${mapDef.envFeature}</p>

            <div class="map-card-synergy">
              <span class="map-synergy-badge">TRUNG TÍNH</span>
              <p class="map-synergy-effect"></p>
            </div>
          </div>
        </div>
      </button>
    `;

    const btn = wrap.querySelector<HTMLButtonElement>('.map-card-btn')!;
    btn.addEventListener('click', () => {
      if (!this.visible || !this.callbacks.canHandleInput()) {
        return;
      }
      this.selectMap(mapDef.id);
    });

    return wrap;
  }

  /**
   * Built-in crisp top-down tactical terrain illustrations matching the 3 maps
   * whenever `MAP_THUMBNAILS_MANIFEST[id]` is `null` or fails to load.
   */
  private buildFallbackTerrainSVG(mapId: MapId): string {
    switch (mapId) {
      case 'rung-ram':
        return `
          <svg class="map-thumb-svg" viewBox="0 0 360 225" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="ms-forest-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#30382e" />
                <stop offset="50%" stop-color="#2a3127" />
                <stop offset="100%" stop-color="#222820" />
              </linearGradient>
            </defs>
            <rect width="360" height="225" fill="url(#ms-forest-bg)" />
            <!-- Winding dirt trails & forest clearing patches -->
            <path d="M-10,132 Q95,98 180,126 T372,102 L372,148 Q265,172 175,152 T-10,168 Z" fill="#3a392d" opacity="0.72" />
            <ellipse cx="88" cy="64" rx="48" ry="26" fill="#353d30" opacity="0.6" />
            <ellipse cx="268" cy="176" rx="58" ry="30" fill="#34382c" opacity="0.65" />
            <!-- Mossy rocks & fallen logs -->
            <rect x="64" y="138" width="44" height="8" rx="4" transform="rotate(24 86 142)" fill="#4d4132" stroke="#181d16" stroke-width="1.5" />
            <rect x="216" y="74" width="38" height="7" rx="3.5" transform="rotate(-18 235 78)" fill="#4a3e30" stroke="#181d16" stroke-width="1.5" />
            <polygon points="154,132 170,124 182,136 168,148 152,144" fill="#525a52" stroke="#1a201a" stroke-width="1.6" />
            <polygon points="274,116 292,108 302,122 288,132 272,128" fill="#4c554d" stroke="#1a201a" stroke-width="1.6" />
            <!-- Dense tree canopies (olive/dark forest foliage clusters) -->
            <g stroke="#141a13" stroke-width="1.6">
              <circle cx="38" cy="34" r="24" fill="#2d4227" />
              <circle cx="56" cy="24" r="18" fill="#3e5934" />
              <circle cx="24" cy="52" r="17" fill="#37512e" />
              <circle cx="146" cy="40" r="22" fill="#2b3f25" />
              <circle cx="164" cy="34" r="17" fill="#415d36" />
              <circle cx="132" cy="52" r="15" fill="#364f2d" />
              <circle cx="244" cy="36" r="25" fill="#2e4428" />
              <circle cx="264" cy="28" r="18" fill="#446239" />
              <circle cx="326" cy="48" r="26" fill="#2a3e24" />
              <circle cx="308" cy="36" r="19" fill="#3e5934" />
              <circle cx="338" cy="72" r="18" fill="#364f2d" />
              <circle cx="48" cy="112" r="21" fill="#2f4629" />
              <circle cx="34" cy="124" r="16" fill="#425f37" />
              <circle cx="196" cy="96" r="20" fill="#2d4227" />
              <circle cx="212" cy="88" r="15" fill="#446239" />
              <circle cx="324" cy="152" r="24" fill="#2a3e24" />
              <circle cx="306" cy="166" r="18" fill="#415d36" />
              <circle cx="244" cy="196" r="22" fill="#2f4629" />
              <circle cx="262" cy="188" r="16" fill="#436038" />
              <circle cx="122" cy="192" r="24" fill="#2b3f25" />
              <circle cx="140" cy="182" r="17" fill="#3f5a35" />
              <circle cx="34" cy="194" r="22" fill="#2d4227" />
              <circle cx="52" cy="186" r="16" fill="#436038" />
            </g>
            <!-- Canopy sunlit leaf highlights -->
            <g fill="#5b7a4b" opacity="0.55">
              <circle cx="52" cy="20" r="6" />
              <circle cx="160" cy="30" r="5.5" />
              <circle cx="260" cy="24" r="6" />
              <circle cx="310" cy="34" r="6" />
              <circle cx="208" cy="84" r="5" />
              <circle cx="304" cy="160" r="5.5" />
              <circle cx="136" cy="178" r="5.5" />
            </g>
          </svg>
        `;
      case 'sa-mac':
        return `
          <svg class="map-thumb-svg" viewBox="0 0 360 225" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="ms-desert-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#c3975c" />
                <stop offset="50%" stop-color="#b4854d" />
                <stop offset="100%" stop-color="#9c6f3d" />
              </linearGradient>
            </defs>
            <rect width="360" height="225" fill="url(#ms-desert-bg)" />
            <!-- Wind-swept sand dune ripples -->
            <path d="M-10,44 Q90,20 186,46 T372,34 L372,62 Q272,76 182,56 T-10,72 Z" fill="#cca268" opacity="0.72" />
            <path d="M-10,116 Q110,88 214,118 T372,104 L372,138 Q260,154 190,132 T-10,148 Z" fill="#a27542" opacity="0.65" />
            <path d="M-10,178 Q125,156 235,184 T372,172 L372,225 L-10,225 Z" fill="#9a6e3e" opacity="0.52" />
            <path d="M22,82 Q104,68 186,86" fill="none" stroke="#895f33" stroke-width="1.6" opacity="0.55" />
            <path d="M162,158 Q248,142 332,162" fill="none" stroke="#895f33" stroke-width="1.6" opacity="0.55" />
            <!-- Rugged sandstone rocks & boulders -->
            <g stroke="#2a2118" stroke-width="1.7" stroke-linejoin="round">
              <polygon points="16,176 42,152 68,162 76,184 52,198 20,194" fill="#887a68" />
              <polygon points="42,152 68,162 56,174 32,168" fill="#a39582" />
              <polygon points="278,34 304,24 322,40 314,56 286,58 272,46" fill="#867866" />
              <polygon points="278,34 304,24 306,40 284,44" fill="#a19380" />
              <polygon points="154,66 170,58 182,70 172,82 152,78" fill="#7d705f" />
              <polygon points="222,124 238,118 248,130 236,140 220,136" fill="#7c6f5e" />
              <polygon points="94,104 106,98 114,108 104,116 92,112" fill="#877968" />
              <polygon points="292,182 312,174 324,188 310,200 290,196" fill="#7f7160" />
            </g>
            <!-- Dry desert scrub & tumbleweed rings -->
            <g fill="none" stroke="#533d24" stroke-width="1.4" opacity="0.85">
              <circle cx="268" cy="144" r="12" stroke-dasharray="4 3" />
              <circle cx="268" cy="144" r="7" stroke-dasharray="3 3" />
              <circle cx="72" cy="48" r="10" stroke-dasharray="4 3" />
              <path d="M122,188 L114,174 M122,188 L124,170 M122,188 L134,176 M122,188 L110,184" stroke-linecap="round" />
              <path d="M324,86 L316,74 M324,86 L326,70 M324,86 L334,76" stroke-linecap="round" />
            </g>
            <!-- Scattered pebbles -->
            <g fill="#6d5c49" opacity="0.75">
              <circle cx="136" cy="44" r="2.2" />
              <circle cx="198" cy="108" r="2.5" />
              <circle cx="62" cy="126" r="2" />
              <circle cx="178" cy="186" r="2.4" />
              <circle cx="334" cy="136" r="2.2" />
            </g>
          </svg>
        `;
      case 'mat-trang':
      default:
        return `
          <svg class="map-thumb-svg" viewBox="0 0 360 225" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="ms-moon-bg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#87909c" />
                <stop offset="50%" stop-color="#757e8a" />
                <stop offset="100%" stop-color="#616a76" />
              </linearGradient>
            </defs>
            <rect width="360" height="225" fill="url(#ms-moon-bg)" />
            <!-- Lunar dust tone patches -->
            <ellipse cx="110" cy="84" rx="76" ry="42" fill="#6b7480" opacity="0.48" />
            <ellipse cx="262" cy="152" rx="84" ry="48" fill="#8e97a3" opacity="0.34" />
            <!-- Impact Craters (raised bright rim + recessed dark shadow floor) -->
            <g>
              <!-- Large crater top-left -->
              <ellipse cx="52" cy="42" rx="34" ry="26" fill="#98a2ae" stroke="#363e48" stroke-width="1.8" />
              <ellipse cx="52" cy="42" rx="25" ry="18" fill="#5b6470" stroke="#424b56" stroke-width="1.2" />
              <ellipse cx="56" cy="45" rx="20" ry="14" fill="#69727f" opacity="0.65" />

              <!-- Large crater bottom-right -->
              <ellipse cx="304" cy="184" rx="38" ry="28" fill="#9aa4b0" stroke="#343c46" stroke-width="1.8" />
              <ellipse cx="304" cy="184" rx="28" ry="20" fill="#58616d" stroke="#404854" stroke-width="1.2" />
              <ellipse cx="308" cy="187" rx="22" ry="15" fill="#68717e" opacity="0.65" />

              <!-- Medium crater center-right -->
              <ellipse cx="256" cy="108" rx="22" ry="16" fill="#959fab" stroke="#3a424c" stroke-width="1.6" />
              <ellipse cx="256" cy="108" rx="15" ry="10.5" fill="#59626e" />

              <!-- Medium crater lower-left -->
              <ellipse cx="112" cy="166" rx="24" ry="17" fill="#919ba7" stroke="#3a424c" stroke-width="1.6" />
              <ellipse cx="112" cy="166" rx="16.5" ry="11.5" fill="#58616d" />

              <!-- Smaller craters -->
              <ellipse cx="186" cy="48" rx="15" ry="11" fill="#929ca8" stroke="#3f4752" stroke-width="1.4" />
              <ellipse cx="186" cy="48" rx="10" ry="7" fill="#5a6370" />

              <ellipse cx="144" cy="96" rx="13" ry="9.5" fill="#8f99a5" stroke="#3f4752" stroke-width="1.4" />
              <ellipse cx="144" cy="96" rx="8.5" ry="6" fill="#58616d" />

              <ellipse cx="308" cy="54" rx="16" ry="12" fill="#959fab" stroke="#3d4550" stroke-width="1.4" />
              <ellipse cx="308" cy="54" rx="10.5" ry="7.5" fill="#5a6370" />

              <ellipse cx="204" cy="162" rx="12" ry="8.5" fill="#8e98a4" stroke="#3f4752" stroke-width="1.3" />
              <ellipse cx="204" cy="162" rx="7.5" ry="5" fill="#57606c" />

              <ellipse cx="44" cy="134" rx="11" ry="8" fill="#8e98a4" stroke="#3f4752" stroke-width="1.3" />
              <ellipse cx="44" cy="134" rx="7" ry="4.8" fill="#57606c" />
            </g>
            <!-- Moon rock speckles & regolith cracks -->
            <g fill="#454e59" opacity="0.72">
              <circle cx="98" cy="58" r="2.2" />
              <circle cx="222" cy="72" r="2.4" />
              <circle cx="176" cy="128" r="2.6" />
              <circle cx="72" cy="186" r="2.2" />
              <circle cx="266" cy="36" r="2" />
              <circle cx="332" cy="118" r="2.4" />
            </g>
          </svg>
        `;
    }
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`MapSelectUI element missing: ${selector}`);
    }
    return el;
  }

  private selectMap(mapId: MapId): void {
    if (this.selectedMapId === mapId) {
      return;
    }
    this.setSelectedMap(mapId);
    this.callbacks.onSelectMap(mapId);
  }

  public setSelectedMap(mapId: MapId): void {
    this.selectedMapId = mapId;
    for (const [id, wrap] of this.cardWraps.entries()) {
      const selected = id === mapId;
      wrap.classList.toggle('is-selected', selected);
      const btn = wrap.querySelector<HTMLButtonElement>('.map-card-btn');
      btn?.setAttribute('aria-checked', selected ? 'true' : 'false');
    }
    this.syncTreadRouteHighlight();
  }

  private syncTreadRouteHighlight(): void {
    const treadCfg = TANK_TREAD_ROUTE_CONFIG.mapSelect;
    // Segment 0 connects Map 01 (rung-ram) <-> Map 02 (sa-mac)
    // Segment 1 connects Map 02 (sa-mac) <-> Map 03 (mat-trang)
    const activeFlags = [
      this.selectedMapId === 'rung-ram' || this.selectedMapId === 'sa-mac',
      this.selectedMapId === 'sa-mac' || this.selectedMapId === 'mat-trang',
    ];

    for (let i = 0; i < this.routeSegmentEls.length; i++) {
      const seg = this.routeSegmentEls[i];
      const active = activeFlags[i] ?? false;
      seg.classList.toggle('is-active', active);
      seg.classList.toggle('is-inactive', !active);
      seg.setAttribute(
        'opacity',
        (active ? treadCfg.activeOpacity : treadCfg.inactiveOpacity).toFixed(3)
      );
      const fillGroup = seg.querySelector<SVGGElement>('.tank-tread-fill');
      if (fillGroup) {
        fillGroup.setAttribute(
          'fill',
          active ? treadCfg.activeAccentColor : treadCfg.inactiveColor
        );
      }
    }
  }

  public getSelectedMapId(): MapId {
    return this.selectedMapId;
  }

  public getDioramaCanvases(): ReadonlyMap<MapId, HTMLCanvasElement> {
    return this.dioramaCanvases;
  }

  public setTankColor(colorId: TankColorId): void {
    this.currentTankColorId = colorId;
    for (const mapDef of GAME_CONFIG.mapSelect.maps) {
      const mods = getMatchModifiers(colorId, mapDef.id);
      const syn = mods.synergy;
      const badgeEl = this.synergyBadgeEls.get(mapDef.id);
      const hintEl = this.synergyHintEls.get(mapDef.id);
      const boxEl = this.synergyBoxEls.get(mapDef.id);
      if (badgeEl) {
        badgeEl.textContent = syn.label;
      }
      if (hintEl) {
        hintEl.textContent = syn.hint;
      }
      if (boxEl) {
        boxEl.style.setProperty('--syn-accent', syn.accentColor);
        boxEl.style.setProperty('--syn-bg', syn.accentBg);
        boxEl.dataset.synergy = syn.id.toLowerCase();
      }
    }
  }

  public refreshProgress(getClearedCount: (mapId: MapId) => number): void {
    for (const mapDef of GAME_CONFIG.mapSelect.maps) {
      const el = this.progressCountEls.get(mapDef.id);
      if (el) {
        const cleared = getClearedCount(mapDef.id);
        el.textContent = `${cleared} / ${mapDef.totalStages}`;
      }
    }
  }

  public setVisible(visible: boolean): void {
    this.clearSlideTimer();
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
    this.containerEl.classList.remove('hidden');
    this.resetForegroundTransform();

    if (visible) {
      this.attachListeners();
    } else {
      this.detachListeners();
    }
  }

  /**
   * Keeps the shared tactical briefing board visible underneath `StageSelectUI`
   * while hiding Map Select's foreground cards & detaching its keyboard handlers.
   */
  public setBackdropOnly(): void {
    this.clearSlideTimer();
    this.visible = false;
    this.detachListeners();
    this.root.classList.remove('hidden');
    this.containerEl.classList.add('hidden');
    this.resetForegroundTransform();
  }

  /**
   * Slides the 3 map cards smoothly down off the bottom of the screen over the
   * stationary briefing board before revealing `StageSelectUI`.
   */
  public slideOutToBottom(onDone: () => void): void {
    this.clearSlideTimer();
    this.visible = false;
    this.detachListeners();

    const { slideOutDurationMs, slideOutEasing } = GAME_CONFIG.transitions.stageSlide;
    const fadeMs = Math.round(slideOutDurationMs * 0.72);

    this.root.classList.remove('hidden');
    this.containerEl.classList.remove('hidden');

    this.cardsStageEl.style.transition = `transform ${slideOutDurationMs}ms ${slideOutEasing}`;
    this.cardsStageEl.style.transform = 'translate3d(0, 115vh, 0)';
    this.headerEl.style.transition = `opacity ${fadeMs}ms ease-out`;
    this.headerEl.style.opacity = '0';
    this.bottomBarEl.style.transition = `opacity ${fadeMs}ms ease-out`;
    this.bottomBarEl.style.opacity = '0';

    this.slideTimerId = window.setTimeout(() => {
      this.slideTimerId = null;
      this.setBackdropOnly();
      onDone();
    }, slideOutDurationMs + 16);
  }

  /**
   * Slides the 3 map cards smoothly up from the bottom of the screen over the
   * stationary briefing board when returning from `StageSelectUI`.
   */
  public slideInFromBottom(onDone?: () => void): void {
    this.clearSlideTimer();
    this.visible = true;

    const { slideInDurationMs, slideInEasing } = GAME_CONFIG.transitions.stageSlide;
    const fadeMs = Math.round(slideInDurationMs * 0.8);

    this.root.classList.remove('hidden');
    this.containerEl.classList.remove('hidden');

    // Place off-screen at the bottom before flushing layout
    this.cardsStageEl.style.transition = 'none';
    this.cardsStageEl.style.transform = 'translate3d(0, 115vh, 0)';
    this.headerEl.style.transition = 'none';
    this.headerEl.style.opacity = '0';
    this.bottomBarEl.style.transition = 'none';
    this.bottomBarEl.style.opacity = '0';
    void this.cardsStageEl.offsetWidth;

    // Animate upward into resting position
    this.cardsStageEl.style.transition = `transform ${slideInDurationMs}ms ${slideInEasing}`;
    this.cardsStageEl.style.transform = 'translate3d(0, 0, 0)';
    this.headerEl.style.transition = `opacity ${fadeMs}ms ease-out`;
    this.headerEl.style.opacity = '1';
    this.bottomBarEl.style.transition = `opacity ${fadeMs}ms ease-out`;
    this.bottomBarEl.style.opacity = '1';

    this.slideTimerId = window.setTimeout(() => {
      this.slideTimerId = null;
      this.resetForegroundTransform();
      this.attachListeners();
      onDone?.();
    }, slideInDurationMs + 16);
  }

  private resetForegroundTransform(): void {
    this.cardsStageEl.style.transition = 'none';
    this.cardsStageEl.style.transform = '';
    this.headerEl.style.transition = 'none';
    this.headerEl.style.opacity = '1';
    this.bottomBarEl.style.transition = 'none';
    this.bottomBarEl.style.opacity = '1';
  }

  private clearSlideTimer(): void {
    if (this.slideTimerId !== null) {
      window.clearTimeout(this.slideTimerId);
      this.slideTimerId = null;
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.visible || !this.callbacks.canHandleInput() || event.repeat) {
      return;
    }

    const maps = GAME_CONFIG.mapSelect.maps;

    switch (event.code) {
      case 'Digit1':
      case 'Numpad1':
        if (maps[0]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectMap(maps[0].id);
        }
        break;
      case 'Digit2':
      case 'Numpad2':
        if (maps[1]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectMap(maps[1].id);
        }
        break;
      case 'Digit3':
      case 'Numpad3':
        if (maps[2]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectMap(maps[2].id);
        }
        break;
      case 'ArrowLeft': {
        event.preventDefault();
        event.stopPropagation();
        const curIdx = maps.findIndex((m) => m.id === this.selectedMapId);
        const prevIdx = (curIdx - 1 + maps.length) % maps.length;
        this.selectMap(maps[prevIdx].id);
        break;
      }
      case 'ArrowRight': {
        event.preventDefault();
        event.stopPropagation();
        const curIdx = maps.findIndex((m) => m.id === this.selectedMapId);
        const nextIdx = (curIdx + 1) % maps.length;
        this.selectMap(maps[nextIdx].id);
        break;
      }
      case 'Enter':
      case 'NumpadEnter':
        event.preventDefault();
        event.stopPropagation();
        this.callbacks.onConfirmMap(this.selectedMapId);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.callbacks.onBackToGarage();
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

  public dispose(): void {
    this.setVisible(false);
    this.root.remove();
  }
}
