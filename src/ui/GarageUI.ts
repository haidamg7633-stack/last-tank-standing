import { COLOR_PASSIVES, GAME_CONFIG } from '../config/gameConfig';
import { SettingsManager, type TankColorId } from '../core/SettingsManager';
import { getColorMapSynergySummary } from '../logic/MatchModifiers';
import type { TurntableScreenAnchor } from '../world/PauseVisual';
import { renderTacticalButtonHTML } from './TacticalButton';

export interface GarageInitialState {
  readonly tankColor: TankColorId;
  readonly tankName: string;
  readonly tankNumber: number;
}

export interface GarageUICallbacks {
  onBackToMenu: () => void;
  onProceedToPlay: () => void;
  onSelectColor: (colorId: TankColorId) => void;
  onChangeTankName: (name: string) => void;
  onChangeTankNumber: (num: number) => void;
  canHandleInput?: () => boolean;
}

/**
 * Redesigned Tactical Hangar Garage UI paired with `GarageVisual.ts`:
 * - Reuses the exact Pause Showroom 2D volumetric spotlight cone & edge vignette
 *   driven live by `GarageVisual`'s 5.0-second double-flicker cycle.
 * - Left showcase: Top-left `GARAGE` header + thin blue rule + subtitle, interactive
 *   360° drag & scroll-zoom surface, tilted cream nameplate (`[TÊN XE] · SỐ [XX]`),
 *   interaction hint, and `[ENTER]/[ESC]` bottom-left keycaps.
 * - Right panels:
 *   1) Tank identity card (`TÊN XE` uppercase input max 12 chars + `X / 12` counter,
 *      `SỐ HIỆU` `-` / `01`–`99` / `+` stepper).
 *   2) Paint & stats card (`SƠN THÂN XE` + 6 swatches linked to `TankModelController`
 *      + `Chỉ số -` data-driven placeholder region).
 * - Bottom-right actions: `VỀ HẦM [ESC]` (basic) & `XUẤT KÍCH [ENTER]` (special).
 */
export class GarageUI {
  private readonly backdropLayerEl: HTMLDivElement;
  private readonly root: HTMLDivElement;
  private readonly spotConeEl: HTMLDivElement;
  private readonly dragZoneEl: HTMLDivElement;
  private readonly nameplateEl: HTMLDivElement;
  private readonly nameInputEl: HTMLInputElement;
  private readonly nameCounterEl: HTMLSpanElement;
  private readonly numberValueEl: HTMLSpanElement;
  private readonly numberDecBtn: HTMLButtonElement;
  private readonly numberIncBtn: HTMLButtonElement;
  private readonly colorNameEl: HTMLSpanElement;
  private readonly coatingHeaderEl: HTMLDivElement;
  private readonly coatingPassiveEl: HTMLDivElement;
  private readonly coatingMapsEl: HTMLDivElement;
  private readonly colorButtons = new Map<TankColorId, HTMLButtonElement>();
  private readonly callbacks: GarageUICallbacks;

  private visible = false;
  private isComposingName = false;
  private listenersAttached = false;
  private currentName: string;
  private currentNumber: number;
  private currentColor: TankColorId;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;

  constructor(
    container: HTMLElement,
    initialState: GarageInitialState,
    callbacks: GarageUICallbacks
  ) {
    this.callbacks = callbacks;
    this.onKeyDownBound = this.handleKeyDown.bind(this);

    const cfg = GAME_CONFIG.garage;
    const idCfg = cfg.identity;

    this.currentColor = initialState.tankColor;
    this.currentName = SettingsManager.sanitizeTankName(initialState.tankName, false);
    this.currentNumber = SettingsManager.clampTankNumber(initialState.tankNumber);

    // 1. Unlit Garage Hangar Backdrop Layer mounted strictly behind transparent WebGL <canvas> (z-index: 0)
    this.backdropLayerEl = document.createElement('div');
    this.backdropLayerEl.className = 'garage-backdrop-layer hidden';
    this.backdropLayerEl.setAttribute('aria-hidden', 'true');
    this.backdropLayerEl.style.backgroundImage = `url("${cfg.backgroundImagePath}")`;
    container.appendChild(this.backdropLayerEl);

    // 2. Garage UI Overlay Layer above transparent WebGL <canvas> (z-index: 20)
    this.root = document.createElement('div');
    this.root.className = 'garage-ui-root hidden';
    this.root.dataset.garage = 'root';
    this.root.innerHTML = `
      <!-- Deep tactical showroom vignette (shared with Pause Showroom) -->
      <div class="garage-vignette" aria-hidden="true"></div>

      <!-- Single Wide Soft Volumetric Spotlight Beam (synced live to 5s double-flicker) -->
      <div class="garage-spot-layer" aria-hidden="true">
        <div class="garage-spot-cone" data-garage="spot-cone"></div>
      </div>

      <!-- Turntable Nameplate & Drag/Zoom Caption anchored strictly on 3D turntable axis -->
      <div class="garage-turntable-footer" data-garage="turntable-footer">
        <div class="garage-tank-plate" data-garage="nameplate"></div>
        <p class="garage-controls-hint">${cfg.controlsHint}</p>
      </div>

      <!-- Full-Viewport Safe Layout Container -->
      <div class="garage-safe-container">
        <!-- Main Split Row: Left Showcase + Right Customization Panels -->
        <div class="garage-main-row">
          <div class="garage-left-col">
            <header class="garage-header">
              <h1 class="garage-title">GARAGE</h1>
              <div class="garage-title-rule" aria-hidden="true"></div>
              <p class="garage-subtitle">${cfg.subtitle}</p>
            </header>

            <div
              class="garage-drag-zone"
              data-garage="drag-zone"
              title="${cfg.controlsHint}"
            ></div>
          </div>

          <aside class="garage-right-col" aria-label="Tùy chỉnh xe tăng">
            <!-- Top-Right Card: Tank Name & Unit Number -->
            <section class="garage-card-shell garage-identity-shell" aria-label="Tên xe và số hiệu">
              <div class="garage-card-body garage-identity-card">
                <span class="garage-card-accent" aria-hidden="true"></span>

                <div class="garage-field-group">
                  <div class="garage-field-header">
                    <label class="garage-field-label" for="garage-tank-name-input">TÊN XE</label>
                    <span class="garage-char-counter" data-garage="name-counter">0 / ${idCfg.maxNameLength}</span>
                  </div>
                  <div class="garage-input-wrap">
                    <input
                      id="garage-tank-name-input"
                      class="garage-name-input"
                      data-garage="name-input"
                      type="text"
                      maxlength="${idCfg.maxNameLength}"
                      autocomplete="off"
                      spellcheck="false"
                      aria-label="Tên xe"
                    />
                  </div>
                </div>

                <div class="garage-field-group">
                  <div class="garage-field-header">
                    <span class="garage-field-label">SỐ HIỆU</span>
                  </div>
                  <div class="garage-stepper">
                    <button
                      class="garage-step-btn"
                      data-garage="num-dec"
                      type="button"
                      aria-label="Giảm số hiệu"
                    >−</button>
                    <span class="garage-step-value" data-garage="num-value">07</span>
                    <button
                      class="garage-step-btn"
                      data-garage="num-inc"
                      type="button"
                      aria-label="Tăng số hiệu"
                    >+</button>
                  </div>
                </div>
              </div>
            </section>

            <!-- Bottom-Right Card: Hull Paint & Color Stats -->
            <section class="garage-card-shell garage-paint-shell" aria-label="Sơn thân xe">
              <div class="garage-card-body garage-paint-card">
                <span class="garage-card-accent" aria-hidden="true"></span>

                <div class="garage-field-header garage-paint-header">
                  <span class="garage-field-label">SƠN THÂN XE</span>
                  <span class="garage-color-active-name" data-garage="color-name"></span>
                </div>

                <div class="garage-color-grid" data-garage="color-grid" role="radiogroup" aria-label="Chọn màu sơn xe"></div>

                <div class="garage-coating-box" data-garage="coating-box" aria-live="polite">
                  <div class="garage-coating-header" data-garage="coating-header"></div>
                  <div class="garage-coating-passive" data-garage="coating-passive"></div>
                  <div class="garage-coating-maps" data-garage="coating-maps"></div>
                </div>
              </div>
            </section>
          </aside>
        </div>

        <!-- Bottom Navigation Bar: Left Hotkey Hints & Right Action Buttons -->
        <footer class="garage-bottom-bar">
          <div class="garage-footer-hints">
            <span class="garage-hint-pair">
              <span class="garage-keycap-hint">ENTER</span>
              <span class="garage-hint-text">xuất kích</span>
            </span>
            <span class="garage-hint-pair">
              <span class="garage-keycap-hint">ESC</span>
              <span class="garage-hint-text">về menu</span>
            </span>
          </div>

          <div class="garage-bottom-actions">
            ${renderTacticalButtonHTML({
              label: 'VỀ HẦM',
              variant: 'basic',
              size: 'md',
              keycap: 'ESC',
              dataAttr: 'data-garage="back"',
              extraClass: 'garage-action-btn garage-back-btn',
            })}
            <div class="garage-primary-btn-frame">
              ${renderTacticalButtonHTML({
                label: 'XUẤT KÍCH',
                variant: 'special',
                size: 'md',
                keycap: 'ENTER',
                dataAttr: 'data-garage="next"',
                extraClass: 'garage-action-btn garage-next-btn',
              })}
            </div>
          </div>
        </footer>
      </div>
    `;

    container.appendChild(this.root);

    // Apply data-driven single spotlight cone geometry from GAME_CONFIG.garage
    const beam = cfg.spotlightBeam;
    this.root.style.setProperty('--garage-spot-top', `${beam.topOffsetVh}vh`);
    this.root.style.setProperty('--garage-spot-width', `${beam.widthVh}vh`);
    this.root.style.setProperty('--garage-spot-height', `${beam.heightVh}vh`);
    this.root.style.setProperty('--garage-spot-blur', `${beam.blurPx}px`);

    this.spotConeEl = this.query<HTMLDivElement>('[data-garage="spot-cone"]');
    this.dragZoneEl = this.query<HTMLDivElement>('[data-garage="drag-zone"]');
    this.nameplateEl = this.query<HTMLDivElement>('[data-garage="nameplate"]');
    this.nameInputEl = this.query<HTMLInputElement>('[data-garage="name-input"]');
    this.nameCounterEl = this.query<HTMLSpanElement>('[data-garage="name-counter"]');
    this.numberValueEl = this.query<HTMLSpanElement>('[data-garage="num-value"]');
    this.numberDecBtn = this.query<HTMLButtonElement>('[data-garage="num-dec"]');
    this.numberIncBtn = this.query<HTMLButtonElement>('[data-garage="num-inc"]');
    this.colorNameEl = this.query<HTMLSpanElement>('[data-garage="color-name"]');
    this.coatingHeaderEl = this.query<HTMLDivElement>('[data-garage="coating-header"]');
    this.coatingPassiveEl = this.query<HTMLDivElement>('[data-garage="coating-passive"]');
    this.coatingMapsEl = this.query<HTMLDivElement>('[data-garage="coating-maps"]');
    const colorGridEl = this.query<HTMLDivElement>('[data-garage="color-grid"]');

    // Build 6 hull paint swatches linked strictly to TankModelController color IDs
    for (const preset of cfg.tankColors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'garage-color-swatch';
      btn.dataset.colorId = preset.id;
      btn.title = preset.label;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-label', preset.label);
      btn.setAttribute('aria-checked', 'false');
      btn.style.setProperty('--swatch-color', preset.swatchHex);
      btn.style.setProperty('--swatch-accent', preset.swatchAccentHex);
      btn.innerHTML = `<span class="garage-swatch-chip" aria-hidden="true"></span>`;
      btn.addEventListener('click', () => {
        this.setSelectedColor(preset.id);
        this.callbacks.onSelectColor(preset.id);
      });
      colorGridEl.appendChild(btn);
      this.colorButtons.set(preset.id, btn);
    }

    this.bindInputHandlers();
    this.syncState(initialState);
  }

  private bindInputHandlers(): void {
    // Vietnamese IME-safe uppercase input handling (max 12 chars)
    this.nameInputEl.addEventListener('compositionstart', () => {
      this.isComposingName = true;
    });
    this.nameInputEl.addEventListener('compositionend', () => {
      this.isComposingName = false;
      this.handleLiveNameInput();
    });
    this.nameInputEl.addEventListener('input', () => {
      if (this.isComposingName) {
        return;
      }
      this.handleLiveNameInput();
    });
    this.nameInputEl.addEventListener('blur', () => {
      this.commitTankName();
    });

    // Number stepper (- / +) clamped strictly to 01..99
    this.numberDecBtn.addEventListener('click', () => {
      this.stepTankNumber(-1);
    });
    this.numberIncBtn.addEventListener('click', () => {
      this.stepTankNumber(1);
    });

    // Bottom navigation buttons
    this.query<HTMLButtonElement>('[data-garage="back"]').addEventListener(
      'click',
      () => {
        this.commitTankName();
        this.callbacks.onBackToMenu();
      }
    );
    this.query<HTMLButtonElement>('[data-garage="next"]').addEventListener(
      'click',
      () => {
        this.commitTankName();
        this.callbacks.onProceedToPlay();
      }
    );
  }

  private handleLiveNameInput(): void {
    const raw = this.nameInputEl.value;
    const start = this.nameInputEl.selectionStart;
    const end = this.nameInputEl.selectionEnd;

    const upper = SettingsManager.sanitizeTankName(raw, true);
    if (this.nameInputEl.value !== upper) {
      this.nameInputEl.value = upper;
      if (start !== null && end !== null) {
        const clampedStart = Math.min(start, upper.length);
        const clampedEnd = Math.min(end, upper.length);
        this.nameInputEl.setSelectionRange(clampedStart, clampedEnd);
      }
    }

    this.currentName = upper;
    this.updateIdentityDisplay();

    const trimmed = upper.trim();
    if (trimmed.length > 0) {
      this.callbacks.onChangeTankName(trimmed);
    }
  }

  private commitTankName(): void {
    const finalized = SettingsManager.sanitizeTankName(this.nameInputEl.value, false);
    this.currentName = finalized;
    if (this.nameInputEl.value !== finalized) {
      this.nameInputEl.value = finalized;
    }
    this.updateIdentityDisplay();
    this.callbacks.onChangeTankName(finalized);
  }

  private stepTankNumber(delta: number): void {
    const next = SettingsManager.clampTankNumber(this.currentNumber + delta);
    if (next === this.currentNumber) {
      return;
    }
    this.currentNumber = next;
    this.updateIdentityDisplay();
    this.callbacks.onChangeTankNumber(next);
  }

  private updateIdentityDisplay(): void {
    const { maxNameLength, minNumber, maxNumber, defaultName } =
      GAME_CONFIG.garage.identity;
    const formattedNum = SettingsManager.formatTankNumber(this.currentNumber);
    const displayPlateName =
      this.currentName.trim().length > 0 ? this.currentName.trim() : defaultName;

    this.nameCounterEl.textContent = `${this.currentName.length} / ${maxNameLength}`;
    this.numberValueEl.textContent = formattedNum;
    this.numberDecBtn.disabled = this.currentNumber <= minNumber;
    this.numberIncBtn.disabled = this.currentNumber >= maxNumber;
    this.nameplateEl.textContent = `${displayPlateName} · SỐ ${formattedNum}`;
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`GarageUI element missing: ${selector}`);
    }
    return el;
  }

  public getDragSurfaceElement(): HTMLElement {
    return this.dragZoneEl;
  }

  public syncState(state: GarageInitialState): void {
    this.currentName = SettingsManager.sanitizeTankName(state.tankName, false);
    this.currentNumber = SettingsManager.clampTankNumber(state.tankNumber);
    this.nameInputEl.value = this.currentName;
    this.updateIdentityDisplay();
    this.setSelectedColor(state.tankColor);
  }

  public setSelectedColor(colorId: TankColorId): void {
    this.currentColor = colorId;
    for (const [id, btn] of this.colorButtons.entries()) {
      const selected = id === colorId;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    }
    const preset = GAME_CONFIG.garage.tankColors.find((c) => c.id === colorId);
    const passive = COLOR_PASSIVES[colorId];
    if (preset) {
      this.colorNameEl.textContent = passive?.colorName ?? preset.label;
    }
    if (passive) {
      this.renderCoatingInfo(colorId);
    }
  }

  private renderCoatingInfo(colorId: TankColorId): void {
    const passive = COLOR_PASSIVES[colorId];
    const summary = getColorMapSynergySummary(colorId);

    this.coatingHeaderEl.innerHTML = `
      <span class="garage-coating-color">${passive.colorName.toLocaleUpperCase('vi-VN')}</span>
      <span class="garage-coating-sep" aria-hidden="true">·</span>
      <span class="garage-coating-name">${passive.coatingName.toLocaleUpperCase('vi-VN')}</span>
    `;
    this.coatingPassiveEl.textContent = passive.shortDesc;

    this.coatingMapsEl.innerHTML = summary
      .map((item) => {
        const stateTitleCase =
          item.state === 'CAMOUFLAGE'
            ? 'Ngụy trang'
            : item.state === 'CONTRAST'
              ? 'Tương phản'
              : 'Trung tính';
        return `
          <span
            class="garage-map-pill is-${item.state.toLowerCase()}"
            style="--pill-accent:${item.effect.accentColor}; --pill-bg:${item.effect.accentBg}"
            title="${item.mapShortName}: ${item.effect.label} — ${item.effect.hint}"
          >
            <span class="garage-map-pill-map">${item.mapShortName}:</span>
            <span class="garage-map-pill-state">${stateTitleCase}</span>
          </span>
        `;
      })
      .join('');
  }

  public updateTurntableAnchor(anchor: TurntableScreenAnchor): void {
    const xPct = (anchor.centerXNorm * 100).toFixed(2);
    const yPct = (anchor.centerYNorm * 100).toFixed(2);
    const plateYPct = (anchor.plateTopYNorm * 100).toFixed(2);
    this.root.style.setProperty('--garage-spot-x', `${xPct}%`);
    this.root.style.setProperty('--garage-spot-y', `${yPct}%`);
    this.root.style.setProperty('--garage-plate-y', `${plateYPct}%`);
  }

  /** Synchronized directly with GarageVisual's 3D SpotLight 5-second double-flicker */
  public setSpotlightFlicker(factor: number): void {
    const peak = GAME_CONFIG.garage.spotlightBeam.peakOpacity;
    const clamped = Math.max(0, Math.min(1, factor)) * peak;
    this.spotConeEl.style.opacity = clamped.toFixed(3);
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.backdropLayerEl.classList.toggle('hidden', !visible);
    this.root.classList.toggle('hidden', !visible);
    if (visible) {
      this.setSpotlightFlicker(1);
      this.attachListeners();
    } else {
      if (document.activeElement === this.nameInputEl) {
        this.nameInputEl.blur();
      }
      this.detachListeners();
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (
      !this.visible ||
      event.isComposing ||
      (this.callbacks.canHandleInput && !this.callbacks.canHandleInput())
    ) {
      return;
    }

    const isEnter = event.code === 'Enter' || event.code === 'NumpadEnter';
    const isEscape = event.code === 'Escape';
    if (!isEnter && !isEscape) {
      return;
    }
    if (event.repeat) {
      return;
    }

    // While focused inside the tank name input, Enter/Esc ONLY exit input focus
    if (document.activeElement === this.nameInputEl) {
      event.preventDefault();
      event.stopPropagation();
      this.nameInputEl.blur();
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.commitTankName();

    if (isEnter) {
      this.callbacks.onProceedToPlay();
    } else if (isEscape) {
      this.callbacks.onBackToMenu();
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

  public getSelectedColor(): TankColorId {
    return this.currentColor;
  }

  public dispose(): void {
    this.setVisible(false);
    this.backdropLayerEl.remove();
    this.root.remove();
  }
}
