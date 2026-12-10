import { GAME_CONFIG } from '../config/gameConfig';
import type { SettingsManager, KeyAction } from './SettingsManager';

export interface MoveVector2D {
  x: number;
  z: number;
}

/**
 * Captures keyboard movement & action inputs driven dynamically by SettingsManager
 * keybindings (no hardcoded keys), projecting screen-space movement onto the
 * isometric XZ ground plane. Pure TypeScript — zero Three.js dependencies.
 */
export class InputManager {
  private readonly settingsManager: SettingsManager;
  private readonly pressedKeys = new Set<string>();
  private dashQueued = false;
  private activeSkillQueued = false;
  private suspended = false;

  private readonly pauseListeners: Array<() => void> = [];

  // Camera ground-plane basis vectors computed from camera offset
  private readonly forwardX: number;
  private readonly forwardZ: number;
  private readonly rightX: number;
  private readonly rightZ: number;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onKeyUpBound: (event: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;

  constructor(settingsManager: SettingsManager) {
    this.settingsManager = settingsManager;

    const { x: camX, z: camZ } = GAME_CONFIG.camera.offset;
    const horizLen = Math.hypot(camX, camZ) || 1;

    this.forwardX = -camX / horizLen;
    this.forwardZ = -camZ / horizLen;

    // Ground-projected right vector: forward x worldUp(0, 1, 0) = (-forwardZ, 0, forwardX)
    this.rightX = -this.forwardZ;
    this.rightZ = this.forwardX;

    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.handleBlur.bind(this);

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  /**
   * Suspends game key processing (used while capturing a new keybinding in Settings).
   */
  public setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) {
      this.clear();
    }
  }

  public onPauseRequested(listener: () => void): () => void {
    this.pauseListeners.push(listener);
    return () => {
      const idx = this.pauseListeners.indexOf(listener);
      if (idx >= 0) {
        this.pauseListeners.splice(idx, 1);
      }
    };
  }

  private isCodeExplicitlyBound(code: string): boolean {
    const bindings = this.settingsManager.getSettings().keybindings;
    return (Object.keys(bindings) as KeyAction[]).some((k) => bindings[k] === code);
  }

  private isActionPressed(action: KeyAction, fallbackCode?: string): boolean {
    const boundCode = this.settingsManager.getKeyCode(action);
    if (this.pressedKeys.has(boundCode)) {
      return true;
    }
    if (
      fallbackCode &&
      !this.isCodeExplicitlyBound(fallbackCode) &&
      this.pressedKeys.has(fallbackCode)
    ) {
      return true;
    }
    return false;
  }

  private isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (this.suspended || this.isEditableTarget(event.target)) {
      return;
    }

    const code = event.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }

    if (!event.repeat) {
      const pauseCode = this.settingsManager.getKeyCode('pause');
      const dashCode = this.settingsManager.getKeyCode('dash');
      const activeSkillCode = this.settingsManager.getKeyCode('activeSkill');

      if (code === pauseCode || code === 'Escape') {
        for (const listener of this.pauseListeners) {
          listener();
        }
        return;
      }

      const isShiftFallback =
        (code === 'ShiftLeft' || code === 'ShiftRight') &&
        !this.isCodeExplicitlyBound(code);

      if (code === dashCode || isShiftFallback) {
        this.dashQueued = true;
      } else if (code === activeSkillCode) {
        this.activeSkillQueued = true;
      }
    }

    this.pressedKeys.add(code);
  }

  private handleKeyUp(event: KeyboardEvent): void {
    this.pressedKeys.delete(event.code);
  }

  private handleBlur(): void {
    this.clear();
  }

  public getMovementVector(): MoveVector2D {
    let screenRight = 0;
    let screenUp = 0;

    if (this.isActionPressed('moveUp', 'ArrowUp')) {
      screenUp += 1;
    }
    if (this.isActionPressed('moveDown', 'ArrowDown')) {
      screenUp -= 1;
    }
    if (this.isActionPressed('moveRight', 'ArrowRight')) {
      screenRight += 1;
    }
    if (this.isActionPressed('moveLeft', 'ArrowLeft')) {
      screenRight -= 1;
    }

    if (screenRight === 0 && screenUp === 0) {
      return { x: 0, z: 0 };
    }

    const worldX = this.rightX * screenRight + this.forwardX * screenUp;
    const worldZ = this.rightZ * screenRight + this.forwardZ * screenUp;
    const length = Math.hypot(worldX, worldZ) || 1;

    return {
      x: worldX / length,
      z: worldZ / length,
    };
  }

  public consumeDashPressed(): boolean {
    if (this.dashQueued) {
      this.dashQueued = false;
      return true;
    }
    return false;
  }

  public consumeActiveSkillPressed(): boolean {
    if (this.activeSkillQueued) {
      this.activeSkillQueued = false;
      return true;
    }
    return false;
  }

  public clear(): void {
    this.pressedKeys.clear();
    this.dashQueued = false;
    this.activeSkillQueued = false;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.clear();
  }
}
