import {
  AWAKENING_DEFINITIONS,
  BRANCH_META,
  BREAKTHROUGH_DEFINITIONS,
  CIRCUIT_DEFINITIONS,
  type AwakeningDefinition,
  type AwakeningId,
  type BreakthroughDefinition,
  type BreakthroughId,
  type CircuitDefinition,
  type CircuitId,
} from '../config/synergyConfig';
import type {
  ModuleBranchCode,
  ModuleId,
  StatUpgradeId,
  UpgradeCardId,
} from './UpgradeSystem';

export interface SynergyActivationToast {
  readonly kind: 'awakening' | 'breakthrough' | 'circuit';
  readonly id: string;
  readonly icon: string;
  readonly title: string;
  readonly formula: string;
  readonly accentColor: string;
}

export interface PendingAwakeningChoice {
  readonly primaryBranch: ModuleBranchCode;
  readonly options: readonly [AwakeningDefinition, AwakeningDefinition];
}

export interface CardLinkTag {
  readonly kind: 'awakening' | 'circuit' | 'breakthrough_unlock' | 'progress';
  readonly text: string;
  readonly highlightNodeIds: readonly string[];
}

export interface AwakeningSlotSnapshot {
  readonly locked: AwakeningDefinition | null;
  readonly primaryBranch: ModuleBranchCode | null;
  readonly secondaryBranches: readonly ModuleBranchCode[];
  readonly pendingChoice: PendingAwakeningChoice | null;
}

export interface BreakthroughSnapshot {
  readonly def: BreakthroughDefinition;
  readonly currentStatLevel: number;
  readonly maxStatLevel: number;
  readonly hasStatMax: boolean;
  readonly hasModule: boolean;
  readonly isActive: boolean;
}

export interface CircuitSnapshot {
  readonly def: CircuitDefinition;
  readonly metCount: number;
  readonly totalCount: number;
  readonly missingCount: number;
  readonly isActive: boolean;
  readonly requirementMet: readonly boolean[];
}

export interface SynergySnapshot {
  readonly awakening: AwakeningSlotSnapshot;
  readonly breakthroughs: readonly BreakthroughSnapshot[];
  readonly circuits: readonly CircuitSnapshot[];
}

const TIER2_MODULES: readonly ModuleId[] = ['armor_2', 'assault_2', 'firepower_2'];

const AWAKENING_BY_ID = new Map<AwakeningId, AwakeningDefinition>(
  AWAKENING_DEFINITIONS.map((def) => [def.id, def])
);

const BREAKTHROUGH_BY_ID = new Map<BreakthroughId, BreakthroughDefinition>(
  BREAKTHROUGH_DEFINITIONS.map((def) => [def.id, def])
);

const CIRCUIT_BY_ID = new Map<CircuitId, CircuitDefinition>(
  CIRCUIT_DEFINITIONS.map((def) => [def.id, def])
);

/**
 * Pure gameplay logic controller for the 3-tier Tank Synergy System:
 * 1. Single Awakening Slot (1x Tier-3 primary + 1x Tier-2 secondary, strict lock + 2-2-2 choice)
 * 2. 8x 1-to-1 Module Breakthroughs (Max Stat + matching Module)
 * 3. 5x Dual-Condition Synergy Circuits
 * Zero Three.js or DOM dependencies.
 */
export class SynergySystem {
  public lockedAwakeningId: AwakeningId | null = null;
  public pendingAwakeningChoice: PendingAwakeningChoice | null = null;

  public readonly activeBreakthroughs = new Set<BreakthroughId>();
  public readonly activeCircuits = new Set<CircuitId>();

  public reset(): void {
    this.lockedAwakeningId = null;
    this.pendingAwakeningChoice = null;
    this.activeBreakthroughs.clear();
    this.activeCircuits.clear();
  }

  public getLockedAwakening(): AwakeningDefinition | null {
    return this.lockedAwakeningId
      ? (AWAKENING_BY_ID.get(this.lockedAwakeningId) ?? null)
      : null;
  }

  public hasAwakening(id: AwakeningId): boolean {
    return this.lockedAwakeningId === id;
  }

  public hasBreakthrough(id: BreakthroughId): boolean {
    return this.activeBreakthroughs.has(id);
  }

  public hasCircuit(id: CircuitId): boolean {
    return this.activeCircuits.has(id);
  }

  /**
   * Re-evaluates Awakenings, Breakthroughs, and Circuits after any upgrade unlock.
   * Returns newly activated items so HUD can fire crisp Micro-Toasts.
   */
  public evaluate(
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): SynergyActivationToast[] {
    const newToasts: SynergyActivationToast[] = [];

    // 1. Evaluate Single Awakening Slot (strictly locked once set)
    if (!this.lockedAwakeningId && !this.pendingAwakeningChoice) {
      const primaryBranch = this.findTier3Branch(unlockedModules);
      if (primaryBranch) {
        const secondaries = this.findOtherTier2Branches(unlockedModules, primaryBranch);
        if (secondaries.length === 1) {
          const aw = this.findAwakening(primaryBranch, secondaries[0]);
          if (aw) {
            this.lockedAwakeningId = aw.id;
            newToasts.push({
              kind: 'awakening',
              id: aw.id,
              icon: aw.icon,
              title: aw.name,
              formula: aw.formula,
              accentColor: aw.accentColor,
            });
          }
        } else if (secondaries.length >= 2) {
          // Special 2-2-2 -> 3-2-2 case: prompt player to pick 1 of the 2 Tier-2 branches
          const awA = this.findAwakening(primaryBranch, secondaries[0]);
          const awB = this.findAwakening(primaryBranch, secondaries[1]);
          if (awA && awB) {
            this.pendingAwakeningChoice = {
              primaryBranch,
              options: [awA, awB],
            };
          }
        }
      }
    }

    // 2. Evaluate 8 Module Breakthroughs (auto-activates as soon as both Max Stat & Module exist)
    for (let i = 0; i < BREAKTHROUGH_DEFINITIONS.length; i++) {
      const bt = BREAKTHROUGH_DEFINITIONS[i];
      if (this.activeBreakthroughs.has(bt.id)) {
        continue;
      }
      if (
        unlockedStats.has(bt.maxStatId) &&
        unlockedModules.has(bt.targetModule)
      ) {
        this.activeBreakthroughs.add(bt.id);
        newToasts.push({
          kind: 'breakthrough',
          id: bt.id,
          icon: bt.icon,
          title: bt.name,
          formula: bt.formula,
          accentColor: bt.accentColor,
        });
      }
    }

    // 3. Evaluate 5 Synergy Circuits
    for (let i = 0; i < CIRCUIT_DEFINITIONS.length; i++) {
      const cir = CIRCUIT_DEFINITIONS[i];
      if (this.activeCircuits.has(cir.id)) {
        continue;
      }
      if (this.isCircuitMet(cir, unlockedModules, unlockedStats)) {
        this.activeCircuits.add(cir.id);
        newToasts.push({
          kind: 'circuit',
          id: cir.id,
          icon: cir.icon,
          title: cir.name,
          formula: cir.formula,
          accentColor: cir.accentColor,
        });
      }
    }

    return newToasts;
  }

  /**
   * Resolves the special 2-2-2 -> 3-2-2 Awakening quick-choice modal.
   */
  public resolvePendingAwakening(chosenId: AwakeningId): SynergyActivationToast | null {
    if (!this.pendingAwakeningChoice) {
      return null;
    }
    const valid = this.pendingAwakeningChoice.options.find((opt) => opt.id === chosenId);
    if (!valid) {
      return null;
    }
    this.lockedAwakeningId = valid.id;
    this.pendingAwakeningChoice = null;
    return {
      kind: 'awakening',
      id: valid.id,
      icon: valid.icon,
      title: valid.name,
      formula: valid.formula,
      accentColor: valid.accentColor,
    };
  }

  /**
   * Produces a snapshot for the Compact Link Strip (Level-Up & Pause) and HUD icon dock.
   * Circuits missing exactly 1 piece are automatically prioritized to the front.
   */
  public getSnapshot(
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): SynergySnapshot {
    const primaryBranch = this.findTier3Branch(unlockedModules);
    const secondaryBranches = primaryBranch
      ? this.findOtherTier2Branches(unlockedModules, primaryBranch)
      : this.findAllTier2Branches(unlockedModules);

    const breakthroughs: BreakthroughSnapshot[] = BREAKTHROUGH_DEFINITIONS.map((def) => {
      let level = 0;
      for (let i = 0; i < def.statIds.length; i++) {
        if (unlockedStats.has(def.statIds[i])) {
          level += 1;
        }
      }
      const hasStatMax = unlockedStats.has(def.maxStatId);
      const hasModule = unlockedModules.has(def.targetModule);
      return {
        def,
        currentStatLevel: level,
        maxStatLevel: def.statIds.length,
        hasStatMax,
        hasModule,
        isActive: this.activeBreakthroughs.has(def.id),
      };
    });

    const circuits: CircuitSnapshot[] = CIRCUIT_DEFINITIONS.map((def) => {
      const requirementMet = def.requirements.map((req) =>
        this.isRequirementMet(req, unlockedModules, unlockedStats)
      );
      const metCount = requirementMet.filter(Boolean).length;
      const totalCount = def.requirements.length;
      const missingCount = totalCount - metCount;
      return {
        def,
        metCount,
        totalCount,
        missingCount,
        isActive: this.activeCircuits.has(def.id),
        requirementMet,
      };
    });

    // Sort circuits: missing-1 first, then active, then others by completion descending
    circuits.sort((a, b) => {
      const aScore = a.missingCount === 1 ? 0 : a.isActive ? 1 : 2;
      const bScore = b.missingCount === 1 ? 0 : b.isActive ? 1 : 2;
      if (aScore !== bScore) {
        return aScore - bScore;
      }
      return b.metCount / b.totalCount - a.metCount / a.totalCount;
    });

    return {
      awakening: {
        locked: this.getLockedAwakening(),
        primaryBranch,
        secondaryBranches,
        pendingChoice: this.pendingAwakeningChoice,
      },
      breakthroughs,
      circuits,
    };
  }

  /**
   * Computes the single concise link tag and highlighted Strip node IDs
   * for a Level-Up card by simulating what picking `choiceId` would unlock.
   */
  public getCardLinkTag(
    choiceId: UpgradeCardId,
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): CardLinkTag | null {
    if (choiceId === 'heal_full') {
      return null;
    }

    const simModules = new Set(unlockedModules);
    const simStats = new Set(unlockedStats);
    const isModuleChoice =
      choiceId.startsWith('armor_') ||
      choiceId.startsWith('assault_') ||
      choiceId.startsWith('firepower_');

    if (isModuleChoice) {
      simModules.add(choiceId as ModuleId);
    } else {
      simStats.add(choiceId as StatUpgradeId);
    }

    const highlightNodeIds: string[] = [];

    // Check Awakening trigger (Priority 1)
    let triggeredAwakening: AwakeningDefinition | null = null;
    let triggersAwakeningPicker = false;
    if (!this.lockedAwakeningId && !this.pendingAwakeningChoice && isModuleChoice) {
      const simPrimary = this.findTier3Branch(simModules);
      if (simPrimary) {
        const simSec = this.findOtherTier2Branches(simModules, simPrimary);
        if (simSec.length === 1) {
          triggeredAwakening = this.findAwakening(simPrimary, simSec[0]);
          highlightNodeIds.push('awakening-slot');
        } else if (simSec.length >= 2) {
          triggersAwakeningPicker = true;
          highlightNodeIds.push('awakening-slot');
        }
      }
    }

    // Check Circuit completion (Priority 2)
    let triggeredCircuit: CircuitDefinition | null = null;
    for (let i = 0; i < CIRCUIT_DEFINITIONS.length; i++) {
      const cir = CIRCUIT_DEFINITIONS[i];
      const wasMet = this.isCircuitMet(cir, unlockedModules, unlockedStats);
      const nowMet = this.isCircuitMet(cir, simModules, simStats);
      const feedsCircuit = this.doesChoiceFeedCircuit(choiceId, cir);
      if (feedsCircuit) {
        highlightNodeIds.push(cir.id);
      }
      if (!wasMet && nowMet && !triggeredCircuit) {
        triggeredCircuit = cir;
      }
    }

    // Check Breakthrough unlock or progress (Priority 3 & 4)
    let unlockedBreakthrough: BreakthroughDefinition | null = null;
    let fedBreakthrough: { def: BreakthroughDefinition; nextLv: number; maxLv: number } | null =
      null;

    for (let i = 0; i < BREAKTHROUGH_DEFINITIONS.length; i++) {
      const bt = BREAKTHROUGH_DEFINITIONS[i];
      const matchesStat = bt.statIds.includes(choiceId as StatUpgradeId);
      const matchesMod = bt.targetModule === choiceId;
      if (!matchesStat && !matchesMod) {
        continue;
      }
      highlightNodeIds.push(bt.id);

      const wasActive =
        unlockedStats.has(bt.maxStatId) && unlockedModules.has(bt.targetModule);
      const nowActive =
        simStats.has(bt.maxStatId) && simModules.has(bt.targetModule);

      if (!wasActive && nowActive) {
        unlockedBreakthrough = bt;
      } else {
        let nextLv = 0;
        for (let k = 0; k < bt.statIds.length; k++) {
          if (simStats.has(bt.statIds[k])) {
            nextLv += 1;
          }
        }
        fedBreakthrough = { def: bt, nextLv, maxLv: bt.statIds.length };
      }
    }

    if (triggeredAwakening) {
      return {
        kind: 'awakening',
        text: `👑 THỨC TỈNH: ${triggeredAwakening.name.toUpperCase()}`,
        highlightNodeIds,
      };
    }

    if (triggersAwakeningPicker) {
      return {
        kind: 'awakening',
        text: '👑 MỞ CHỌN LÕI THỨC TỈNH',
        highlightNodeIds,
      };
    }

    if (triggeredCircuit) {
      return {
        kind: 'circuit',
        text: `⚡ KÍCH MẠCH: ${triggeredCircuit.name.toUpperCase()}`,
        highlightNodeIds,
      };
    }

    if (unlockedBreakthrough) {
      return {
        kind: 'breakthrough_unlock',
        text: `★ MỞ ĐỘT PHÁ: ${unlockedBreakthrough.targetModuleCode}`,
        highlightNodeIds,
      };
    }

    if (fedBreakthrough) {
      const { def, nextLv, maxLv } = fedBreakthrough;
      return {
        kind: 'progress',
        text: `🔗 Nuôi ${def.targetModuleCode} [${nextLv}/${maxLv}]`,
        highlightNodeIds,
      };
    }

    // If a Tier-2 or Tier-3 module feeds the Awakening slot even before completing it
    if (
      !this.lockedAwakeningId &&
      isModuleChoice &&
      (choiceId.endsWith('_2') || choiceId.endsWith('_3'))
    ) {
      highlightNodeIds.push('awakening-slot');
      return {
        kind: 'progress',
        text: '🔗 Nuôi Khe Thức Tỉnh',
        highlightNodeIds,
      };
    }

    return null;
  }

  public getBreakthroughDef(id: BreakthroughId): BreakthroughDefinition | undefined {
    return BREAKTHROUGH_BY_ID.get(id);
  }

  public getCircuitDef(id: CircuitId): CircuitDefinition | undefined {
    return CIRCUIT_BY_ID.get(id);
  }

  private findTier3Branch(unlockedModules: ReadonlySet<ModuleId>): ModuleBranchCode | null {
    const branches: readonly ModuleBranchCode[] = ['atk', 'def', 'spd'];
    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      if (unlockedModules.has(BRANCH_META[b].tier3Module)) {
        return b;
      }
    }
    return null;
  }

  private findAllTier2Branches(
    unlockedModules: ReadonlySet<ModuleId>
  ): ModuleBranchCode[] {
    const branches: readonly ModuleBranchCode[] = ['atk', 'def', 'spd'];
    const result: ModuleBranchCode[] = [];
    for (let i = 0; i < branches.length; i++) {
      const b = branches[i];
      if (unlockedModules.has(BRANCH_META[b].tier2Module)) {
        result.push(b);
      }
    }
    return result;
  }

  private findOtherTier2Branches(
    unlockedModules: ReadonlySet<ModuleId>,
    exclude: ModuleBranchCode
  ): ModuleBranchCode[] {
    return this.findAllTier2Branches(unlockedModules).filter((b) => b !== exclude);
  }

  private findAwakening(
    primary: ModuleBranchCode,
    secondary: ModuleBranchCode
  ): AwakeningDefinition | null {
    for (let i = 0; i < AWAKENING_DEFINITIONS.length; i++) {
      const aw = AWAKENING_DEFINITIONS[i];
      if (aw.primaryBranch === primary && aw.secondaryBranch === secondary) {
        return aw;
      }
    }
    return null;
  }

  private isRequirementMet(
    req: CircuitDefinition['requirements'][number],
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): boolean {
    if (req.kind === 'module' && req.id) {
      return unlockedModules.has(req.id as ModuleId);
    }
    if (req.kind === 'stat' && req.id) {
      return unlockedStats.has(req.id as StatUpgradeId);
    }
    if (req.kind === 'any_tier2_modules') {
      let count = 0;
      for (let i = 0; i < TIER2_MODULES.length; i++) {
        if (unlockedModules.has(TIER2_MODULES[i])) {
          count += 1;
        }
      }
      return count >= (req.minTier2Count ?? 2);
    }
    return false;
  }

  private isCircuitMet(
    cir: CircuitDefinition,
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): boolean {
    for (let i = 0; i < cir.requirements.length; i++) {
      if (!this.isRequirementMet(cir.requirements[i], unlockedModules, unlockedStats)) {
        return false;
      }
    }
    return true;
  }

  private doesChoiceFeedCircuit(choiceId: UpgradeCardId, cir: CircuitDefinition): boolean {
    for (let i = 0; i < cir.requirements.length; i++) {
      const req = cir.requirements[i];
      if (req.kind === 'module' && req.id === choiceId) {
        return true;
      }
      if (req.kind === 'stat' && req.statLine) {
        const bt = BREAKTHROUGH_DEFINITIONS.find((b) => b.statLine === req.statLine);
        if (bt && bt.statIds.includes(choiceId as StatUpgradeId)) {
          return true;
        }
      }
      if (
        req.kind === 'any_tier2_modules' &&
        TIER2_MODULES.includes(choiceId as ModuleId)
      ) {
        return true;
      }
    }
    return false;
  }
}
