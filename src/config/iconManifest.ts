import {
  UPGRADE_ICONS_MANIFEST,
  type UpgradeIconAssetKey,
} from './assetsManifest';
import type { StatLineKey } from './synergyConfig';
import type {
  ModuleBranchCode,
  ModuleId,
  StatUpgradeId,
  UpgradeCardId,
  UpgradeTier,
} from '../systems/UpgradeSystem';

/**
 * Option A — Exact 11 Core Art Icons shared across the entire game:
 * - 3 Module Branch icons (`branch-atk`, `branch-def`, `branch-spd`) reused for Tier I / II / III
 * - 8 Stat Line icons (`stat-*`) reused for Tier I / II / III
 */
export type CoreIconId = UpgradeIconAssetKey;

/** Minimal inline-SVG-only UI chrome icons (not art-pack assets) */
export type UiChromeIconId =
  | 'heal-full'
  | 'any-tier2'
  | 'ui-awakening'
  | 'ui-circuit'
  | 'ui-breakthrough'
  | 'ui-skilltree'
  | 'ui-pause'
  | 'ui-sound-on'
  | 'ui-sound-off';

export type IconId = CoreIconId | UiChromeIconId;

export interface CoreIconEntry {
  readonly id: CoreIconId;
  readonly name: string;
  readonly color: string;
  /** Custom texture path sourced from `UPGRADE_ICONS_MANIFEST` in `assetsManifest.ts`, or `null` to use SVG fallback */
  readonly pngPath: string | null;
}

export const TIER_FRAME_STYLE: Record<
  UpgradeTier,
  {
    readonly roman: 'I' | 'II' | 'III';
    readonly borderColor: string;
    readonly badgeBg: string;
    readonly badgeText: string;
  }
> = {
  1: {
    roman: 'I',
    borderColor: '#94a3b8',
    badgeBg: '#334155',
    badgeText: '#e2e8f0',
  },
  2: {
    roman: 'II',
    borderColor: '#38bdf8',
    badgeBg: '#0c4a6e',
    badgeText: '#bae6fd',
  },
  3: {
    roman: 'III',
    borderColor: '#facc15',
    badgeBg: '#713f12',
    badgeText: '#fef08a',
  },
};

function makeCoreEntry(
  id: CoreIconId,
  name: string,
  color: string
): CoreIconEntry {
  return {
    id,
    name,
    color,
    pngPath: UPGRADE_ICONS_MANIFEST[id],
  };
}

/**
 * Single source of truth for the exact 11 root gameplay icons.
 * Texture paths are centrally declared in `UPGRADE_ICONS_MANIFEST` (`src/config/assetsManifest.ts`).
 */
export const ICON_MANIFEST: Record<CoreIconId, CoreIconEntry> = {
  // === 3 MODULE BRANCHES (shared across Tier I, II, III) ===
  'branch-atk': makeCoreEntry('branch-atk', 'Hỏa Lực', '#f97316'),
  'branch-def': makeCoreEntry('branch-def', 'Thiết Giáp', '#38bdf8'),
  'branch-spd': makeCoreEntry('branch-spd', 'Xung Kích', '#4ade80'),

  // === 8 STAT LINES (shared across Tier I, II, III) ===
  'stat-damage': makeCoreEntry('stat-damage', 'Sát Thương', '#f97316'),
  'stat-multishot': makeCoreEntry('stat-multishot', 'Thêm Đường Đạn', '#fb923c'),
  'stat-range': makeCoreEntry('stat-range', 'Tầm Bắn', '#facc15'),
  'stat-hp': makeCoreEntry('stat-hp', 'Máu Tối Đa', '#4ade80'),
  'stat-shield': makeCoreEntry('stat-shield', 'Giáp Ảo', '#ffffff'),
  'stat-shield-cd': makeCoreEntry('stat-shield-cd', 'Hồi Giáp', '#38bdf8'),
  'stat-speed': makeCoreEntry('stat-speed', 'Tốc Độ', '#34d399'),
  'stat-pickup': makeCoreEntry('stat-pickup', 'Hút EXP', '#2dd4bf'),
};

export const UI_CHROME_META: Record<
  UiChromeIconId,
  { readonly name: string; readonly color: string }
> = {
  'heal-full': { name: 'Sửa Chữa Toàn Phần', color: '#4ade80' },
  'any-tier2': { name: '2 Nhánh Bậc II', color: '#38bdf8' },
  'ui-awakening': { name: 'Thức Tỉnh', color: '#facc15' },
  'ui-circuit': { name: 'Mạch Cộng Hưởng', color: '#38bdf8' },
  'ui-breakthrough': { name: 'Đột Phá', color: '#facc15' },
  'ui-skilltree': { name: 'Sơ Đồ Lõi', color: '#93c5fd' },
  'ui-pause': { name: 'Tạm Dừng', color: '#e2e8f0' },
  'ui-sound-on': { name: 'Bật Tiếng', color: '#86efac' },
  'ui-sound-off': { name: 'Tắt Tiếng', color: '#fca5a5' },
};

export const BRANCH_TO_ICON_ID: Record<ModuleBranchCode, CoreIconId> = {
  atk: 'branch-atk',
  def: 'branch-def',
  spd: 'branch-spd',
};

export const STAT_LINE_TO_ICON_ID: Record<StatLineKey, CoreIconId> = {
  damage: 'stat-damage',
  multishot: 'stat-multishot',
  range: 'stat-range',
  hp: 'stat-hp',
  shield: 'stat-shield',
  shield_cd: 'stat-shield-cd',
  speed: 'stat-speed',
  pickup: 'stat-pickup',
};

export function isCoreIconId(id: IconId): id is CoreIconId {
  return id in ICON_MANIFEST;
}

export function getIconMeta(id: IconId): {
  readonly name: string;
  readonly color: string;
} {
  if (isCoreIconId(id)) {
    return ICON_MANIFEST[id];
  }
  return UI_CHROME_META[id];
}

export function getModuleBranchIconId(modId: ModuleId): CoreIconId {
  if (modId.startsWith('firepower_')) return 'branch-atk';
  if (modId.startsWith('armor_')) return 'branch-def';
  return 'branch-spd';
}

export function getModuleTier(modId: ModuleId): UpgradeTier {
  if (modId.endsWith('_3')) return 3;
  if (modId.endsWith('_2')) return 2;
  return 1;
}

export function getStatLineFromStatId(statId: StatUpgradeId): StatLineKey {
  if (statId.startsWith('stat_damage_')) return 'damage';
  if (statId.startsWith('stat_multishot_')) return 'multishot';
  if (statId.startsWith('stat_range_')) return 'range';
  if (statId.startsWith('stat_hp_')) return 'hp';
  if (statId.startsWith('stat_shield_cd_')) return 'shield_cd';
  if (statId.startsWith('stat_shield_')) return 'shield';
  if (statId.startsWith('stat_speed_')) return 'speed';
  return 'pickup';
}

export function getStatTier(statId: StatUpgradeId): UpgradeTier {
  if (statId.endsWith('_3')) return 3;
  if (statId.endsWith('_2')) return 2;
  return 1;
}

export function getIconIdForCard(cardId: UpgradeCardId): IconId {
  if (cardId === 'heal_full') {
    return 'heal-full';
  }
  if (
    cardId.startsWith('firepower_') ||
    cardId.startsWith('armor_') ||
    cardId.startsWith('assault_')
  ) {
    return getModuleBranchIconId(cardId as ModuleId);
  }
  return STAT_LINE_TO_ICON_ID[getStatLineFromStatId(cardId as StatUpgradeId)];
}

export function getTierRoman(tier: UpgradeTier): 'I' | 'II' | 'III' {
  return TIER_FRAME_STYLE[tier].roman;
}
