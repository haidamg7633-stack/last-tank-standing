import type {
  CharacterExpression,
  DialogueAnimationId,
  DialogueLine,
  DialogueSentiment,
} from '../config/dialogueData';
import { GAME_CONFIG } from '../config/gameConfig';

export interface ActiveDialogueStep {
  readonly lineIndex: number;
  readonly totalLines: number;
  readonly speaker: string;
  readonly fullText: string;
  readonly sentiment: DialogueSentiment;
  readonly expression: CharacterExpression;
  readonly animationId: DialogueAnimationId;
  readonly isLastLine: boolean;
}

const NON_NEGATIVE_EXPRESSIONS: Record<
  Exclude<DialogueSentiment, 'negative'>,
  readonly CharacterExpression[]
> = {
  positive: ['vui-1', 'vui-2', 'nghiem-tuc'],
  neutral: ['vui-2', 'vui-1', 'nghiem-tuc'],
  serious: ['nghiem-tuc', 'vui-2', 'vui-1'],
};

const EXPRESSION_ANIMATION_POOL: Record<
  CharacterExpression,
  readonly DialogueAnimationId[]
> = {
  'vui-1': ['portrait-bounce-up', 'portrait-nod-confirm', 'portrait-lean-in'],
  'vui-2': ['portrait-lean-in', 'portrait-nod-confirm', 'portrait-bounce-up'],
  'nghiem-tuc': ['portrait-slide-calm', 'portrait-nod-confirm', 'portrait-lean-in'],
  'tuc-gian': ['portrait-angry-jolt', 'portrait-lean-in', 'portrait-nod-confirm'],
};

/**
 * Pure TypeScript Dialogue State Machine (ZERO DOM / ZERO Three.js / ZERO Audio).
 * Handles sequence cursor, typewriter reveal, automatic non-repeating expression cycling,
 * and distinct per-line portrait animation selection.
 */
export class DialogueLogic {
  private lines: readonly DialogueLine[] = [];
  private currentIndex = -1;
  private openState = false;

  private currentStep: ActiveDialogueStep | null = null;
  private revealedFloat = 0;
  private revealedCount = 0;

  private lastExpression: CharacterExpression | null = null;
  private lastAnimId: DialogueAnimationId | null = null;
  private readonly usedNonAngryAnims = new Set<DialogueAnimationId>();
  private cycleStepCounter = 0;

  public get isOpen(): boolean {
    return this.openState;
  }

  public get step(): ActiveDialogueStep | null {
    return this.currentStep;
  }

  public get isTyping(): boolean {
    if (!this.currentStep) {
      return false;
    }
    return this.revealedCount < this.currentStep.fullText.length;
  }

  public get visibleText(): string {
    if (!this.currentStep) {
      return '';
    }
    return this.currentStep.fullText.slice(0, this.revealedCount);
  }

  public start(lines: readonly DialogueLine[]): ActiveDialogueStep | null {
    if (lines.length === 0) {
      this.close();
      return null;
    }
    this.lines = lines;
    this.currentIndex = -1;
    this.openState = true;
    this.lastExpression = null;
    this.lastAnimId = null;
    this.usedNonAngryAnims.clear();
    this.cycleStepCounter = 0;
    return this.advanceToNextLine();
  }

  public close(): void {
    this.openState = false;
    this.lines = [];
    this.currentIndex = -1;
    this.currentStep = null;
    this.revealedFloat = 0;
    this.revealedCount = 0;
    this.lastExpression = null;
    this.lastAnimId = null;
    this.usedNonAngryAnims.clear();
  }

  /**
   * Advances the typewriter timer. Returns `true` if the visible character count changed.
   */
  public update(dt: number): boolean {
    if (!this.openState || !this.currentStep || dt <= 0) {
      return false;
    }
    const targetLen = this.currentStep.fullText.length;
    if (this.revealedCount >= targetLen) {
      return false;
    }
    this.revealedFloat += dt * GAME_CONFIG.dialogue.charsPerSecond;
    const nextCount = Math.min(targetLen, Math.floor(this.revealedFloat));
    if (nextCount === this.revealedCount) {
      return false;
    }
    this.revealedCount = nextCount;
    return true;
  }

  /** Immediately completes typewriter reveal for the active line */
  public revealAll(): boolean {
    if (!this.currentStep || this.revealedCount >= this.currentStep.fullText.length) {
      return false;
    }
    this.revealedCount = this.currentStep.fullText.length;
    this.revealedFloat = this.revealedCount;
    return true;
  }

  /**
   * Handles primary confirm input (`ENTER` / `SPACE` / `TIẾP`):
   * - If currently typing: reveals full text and returns `{ kind: 'revealed' }`.
   * - If more lines exist: advances and returns `{ kind: 'advanced', step }`.
   * - If already finished on last line: closes and returns `{ kind: 'completed' }`.
   */
  public handleConfirm():
    | { kind: 'none' }
    | { kind: 'revealed' }
    | { kind: 'advanced'; step: ActiveDialogueStep }
    | { kind: 'completed' } {
    if (!this.openState || !this.currentStep) {
      return { kind: 'none' };
    }
    if (this.isTyping) {
      this.revealAll();
      return { kind: 'revealed' };
    }
    const nextStep = this.advanceToNextLine();
    if (nextStep) {
      return { kind: 'advanced', step: nextStep };
    }
    this.close();
    return { kind: 'completed' };
  }

  private advanceToNextLine(): ActiveDialogueStep | null {
    const nextIdx = this.currentIndex + 1;
    if (nextIdx >= this.lines.length) {
      return null;
    }

    this.currentIndex = nextIdx;
    const line = this.lines[nextIdx];
    const expression = this.resolveExpression(line);
    const animationId = this.resolveAnimation(expression, line.sentiment);

    this.lastExpression = expression;
    this.lastAnimId = animationId;
    this.cycleStepCounter += 1;

    this.revealedFloat = 0;
    this.revealedCount = 0;

    const step: ActiveDialogueStep = {
      lineIndex: nextIdx,
      totalLines: this.lines.length,
      speaker: line.speaker ?? GAME_CONFIG.dialogue.defaultSpeaker,
      fullText: line.text,
      sentiment: line.sentiment,
      expression,
      animationId,
      isLastLine: nextIdx === this.lines.length - 1,
    };
    this.currentStep = step;
    return step;
  }

  private resolveExpression(line: DialogueLine): CharacterExpression {
    // 1. Explicit script override
    if (line.expression) {
      return line.expression;
    }
    // 2. Negative / warning / reprimand ALWAYS uses `tuc-gian`
    if (line.sentiment === 'negative') {
      return 'tuc-gian';
    }
    // 3. Cycle among `vui-1`, `vui-2`, `nghiem-tuc` without repeating previous expression
    const preferred = NON_NEGATIVE_EXPRESSIONS[line.sentiment];
    const filtered = preferred.filter((exp) => exp !== this.lastExpression);
    if (filtered.length === 0) {
      return preferred[0];
    }
    // Prefer primary sentiment match first, rotating deterministically if needed
    const primary = preferred[0];
    if (primary !== this.lastExpression) {
      return primary;
    }
    return filtered[this.cycleStepCounter % filtered.length];
  }

  private resolveAnimation(
    expression: CharacterExpression,
    sentiment: DialogueSentiment
  ): DialogueAnimationId {
    const pool = EXPRESSION_ANIMATION_POOL[expression];
    // For angry lines, prioritize `portrait-angry-jolt` unless the immediately preceding line already used it
    if (expression === 'tuc-gian' || sentiment === 'negative') {
      if (this.lastAnimId !== 'portrait-angry-jolt') {
        return 'portrait-angry-jolt';
      }
      const alt = pool.filter((anim) => anim !== this.lastAnimId);
      return alt[0] ?? 'portrait-lean-in';
    }

    const candidates = pool.filter((anim) => anim !== this.lastAnimId);
    if (candidates.length === 0) {
      return pool[0];
    }

    // Prefer an animation not yet played in this sequence so every line feels fresh & distinct
    const unused = candidates.filter((anim) => !this.usedNonAngryAnims.has(anim));
    let chosen: DialogueAnimationId;
    if (unused.length > 0) {
      chosen = unused[0];
    } else {
      this.usedNonAngryAnims.clear();
      chosen =
        pool[0] !== this.lastAnimId
          ? pool[0]
          : candidates[this.cycleStepCounter % candidates.length];
    }
    this.usedNonAngryAnims.add(chosen);
    return chosen;
  }
}
