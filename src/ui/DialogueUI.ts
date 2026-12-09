import {
  DIALOGUE_PORTRAIT_MANIFEST,
  DIALOGUE_UI_ASSETS,
  type CharacterExpression,
} from '../config/assetsManifest';
import {
  DIALOGUE_SEQUENCES,
  type DialogueAnimationId,
  type DialogueLine,
  type DialogueSequenceId,
} from '../config/dialogueData';
import { GAME_CONFIG } from '../config/gameConfig';
import { DialogueLogic, type ActiveDialogueStep } from '../logic/DialogueLogic';

export type DialogueBackdropMode = 'solid' | 'dim';

export interface DialogueOpenOptions {
  /** `'solid'` = pure `#000000` (standalone guide/story); `'dim'` = `rgba(0,0,0,0.72)` overlay */
  readonly backdropMode?: DialogueBackdropMode;
  readonly onComplete?: () => void;
  readonly onSkip?: () => void;
}

export interface DialogueUICallbacks {
  readonly onButtonSfx?: () => void;
  readonly onOpenStateChange?: (isOpen: boolean) => void;
}

const ALL_PORTRAIT_ANIM_CLASSES: readonly DialogueAnimationId[] = [
  'portrait-bounce-up',
  'portrait-lean-in',
  'portrait-slide-calm',
  'portrait-nod-confirm',
  'portrait-angry-jolt',
];

const ALL_EXPRESSIONS: readonly CharacterExpression[] = [
  'vui-1',
  'vui-2',
  'nghiem-tuc',
  'tuc-gian',
];

/**
 * Full-screen Military Story & Tutorial Dialogue Overlay (`DialogueUI`).
 * Pure View/Interaction layer backed by `DialogueLogic` (zero gameplay logic).
 * Matches the military chamfered aesthetic (`Big Shoulders Stencil` + `Chakra Petch` / `Be Vietnam Pro`).
 */
export class DialogueUI {
  private readonly root: HTMLDivElement;
  private readonly portraitWrapEl: HTMLDivElement;
  private readonly portraitImgEl: HTMLImageElement;
  private readonly speakerEl: HTMLSpanElement;
  private readonly textEl: HTMLParagraphElement;
  private readonly boxBodyEl: HTMLDivElement;
  private readonly skipBtnEl: HTMLButtonElement;
  private readonly nextBtnEl: HTMLButtonElement;
  private readonly nextLabelEl: HTMLSpanElement;

  private readonly logic = new DialogueLogic();
  private readonly callbacks: DialogueUICallbacks;
  private readonly preloadedImages: HTMLImageElement[] = [];

  private activeOptions: DialogueOpenOptions | null = null;
  private keyListenerAttached = false;
  private angryFlashTimeoutId: number | null = null;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onPortraitAnimEndBound: (event: AnimationEvent) => void;

  constructor(container: HTMLElement, callbacks: DialogueUICallbacks = {}) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'dlg-overlay dlg-backdrop-solid hidden';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Hội thoại hướng dẫn và cốt truyện');

    const chevronSrc = DIALOGUE_UI_ASSETS.btnChevron;
    const cfg = GAME_CONFIG.dialogue;

    this.root.innerHTML = `
      <div class="dlg-stage">
        <div class="dlg-portrait-stage" aria-hidden="true">
          <div class="dlg-portrait-wrap" data-dlg="portrait-wrap">
            <img
              class="dlg-portrait-img"
              data-dlg="portrait-img"
              src="${DIALOGUE_PORTRAIT_MANIFEST['vui-1']}"
              alt="Tiến sĩ Hoàng"
              decoding="sync"
              draggable="false"
            />
          </div>
        </div>

        <div class="dlg-dock">
          <div class="dlg-nameplate-shell">
            <div class="dlg-nameplate-body">
              <span class="dlg-nameplate-text" data-dlg="speaker">${cfg.defaultSpeaker}</span>
            </div>
          </div>

          <div class="dlg-box-shell">
            <div class="dlg-box-body" data-dlg="box-body">
              <span class="dlg-box-accent" aria-hidden="true"></span>

              <div class="dlg-text-col">
                <p class="dlg-text" data-dlg="text"></p>
              </div>

              <div class="dlg-actions-col">
                <div class="dlg-btn-slot">
                  <button class="tac-btn tac-btn-basic tac-btn-md dlg-action-btn dlg-skip-btn" data-dlg="skip-btn" type="button">
                    <span class="tac-btn-shadow" aria-hidden="true"></span>
                    <span class="tac-btn-shell">
                      <span class="tac-btn-body">
                        <span class="tac-btn-wing" aria-hidden="true">
                          <img class="tac-btn-chevron" src="${chevronSrc}" alt="" decoding="async" draggable="false" />
                        </span>
                        <span class="tac-btn-content">
                          <span class="tac-btn-label">${cfg.skipLabel}</span>
                        </span>
                        <span class="tac-btn-keycap">ESC</span>
                      </span>
                    </span>
                  </button>
                </div>

                <div class="dlg-btn-slot dlg-btn-frame is-focused">
                  <button class="tac-btn tac-btn-basic tac-btn-md dlg-action-btn dlg-next-btn" data-dlg="next-btn" type="button">
                    <span class="tac-btn-shadow" aria-hidden="true"></span>
                    <span class="tac-btn-shell">
                      <span class="tac-btn-body">
                        <span class="tac-btn-wing" aria-hidden="true">
                          <img class="tac-btn-chevron" src="${chevronSrc}" alt="" decoding="async" draggable="false" />
                        </span>
                        <span class="tac-btn-content">
                          <span class="tac-btn-label" data-dlg="next-label">${cfg.nextLabel}</span>
                        </span>
                        <span class="tac-btn-keycap">ENTER</span>
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.portraitWrapEl = this.query<HTMLDivElement>('[data-dlg="portrait-wrap"]');
    this.portraitImgEl = this.query<HTMLImageElement>('[data-dlg="portrait-img"]');
    this.speakerEl = this.query<HTMLSpanElement>('[data-dlg="speaker"]');
    this.textEl = this.query<HTMLParagraphElement>('[data-dlg="text"]');
    this.boxBodyEl = this.query<HTMLDivElement>('[data-dlg="box-body"]');
    this.skipBtnEl = this.query<HTMLButtonElement>('[data-dlg="skip-btn"]');
    this.nextBtnEl = this.query<HTMLButtonElement>('[data-dlg="next-btn"]');
    this.nextLabelEl = this.query<HTMLSpanElement>('[data-dlg="next-label"]');

    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onPortraitAnimEndBound = this.handlePortraitAnimEnd.bind(this);

    this.portraitWrapEl.addEventListener('animationend', this.onPortraitAnimEndBound);

    this.skipBtnEl.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.handleSkip();
    });

    this.nextBtnEl.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.handleConfirm();
    });

    // Clicking anywhere on the dialogue text area also reveals or advances comfortably
    this.boxBodyEl.addEventListener('click', (event) => {
      const target = event.target as Element | null;
      if (target?.closest('.dlg-actions-col')) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.handleConfirm();
    });

    this.preloadAllPortraits();
  }

  public get isOpen(): boolean {
    return this.logic.isOpen;
  }

  /**
   * Opens the dialogue overlay with either a registered sequence ID (`'tutorial_guide'`, `'story_intro'`)
   * or an ad-hoc array of `DialogueLine` objects.
   */
  public open(
    sequenceOrId: DialogueSequenceId | readonly DialogueLine[],
    options: DialogueOpenOptions = {}
  ): void {
    const lines =
      typeof sequenceOrId === 'string'
        ? DIALOGUE_SEQUENCES[sequenceOrId].lines
        : sequenceOrId;

    const firstStep = this.logic.start(lines);
    if (!firstStep) {
      return;
    }

    this.activeOptions = options;
    const mode: DialogueBackdropMode = options.backdropMode ?? 'solid';
    this.root.classList.toggle('dlg-backdrop-solid', mode === 'solid');
    this.root.classList.toggle('dlg-backdrop-dim', mode === 'dim');
    this.root.classList.remove('hidden');

    this.attachKeyListener();
    this.callbacks.onOpenStateChange?.(true);
    this.renderStep(firstStep);
  }

  public close(): void {
    if (!this.logic.isOpen && this.root.classList.contains('hidden')) {
      return;
    }
    this.clearAngryFlashTimer();
    this.logic.close();
    this.detachKeyListener();
    this.root.classList.add('hidden');
    this.activeOptions = null;
    this.callbacks.onOpenStateChange?.(false);
  }

  /** Advances the typewriter reveal smoothly on every animation frame */
  public update(dt: number): void {
    if (!this.logic.isOpen) {
      return;
    }
    if (this.logic.update(dt)) {
      this.syncTextDom();
    }
  }

  public dispose(): void {
    this.close();
    this.portraitWrapEl.removeEventListener('animationend', this.onPortraitAnimEndBound);
    this.preloadedImages.length = 0;
    this.root.remove();
  }

  private preloadAllPortraits(): void {
    if (typeof Image === 'undefined') {
      return;
    }
    for (let i = 0; i < ALL_EXPRESSIONS.length; i++) {
      const exp = ALL_EXPRESSIONS[i];
      const img = new Image();
      img.decoding = 'async';
      img.src = DIALOGUE_PORTRAIT_MANIFEST[exp];
      this.preloadedImages.push(img);
    }
  }

  private renderStep(step: ActiveDialogueStep): void {
    this.speakerEl.textContent = step.speaker;
    this.portraitImgEl.src = DIALOGUE_PORTRAIT_MANIFEST[step.expression];
    this.triggerPortraitAnimation(step.animationId, step.expression === 'tuc-gian');
    this.updateNextButtonLabel(step.isLastLine);
    this.syncTextDom();
  }

  private syncTextDom(): void {
    this.textEl.textContent = this.logic.visibleText;
    this.textEl.classList.toggle('is-typing', this.logic.isTyping);
  }

  private updateNextButtonLabel(isLastLine: boolean): void {
    const cfg = GAME_CONFIG.dialogue;
    this.nextLabelEl.textContent = isLastLine ? cfg.completeLabel : cfg.nextLabel;
  }

  private triggerPortraitAnimation(
    animId: DialogueAnimationId,
    isAngry: boolean
  ): void {
    this.clearAngryFlashTimer();

    // Clean reset + forced reflow so CSS keyframes replay reliably on every line transition
    this.portraitWrapEl.classList.remove(
      ...ALL_PORTRAIT_ANIM_CLASSES,
      'is-idle',
      'is-angry-flash'
    );
    void this.portraitWrapEl.offsetWidth;

    this.portraitWrapEl.classList.add(animId);
    if (isAngry) {
      this.portraitWrapEl.classList.add('is-angry-flash');
      this.angryFlashTimeoutId = window.setTimeout(() => {
        this.portraitWrapEl.classList.remove('is-angry-flash');
        this.angryFlashTimeoutId = null;
      }, GAME_CONFIG.dialogue.angryFlashDurationMs);
    }
  }

  private handlePortraitAnimEnd(event: AnimationEvent): void {
    if (event.target !== this.portraitWrapEl || !this.logic.isOpen) {
      return;
    }
    // Transition smoothly into subtle living idle breathing once entrance animation finishes
    if (event.animationName !== 'dlg-portrait-idle-breathe') {
      this.portraitWrapEl.classList.remove(...ALL_PORTRAIT_ANIM_CLASSES);
      this.portraitWrapEl.classList.add('is-idle');
    }
  }

  private handleConfirm(): void {
    if (!this.logic.isOpen) {
      return;
    }
    this.callbacks.onButtonSfx?.();

    const result = this.logic.handleConfirm();
    if (result.kind === 'revealed') {
      this.syncTextDom();
    } else if (result.kind === 'advanced') {
      this.renderStep(result.step);
    } else if (result.kind === 'completed') {
      const cb = this.activeOptions?.onComplete;
      this.close();
      cb?.();
    }
  }

  private handleSkip(): void {
    if (!this.logic.isOpen) {
      return;
    }
    this.callbacks.onButtonSfx?.();
    const onSkip = this.activeOptions?.onSkip;
    const onComplete = this.activeOptions?.onComplete;
    this.close();
    if (onSkip) {
      onSkip();
    } else {
      onComplete?.();
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.logic.isOpen) {
      return;
    }

    // Intercept all navigation & menu hotkeys so Main Menu / Gameplay behind never fires
    switch (event.code) {
      case 'Enter':
      case 'NumpadEnter':
      case 'Space':
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (!event.repeat) {
          this.handleConfirm();
        }
        return;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (!event.repeat) {
          this.handleSkip();
        }
        return;
      case 'F1':
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'KeyW':
      case 'KeyA':
      case 'KeyS':
      case 'KeyD':
      case 'KeyE':
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
      case 'Numpad1':
      case 'Numpad2':
      case 'Numpad3':
      case 'Tab':
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      default:
        return;
    }
  }

  private attachKeyListener(): void {
    if (this.keyListenerAttached || typeof window === 'undefined') {
      return;
    }
    this.keyListenerAttached = true;
    window.addEventListener('keydown', this.onKeyDownBound, true);
  }

  private detachKeyListener(): void {
    if (!this.keyListenerAttached || typeof window === 'undefined') {
      return;
    }
    this.keyListenerAttached = false;
    window.removeEventListener('keydown', this.onKeyDownBound, true);
  }

  private clearAngryFlashTimer(): void {
    if (this.angryFlashTimeoutId !== null) {
      window.clearTimeout(this.angryFlashTimeoutId);
      this.angryFlashTimeoutId = null;
    }
  }

  private query<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`DialogueUI element missing: ${selector}`);
    }
    return el;
  }
}
