import { UI_ASSETS_MANIFEST } from '../config/assetsManifest';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  BRANCH_TO_ICON_ID,
  getIconIdForCard,
  getIconMeta,
  getModuleBranchIconId,
  getModuleTier,
  getStatLineFromStatId,
  getTierRoman,
  ICON_MANIFEST,
  STAT_LINE_TO_ICON_ID,
  TIER_FRAME_STYLE,
  type IconId,
} from '../config/iconManifest';
import {
  AWAKENING_DEFINITIONS,
  BRANCH_META,
  BREAKTHROUGH_DEFINITIONS,
  CIRCUIT_DEFINITIONS,
  type BreakthroughDefinition,
  type CircuitDefinition,
  type CircuitRequirement,
  type StatLineKey,
} from '../config/synergyConfig';
import type { SynergySnapshot } from '../systems/SynergySystem';
import type {
  ModuleBranchCode,
  ModuleId,
  StatUpgradeId,
  UpgradeCardDefinition,
  UpgradeCardId,
  UpgradeTier,
} from '../systems/UpgradeSystem';
import {
  renderAwakeningTwinBadgeHTML,
  renderFramedIconHTML,
  renderIconHTML,
} from './IconRenderer';
import { renderTacticalButtonHTML } from './TacticalButton';

export interface PlayerLoadoutSnapshot {
  readonly unlockedModules: ReadonlySet<ModuleId>;
  readonly unlockedStats: ReadonlySet<StatUpgradeId>;
  readonly synergy: SynergySnapshot;
  readonly getDefinition: (id: UpgradeCardId) => UpgradeCardDefinition;
}

export interface LevelUpUICallbacks {
  onSelectUpgrade: (choiceId: UpgradeCardId) => void;
  onRollUpgradeSlot?: (
    slotIndex: number,
    currentCardIds: readonly UpgradeCardId[]
  ) => UpgradeCardDefinition | null;
  onOpenSkillTree: () => void;
  onHoverCard?: (isModule: boolean) => void;
  canHandleShortcut?: () => boolean;
}

const BRANCH_DISPLAY_ORDER: readonly ModuleBranchCode[] = ['atk', 'def', 'spd'];

const BRANCH_MODULE_TIERS: Record<
  ModuleBranchCode,
  readonly [ModuleId, ModuleId, ModuleId]
> = {
  atk: ['firepower_1', 'firepower_2', 'firepower_3'],
  def: ['armor_1', 'armor_2', 'armor_3'],
  spd: ['assault_1', 'assault_2', 'assault_3'],
};

const TIER2_MODULE_IDS: readonly ModuleId[] = [
  'firepower_2',
  'armor_2',
  'assault_2',
];

const BREAKTHROUGH_BY_STAT_LINE = new Map<StatLineKey, BreakthroughDefinition>(
  BREAKTHROUGH_DEFINITIONS.map((bt) => [bt.statLine, bt])
);

const BREAKTHROUGH_BY_MODULE = new Map<ModuleId, BreakthroughDefinition>(
  BREAKTHROUGH_DEFINITIONS.map((bt) => [bt.targetModule, bt])
);

interface TriggerIconPiece {
  readonly iconId: IconId;
  readonly tier?: UpgradeTier | null;
  readonly customBadge?: string;
}

interface TriggerPillInfo {
  readonly kind: 'awakening' | 'circuit';
  readonly pieces: readonly TriggerIconPiece[];
  readonly accentColor: string;
}

type LevelUpPhase = 'hidden' | 'entering' | 'interactive' | 'selecting';
type SpotlightState = 'off' | 'on' | 'boost';

interface CardSlotRefs {
  card: UpgradeCardDefinition;
  readonly slotEl: HTMLDivElement;
  readonly moverEl: HTMLDivElement;
  readonly spinnerEl: HTMLDivElement;
  readonly btnEl: HTMLButtonElement;
  readonly rollWrapEl: HTMLDivElement;
  readonly rollBtnEl: HTMLButtonElement;
  rollsUsed: number;
  relatedOwnedKeys: readonly string[];
}

interface EntranceParticle {
  cardIndex: number;
  kind: 'spark' | 'dust';
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetVy: number;
  size: number;
  alpha: number;
  color: string;
}

interface ScreenShakePreset {
  readonly durationMs: number;
  readonly amplitudePx: number;
  readonly horizontalRatio: number;
  readonly verticalRatio: number;
  readonly frequencyHz: number;
}

/**
 * Theatrical 4-stage Level-Up UI with 3 Overhead Spotlights, Impact Screen Shake,
 * & 2D Canvas Bottom-Edge Thruster Sparks:
 * - Stage 1 (Entrance): Cards launch sequentially Left -> Center -> Right from bottom with sparks/dust;
 *   sparks cut off immediately upon landing as each overhead spotlight switches ON.
 * - Stage 2 (Idle & Hover): All 3 spotlights ON evenly at rest; hovering enlarges active card (1.06x),
 *   shrinks (0.94x) & dims the other 2 cards while turning their spotlights OFF.
 * - Stage 3 (Selection via Click or 1/2/3): Locks input, unselected cards drop immediately,
 *   selected card spins 360° in 3D under its lit spotlight, then drops offscreen before its spotlight snaps OFF.
 * - Stage 4 (Exit): Smooth full-overlay fade-out before applying the upgrade and resuming gameplay.
 */
export class LevelUpUI {
  private readonly overlayEl: HTMLDivElement;
  private readonly shakeWrapEl: HTMLDivElement;
  private readonly headingEl: HTMLHeadingElement;
  private readonly levelEl: HTMLSpanElement;
  private readonly ownedStripEl: HTMLDivElement;
  private readonly cardsEl: HTMLDivElement;
  private readonly spotlightEls: readonly HTMLDivElement[];
  private readonly fxCanvas: HTMLCanvasElement;
  private readonly fxCtx: CanvasRenderingContext2D | null;
  private readonly callbacks: LevelUpUICallbacks;

  private phase: LevelUpPhase = 'hidden';
  private hoveredIndex: number | null = null;
  private currentLoadout: PlayerLoadoutSnapshot | null = null;
  private cardSlots: CardSlotRefs[] = [];
  private flyingFlags: boolean[] = [false, false, false];
  private particles: EntranceParticle[] = [];
  private fxRafId: number | null = null;
  private fxLastTime = 0;
  private shakeRafId: number | null = null;
  private readonly activeTimers: number[] = [];
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onResizeBound: () => void;
  private listenersAttached = false;

  constructor(container: HTMLElement, callbacks: LevelUpUICallbacks) {
    this.callbacks = callbacks;
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onResizeBound = this.handleResize.bind(this);

    const cin = GAME_CONFIG.uiTheme.levelUpCinematic;

    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'hud-modal-overlay lu-stage-overlay hidden';
    this.overlayEl.dataset.hud = 'upgrade-overlay';
    this.overlayEl.style.setProperty('--lu-fade-in-ms', `${cin.overlayFadeInMs}ms`);
    this.overlayEl.style.setProperty('--lu-fade-out-ms', `${cin.overlayFadeOutMs}ms`);
    this.overlayEl.style.setProperty('--lu-enter-ms', `${cin.cardEntranceDurationMs}ms`);
    this.overlayEl.style.setProperty('--lu-enter-ease', cin.cardEntranceEasing);
    this.overlayEl.style.setProperty('--lu-start-vh', `${cin.cardStartOffsetVh}vh`);
    this.overlayEl.style.setProperty('--lu-spot-ms', `${cin.spotlightTransitionMs}ms`);
    this.overlayEl.style.setProperty('--lu-spot-off-fast-ms', `${cin.selectedLightOffMs}ms`);
    this.overlayEl.style.setProperty('--lu-hover-scale', `${cin.hoverScale}`);
    this.overlayEl.style.setProperty('--lu-unhover-scale', `${cin.unhoveredScale}`);
    this.overlayEl.style.setProperty('--lu-dim-brightness', `${cin.dimmedBrightness}`);
    this.overlayEl.style.setProperty('--lu-dim-saturate', `${cin.dimmedSaturate}`);
    this.overlayEl.style.setProperty('--lu-lamp-warm', cin.lampWarmColor);
    this.overlayEl.style.setProperty('--lu-lamp-glow', cin.lampGlowColor);
    this.overlayEl.style.setProperty('--lu-drop-unselected-ms', `${cin.unselectedDropDurationMs}ms`);
    this.overlayEl.style.setProperty('--lu-spin-ms', `${cin.selectedSpinDurationMs}ms`);
    this.overlayEl.style.setProperty('--lu-drop-selected-ms', `${cin.selectedDropDurationMs}ms`);

    this.overlayEl.innerHTML = `
      <div class="lu-stage-shake-wrap" data-lu="shake-wrap">
        <div class="lu-stage-atmosphere" aria-hidden="true"></div>

        <!-- 3 INDEPENDENT OVERHEAD SPOTLIGHTS -->
        <div class="lu-spotlights-layer" aria-hidden="true">
          <div class="lu-spotlight is-off" data-lu-spot="0">
            <div class="lu-spot-lamp"></div>
            <div class="lu-spot-cone"></div>
            <div class="lu-spot-floor"></div>
          </div>
          <div class="lu-spotlight is-off" data-lu-spot="1">
            <div class="lu-spot-lamp"></div>
            <div class="lu-spot-cone"></div>
            <div class="lu-spot-floor"></div>
          </div>
          <div class="lu-spotlight is-off" data-lu-spot="2">
            <div class="lu-spot-lamp"></div>
            <div class="lu-spot-cone"></div>
            <div class="lu-spot-floor"></div>
          </div>
        </div>

        <!-- 2D CANVAS LAYER FOR BOTTOM-EDGE THRUSTER SPARKS & GLOW DUST (AUTO-STOPS WHEN IDLE) -->
        <canvas class="lu-fx-canvas" data-lu="fx-canvas" aria-hidden="true"></canvas>

        <div class="hud-upgrade-modal lu-modal">
          <div class="lu-top-bar">
            <div class="lu-top-spacer"></div>
            <div class="lu-title-group">
              <h2 class="lu-stage-heading" data-lu="heading">LÊN CẤP · CHỌN NÂNG CẤP</h2>
              <div class="lu-heading-rule" aria-hidden="true"></div>
              <p class="lu-stage-subtitle">
                Chọn 1 lõi nâng cấp cho chiến xa · <span data-lu="level">Level 2</span>
              </p>
            </div>
            <button class="lu-skilltree-btn" data-lu="open-skilltree" type="button">
              ${renderIconHTML('ui-skilltree', { size: 15, color: '#93c5fd' })}
              <span>Sơ đồ Lõi</span>
            </button>
          </div>

          <div class="lu-owned-strip" data-lu="owned-strip"></div>
          <div class="hud-upgrade-cards lu-cards" data-lu="cards"></div>

          <div class="lu-footer-bar">
            <div class="lu-shortcut-hint">
              <span class="lu-keycap-mini">1</span>
              <span class="lu-keycap-mini">2</span>
              <span class="lu-keycap-mini">3</span>
              <span class="lu-shortcut-label">hoặc bấm để chọn</span>
            </div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.overlayEl);

    this.shakeWrapEl = this.overlayEl.querySelector<HTMLDivElement>(
      '[data-lu="shake-wrap"]'
    )!;
    this.headingEl = this.overlayEl.querySelector<HTMLHeadingElement>(
      '[data-lu="heading"]'
    )!;
    this.levelEl = this.overlayEl.querySelector<HTMLSpanElement>('[data-lu="level"]')!;
    this.ownedStripEl = this.overlayEl.querySelector<HTMLDivElement>(
      '[data-lu="owned-strip"]'
    )!;
    this.cardsEl = this.overlayEl.querySelector<HTMLDivElement>('[data-lu="cards"]')!;
    this.spotlightEls = [0, 1, 2].map(
      (idx) =>
        this.overlayEl.querySelector<HTMLDivElement>(`[data-lu-spot="${idx}"]`)!
    );
    this.fxCanvas = this.overlayEl.querySelector<HTMLCanvasElement>(
      '[data-lu="fx-canvas"]'
    )!;
    this.fxCtx = this.fxCanvas.getContext('2d');

    const treeBtn = this.overlayEl.querySelector<HTMLButtonElement>(
      '[data-lu="open-skilltree"]'
    );
    treeBtn?.addEventListener('click', () => {
      if (this.phase === 'selecting') {
        return;
      }
      this.callbacks.onOpenSkillTree();
    });

    this.cardsEl.addEventListener('pointerleave', () => {
      if (this.phase === 'interactive') {
        this.clearHoverFocus();
      }
    });
  }

  public show(
    choices: readonly UpgradeCardDefinition[],
    level: number,
    loadout: PlayerLoadoutSnapshot
  ): void {
    // Clean any previous animation timers, particles, or lingering states
    this.cancelTimersAndFx();

    this.headingEl.textContent =
      level <= 1 ? 'KHỞI ĐẦU · CHỌN NÂNG CẤP' : 'LÊN CẤP · CHỌN NÂNG CẤP';
    this.levelEl.textContent = `Level ${level}`;
    this.cardsEl.innerHTML = '';
    this.cardSlots = [];
    this.hoveredIndex = null;
    this.currentLoadout = loadout;
    this.flyingFlags = [false, false, false];
    this.phase = 'entering';

    // Reset all 3 overhead spotlights to OFF before cards fly in
    for (let i = 0; i < this.spotlightEls.length; i++) {
      this.spotlightEls[i].classList.toggle('is-unused', i >= choices.length);
      this.setSpotlightState(i, 'off', false);
    }

    this.renderOwnedLoadoutStrip(loadout);

    const cin = GAME_CONFIG.uiTheme.levelUpCinematic;

    for (let cardIndex = 0; cardIndex < choices.length; cardIndex++) {
      const card = choices[cardIndex];

      const slotEl = document.createElement('div');
      slotEl.className = 'lu-card-slot';
      slotEl.dataset.slotIndex = String(cardIndex);

      const moverEl = document.createElement('div');
      moverEl.className = 'lu-card-mover is-pre-enter';

      const spinnerEl = document.createElement('div');
      spinnerEl.className = 'lu-card-spinner';

      const btn = document.createElement('button');
      btn.type = 'button';
      this.populateCardButton(btn, card, cardIndex, loadout, true);

      const rollWrapEl = document.createElement('div');
      rollWrapEl.className = 'lu-roll-wrap is-entering-hidden';

      const rollBtnEl = document.createElement('button');
      rollBtnEl.type = 'button';
      rollBtnEl.className = 'lu-roll-btn';
      rollBtnEl.disabled = true;
      rollBtnEl.setAttribute('aria-label', `Roll lại nâng cấp ô ${cardIndex + 1}`);
      rollBtnEl.innerHTML = this.buildRollButtonMarkup(false);
      rollWrapEl.appendChild(rollBtnEl);

      const relatedOwnedKeys = this.computeRelatedOwnedKeys(card, loadout);
      const slotRef: CardSlotRefs = {
        card,
        slotEl,
        moverEl,
        spinnerEl,
        btnEl: btn,
        rollWrapEl,
        rollBtnEl,
        rollsUsed: 0,
        relatedOwnedKeys,
      };
      this.cardSlots.push(slotRef);

      const capturedIndex = cardIndex;
      btn.addEventListener('pointerenter', () => {
        if (this.phase === 'interactive') {
          this.applyHoverFocus(capturedIndex);
        }
      });
      btn.addEventListener('pointermove', () => {
        if (this.phase === 'interactive' && this.hoveredIndex !== capturedIndex) {
          this.applyHoverFocus(capturedIndex);
        }
      });

      btn.addEventListener('click', () => {
        this.triggerSelection(capturedIndex);
      });

      rollBtnEl.addEventListener('pointerenter', () => {
        if (this.phase === 'interactive' && this.hoveredIndex !== null) {
          this.clearHoverFocus();
        }
      });
      rollBtnEl.addEventListener('click', (event) => {
        event.stopPropagation();
        this.triggerSlotRoll(capturedIndex);
      });

      spinnerEl.appendChild(btn);
      moverEl.appendChild(spinnerEl);
      slotEl.appendChild(moverEl);
      slotEl.appendChild(rollWrapEl);
      this.cardsEl.appendChild(slotEl);
    }

    // Prepare dark stage overlay (locked during Stage 1 entrance)
    this.overlayEl.classList.remove('hidden', 'is-fading-out', 'is-visible');
    this.overlayEl.classList.add('is-locked');
    this.resizeFxCanvas();
    this.attachGlobalListeners();

    // Force layout flush so initial offscreen state + dark overlay transition cleanly
    void this.overlayEl.offsetWidth;
    this.syncSpotlightAlignment();
    this.overlayEl.classList.add('is-visible');

    if (choices.length === 0) {
      this.phase = 'interactive';
      this.overlayEl.classList.remove('is-locked');
      return;
    }

    // Stage 1: Launch cards Left -> Center -> Right with bottom thruster sparks & 3 distinct landing shakes
    const initialKickMs = 40;
    const landDurationMs = Math.round(
      cin.cardEntranceDurationMs * cin.cardLandImpactRatio
    );
    for (let i = 0; i < this.cardSlots.length; i++) {
      const slot = this.cardSlots[i];
      const launchAt = initialKickMs + i * cin.cardEntranceStaggerMs;
      const landAt = launchAt + landDurationMs;
      const settleAt = launchAt + cin.cardEntranceDurationMs;

      this.schedule(() => {
        if (this.phase !== 'entering') {
          return;
        }
        this.syncSpotlightAlignment();
        this.flyingFlags[i] = true;
        slot.moverEl.classList.remove('is-pre-enter');
        slot.moverEl.classList.add('is-entering');
        this.ensureFxLoop();
      }, launchAt);

      this.schedule(() => {
        if (this.phase !== 'entering') {
          return;
        }
        // Stop emitting new particles for this card immediately; existing particles keep drifting down until offscreen
        this.flyingFlags[i] = false;

        slot.btnEl.classList.remove('is-unlit');
        this.setSpotlightState(i, 'on', false);

        // Distinct individual landing impact shake (Card 1 -> Beat 1, Card 2 -> Beat 2, Card 3 -> Beat 3)
        this.triggerLevelUpShake(cin.screenShake.cardLand);
      }, landAt);

      this.schedule(() => {
        if (this.phase !== 'entering') {
          return;
        }
        slot.moverEl.classList.remove('is-entering');

        // Unlock interaction right after the final card completes its entrance
        if (i === this.cardSlots.length - 1) {
          this.phase = 'interactive';
          this.overlayEl.classList.remove('is-locked');
          this.syncRollButtonsState();
        }
      }, settleAt);
    }
  }

  public hide(): void {
    this.cancelTimersAndFx();
    this.detachGlobalListeners();
    this.phase = 'hidden';
    this.hoveredIndex = null;
    this.currentLoadout = null;
    this.cardSlots = [];
    this.flyingFlags = [false, false, false];
    this.overlayEl.classList.add('hidden');
    this.overlayEl.classList.remove('is-visible', 'is-fading-out', 'is-locked');
    for (let i = 0; i < this.spotlightEls.length; i++) {
      this.setSpotlightState(i, 'off', false);
      this.spotlightEls[i].classList.remove('is-unused');
    }
    this.cardsEl.innerHTML = '';
    this.ownedStripEl.innerHTML = '';
  }

  public dispose(): void {
    this.hide();
    this.overlayEl.remove();
  }

  /** Renders (or re-renders after Roll) the card button DOM & branch-colored Module border VFX */
  private populateCardButton(
    btn: HTMLButtonElement,
    card: UpgradeCardDefinition,
    cardIndex: number,
    loadout: PlayerLoadoutSnapshot,
    isUnlit: boolean
  ): void {
    const rarityMap = GAME_CONFIG.upgrades.cardRarity;
    const branchHighlightMap = GAME_CONFIG.upgrades.moduleBranchHighlightVfx;
    const cardTheme = GAME_CONFIG.uiTheme.upgradeCard;

    const tierKey: UpgradeTier = card.tier === 3 ? 3 : card.tier === 2 ? 2 : 1;
    const rarity = rarityMap[tierKey] ?? rarityMap[1];
    const tierStyle = TIER_FRAME_STYLE[tierKey];
    const isModuleCard = Boolean(card.isModule);
    const accentBarColor =
      tierKey === 3
        ? cardTheme.accentBarT3
        : tierKey === 2
          ? cardTheme.accentBarT2
          : cardTheme.accentBarT1;

    btn.className = [
      'hud-upgrade-card',
      'lu-card',
      'lu-core-card',
      `hud-tier-${tierKey}`,
      isModuleCard ? 'hud-card-module' : 'hud-card-stat',
      isModuleCard && card.branch ? `hud-branch-${card.branch}` : '',
      isUnlit ? 'is-unlit' : '',
    ]
      .filter(Boolean)
      .join(' ');

    // Strictly preserve tier-based border & rarity palette from gameConfig.ts
    btn.style.setProperty('--rarity-border', rarity.border);
    btn.style.setProperty('--rarity-border-hover', rarity.borderHover);
    btn.style.setProperty('--rarity-glow', rarity.glow);
    btn.style.setProperty('--rarity-glow-hover', rarity.glowHover);
    btn.style.setProperty('--rarity-title', rarity.titleColor);
    btn.style.setProperty('--rarity-label', rarity.labelColor);
    btn.style.setProperty('--rarity-pill-bg', rarity.pillBg);
    btn.style.setProperty('--rarity-pill-border', rarity.pillBorder);
    btn.style.setProperty('--rarity-pill-text', rarity.pillText);
    btn.style.setProperty('--rarity-cta-bg', rarity.ctaBg);
    btn.style.setProperty('--rarity-cta-text', rarity.ctaText);
    btn.style.setProperty('--rarity-bg-top', rarity.surfaceTop);
    btn.style.setProperty('--rarity-bg-bottom', rarity.surfaceBottom);
    btn.style.setProperty('--core-accent-bar', accentBarColor);
    btn.style.setProperty('--core-steel-top', cardTheme.steelTop);
    btn.style.setProperty('--core-steel-bottom', cardTheme.steelBottom);
    btn.style.setProperty('--core-plate-bg', cardTheme.plateBg);
    btn.style.setProperty('--core-plate-text', cardTheme.plateText);

    // Module border highlight VFX lines use branch-specific colors from gameConfig.ts
    if (isModuleCard) {
      const branchVfx =
        card.branch !== null ? branchHighlightMap[card.branch] : null;
      btn.style.setProperty(
        '--module-outer-aura',
        branchVfx ? branchVfx.outerAura : rarity.moduleOuterAura
      );
      btn.style.setProperty(
        '--module-outer-aura-hover',
        branchVfx ? branchVfx.outerAuraHover : rarity.moduleOuterAuraHover
      );
      btn.style.setProperty(
        '--module-vfx-primary',
        branchVfx ? branchVfx.primary : rarity.moduleVfxPrimary
      );
      btn.style.setProperty(
        '--module-vfx-secondary',
        branchVfx ? branchVfx.secondary : rarity.moduleVfxSecondary
      );
    } else {
      btn.style.removeProperty('--module-outer-aura');
      btn.style.removeProperty('--module-outer-aura-hover');
      btn.style.removeProperty('--module-vfx-primary');
      btn.style.removeProperty('--module-vfx-secondary');
    }

    const cardIconId = getIconIdForCard(card.id);
    const cardIconMeta = getIconMeta(cardIconId);
    const headerLabel = this.getCompactHeaderLabel(card);
    const linkStripMarkup = this.buildCardIconLinksMarkup(card, loadout);
    const effectRowsMarkup = this.buildCoreEffectRowsMarkup(card, cardIconId);
    const sheenMarkup =
      tierKey === 3 ? '<span class="hud-card-sheen" aria-hidden="true"></span>' : '';
    const moduleOuterVfxMarkup = isModuleCard ? this.buildModuleOuterVfxMarkup() : '';
    const tierBadgeText = card.id !== 'heal_full' ? tierStyle.roman : '+';
    const ctaButtonHtml = renderTacticalButtonHTML({
      label: 'CHỌN',
      variant: 'basic',
      size: 'sm',
      keycap: String(cardIndex + 1),
      asDiv: true,
      extraClass: 'lu-core-cta-btn',
    });

    btn.innerHTML = `
      ${moduleOuterVfxMarkup}
      <div class="lu-core-frame-border">
        <div class="lu-core-chassis">
          ${sheenMarkup}
          <span class="lu-core-accent-bar" aria-hidden="true"></span>

          <!-- TOP TAPED PARCHMENT HEADER PLATE -->
          <div class="lu-core-header-wrap">
            <img class="lu-core-tape lu-core-tape-l" src="${UI_ASSETS_MANIFEST.cardTape}" alt="" aria-hidden="true" decoding="async" draggable="false" />
            <img class="lu-core-tape lu-core-tape-r" src="${UI_ASSETS_MANIFEST.cardTape}" alt="" aria-hidden="true" decoding="async" draggable="false" />
            <div class="lu-core-header-plate">
              <span class="lu-core-mini-icon">
                ${renderIconHTML(cardIconId, { size: 22, color: cardIconMeta.color })}
              </span>
              <h3 class="lu-core-title">${card.title}</h3>
              <span class="lu-core-tier-box" aria-label="Bậc ${tierKey}">${tierBadgeText}</span>
            </div>
          </div>

          <!-- DEDICATED UPGRADE LINK STRIP IMMEDIATELY BELOW TITLE -->
          <div class="lu-core-link-strip">
            ${linkStripMarkup}
          </div>

          <!-- CENTER VIEWFINDER HERO ICON -->
          <div class="lu-core-viewfinder" style="--emblem-accent:${cardIconMeta.color}">
            <img class="lu-core-reticle" src="${UI_ASSETS_MANIFEST.cardReticle}" alt="" aria-hidden="true" decoding="async" draggable="false" />
            <div class="lu-core-hero-icon">
              ${renderIconHTML(cardIconId, { size: 58 })}
            </div>
          </div>

          <!-- DESCRIPTION & STAT HIGHLIGHT ROWS -->
          <div class="lu-core-body">
            <div class="lu-core-meta-row">
              <span class="lu-core-branch-tag">${headerLabel}</span>
              <div class="lu-tier-dots" aria-label="Bậc ${tierKey}">${this.buildTierDotsMarkup(tierKey, 3)}</div>
            </div>
            <div class="lu-core-effects">
              ${effectRowsMarkup}
            </div>
          </div>

          <!-- BOTTOM TACTICAL CTA BAR -->
          <div class="lu-core-cta-wrap">
            ${ctaButtonHtml}
          </div>
        </div>
      </div>
    `;
  }

  private buildRollButtonMarkup(isUsed: boolean): string {
    return `
      <span class="lu-roll-frame">
        <span class="lu-roll-inner">
          <svg class="lu-roll-icon" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M16.2 10a6.2 6.2 0 1 1-1.6-4.15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" />
            <polyline points="15.2,2.8 15.4,6.4 11.8,6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" />
          </svg>
          <span class="lu-roll-label">${isUsed ? 'ĐÃ ROLL' : 'ROLL'}</span>
        </span>
      </span>
    `;
  }

  private syncRollButtonsState(): void {
    const maxRolls = GAME_CONFIG.upgrades.maxRollsPerSlot;
    const isInteractive = this.phase === 'interactive';
    const isSelecting = this.phase === 'selecting';
    const isEntering = this.phase === 'entering';

    for (let i = 0; i < this.cardSlots.length; i++) {
      const slot = this.cardSlots[i];
      const isUsed = slot.rollsUsed >= maxRolls;
      slot.rollWrapEl.classList.toggle('is-entering-hidden', isEntering);
      slot.rollWrapEl.classList.toggle('is-exiting', isSelecting);
      slot.rollBtnEl.classList.toggle('is-used', isUsed);
      slot.rollBtnEl.disabled = !isInteractive || isUsed;
    }
  }

  private triggerSlotRoll(slotIndex: number): void {
    if (
      this.phase !== 'interactive' ||
      slotIndex < 0 ||
      slotIndex >= this.cardSlots.length ||
      !this.currentLoadout
    ) {
      return;
    }

    const maxRolls = GAME_CONFIG.upgrades.maxRollsPerSlot;
    const slot = this.cardSlots[slotIndex];
    if (slot.rollsUsed >= maxRolls) {
      return;
    }

    const currentIds = this.cardSlots.map((s) => s.card.id);
    const replacement = this.callbacks.onRollUpgradeSlot
      ? this.callbacks.onRollUpgradeSlot(slotIndex, currentIds)
      : null;

    // Mark only this slot's Roll button as permanently used for this level-up
    slot.rollsUsed += 1;
    slot.rollBtnEl.innerHTML = this.buildRollButtonMarkup(true);
    this.syncRollButtonsState();

    if (!replacement) {
      return;
    }

    // Replace card content strictly inside this slot and refresh synergy link metadata
    slot.card = replacement;
    slot.relatedOwnedKeys = this.computeRelatedOwnedKeys(
      replacement,
      this.currentLoadout
    );
    this.populateCardButton(
      slot.btnEl,
      replacement,
      slotIndex,
      this.currentLoadout,
      false
    );

    // Ensure all 3 spotlights & cards are lit cleanly so the rolled card pops immediately
    this.clearHoverFocus();

    // Replay snappy tactical card-swap pop animation on this slot only
    slot.spinnerEl.classList.remove('is-just-rolled');
    void slot.spinnerEl.offsetWidth;
    slot.spinnerEl.classList.add('is-just-rolled');
    this.schedule(() => {
      slot.spinnerEl.classList.remove('is-just-rolled');
    }, 300);
  }

  /** Stage 2: Focus hovered card (scale up + bright spotlight), dim & darken other 2 cards (spotlights OFF) */
  private applyHoverFocus(index: number): void {
    if (this.phase !== 'interactive' || index < 0 || index >= this.cardSlots.length) {
      return;
    }
    const prevHovered = this.hoveredIndex;
    this.hoveredIndex = index;
    if (prevHovered !== index) {
      this.callbacks.onHoverCard?.(Boolean(this.cardSlots[index].card.isModule));
    }

    for (let i = 0; i < this.cardSlots.length; i++) {
      const slot = this.cardSlots[i];
      const isActive = i === index;
      slot.slotEl.classList.toggle('is-hovered-slot', isActive);
      slot.btnEl.classList.toggle('is-hovered', isActive);
      slot.btnEl.classList.toggle('is-dimmed', !isActive);
      slot.btnEl.classList.toggle('is-unlit', !isActive);
      this.setSpotlightState(i, isActive ? 'boost' : 'off', false);
    }

    this.setOwnedStripPulse(this.cardSlots[index].relatedOwnedKeys);
  }

  /** Stage 2: Pointer left all cards -> restore all active spotlights ON and all cards to scale(1) */
  private clearHoverFocus(): void {
    if (this.phase !== 'interactive') {
      return;
    }
    this.hoveredIndex = null;

    for (let i = 0; i < this.cardSlots.length; i++) {
      const slot = this.cardSlots[i];
      slot.slotEl.classList.remove('is-hovered-slot');
      slot.btnEl.classList.remove('is-hovered', 'is-dimmed', 'is-unlit');
      this.setSpotlightState(i, 'on', false);
    }

    this.setOwnedStripPulse([]);
  }

  /**
   * Stage 3 & 4 (unified for Click and 1 / 2 / 3 hotkeys):
   * 1. Lock input immediately.
   * 2. Unselected cards: turn spotlights OFF & drop offscreen immediately.
   * 3. Selected card: spotlight stays ON -> full 360° 3D spin -> drop offscreen -> spotlight snaps OFF.
   * 4. Smooth overlay fade-out -> commit upgrade via `onSelectUpgrade`.
   */
  private triggerSelection(selectedIndex: number): void {
    if (
      this.phase !== 'interactive' ||
      selectedIndex < 0 ||
      selectedIndex >= this.cardSlots.length
    ) {
      return;
    }

    this.phase = 'selecting';
    this.hoveredIndex = null;
    this.overlayEl.classList.add('is-locked');
    this.syncRollButtonsState();
    this.setOwnedStripPulse([]);

    const cin = GAME_CONFIG.uiTheme.levelUpCinematic;
    const chosenSlot = this.cardSlots[selectedIndex];
    const chosenId = chosenSlot.card.id;

    // Heavier, punchy impact screen shake right as selection locks in (click or 1/2/3)
    this.triggerLevelUpShake(cin.screenShake.cardSelect);

    // 1. Drop unselected cards immediately & turn their spotlights OFF
    for (let i = 0; i < this.cardSlots.length; i++) {
      const slot = this.cardSlots[i];
      if (i !== selectedIndex) {
        slot.slotEl.classList.remove('is-hovered-slot');
        slot.btnEl.classList.remove('is-hovered');
        slot.btnEl.classList.add('is-unlit', 'is-dimmed');
        slot.moverEl.classList.add('is-dropping-unselected');
        this.setSpotlightState(i, 'off', false);
      }
    }

    // 2. Keep selected spotlight ON & perform full 360° 3D Y-axis rotation
    this.setSpotlightState(selectedIndex, 'boost', false);
    chosenSlot.slotEl.classList.add('is-selected-slot');
    chosenSlot.btnEl.classList.remove('is-dimmed', 'is-unlit');
    chosenSlot.btnEl.classList.add('is-selected');
    chosenSlot.spinnerEl.classList.add('is-spinning');

    // 3. Right after 360° spin finishes, drop selected card offscreen
    const tDropSelected = cin.selectedSpinDurationMs;
    this.schedule(() => {
      if (this.phase !== 'selecting') {
        return;
      }
      chosenSlot.moverEl.classList.add('is-dropping-selected');
    }, tDropSelected);

    // 4. Right when selected card clears bottom of viewport, turn off its spotlight
    const tLightOff = tDropSelected + cin.selectedDropDurationMs;
    this.schedule(() => {
      if (this.phase !== 'selecting') {
        return;
      }
      this.setSpotlightState(selectedIndex, 'off', true);
    }, tLightOff);

    // 5. After final spotlight fades off, smoothly fade out entire Level-Up overlay
    const tFadeOut = tLightOff + cin.selectedLightOffMs;
    this.schedule(() => {
      if (this.phase !== 'selecting') {
        return;
      }
      this.overlayEl.classList.add('is-fading-out');
    }, tFadeOut);

    // 6. Complete fade-out -> commit upgrade & resume gameplay
    const tCommit = tFadeOut + cin.overlayFadeOutMs;
    this.schedule(() => {
      if (this.phase !== 'selecting') {
        return;
      }
      this.callbacks.onSelectUpgrade(chosenId);
    }, tCommit);
  }

  private setSpotlightState(
    index: number,
    state: SpotlightState,
    fastOff: boolean
  ): void {
    const el = this.spotlightEls[index];
    if (!el) {
      return;
    }
    el.classList.toggle('is-fast-off', fastOff);
    el.classList.toggle('is-off', state === 'off');
    el.classList.toggle('is-on', state === 'on' || state === 'boost');
    el.classList.toggle('is-boost', state === 'boost');
  }

  /** Aligns each overhead ceiling spotlight directly over the horizontal center of its card slot */
  private syncSpotlightAlignment(): void {
    const wrapLeft = this.shakeWrapEl.getBoundingClientRect().left;
    for (let i = 0; i < this.cardSlots.length && i < this.spotlightEls.length; i++) {
      const rect = this.cardSlots[i].slotEl.getBoundingClientRect();
      if (rect.width > 0) {
        const centerX = rect.left - wrapLeft + rect.width * 0.5;
        this.spotlightEls[i].style.left = `${centerX.toFixed(1)}px`;
      }
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (this.phase !== 'interactive') {
      return;
    }
    if (this.callbacks.canHandleShortcut && !this.callbacks.canHandleShortcut()) {
      return;
    }

    let slotIndex = -1;
    if (event.code === 'Digit1' || event.code === 'Numpad1' || event.key === '1') {
      slotIndex = 0;
    } else if (event.code === 'Digit2' || event.code === 'Numpad2' || event.key === '2') {
      slotIndex = 1;
    } else if (event.code === 'Digit3' || event.code === 'Numpad3' || event.key === '3') {
      slotIndex = 2;
    }

    if (slotIndex >= 0 && slotIndex < this.cardSlots.length) {
      event.preventDefault();
      event.stopPropagation();
      this.triggerSelection(slotIndex);
    }
  }

  private handleResize(): void {
    if (this.phase === 'hidden') {
      return;
    }
    this.resizeFxCanvas();
    this.syncSpotlightAlignment();
  }

  private attachGlobalListeners(): void {
    if (this.listenersAttached) {
      return;
    }
    this.listenersAttached = true;
    window.addEventListener('keydown', this.onKeyDownBound, true);
    window.addEventListener('resize', this.onResizeBound);
  }

  private detachGlobalListeners(): void {
    if (!this.listenersAttached) {
      return;
    }
    this.listenersAttached = false;
    window.removeEventListener('keydown', this.onKeyDownBound, true);
    window.removeEventListener('resize', this.onResizeBound);
  }

  private schedule(fn: () => void, delayMs: number): void {
    const id = window.setTimeout(fn, delayMs);
    this.activeTimers.push(id);
  }

  private cancelTimersAndFx(): void {
    for (let i = 0; i < this.activeTimers.length; i++) {
      window.clearTimeout(this.activeTimers[i]);
    }
    this.activeTimers.length = 0;

    if (this.fxRafId !== null) {
      window.cancelAnimationFrame(this.fxRafId);
      this.fxRafId = null;
    }
    this.stopScreenShake();
    this.particles.length = 0;
    this.flyingFlags = [false, false, false];
    this.clearFxCanvas();
  }

  /**
   * Runs a smooth, self-stopping RAF screen shake on the entire Level-Up stage
   * (spotlights, background atmosphere, owned strip, cards, title, footer) while 3D gameplay is paused.
   * Always resets the timer on every call so consecutive landing beats (1 -> 2 -> 3) never get swallowed,
   * and restores exact `translate3d(0px, 0px, 0px)` on completion or reset.
   */
  private triggerLevelUpShake(preset: ScreenShakePreset): void {
    this.stopScreenShake();

    const startTime = performance.now();
    const durationMs = Math.max(16, preset.durationMs);
    const omega = (Math.PI * 2 * preset.frequencyHz) / 1000;
    const horizSign = Math.random() < 0.5 ? -1 : 1;

    // Apply immediate first-frame vertical jolt so every beat registers crisply on frame 0
    const initialDy = -(preset.amplitudePx * preset.verticalRatio);
    this.shakeWrapEl.style.transform = `translate3d(0px, ${initialDy.toFixed(2)}px, 0px)`;

    const step = (now: number): void => {
      const elapsed = now - startTime;
      if (elapsed >= durationMs) {
        this.shakeWrapEl.style.transform = 'translate3d(0px, 0px, 0px)';
        this.shakeRafId = null;
        return;
      }

      const t = elapsed / durationMs;
      // Quadratic decay envelope: crisp sharp initial jolt damping smoothly to 0
      const decay = (1 - t) * (1 - t);
      const amp = preset.amplitudePx * decay;

      const dy = -Math.cos(elapsed * omega) * amp * preset.verticalRatio;
      const dx =
        Math.sin(elapsed * omega * 1.15) * amp * preset.horizontalRatio * horizSign;

      this.shakeWrapEl.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0px)`;
      this.shakeRafId = window.requestAnimationFrame(step);
    };

    this.shakeRafId = window.requestAnimationFrame(step);
  }

  private stopScreenShake(): void {
    if (this.shakeRafId !== null) {
      window.cancelAnimationFrame(this.shakeRafId);
      this.shakeRafId = null;
    }
    if (this.shakeWrapEl) {
      this.shakeWrapEl.style.transform = 'translate3d(0px, 0px, 0px)';
    }
  }

  // ============================================================================
  // STAGE 1: LIGHTWEIGHT 2D CANVAS SPARK & GLOW-DUST PARTICLE ENGINE
  // ============================================================================
  private resizeFxCanvas(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (
      this.fxCanvas.width !== Math.round(width * dpr) ||
      this.fxCanvas.height !== Math.round(height * dpr)
    ) {
      this.fxCanvas.width = Math.round(width * dpr);
      this.fxCanvas.height = Math.round(height * dpr);
      this.fxCanvas.style.width = `${width}px`;
      this.fxCanvas.style.height = `${height}px`;
    }
    if (this.fxCtx) {
      this.fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  private clearFxCanvas(): void {
    if (!this.fxCtx) {
      return;
    }
    this.fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  private ensureFxLoop(): void {
    if (this.fxRafId !== null || !this.fxCtx) {
      return;
    }
    this.fxLastTime = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.fxLastTime) / 1000));
      this.fxLastTime = now;

      let anyFlying = false;
      for (let i = 0; i < this.cardSlots.length; i++) {
        if (this.flyingFlags[i]) {
          anyFlying = true;
          this.spawnEntranceParticlesForCard(i);
        }
      }

      this.updateAndDrawParticles(dt);

      if (anyFlying || this.particles.length > 0) {
        this.fxRafId = window.requestAnimationFrame(tick);
      } else {
        this.clearFxCanvas();
        this.fxRafId = null;
      }
    };
    this.fxRafId = window.requestAnimationFrame(tick);
  }

  private spawnEntranceParticlesForCard(cardIndex: number): void {
    const slot = this.cardSlots[cardIndex];
    if (!slot) {
      return;
    }
    const rect = slot.moverEl.getBoundingClientRect();
    const wrapRect = this.shakeWrapEl.getBoundingClientRect();
    // Skip spawning before card enters viewport
    if (rect.top > window.innerHeight + 24 || rect.width <= 0) {
      return;
    }

    const cfg = GAME_CONFIG.uiTheme.levelUpCinematic.sparks;
    // Strictly spawn ONLY along the bottom edge of the card (in shake-wrap local coordinates)
    const edgeLeft = rect.left - wrapRect.left + 6;
    const edgeSpan = Math.max(12, rect.width - 12);
    const bottomY = Math.min(rect.bottom - wrapRect.top, window.innerHeight - 2);

    // 1. Crisp downward-jetting spark streaks concentrated along bottom edge (then slow-falling until offscreen)
    for (let s = 0; s < cfg.sparksPerFrame; s++) {
      const u = Math.random(); // 0..1 across bottom width
      const x = edgeLeft + u * edgeSpan;
      const y = bottomY + (Math.random() - 0.5) * 4;
      const fanBias = (u - 0.5) * 110;
      const vx = fanBias + (Math.random() - 0.5) * 75;
      const vy =
        cfg.sparkLaunchSpeedMin +
        Math.random() * (cfg.sparkLaunchSpeedMax - cfg.sparkLaunchSpeedMin);
      const targetVy =
        cfg.sparkSlowFallMin +
        Math.random() * (cfg.sparkSlowFallMax - cfg.sparkSlowFallMin);

      this.particles.push({
        cardIndex,
        kind: 'spark',
        x,
        y,
        vx,
        vy,
        targetVy,
        size: 1.35 + Math.random() * 1.15,
        alpha: 0.9 + Math.random() * 0.1,
        color: cfg.sparkColors[Math.floor(Math.random() * cfg.sparkColors.length)],
      });
    }

    // 2. Tiny glowing dust motes drifting downward slowly from bottom edge until offscreen
    for (let d = 0; d < cfg.dustPerFrame; d++) {
      const u = Math.random();
      const x = edgeLeft + u * edgeSpan;
      const y = bottomY + (Math.random() - 0.5) * 8;
      const fanBias = (u - 0.5) * 60;
      const vx = fanBias + (Math.random() - 0.5) * 55;
      const targetVy =
        cfg.dustSlowFallMin +
        Math.random() * (cfg.dustSlowFallMax - cfg.dustSlowFallMin);

      this.particles.push({
        cardIndex,
        kind: 'dust',
        x,
        y,
        vx,
        vy: targetVy * (1.25 + Math.random() * 0.45),
        targetVy,
        size: 1.2 + Math.random() * 1.5,
        alpha: 0.78 + Math.random() * 0.18,
        color: cfg.dustColors[Math.floor(Math.random() * cfg.dustColors.length)],
      });
    }
  }

  private updateAndDrawParticles(dt: number): void {
    const ctx = this.fxCtx;
    if (!ctx) {
      return;
    }
    const cfg = GAME_CONFIG.uiTheme.levelUpCinematic.sparks;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const removeBelowY = height + cfg.offscreenMarginPx;
    const horizDecay = Math.exp(-cfg.horizontalDampingPerSec * dt);
    const settleLerp = 1 - Math.exp(-cfg.verticalSettleRate * dt);

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    let writeIdx = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];

      // Smoothly damp horizontal velocity to 0 and ease vertical jet into slow natural ember fall
      p.vx *= horizDecay;
      if (p.vy > p.targetVy) {
        p.vy += (p.targetVy - p.vy) * settleLerp;
      } else {
        p.vy += cfg.gentleGravity * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Only remove particle once it has completely fallen past the bottom edge of the viewport
      if (p.y > removeBelowY) {
        continue;
      }

      if (p.kind === 'spark') {
        // Crisp directional ember streak proportional to current downward speed
        const trailFactor = 0.032;
        const tailX = p.x - p.vx * trailFactor;
        const tailY = p.y - Math.max(4.5, p.vy * trailFactor);

        ctx.globalAlpha = p.alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        // Bright warm core head
        ctx.globalAlpha = Math.min(1, p.alpha + 0.05);
        ctx.fillStyle = '#fff7ed';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.62, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Tiny luminous dust mote drifting slowly downward
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      this.particles[writeIdx++] = p;
    }

    this.particles.length = writeIdx;
    ctx.restore();
  }

  private renderOwnedLoadoutStrip(loadout: PlayerLoadoutSnapshot): void {
    // 1. Three core Module Branch slots using the 3 root branch icons + Roman tier I/II/III
    const moduleSlotsHtml = BRANCH_DISPLAY_ORDER.map((branch) => {
      const tiers = BRANCH_MODULE_TIERS[branch];
      let ownedTier: UpgradeTier | null = null;
      for (let i = 0; i < tiers.length; i++) {
        if (loadout.unlockedModules.has(tiers[i])) {
          ownedTier = (i + 1) as UpgradeTier;
        }
      }

      const branchIconId = BRANCH_TO_ICON_ID[branch];
      const meta = BRANCH_META[branch];
      const ownedTierNum = ownedTier ?? 0;
      const title =
        ownedTier !== null
          ? `${meta.name} · Bậc ${getTierRoman(ownedTier)}`
          : `${meta.name} (Chưa mở)`;

      return `
        <div class="lu-owned-mod ${ownedTier !== null ? `is-owned is-tier-${ownedTier}` : 'is-empty'}"
             data-owned-key="branch:${branch}"
             title="${title}">
          ${renderFramedIconHTML(branchIconId, {
            tier: ownedTier,
            boxSize: 32,
            iconSize: 19,
            color: ownedTier !== null ? ICON_MANIFEST[branchIconId].color : '#64748b',
            extraClass: ownedTier === null ? 'is-unowned-frame' : '',
          })}
          <span class="lu-owned-dots">${this.buildTierDotsMarkup(ownedTierNum, 3)}</span>
        </div>
      `;
    }).join('');

    // 2. Compact Composite Awakening badge right beside the 3 Module slots (ONLY if locked)
    const lockedAw = loadout.synergy.awakening.locked;
    const awakeningBadgeHtml = lockedAw
      ? `
        <div class="lu-owned-awakening-wrap"
             data-owned-key="awakening"
             title="${lockedAw.name}: ${lockedAw.formula}">
          ${renderAwakeningTwinBadgeHTML(
            BRANCH_TO_ICON_ID[lockedAw.primaryBranch],
            BRANCH_TO_ICON_ID[lockedAw.secondaryBranch],
            { boxSize: 24, accentColor: lockedAw.accentColor }
          )}
        </div>
      `
      : '';

    // 3. Only stat lines the player ALREADY owns (level >= 1), using the 8 root stat icons + Roman tier
    const ownedStatsHtml = loadout.synergy.breakthroughs
      .filter((bt) => bt.currentStatLevel > 0)
      .map((bt) => {
        const iconId = STAT_LINE_TO_ICON_ID[bt.def.statLine];
        const isMax = bt.hasStatMax;
        const statTier = Math.min(3, Math.max(1, bt.currentStatLevel)) as UpgradeTier;
        const label = `${ICON_MANIFEST[iconId].name} (${bt.currentStatLevel}/${bt.maxStatLevel})`;
        return `
          <div class="lu-owned-stat ${isMax ? 'is-max' : ''}"
               data-owned-key="stat:${bt.def.statLine}"
               title="${label}">
            ${renderFramedIconHTML(iconId, {
              tier: isMax ? 3 : statTier,
              boxSize: 26,
              iconSize: 15,
              color: isMax ? '#facc15' : ICON_MANIFEST[iconId].color,
            })}
            <span class="lu-owned-dots">${this.buildTierDotsMarkup(
              bt.currentStatLevel,
              bt.maxStatLevel
            )}</span>
          </div>
        `;
      })
      .join('');

    const statsSectionHtml = ownedStatsHtml
      ? `
        <div class="lu-owned-divider" aria-hidden="true"></div>
        <div class="lu-owned-group">
          <span class="lu-owned-group-label">CHỈ SỐ</span>
          <div class="lu-owned-stats-row">${ownedStatsHtml}</div>
        </div>
      `
      : '';

    this.ownedStripEl.innerHTML = `
      <span class="lu-owned-corner is-tl" aria-hidden="true"></span>
      <span class="lu-owned-corner is-tr" aria-hidden="true"></span>
      <span class="lu-owned-corner is-bl" aria-hidden="true"></span>
      <span class="lu-owned-corner is-br" aria-hidden="true"></span>
      <div class="lu-owned-inner">
        <div class="lu-owned-tag">LÕI ĐANG CÓ</div>
        <div class="lu-owned-divider" aria-hidden="true"></div>
        <div class="lu-owned-group">
          <span class="lu-owned-group-label">MODULE</span>
          <div class="lu-owned-modules-row">
            ${moduleSlotsHtml}
            ${awakeningBadgeHtml}
          </div>
        </div>
        ${statsSectionHtml}
      </div>
    `;
  }

  private getCompactHeaderLabel(card: UpgradeCardDefinition): string {
    if (card.isModule && card.branch) {
      return BRANCH_META[card.branch].name;
    }
    if (card.category === 'bonus') {
      return 'Hồi Phục';
    }
    return 'Chỉ Số';
  }

  /**
   * Splits concise card description bullets (`•`) into crisp tactical stat rows
   * with mini icon badges and upward teal arrows matching the Upgrade Core Card design.
   */
  private buildCoreEffectRowsMarkup(
    card: UpgradeCardDefinition,
    cardIconId: IconId
  ): string {
    const raw = (card.description ?? '').trim();
    if (!raw) {
      return '';
    }
    const segments = raw
      .split('•')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    return segments
      .map(
        (segment) => `
          <div class="lu-core-stat-row">
            <span class="lu-core-stat-icon" aria-hidden="true">
              ${renderIconHTML(cardIconId, { size: 15 })}
            </span>
            <span class="lu-core-stat-text">${segment}</span>
            <img class="lu-core-stat-arrow" src="${UI_ASSETS_MANIFEST.statArrowUp}" alt="" aria-hidden="true" decoding="async" draggable="false" />
          </div>
        `
      )
      .join('');
  }

  private buildTierDotsMarkup(filledCount: number, totalDots: number): string {
    let html = '';
    for (let i = 0; i < totalDots; i++) {
      html += `<span class="lu-dot ${i < filledCount ? 'is-filled' : ''}"></span>`;
    }
    return html;
  }

  /**
   * Pure icon-only Synergy Link footer at card bottom (Option A — 11 icons + tier border + Roman I/II/III):
   * - Stat card: [Stat Icon] -> [Branch Icon with target Module's exact tier frame & Roman I/II/III] + dots
   * - Module card: [Paired Stat Icon] -> [Branch Icon with this Module's tier frame & Roman I/II/III] + dots
   * - Optional glowing icon-only formula pill when picking immediately completes an Awakening or Circuit
   */
  private buildCardIconLinksMarkup(
    card: UpgradeCardDefinition,
    loadout: PlayerLoadoutSnapshot
  ): string {
    if (card.id === 'heal_full') {
      return '<div class="lu-core-link-empty">PHỤC HỒI TOÀN PHẦN</div>';
    }

    let pairHtml = '';

    if (card.category === 'stat') {
      const statId = card.id as StatUpgradeId;
      const statLine = getStatLineFromStatId(statId);
      const bt = BREAKTHROUGH_BY_STAT_LINE.get(statLine);

      if (bt) {
        const statIconId = STAT_LINE_TO_ICON_ID[statLine];
        const targetBranchIcon = getModuleBranchIconId(bt.targetModule);
        const targetTier = getModuleTier(bt.targetModule);
        const ownsTargetMod = loadout.unlockedModules.has(bt.targetModule);
        const reachesMax = statId === bt.maxStatId;
        const maxDots = bt.statIds.length;
        const nextLevel = Math.min(maxDots, bt.statIds.indexOf(statId) + 1);

        const pairClass = [
          'lu-link-pair',
          reachesMax ? 'is-breakthrough-gold' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const targetExtraClass = ownsTargetMod ? 'is-link-owned' : 'is-link-unowned';
        const starBadge = reachesMax
          ? `<span class="lu-link-star" aria-hidden="true">${renderIconHTML(
              'ui-breakthrough',
              { size: 13, color: '#facc15' }
            )}</span>`
          : '';

        pairHtml = `
          <div class="${pairClass}">
            <div class="lu-link-row">
              ${renderFramedIconHTML(statIconId, {
                tier: card.tier,
                boxSize: 32,
                iconSize: 18,
                extraClass: 'is-link-source',
              })}
              ${this.buildArrowSvg(reachesMax)}
              ${renderFramedIconHTML(targetBranchIcon, {
                tier: targetTier,
                boxSize: 32,
                iconSize: 18,
                color: reachesMax
                  ? '#facc15'
                  : ownsTargetMod
                    ? ICON_MANIFEST[targetBranchIcon].color
                    : '#94a3b8',
                extraClass: targetExtraClass,
              })}
              ${starBadge}
            </div>
            <div class="lu-link-dots">
              ${this.buildTierDotsMarkup(nextLevel, maxDots)}
            </div>
          </div>
        `;
      }
    } else if (card.isModule) {
      const modId = card.id as ModuleId;
      const bt = BREAKTHROUGH_BY_MODULE.get(modId);

      if (bt) {
        const statIconId = STAT_LINE_TO_ICON_ID[bt.statLine];
        const modBranchIcon = getModuleBranchIconId(modId);
        const modTier = getModuleTier(modId);
        const btSnap = loadout.synergy.breakthroughs.find(
          (b) => b.def.id === bt.id
        );
        const currentStatLv = btSnap?.currentStatLevel ?? 0;
        const ownsStat = currentStatLv > 0;
        const unlocksBreakthroughNow = Boolean(btSnap?.hasStatMax);
        const maxDots = bt.statIds.length;
        const statTierBadge = ownsStat
          ? ((btSnap?.hasStatMax ? 3 : Math.min(3, currentStatLv)) as UpgradeTier)
          : null;

        const pairClass = [
          'lu-link-pair',
          unlocksBreakthroughNow ? 'is-breakthrough-gold' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const sourceExtraClass = ownsStat ? 'is-link-owned' : 'is-link-unowned';
        const starBadge = unlocksBreakthroughNow
          ? `<span class="lu-link-star" aria-hidden="true">${renderIconHTML(
              'ui-breakthrough',
              { size: 13, color: '#facc15' }
            )}</span>`
          : '';

        pairHtml = `
          <div class="${pairClass}">
            <div class="lu-link-row">
              ${renderFramedIconHTML(statIconId, {
                tier: statTierBadge,
                boxSize: 32,
                iconSize: 18,
                color: unlocksBreakthroughNow
                  ? '#facc15'
                  : ownsStat
                    ? ICON_MANIFEST[statIconId].color
                    : '#94a3b8',
                extraClass: sourceExtraClass,
              })}
              ${this.buildArrowSvg(unlocksBreakthroughNow)}
              ${renderFramedIconHTML(modBranchIcon, {
                tier: modTier,
                boxSize: 32,
                iconSize: 18,
                color: unlocksBreakthroughNow
                  ? '#facc15'
                  : ICON_MANIFEST[modBranchIcon].color,
                extraClass: 'is-link-source',
              })}
              ${starBadge}
            </div>
            <div class="lu-link-dots">
              ${this.buildTierDotsMarkup(currentStatLv, maxDots)}
            </div>
          </div>
        `;
      }
    }

    const triggerPill = this.detectImmediateTriggerPill(card, loadout);
    let triggerPillHtml = '';
    if (triggerPill) {
      const resultIcon: IconId =
        triggerPill.kind === 'awakening' ? 'ui-awakening' : 'ui-circuit';
      const formulaIconsHtml = triggerPill.pieces
        .map((piece) =>
          renderFramedIconHTML(piece.iconId, {
            tier: piece.tier ?? null,
            customBadge: piece.customBadge,
            boxSize: 24,
            iconSize: 14,
          })
        )
        .join('<span class="lu-trigger-plus">+</span>');

      triggerPillHtml = `
        <div class="lu-trigger-pill is-${triggerPill.kind}" style="--trigger-accent:${triggerPill.accentColor}">
          ${formulaIconsHtml}
          ${this.buildArrowSvg(triggerPill.kind === 'awakening')}
          <span class="lu-trigger-result">
            ${renderIconHTML(resultIcon, {
              size: 16,
              color: triggerPill.accentColor,
            })}
          </span>
        </div>
      `;
    }

    if (!pairHtml && !triggerPillHtml) {
      return '<div class="lu-core-link-empty">LÕI HỖ TRỢ ĐỘC LẬP</div>';
    }

    return `
      <div class="lu-core-links-inline">
        ${pairHtml}
        ${triggerPillHtml}
      </div>
    `;
  }

  private detectImmediateTriggerPill(
    card: UpgradeCardDefinition,
    loadout: PlayerLoadoutSnapshot
  ): TriggerPillInfo | null {
    const simModules = new Set(loadout.unlockedModules);
    const simStats = new Set(loadout.unlockedStats);

    if (card.isModule) {
      simModules.add(card.id as ModuleId);
    } else if (card.category === 'stat') {
      simStats.add(card.id as StatUpgradeId);
    }

    // Priority 1: Awakening completion (composed from 2 root branch icons + III / II)
    if (card.isModule && !loadout.synergy.awakening.locked) {
      const primaryBranch = BRANCH_DISPLAY_ORDER.find((b) =>
        simModules.has(BRANCH_META[b].tier3Module)
      );
      if (primaryBranch) {
        const secondaries = BRANCH_DISPLAY_ORDER.filter(
          (b) => b !== primaryBranch && simModules.has(BRANCH_META[b].tier2Module)
        );
        if (secondaries.length === 1) {
          const aw = AWAKENING_DEFINITIONS.find(
            (a) =>
              a.primaryBranch === primaryBranch &&
              a.secondaryBranch === secondaries[0]
          );
          if (aw) {
            return {
              kind: 'awakening',
              pieces: [
                { iconId: BRANCH_TO_ICON_ID[aw.primaryBranch], tier: 3 },
                { iconId: BRANCH_TO_ICON_ID[aw.secondaryBranch], tier: 2 },
              ],
              accentColor: '#facc15',
            };
          }
        } else if (secondaries.length >= 2) {
          return {
            kind: 'awakening',
            pieces: [
              { iconId: BRANCH_TO_ICON_ID[primaryBranch], tier: 3 },
              { iconId: 'any-tier2', tier: 2, customBadge: 'II' },
            ],
            accentColor: '#facc15',
          };
        }
      }
    }

    // Priority 2: Synergy Circuit completion (composed from the 11 root icons + Roman badges)
    for (let i = 0; i < CIRCUIT_DEFINITIONS.length; i++) {
      const cir = CIRCUIT_DEFINITIONS[i];
      const wasMet = this.isCircuitMet(
        cir,
        loadout.unlockedModules,
        loadout.unlockedStats
      );
      const nowMet = this.isCircuitMet(cir, simModules, simStats);
      if (!wasMet && nowMet) {
        return {
          kind: 'circuit',
          pieces: cir.requirements.map((req) => this.buildCircuitReqPiece(req)),
          accentColor: '#38bdf8',
        };
      }
    }

    return null;
  }

  private buildCircuitReqPiece(req: CircuitRequirement): TriggerIconPiece {
    if (req.kind === 'module' && req.id) {
      const modId = req.id as ModuleId;
      return {
        iconId: getModuleBranchIconId(modId),
        tier: getModuleTier(modId),
      };
    }
    if (req.kind === 'stat' && req.statLine) {
      const reqLv = Math.min(3, Math.max(1, req.requiredLevel ?? 1)) as UpgradeTier;
      return {
        iconId: STAT_LINE_TO_ICON_ID[req.statLine],
        tier: reqLv,
        customBadge: reqLv > 1 ? `≥${getTierRoman(reqLv)}` : 'I',
      };
    }
    return {
      iconId: 'any-tier2',
      tier: 2,
      customBadge: '×2',
    };
  }

  private isCircuitMet(
    cir: CircuitDefinition,
    modules: ReadonlySet<ModuleId>,
    stats: ReadonlySet<StatUpgradeId>
  ): boolean {
    for (let i = 0; i < cir.requirements.length; i++) {
      const req = cir.requirements[i];
      if (req.kind === 'module' && req.id) {
        if (!modules.has(req.id as ModuleId)) return false;
      } else if (req.kind === 'stat' && req.id) {
        if (!stats.has(req.id as StatUpgradeId)) return false;
      } else if (req.kind === 'any_tier2_modules') {
        let count = 0;
        for (let k = 0; k < TIER2_MODULE_IDS.length; k++) {
          if (modules.has(TIER2_MODULE_IDS[k])) count += 1;
        }
        if (count < (req.minTier2Count ?? 2)) return false;
      }
    }
    return true;
  }

  private computeRelatedOwnedKeys(
    card: UpgradeCardDefinition,
    loadout: PlayerLoadoutSnapshot
  ): string[] {
    const keys = new Set<string>();

    if (card.category === 'stat') {
      const statLine = getStatLineFromStatId(card.id as StatUpgradeId);
      keys.add(`stat:${statLine}`);
      const bt = BREAKTHROUGH_BY_STAT_LINE.get(statLine);
      if (bt && loadout.unlockedModules.has(bt.targetModule)) {
        const modBranch = this.getBranchOfModule(bt.targetModule);
        if (modBranch) {
          keys.add(`branch:${modBranch}`);
        }
      }
    } else if (card.isModule && card.branch) {
      keys.add(`branch:${card.branch}`);
      const bt = BREAKTHROUGH_BY_MODULE.get(card.id as ModuleId);
      if (bt) {
        keys.add(`stat:${bt.statLine}`);
      }
      if (
        !loadout.synergy.awakening.locked &&
        (card.tier === 2 || card.tier === 3)
      ) {
        for (const b of BRANCH_DISPLAY_ORDER) {
          if (b === card.branch) continue;
          const otherHasT2 = loadout.unlockedModules.has(BRANCH_META[b].tier2Module);
          const otherHasT3 = loadout.unlockedModules.has(BRANCH_META[b].tier3Module);
          if ((card.tier === 3 && otherHasT2) || (card.tier === 2 && otherHasT3)) {
            keys.add(`branch:${b}`);
          }
        }
      }
    }

    return Array.from(keys);
  }

  private getBranchOfModule(modId: ModuleId): ModuleBranchCode | null {
    if (modId.startsWith('firepower_')) return 'atk';
    if (modId.startsWith('armor_')) return 'def';
    if (modId.startsWith('assault_')) return 'spd';
    return null;
  }

  private setOwnedStripPulse(keys: readonly string[]): void {
    const keySet = new Set(keys);
    const items =
      this.ownedStripEl.querySelectorAll<HTMLElement>('[data-owned-key]');
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      const key = el.dataset.ownedKey ?? '';
      const isOwned = !el.classList.contains('is-empty');
      el.classList.toggle('is-owned-pulse', isOwned && keySet.has(key));
    }
  }

  private buildArrowSvg(isGold: boolean): string {
    return `
      <svg class="lu-link-arrow ${isGold ? 'is-gold' : ''}" viewBox="0 0 22 12" aria-hidden="true">
        <line x1="1.5" y1="6" x2="18.5" y2="6" />
        <polyline points="14.5,2.5 19,6 14.5,9.5" />
      </svg>
    `;
  }

  private buildModuleOuterVfxMarkup(): string {
    return `
      <div class="hud-card-outer-vfx" aria-hidden="true">
        <span class="hud-outer-aura"></span>
        <span class="hud-outer-orbit"></span>
        <span class="hud-outer-sparkle hud-outer-sparkle-1"></span>
        <span class="hud-outer-sparkle hud-outer-sparkle-2"></span>
        <span class="hud-outer-sparkle hud-outer-sparkle-3"></span>
        <span class="hud-outer-sparkle hud-outer-sparkle-4"></span>
        <span class="hud-outer-sparkle hud-outer-sparkle-5"></span>
        <span class="hud-outer-sparkle hud-outer-sparkle-6"></span>
      </div>
    `;
  }
}
