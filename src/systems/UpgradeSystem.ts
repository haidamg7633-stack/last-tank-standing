import { GAME_CONFIG } from '../config/gameConfig';

export type UpgradeBranch = 'armor' | 'assault' | 'firepower';
export type UpgradeTier = 1 | 2 | 3;
export type ModuleBranchCode = 'def' | 'atk' | 'spd';

export type ModuleId =
  | 'armor_1'
  | 'armor_2'
  | 'armor_3'
  | 'assault_1'
  | 'assault_2'
  | 'assault_3'
  | 'firepower_1'
  | 'firepower_2'
  | 'firepower_3';

export type StatUpgradeId =
  | 'stat_shield_1'
  | 'stat_shield_2'
  | 'stat_shield_3'
  | 'stat_speed_1'
  | 'stat_speed_2'
  | 'stat_speed_3'
  | 'stat_damage_1'
  | 'stat_damage_2'
  | 'stat_damage_3'
  | 'stat_pickup_1'
  | 'stat_pickup_2'
  | 'stat_pickup_3'
  | 'stat_hp_1'
  | 'stat_hp_2'
  | 'stat_hp_3'
  | 'stat_shield_cd_1'
  | 'stat_shield_cd_2'
  | 'stat_shield_cd_3'
  | 'stat_range_1'
  | 'stat_range_2'
  | 'stat_range_3'
  | 'stat_multishot_1'
  | 'stat_multishot_2';

export type UpgradeCardId = ModuleId | StatUpgradeId | 'heal_full';

export type UpgradeCategory = 'module' | 'stat' | 'bonus';

export interface UpgradeCardDefinition {
  id: UpgradeCardId;
  category: UpgradeCategory;
  /** Standardized rarity tier: 1 (Common), 2 (Blue), 3 (Gold) */
  tier: UpgradeTier;
  /** True for the 3 main Module branches; false for the 8 stat lines & fallback */
  isModule: boolean;
  /** Branch code ('def' | 'atk' | 'spd') when isModule === true, otherwise null */
  branch: ModuleBranchCode | null;
  branchLabel: string;
  title: string;
  description: string;
  accentColor: string;
}

export interface UpgradeTargetPlayer {
  readonly unlockedModules: ReadonlySet<ModuleId>;
  readonly unlockedStatUpgrades: ReadonlySet<StatUpgradeId>;
  unlockModule(moduleId: ModuleId): void;
  unlockStatUpgrade(statId: StatUpgradeId): void;
  healFull(): void;
}

const BRANCH_ORDER: readonly UpgradeBranch[] = ['armor', 'assault', 'firepower'];

const BRANCH_TIERS: Record<UpgradeBranch, readonly [ModuleId, ModuleId, ModuleId]> = {
  armor: ['armor_1', 'armor_2', 'armor_3'],
  assault: ['assault_1', 'assault_2', 'assault_3'],
  firepower: ['firepower_1', 'firepower_2', 'firepower_3'],
};

const TIER_3_MODULES: readonly ModuleId[] = ['armor_3', 'assault_3', 'firepower_3'];

const STAT_LINES: readonly (readonly StatUpgradeId[])[] = [
  ['stat_shield_1', 'stat_shield_2', 'stat_shield_3'],
  ['stat_speed_1', 'stat_speed_2', 'stat_speed_3'],
  ['stat_damage_1', 'stat_damage_2', 'stat_damage_3'],
  ['stat_pickup_1', 'stat_pickup_2', 'stat_pickup_3'],
  ['stat_hp_1', 'stat_hp_2', 'stat_hp_3'],
  ['stat_shield_cd_1', 'stat_shield_cd_2', 'stat_shield_cd_3'],
  ['stat_range_1', 'stat_range_2', 'stat_range_3'],
  ['stat_multishot_1', 'stat_multishot_2'],
];

const MODULE_ID_SET = new Set<string>([
  'armor_1',
  'armor_2',
  'armor_3',
  'assault_1',
  'assault_2',
  'assault_3',
  'firepower_1',
  'firepower_2',
  'firepower_3',
]);

/**
 * Manages the 3 main Module branches (with exclusive Tier-3 ultimate cap)
 * plus 8 sequential Stat Upgrade lines, sampling 3 random eligible cards per level-up.
 * Pure logic — zero Three.js dependencies.
 */
export class UpgradeSystem {
  private readonly definitions: Record<UpgradeCardId, UpgradeCardDefinition>;

  constructor() {
    const u = GAME_CONFIG.upgrades;
    const s = u.statUpgrades;
    const speedPct = Math.round(u.assault1.speedBonusRatio * 100);
    const shieldCd = GAME_CONFIG.player.shieldRegenInterval;
    const attackRange = GAME_CONFIG.player.attackRange;

    const pct = (ratio: number): string => `${Math.round(ratio * 100)}%`;

    this.definitions = {
      // === MAIN BRANCH MODULES (Concise anti-wall-of-text micro-copy) ===
      armor_1: {
        id: 'armor_1',
        category: 'module',
        tier: 1,
        isModule: true,
        branch: 'def',
        branchLabel: 'THIẾT GIÁP · BẬC 1',
        title: 'Gia cố thân giáp',
        description: `Máu tối đa +${u.armor1.bonusMaxHp} • Hồi ngay +${u.armor1.bonusMaxHp}`,
        accentColor: '#3b82f6',
      },
      armor_2: {
        id: 'armor_2',
        category: 'module',
        tier: 2,
        isModule: true,
        branch: 'def',
        branchLabel: 'THIẾT GIÁP · BẬC 2',
        title: 'Lá chắn năng lượng',
        description: `Giáp ảo +${u.armor2.bonusMaxShield} • Mở khóa tự hồi +1 / ${shieldCd}s`,
        accentColor: '#60a5fa',
      },
      armor_3: {
        id: 'armor_3',
        category: 'module',
        tier: 3,
        isModule: true,
        branch: 'def',
        branchLabel: 'THIẾT GIÁP · BẬC 3',
        title: 'Vòng tĩnh điện đại trường',
        description: `Vòng sét ${u.armor3.auraRadius}m • ${u.armor3.dps} DPS`,
        accentColor: '#0ea5e9',
      },

      assault_1: {
        id: 'assault_1',
        category: 'module',
        tier: 1,
        isModule: true,
        branch: 'spd',
        branchLabel: 'XUNG KÍCH · BẬC 1',
        title: 'Động cơ tăng áp',
        description: `Tốc chạy +${speedPct}% • Vệt bánh tăng tốc`,
        accentColor: '#10b981',
      },
      assault_2: {
        id: 'assault_2',
        category: 'module',
        tier: 2,
        isModule: true,
        branch: 'spd',
        branchLabel: 'XUNG KÍCH · BẬC 2',
        title: 'Kích hoạt Dash',
        description: `Dash [SPACE] (${u.assault2.dashCooldown}s) → +${pct(u.assault2.postDashSpeedBonusRatio)} Tốc (${u.assault2.postDashSpeedBoostDuration}s)`,
        accentColor: '#34d399',
      },
      assault_3: {
        id: 'assault_3',
        category: 'module',
        tier: 3,
        isModule: true,
        branch: 'spd',
        branchLabel: 'XUNG KÍCH · BẬC 3',
        title: 'Lướt bất tử',
        description: `Dash ×${u.assault3.maxCharges} • Bất tử ${u.assault3.immortalDuration}s sau Dash`,
        accentColor: '#2dd4bf',
      },

      firepower_1: {
        id: 'firepower_1',
        category: 'module',
        tier: 1,
        isModule: true,
        branch: 'atk',
        branchLabel: 'HỎA LỰC · BẬC 1',
        title: 'Pháo Laser hạng nặng',
        description: `Laser xuyên thẳng • ${u.firepower1.damage} ST / ${u.firepower1.cooldown}s`,
        accentColor: '#f59e0b',
      },
      firepower_2: {
        id: 'firepower_2',
        category: 'module',
        tier: 2,
        isModule: true,
        branch: 'atk',
        branchLabel: 'HỎA LỰC · BẬC 2',
        title: 'Tên lửa dẫn đường',
        description: `${u.firepower2.missileCount} Tên lửa nổ ${u.firepower2.explosionRadius}m / ${u.firepower2.cooldown}s`,
        accentColor: '#f97316',
      },
      firepower_3: {
        id: 'firepower_3',
        category: 'module',
        tier: 3,
        isModule: true,
        branch: 'atk',
        branchLabel: 'HỎA LỰC · BẬC 3',
        title: 'Sóng xung kích hủy diệt',
        description: `Kỹ năng [E]: Tụ ${u.firepower3.chargeDuration}s → Quét sạch ${attackRange}m (${u.firepower3.cooldown}s)`,
        accentColor: '#ef4444',
      },

      // === 8 SEQUENTIAL STAT UPGRADE LINES (Micro-copy) ===
      stat_shield_1: {
        id: 'stat_shield_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Giáp ảo I',
        description: `Giáp ảo +${s.shield[0]} • Tự hồi khi có Thiết Giáp 2`,
        accentColor: '#94a3b8',
      },
      stat_shield_2: {
        id: 'stat_shield_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Giáp ảo II',
        description: `Giáp ảo +${s.shield[1]} • Tự hồi khi có Thiết Giáp 2`,
        accentColor: '#94a3b8',
      },
      stat_shield_3: {
        id: 'stat_shield_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Giáp ảo III',
        description: `Giáp ảo +${s.shield[2]} • Tự hồi khi có Thiết Giáp 2`,
        accentColor: '#cbd5e1',
      },

      stat_speed_1: {
        id: 'stat_speed_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Tốc độ I',
        description: `Tốc chạy +${pct(s.speed[0])}`,
        accentColor: '#94a3b8',
      },
      stat_speed_2: {
        id: 'stat_speed_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Tốc độ II',
        description: `Tốc chạy +${pct(s.speed[1])}`,
        accentColor: '#94a3b8',
      },
      stat_speed_3: {
        id: 'stat_speed_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Tốc độ III',
        description: `Tốc chạy +${pct(s.speed[2])}`,
        accentColor: '#cbd5e1',
      },

      stat_damage_1: {
        id: 'stat_damage_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Sát thương I',
        description: `Toàn bộ sát thương +${pct(s.damage[0])}`,
        accentColor: '#94a3b8',
      },
      stat_damage_2: {
        id: 'stat_damage_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Sát thương II',
        description: `Toàn bộ sát thương +${pct(s.damage[1])}`,
        accentColor: '#94a3b8',
      },
      stat_damage_3: {
        id: 'stat_damage_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Sát thương III',
        description: `Toàn bộ sát thương +${pct(s.damage[2])}`,
        accentColor: '#cbd5e1',
      },

      stat_pickup_1: {
        id: 'stat_pickup_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Hút EXP I',
        description: `Phạm vi hút EXP +${pct(s.pickupRadius[0])}`,
        accentColor: '#94a3b8',
      },
      stat_pickup_2: {
        id: 'stat_pickup_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Hút EXP II',
        description: `Phạm vi hút EXP +${pct(s.pickupRadius[1])}`,
        accentColor: '#94a3b8',
      },
      stat_pickup_3: {
        id: 'stat_pickup_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Hút EXP III',
        description: `Phạm vi hút EXP +${pct(s.pickupRadius[2])}`,
        accentColor: '#cbd5e1',
      },

      stat_hp_1: {
        id: 'stat_hp_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Máu tối đa I',
        description: `Máu tối đa +${s.maxHp[0]} • Hồi +${s.maxHp[0]}`,
        accentColor: '#94a3b8',
      },
      stat_hp_2: {
        id: 'stat_hp_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Máu tối đa II',
        description: `Máu tối đa +${s.maxHp[1]} • Hồi +${s.maxHp[1]}`,
        accentColor: '#94a3b8',
      },
      stat_hp_3: {
        id: 'stat_hp_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Máu tối đa III',
        description: `Máu tối đa +${s.maxHp[2]} • Hồi +${s.maxHp[2]}`,
        accentColor: '#cbd5e1',
      },

      stat_shield_cd_1: {
        id: 'stat_shield_cd_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Nạp Giáp I',
        description: `Hồi Giáp ảo -${pct(s.shieldCooldownReduction[0])}`,
        accentColor: '#94a3b8',
      },
      stat_shield_cd_2: {
        id: 'stat_shield_cd_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Nạp Giáp II',
        description: `Hồi Giáp ảo -${pct(s.shieldCooldownReduction[1])}`,
        accentColor: '#94a3b8',
      },
      stat_shield_cd_3: {
        id: 'stat_shield_cd_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Nạp Giáp III',
        description: `Hồi Giáp ảo -${pct(s.shieldCooldownReduction[2])}`,
        accentColor: '#cbd5e1',
      },

      stat_range_1: {
        id: 'stat_range_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Tầm bắn I',
        description: `Tầm bắn & Nổ E +${pct(s.attackRange[0])}`,
        accentColor: '#94a3b8',
      },
      stat_range_2: {
        id: 'stat_range_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Tầm bắn II',
        description: `Tầm bắn & Nổ E +${pct(s.attackRange[1])}`,
        accentColor: '#94a3b8',
      },
      stat_range_3: {
        id: 'stat_range_3',
        category: 'stat',
        tier: 3,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 3',
        title: 'Tầm bắn III',
        description: `Tầm bắn & Nổ E +${pct(s.attackRange[2])}`,
        accentColor: '#cbd5e1',
      },

      stat_multishot_1: {
        id: 'stat_multishot_1',
        category: 'stat',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 1',
        title: 'Đạn kép I',
        description: `Đạn cơ bản +${s.extraProjectiles[0]} tia`,
        accentColor: '#94a3b8',
      },
      stat_multishot_2: {
        id: 'stat_multishot_2',
        category: 'stat',
        tier: 2,
        isModule: false,
        branch: null,
        branchLabel: 'CHỈ SỐ · BẬC 2',
        title: 'Đạn kép II',
        description: `Đạn cơ bản +${s.extraProjectiles[1]} tia`,
        accentColor: '#cbd5e1',
      },

      // === FALLBACK BONUS CARD ===
      heal_full: {
        id: 'heal_full',
        category: 'bonus',
        tier: 1,
        isModule: false,
        branch: null,
        branchLabel: 'BẢO TRÌ KHẨN CẤP',
        title: 'Hồi phục toàn phần',
        description: 'Hồi đầy 100% Máu & Giáp ảo',
        accentColor: '#94a3b8',
      },
    };
  }

  public hasAnyTier3Unlocked(unlockedModules: ReadonlySet<ModuleId>): boolean {
    for (let i = 0; i < TIER_3_MODULES.length; i++) {
      if (unlockedModules.has(TIER_3_MODULES[i])) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns the next eligible module tier for a main branch, enforcing the
   * exclusive Tier-3 cap (max 1 branch may reach Tier 3; the other 2 cap at Tier 2).
   */
  public getNextModuleForBranch(
    branch: UpgradeBranch,
    unlockedModules: ReadonlySet<ModuleId>
  ): ModuleId | null {
    const tiers = BRANCH_TIERS[branch];
    const maxTierIndex = this.hasAnyTier3Unlocked(unlockedModules) ? 2 : 3;

    for (let i = 0; i < maxTierIndex; i++) {
      if (!unlockedModules.has(tiers[i])) {
        return tiers[i];
      }
    }
    return null;
  }

  private getNextStatUpgradeInLine(
    line: readonly StatUpgradeId[],
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): StatUpgradeId | null {
    for (let i = 0; i < line.length; i++) {
      if (!unlockedStats.has(line[i])) {
        return line[i];
      }
    }
    return null;
  }

  private buildEligiblePool(
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): UpgradeCardDefinition[] {
    const pool: UpgradeCardDefinition[] = [];

    for (const branch of BRANCH_ORDER) {
      const nextModule = this.getNextModuleForBranch(branch, unlockedModules);
      if (nextModule) {
        pool.push(this.definitions[nextModule]);
      }
    }

    for (let i = 0; i < STAT_LINES.length; i++) {
      const nextStat = this.getNextStatUpgradeInLine(STAT_LINES[i], unlockedStats);
      if (nextStat) {
        pool.push(this.definitions[nextStat]);
      }
    }

    return pool;
  }

  /**
   * Builds the full eligible upgrade pool (main modules respecting Tier-3 cap +
   * next sequential tier of all 8 stat upgrade lines) and samples 3 distinct cards.
   */
  public getUpgradeChoices(
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>
  ): UpgradeCardDefinition[] {
    const pool = this.buildEligiblePool(unlockedModules, unlockedStats);

    if (pool.length === 0) {
      return [this.definitions.heal_full];
    }

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }

    const count = Math.min(GAME_CONFIG.upgrades.cardsPerLevelUp, pool.length);
    return pool.slice(0, count);
  }

  /**
   * Rolls a single replacement upgrade for a specific Level-Up slot.
   * Priority 1: eligible upgrade not currently displayed in any slot (and not the previous card).
   * Priority 2: eligible upgrade different from the previous card (if remaining pool is small).
   * Returns null if no alternative exists in the pool.
   */
  public rollReplacementChoice(
    unlockedModules: ReadonlySet<ModuleId>,
    unlockedStats: ReadonlySet<StatUpgradeId>,
    displayedIds: readonly UpgradeCardId[],
    previousId: UpgradeCardId
  ): UpgradeCardDefinition | null {
    const pool = this.buildEligiblePool(unlockedModules, unlockedStats);
    if (pool.length === 0) {
      return null;
    }

    const excludedSet = new Set<UpgradeCardId>(displayedIds);
    excludedSet.add(previousId);

    // Priority 1: distinct from both old card and the other displayed slots
    const preferred = pool.filter((card) => !excludedSet.has(card.id));
    if (preferred.length > 0) {
      return preferred[Math.floor(Math.random() * preferred.length)];
    }

    // Priority 2: at minimum different from the replaced card
    const fallback = pool.filter((card) => card.id !== previousId);
    if (fallback.length > 0) {
      return fallback[Math.floor(Math.random() * fallback.length)];
    }

    return null;
  }

  public getDefinition(id: UpgradeCardId): UpgradeCardDefinition {
    return this.definitions[id];
  }

  public applyChoice(player: UpgradeTargetPlayer, choiceId: UpgradeCardId): void {
    if (choiceId === 'heal_full') {
      player.healFull();
      return;
    }
    if (MODULE_ID_SET.has(choiceId)) {
      player.unlockModule(choiceId as ModuleId);
      return;
    }
    player.unlockStatUpgrade(choiceId as StatUpgradeId);
  }
}
