export type DebugBranchCode = 'def' | 'spd' | 'atk';

export interface DebugPanelState {
  readonly godMode: boolean;
  readonly branchTiers: {
    readonly def: number;
    readonly spd: number;
    readonly atk: number;
  };
  readonly hasAnyTier3: boolean;
}

export interface DebugPanelCallbacks {
  onToggleGodMode: () => void;
  onAddLevel: () => void;
  onSpawnEnemy2: () => void;
  onSpawnEnemy3: () => void;
  onUpgradeBranch: (branch: DebugBranchCode) => void;
  onJumpNearBoss: () => void;
  onTestVictory?: () => void;
  onTestDefeat?: () => void;
}

const BRANCH_LABELS: Record<DebugBranchCode, string> = {
  def: 'Thiết giáp',
  spd: 'Xung kích',
  atk: 'Hỏa lực',
};

/**
 * Compact in-match debug dropdown placed at the top-right corner during gameplay.
 * Controlled by GAME_CONFIG.ENABLE_DEBUG_PANEL. Pure UI — no Three.js dependency.
 */
export class DebugPanel {
  private readonly root: HTMLDivElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly menuEl: HTMLDivElement;
  private readonly godModeBtn: HTMLButtonElement;
  private readonly branchBtns: Record<DebugBranchCode, HTMLButtonElement>;
  private isOpen = false;

  constructor(container: HTMLElement, callbacks: DebugPanelCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'debug-panel-root hidden';
    this.root.innerHTML = `
      <button class="debug-toggle-btn" data-debug="toggle" type="button">
        🛠 Debug
      </button>
      <div class="debug-dropdown hidden" data-debug="menu">
        <button class="debug-action-btn debug-god-btn" data-debug="god-mode" type="button" aria-pressed="false">
          BẤT TỬ: TẮT
        </button>
        <button class="debug-action-btn" data-debug="add-level" type="button">
          +1 Level
        </button>
        <div class="debug-divider" aria-hidden="true"></div>
        <button class="debug-action-btn" data-debug="spawn-enemy-2" type="button">
          Hiện kẻ địch 2
        </button>
        <button class="debug-action-btn" data-debug="spawn-enemy-3" type="button">
          Hiện kẻ địch 3
        </button>
        <button class="debug-action-btn" data-debug="jump-boss" type="button">
          495 Kills (Test Boss)
        </button>
        <div class="debug-divider" aria-hidden="true"></div>
        <button class="debug-action-btn debug-branch-btn" data-debug="upgrade-def" type="button">
          Thiết giáp (Cấp 3)
        </button>
        <button class="debug-action-btn debug-branch-btn" data-debug="upgrade-spd" type="button">
          Xung kích (Cấp 3)
        </button>
        <button class="debug-action-btn debug-branch-btn" data-debug="upgrade-atk" type="button">
          Hỏa lực (Cấp 3)
        </button>
        <div class="debug-divider" aria-hidden="true"></div>
        <button class="debug-action-btn" data-debug="test-victory" type="button">
          Test Chiến Thắng
        </button>
        <button class="debug-action-btn" data-debug="test-defeat" type="button">
          Test Thất Bại
        </button>
      </div>
    `;

    container.appendChild(this.root);

    this.toggleBtn = this.query<HTMLButtonElement>('[data-debug="toggle"]');
    this.menuEl = this.query<HTMLDivElement>('[data-debug="menu"]');
    this.godModeBtn = this.query<HTMLButtonElement>('[data-debug="god-mode"]');
    this.branchBtns = {
      def: this.query<HTMLButtonElement>('[data-debug="upgrade-def"]'),
      spd: this.query<HTMLButtonElement>('[data-debug="upgrade-spd"]'),
      atk: this.query<HTMLButtonElement>('[data-debug="upgrade-atk"]'),
    };

    this.toggleBtn.addEventListener('click', () => {
      this.setOpen(!this.isOpen);
    });

    this.godModeBtn.addEventListener('click', () => {
      callbacks.onToggleGodMode();
    });

    this.query<HTMLButtonElement>('[data-debug="add-level"]').addEventListener(
      'click',
      () => {
        callbacks.onAddLevel();
      }
    );

    this.query<HTMLButtonElement>('[data-debug="spawn-enemy-2"]').addEventListener(
      'click',
      () => {
        callbacks.onSpawnEnemy2();
      }
    );

    this.query<HTMLButtonElement>('[data-debug="spawn-enemy-3"]').addEventListener(
      'click',
      () => {
        callbacks.onSpawnEnemy3();
      }
    );

    this.query<HTMLButtonElement>('[data-debug="jump-boss"]').addEventListener(
      'click',
      () => {
        callbacks.onJumpNearBoss();
      }
    );

    (['def', 'spd', 'atk'] as const).forEach((branch) => {
      this.branchBtns[branch].addEventListener('click', () => {
        if (!this.branchBtns[branch].disabled) {
          callbacks.onUpgradeBranch(branch);
        }
      });
    });

    this.query<HTMLButtonElement>('[data-debug="test-victory"]').addEventListener(
      'click',
      () => {
        callbacks.onTestVictory?.();
      }
    );

    this.query<HTMLButtonElement>('[data-debug="test-defeat"]').addEventListener(
      'click',
      () => {
        callbacks.onTestDefeat?.();
      }
    );
  }

  /**
   * Synchronizes God Mode toggle state and 3 branch upgrade buttons
   * (enforcing Tier-3 exclusivity: once any branch hits Tier 3, the other 2 cap at Tier 2).
   */
  public syncState(state: DebugPanelState): void {
    this.godModeBtn.textContent = state.godMode ? 'BẤT TỬ: BẬT' : 'BẤT TỬ: TẮT';
    this.godModeBtn.classList.toggle('is-active', state.godMode);
    this.godModeBtn.setAttribute('aria-pressed', String(state.godMode));

    (['def', 'spd', 'atk'] as const).forEach((branch) => {
      const btn = this.branchBtns[branch];
      const label = BRANCH_LABELS[branch];
      const currentTier = state.branchTiers[branch];
      const allowedCap = currentTier >= 3 ? 3 : state.hasAnyTier3 ? 2 : 3;
      const isMaxed = currentTier >= allowedCap;

      btn.disabled = isMaxed;
      btn.classList.toggle('is-maxed', isMaxed);
      btn.textContent = isMaxed
        ? `${label} (ĐÃ MAX · C${currentTier})`
        : `${label} (Cấp ${allowedCap})`;
    });
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`DebugPanel element missing: ${selector}`);
    }
    return el;
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      this.setOpen(false);
    }
  }

  private setOpen(open: boolean): void {
    this.isOpen = open;
    this.menuEl.classList.toggle('hidden', !open);
    this.toggleBtn.classList.toggle('is-open', open);
  }

  public dispose(): void {
    this.root.remove();
  }
}
