import type {
  ModuleBranchCode,
  ModuleId,
  StatUpgradeId,
} from '../systems/UpgradeSystem';

export type AwakeningId =
  | 'ghost_gunner'
  | 'annihilation_fortress'
  | 'thunder_retaliation'
  | 'vanguard_charger'
  | 'missile_storm'
  | 'undying_phantom';

export type BreakthroughId =
  | 'bt_atk1_overheat'
  | 'bt_atk2_salvo'
  | 'bt_atk3_aftershock'
  | 'bt_def1_repair'
  | 'bt_def2_shatter'
  | 'bt_def3_chain'
  | 'bt_spd2_ram'
  | 'bt_spd3_siphon';

export type CircuitId =
  | 'cir_barrel_overload'
  | 'cir_rapid_assault'
  | 'cir_faraday_cage'
  | 'cir_instant_reflex'
  | 'cir_battlefield_recycle';

export type StatLineKey =
  | 'damage'
  | 'multishot'
  | 'range'
  | 'hp'
  | 'shield'
  | 'shield_cd'
  | 'speed'
  | 'pickup';

export interface AwakeningDefinition {
  readonly id: AwakeningId;
  readonly name: string;
  readonly icon: string;
  readonly primaryBranch: ModuleBranchCode;
  readonly secondaryBranch: ModuleBranchCode;
  readonly primaryModule: ModuleId;
  readonly secondaryModule: ModuleId;
  readonly formula: string;
  readonly accentColor: string;
}

export interface BreakthroughDefinition {
  readonly id: BreakthroughId;
  readonly name: string;
  readonly icon: string;
  readonly statLine: StatLineKey;
  readonly statIcon: string;
  readonly statShortLabel: string;
  readonly statIds: readonly StatUpgradeId[];
  readonly maxStatId: StatUpgradeId;
  readonly targetModule: ModuleId;
  readonly targetModuleCode: string;
  readonly targetModuleIcon: string;
  readonly formula: string;
  readonly accentColor: string;
}

export interface CircuitRequirement {
  readonly kind: 'module' | 'stat' | 'any_tier2_modules';
  readonly id?: ModuleId | StatUpgradeId;
  readonly statLine?: StatLineKey;
  readonly requiredLevel?: number;
  readonly minTier2Count?: number;
  readonly icon: string;
  readonly shortLabel: string;
}

export interface CircuitDefinition {
  readonly id: CircuitId;
  readonly name: string;
  readonly icon: string;
  readonly formula: string;
  readonly accentColor: string;
  readonly requirements: readonly CircuitRequirement[];
}

export const BRANCH_META: Record<
  ModuleBranchCode,
  {
    readonly code: string;
    readonly name: string;
    readonly icon: string;
    readonly color: string;
    readonly tier2Module: ModuleId;
    readonly tier3Module: ModuleId;
  }
> = {
  atk: {
    code: 'ATK',
    name: 'Hỏa Lực',
    icon: '🔥',
    color: '#f97316',
    tier2Module: 'firepower_2',
    tier3Module: 'firepower_3',
  },
  def: {
    code: 'DEF',
    name: 'Thiết Giáp',
    icon: '🛡️',
    color: '#38bdf8',
    tier2Module: 'armor_2',
    tier3Module: 'armor_3',
  },
  spd: {
    code: 'SPD',
    name: 'Xung Kích',
    icon: '⚡',
    color: '#4ade80',
    tier2Module: 'assault_2',
    tier3Module: 'assault_3',
  },
};

export const AWAKENING_DEFINITIONS: readonly AwakeningDefinition[] = [
  {
    id: 'ghost_gunner',
    name: 'Pháo Thủ Bóng Ma',
    icon: '👻',
    primaryBranch: 'atk',
    secondaryBranch: 'spd',
    primaryModule: 'firepower_3',
    secondaryModule: 'assault_2',
    formula: 'Sau Dash: Laser tức thì • Rộng ×1.5',
    accentColor: '#facc15',
  },
  {
    id: 'annihilation_fortress',
    name: 'Pháo Đài Hủy Diệt',
    icon: '🏰',
    primaryBranch: 'atk',
    secondaryBranch: 'def',
    primaryModule: 'firepower_3',
    secondaryModule: 'armor_2',
    formula: 'Nổ E → Vùng sét 4s tại tâm',
    accentColor: '#f59e0b',
  },
  {
    id: 'thunder_retaliation',
    name: 'Lôi Thần Phản Kích',
    icon: '🌩️',
    primaryBranch: 'def',
    secondaryBranch: 'atk',
    primaryModule: 'armor_3',
    secondaryModule: 'firepower_2',
    formula: 'Vỡ Giáp → 5 Tên lửa + Sét ×2',
    accentColor: '#38bdf8',
  },
  {
    id: 'vanguard_charger',
    name: 'Chiến Xa Xung Phong',
    icon: '⚡',
    primaryBranch: 'def',
    secondaryBranch: 'spd',
    primaryModule: 'armor_3',
    secondaryModule: 'assault_2',
    formula: 'Dash giật sét + Nổ đẩy cuối Dash',
    accentColor: '#60a5fa',
  },
  {
    id: 'missile_storm',
    name: 'Bão Tên Lửa',
    icon: '🚀',
    primaryBranch: 'spd',
    secondaryBranch: 'atk',
    primaryModule: 'assault_3',
    secondaryModule: 'firepower_2',
    formula: 'Bất tử 3s: 0.5s phóng 1 tên lửa nhỏ',
    accentColor: '#34d399',
  },
  {
    id: 'undying_phantom',
    name: 'Bóng Ma Bất Hoại',
    icon: '💠',
    primaryBranch: 'spd',
    secondaryBranch: 'def',
    primaryModule: 'assault_3',
    secondaryModule: 'armor_2',
    formula: 'Bất tử 3s: 3 Kill → +1 Giáp ảo',
    accentColor: '#2dd4bf',
  },
];

export const BREAKTHROUGH_DEFINITIONS: readonly BreakthroughDefinition[] = [
  {
    id: 'bt_atk1_overheat',
    name: 'Laser Quá Nhiệt',
    icon: '☄️',
    statLine: 'damage',
    statIcon: '⚔️',
    statShortLabel: 'ST',
    statIds: ['stat_damage_1', 'stat_damage_2', 'stat_damage_3'],
    maxStatId: 'stat_damage_3',
    targetModule: 'firepower_1',
    targetModuleCode: 'ATK-01',
    targetModuleIcon: '🔴',
    formula: 'Laser rộng +25% • Nổ nhỏ',
    accentColor: '#f97316',
  },
  {
    id: 'bt_atk2_salvo',
    name: 'Loạt Tên Lửa 8',
    icon: '🎯',
    statLine: 'multishot',
    statIcon: '✳️',
    statShortLabel: 'Đạn',
    statIds: ['stat_multishot_1', 'stat_multishot_2'],
    maxStatId: 'stat_multishot_2',
    targetModule: 'firepower_2',
    targetModuleCode: 'ATK-02',
    targetModuleIcon: '🚀',
    formula: 'Tên lửa 5→8 • Hồi -20%',
    accentColor: '#fb923c',
  },
  {
    id: 'bt_atk3_aftershock',
    name: 'Dư Chấn Kép',
    icon: '💥',
    statLine: 'range',
    statIcon: '📡',
    statShortLabel: 'Tầm',
    statIds: ['stat_range_1', 'stat_range_2', 'stat_range_3'],
    maxStatId: 'stat_range_3',
    targetModule: 'firepower_3',
    targetModuleCode: 'ATK-03',
    targetModuleIcon: '☀️',
    formula: '+0.6s Nổ lần 2 • Rộng +25% • 50% ST',
    accentColor: '#facc15',
  },
  {
    id: 'bt_def1_repair',
    name: 'Tự Sửa Chữa',
    icon: '💚',
    statLine: 'hp',
    statIcon: '❤️',
    statShortLabel: 'Máu',
    statIds: ['stat_hp_1', 'stat_hp_2', 'stat_hp_3'],
    maxStatId: 'stat_hp_3',
    targetModule: 'armor_1',
    targetModuleCode: 'DEF-01',
    targetModuleIcon: '🛡️',
    formula: '40 Kill → +1 Máu',
    accentColor: '#4ade80',
  },
  {
    id: 'bt_def2_shatter',
    name: 'Xung Phá Vỡ',
    icon: '🌀',
    statLine: 'shield',
    statIcon: '🔷',
    statShortLabel: 'Giáp',
    statIds: ['stat_shield_1', 'stat_shield_2', 'stat_shield_3'],
    maxStatId: 'stat_shield_3',
    targetModule: 'armor_2',
    targetModuleCode: 'DEF-02',
    targetModuleIcon: '💠',
    formula: 'Vỡ Giáp → Đẩy văng xung quanh',
    accentColor: '#60a5fa',
  },
  {
    id: 'bt_def3_chain',
    name: 'Sét Lan Truyền',
    icon: '⛓️',
    statLine: 'shield_cd',
    statIcon: '⏱️',
    statShortLabel: 'HồiG',
    statIds: ['stat_shield_cd_1', 'stat_shield_cd_2', 'stat_shield_cd_3'],
    maxStatId: 'stat_shield_cd_3',
    targetModule: 'armor_3',
    targetModuleCode: 'DEF-03',
    targetModuleIcon: '⚡',
    formula: 'Chậm 25% • Sét lan +2 địch',
    accentColor: '#38bdf8',
  },
  {
    id: 'bt_spd2_ram',
    name: 'Lướt Xuyên Phá',
    icon: '💨',
    statLine: 'speed',
    statIcon: '👟',
    statShortLabel: 'Tốc',
    statIds: ['stat_speed_1', 'stat_speed_2', 'stat_speed_3'],
    maxStatId: 'stat_speed_3',
    targetModule: 'assault_2',
    targetModuleCode: 'SPD-02',
    targetModuleIcon: '🚀',
    formula: 'Dash xuyên gây ST + Húc văng',
    accentColor: '#34d399',
  },
  {
    id: 'bt_spd3_siphon',
    name: 'Hấp Thụ Năng Lượng',
    icon: '🧲',
    statLine: 'pickup',
    statIcon: '✨',
    statShortLabel: 'EXP',
    statIds: ['stat_pickup_1', 'stat_pickup_2', 'stat_pickup_3'],
    maxStatId: 'stat_pickup_3',
    targetModule: 'assault_3',
    targetModuleCode: 'SPD-03',
    targetModuleIcon: '👻',
    formula: 'Bất tử: 1 EXP → -0.25s hồi Dash/E',
    accentColor: '#2dd4bf',
  },
];

export const CIRCUIT_DEFINITIONS: readonly CircuitDefinition[] = [
  {
    id: 'cir_barrel_overload',
    name: 'Quá Tải Nòng Pháo',
    icon: '🔥',
    formula: 'Laser ≥3 địch → -1.5s hồi Tên lửa',
    accentColor: '#f97316',
    requirements: [
      { kind: 'module', id: 'firepower_1', icon: '🔴', shortLabel: 'ATK-01' },
      { kind: 'module', id: 'firepower_2', icon: '🚀', shortLabel: 'ATK-02' },
      { kind: 'stat', id: 'stat_damage_2', statLine: 'damage', requiredLevel: 2, icon: '⚔️', shortLabel: 'ST≥2' },
    ],
  },
  {
    id: 'cir_rapid_assault',
    name: 'Xung Kích Liên Thanh',
    icon: '🔫',
    formula: 'Sau Dash: Tốc bắn +60% (2.5s)',
    accentColor: '#fbbf24',
    requirements: [
      { kind: 'module', id: 'assault_2', icon: '💨', shortLabel: 'SPD-02' },
      { kind: 'stat', id: 'stat_speed_2', statLine: 'speed', requiredLevel: 2, icon: '👟', shortLabel: 'Tốc≥2' },
      { kind: 'stat', id: 'stat_multishot_1', statLine: 'multishot', requiredLevel: 1, icon: '✳️', shortLabel: 'Đạn≥1' },
    ],
  },
  {
    id: 'cir_faraday_cage',
    name: 'Lồng Faraday',
    icon: '🔋',
    formula: 'Còn Giáp: Vòng điện +25% • +30% ST',
    accentColor: '#38bdf8',
    requirements: [
      { kind: 'module', id: 'armor_2', icon: '💠', shortLabel: 'DEF-02' },
      { kind: 'module', id: 'armor_3', icon: '⚡', shortLabel: 'DEF-03' },
      { kind: 'stat', id: 'stat_shield_cd_2', statLine: 'shield_cd', requiredLevel: 2, icon: '⏱️', shortLabel: 'HồiG≥2' },
    ],
  },
  {
    id: 'cir_instant_reflex',
    name: 'Phản Ứng Tức Thời',
    icon: '💓',
    formula: 'Mất Máu → -50% hồi Giáp • +30% Tốc (2s)',
    accentColor: '#f43f5e',
    requirements: [
      { kind: 'stat', id: 'stat_hp_2', statLine: 'hp', requiredLevel: 2, icon: '❤️', shortLabel: 'Máu≥2' },
      { kind: 'stat', id: 'stat_shield_2', statLine: 'shield', requiredLevel: 2, icon: '🔷', shortLabel: 'Giáp≥2' },
    ],
  },
  {
    id: 'cir_battlefield_recycle',
    name: 'Tái Tạo Chiến Trường',
    icon: '♻️',
    formula: '20 EXP → Phóng 3 tên lửa nhỏ',
    accentColor: '#34d399',
    requirements: [
      { kind: 'stat', id: 'stat_pickup_2', statLine: 'pickup', requiredLevel: 2, icon: '✨', shortLabel: 'EXP≥2' },
      { kind: 'any_tier2_modules', minTier2Count: 2, icon: '⚙️', shortLabel: '2×Mod B2' },
    ],
  },
];

/**
 * Centralized gameplay & VFX numeric parameters for all 6 Awakenings,
 * 8 Module Breakthroughs, and 5 Synergy Circuits.
 */
export const SYNERGY_CONFIG = {
  toastDurationMs: 2200,
  floatingTextDurationMs: 950,

  awakenings: {
    ghostGunner: {
      laserWidthMultiplier: 1.5,
      snapChargeFlashDuration: 0.14,
      snapChargeColor: 0xe0f2fe,
    },
    annihilationFortress: {
      zoneDuration: 4.0,
      zoneRadiusRatio: 0.6,
      zoneDps: 38,
      zoneTickInterval: 0.25,
      zoneShrinkDuration: 0.35,
    },
    thunderRetaliation: {
      missileCount: 5,
      auraDamageMultiplier: 2.0,
    },
    vanguardCharger: {
      dashZapRadius: 4.4,
      dashZapDamage: 32,
      endBlastRadius: 4.8,
      endBlastDamage: 42,
      endBlastKnockback: 4.6,
      zapColor: 0x38bdf8,
    },
    missileStorm: {
      fireInterval: 0.5,
      miniMissileDamageRatio: 0.65,
    },
    undyingPhantom: {
      killsPerShield: 3,
    },
  },

  breakthroughs: {
    atk1Overheat: {
      widthBonusRatio: 0.25,
      miniBlastRadius: 1.45,
      miniBlastDamageRatio: 0.35,
      vfxScale: 0.45,
      maxVfxPerBeam: 6,
    },
    atk2Salvo: {
      missileCount: 8,
      cooldownReductionRatio: 0.2,
    },
    atk3Aftershock: {
      delay: 0.6,
      radiusMultiplier: 1.25,
      damageRatio: 0.5,
      /** Base damage for 50% aftershock (50% of heavy enemy HP / scales with damageMultiplier) */
      baseDamage: 65,
      shakeIntensity: 0.72,
      shakeDuration: 0.22,
      tintColor: 0xf97316,
      opacityScale: 0.78,
    },
    def1Repair: {
      killsRequired: 40,
    },
    def2Shatter: {
      pushRadius: 5.8,
      pushDistance: 4.6,
      vfxColor: 0x38bdf8,
    },
    def3Chain: {
      slowRatio: 0.25,
      slowDuration: 0.6,
      chainTargets: 2,
      chainRadius: 5.0,
      chainDamageRatio: 0.6,
    },
    spd2Ram: {
      ramDamage: 30,
      ramRadius: 1.65,
      knockbackDistance: 3.8,
    },
    spd3Siphon: {
      cooldownReductionPerExp: 0.25,
    },
  },

  circuits: {
    barrelOverload: {
      minEnemiesHit: 3,
      missileCooldownReduction: 1.5,
    },
    rapidAssault: {
      fireRateBonusRatio: 0.6,
      duration: 2.5,
    },
    faradayCage: {
      radiusBonusRatio: 0.25,
      damageBonusRatio: 0.3,
    },
    instantReflex: {
      shieldRegenCutRatio: 0.5,
      speedBonusRatio: 0.3,
      duration: 2.0,
    },
    battlefieldRecycle: {
      expCountRequired: 20,
      miniMissileCount: 3,
      miniMissileDamageRatio: 0.6,
    },
  },
} as const;
