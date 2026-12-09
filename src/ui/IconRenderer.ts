import {
  getIconMeta,
  ICON_MANIFEST,
  isCoreIconId,
  TIER_FRAME_STYLE,
  type CoreIconId,
  type IconId,
} from '../config/iconManifest';
import type { UpgradeTier } from '../systems/UpgradeSystem';

const failedAssetIds = new Set<CoreIconId>();
let fallbackListenerInstalled = false;

/**
 * Cohesive minimalist sci-fi vector set (24x24 viewBox, uniform stroke-width 1.85).
 * Only 11 core gameplay silhouettes + minimal UI chrome icons — zero OS emojis.
 */
const SVG_PATHS: Record<IconId, string> = {
  // === 3 MODULE BRANCHES ===
  // Hỏa Lực: blazing tactical cannon reticle / energy flame burst
  'branch-atk': `
    <polygon points="12,2.8 15.2,9.2 21.2,12 15.2,14.8 12,21.2 8.8,14.8 2.8,12 8.8,9.2" />
    <circle cx="12" cy="12" r="2.5" />
  `,
  // Thiết Giáp: reinforced hexagonal armor shield crest
  'branch-def': `
    <path d="M12 3L19.4 6.2V12.2C19.4 16.6 16.2 19.7 12 21.2C7.8 19.7 4.6 16.6 4.6 12.2V6.2L12 3Z" />
    <path d="M12 7.2L16 8.9V12.2C16 14.7 14.2 16.5 12 17.5C9.8 16.5 8 14.7 8 12.2V8.9L12 7.2Z" opacity="0.7" />
  `,
  // Xung Kích: high-velocity twin chevron lightning thruster
  'branch-spd': `
    <polyline points="4.5,6.5 10.5,12 4.5,17.5" />
    <polyline points="11,6.5 17,12 11,17.5" />
    <line x1="17" y1="12" x2="21" y2="12" stroke-width="2.1" />
  `,

  // === 8 STAT LINES ===
  // Sát Thương: sharp crossed spear / diamond impact
  'stat-damage': `
    <line x1="5" y1="19" x2="19" y2="5" stroke-width="2" />
    <polyline points="13,5 19,5 19,11" />
    <line x1="5" y1="5" x2="19" y2="19" opacity="0.65" />
  `,
  // Thêm Đường Đạn: triple diverging projectile arrows
  'stat-multishot': `
    <path d="M4 12H19.5M16 8.8L19.8 12L16 15.2" />
    <path d="M5.5 6.8L17 4.5M14 3.2L17.4 4.5L15 7" />
    <path d="M5.5 17.2L17 19.5M14 20.8L17.4 19.5L15 17" />
  `,
  // Tầm Bắn: precision tactical radar scope
  'stat-range': `
    <circle cx="12" cy="12" r="7.5" />
    <circle cx="12" cy="12" r="2.8" />
    <line x1="12" y1="2" x2="12" y2="5.5" />
    <line x1="12" y1="18.5" x2="12" y2="22" />
    <line x1="2" y1="12" x2="5.5" y2="12" />
    <line x1="18.5" y1="12" x2="22" y2="12" />
  `,
  // Máu Tối Đa: armored med-cross
  'stat-hp': `
    <path d="M9.2 4.5H14.8V9.2H19.5V14.8H14.8V19.5H9.2V14.8H4.5V9.2H9.2V4.5Z" />
  `,
  // Giáp Ảo: hexagonal holographic barrier cell (pure crisp white to match icon pack)
  'stat-shield': `
    <polygon points="12,3 19.4,7.3 19.4,16.7 12,21 4.6,16.7 4.6,7.3" stroke="#ffffff" stroke-width="2.1" />
    <circle cx="12" cy="12" r="2.6" fill="#ffffff" stroke="#ffffff" />
  `,
  // Hồi Giáp: circular recharge arrows around mini shield
  'stat-shield-cd': `
    <path d="M19.5 11.5A7.5 7.5 0 1 1 16.8 6.2" />
    <polyline points="17.2,2.8 17.4,6.8 13.5,6.6" />
    <circle cx="12" cy="12" r="2.5" />
  `,
  // Tốc Độ: wind-stream forward arrow
  'stat-speed': `
    <line x1="3" y1="8.5" x2="11" y2="8.5" />
    <line x1="2" y1="12" x2="15" y2="12" />
    <line x1="4" y1="15.5" x2="11" y2="15.5" />
    <polyline points="13.5,6 20.5,12 13.5,18" />
  `,
  // Hút EXP: U-magnet attracting energy diamond
  'stat-pickup': `
    <path d="M6.5 5.5V12.5A5.5 5.5 0 0 0 17.5 12.5V5.5" />
    <line x1="4.8" y1="5.5" x2="8.2" y2="5.5" stroke-width="2.3" />
    <line x1="15.8" y1="5.5" x2="19.2" y2="5.5" stroke-width="2.3" />
    <polygon points="12,5 13.8,7.4 12,9.8 10.2,7.4" />
  `,

  // === MINIMAL UI CHROME ===
  'heal-full': `
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <line x1="12" y1="8" x2="12" y2="16" stroke-width="2.2" />
    <line x1="8" y1="12" x2="16" y2="12" stroke-width="2.2" />
  `,
  'any-tier2': `
    <polygon points="7.5,4.5 12,7 12,12 7.5,14.5 3,12 3,7" />
    <polygon points="16.5,9.5 21,12 21,17 16.5,19.5 12,17 12,12" />
  `,
  'ui-awakening': `
    <path d="M4 17.5L5.8 8L10 12L12 6.5L14 12L18.2 8L20 17.5H4Z" />
    <line x1="4.5" y1="20" x2="19.5" y2="20" />
  `,
  'ui-circuit': `
    <polyline points="13.5,3 6.5,13 12,13 10.5,21 17.5,11 12,11" />
  `,
  'ui-breakthrough': `
    <polygon points="12,3 14.7,8.8 21,9.6 16.4,14 17.6,20.2 12,17.2 6.4,20.2 7.6,14 3,9.6 9.3,8.8" />
  `,
  'ui-skilltree': `
    <circle cx="12" cy="5.5" r="2.2" />
    <circle cx="6" cy="18" r="2.2" />
    <circle cx="18" cy="18" r="2.2" />
    <path d="M12 7.7V12M12 12H6V15.8M12 12H18V15.8" />
  `,
  'ui-pause': `
    <rect x="6" y="4.5" width="4" height="15" rx="1" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" />
  `,
  'ui-sound-on': `
    <polygon points="4,9.5 8.5,9.5 13.5,5.5 13.5,18.5 8.5,14.5 4,14.5" />
    <path d="M16.5 8.8A4.8 4.8 0 0 1 16.5 15.2" />
    <path d="M19 6.2A8.2 8.2 0 0 1 19 17.8" />
  `,
  'ui-sound-off': `
    <polygon points="4,9.5 8.5,9.5 13.5,5.5 13.5,18.5 8.5,14.5 4,14.5" />
    <line x1="16.5" y1="9" x2="21" y2="15" />
    <line x1="21" y1="9" x2="16.5" y2="15" />
  `,
};

export interface RenderIconOptions {
  size?: number;
  color?: string;
  className?: string;
  title?: string;
}

export interface FramedIconOptions {
  tier?: UpgradeTier | null;
  customBadge?: string;
  boxSize?: number;
  iconSize?: number;
  color?: string;
  extraClass?: string;
  title?: string;
}

/**
 * Renders one of the 11 core upgrade/stat icons using `<img>` paths declared in
 * `UPGRADE_ICONS_MANIFEST` (`src/config/assetsManifest.ts`), falling back seamlessly
 * to our minimalist sci-fi SVG vector if an asset path is `null` or fails to load.
 */
export function renderIconHTML(
  id: IconId,
  options: RenderIconOptions = {}
): string {
  const meta = getIconMeta(id);
  const size = options.size ?? 24;
  const color = options.color ?? meta.color;
  const extraClass = options.className ? ` ${options.className}` : '';
  const titleAttr = options.title ? ` title="${escapeAttr(options.title)}"` : '';

  if (isCoreIconId(id)) {
    const entry = ICON_MANIFEST[id];
    if (entry.pngPath && !failedAssetIds.has(id)) {
      ensureFallbackErrorListener();
      return `<span class="game-icon has-custom-art${extraClass}" data-icon-id="${id}" style="--icon-size:${size}px;--icon-color:${color}"${titleAttr}><img class="game-icon-img is-loaded" data-fallback-icon="${id}" src="${entry.pngPath}" alt="${escapeAttr(entry.name)}" decoding="async" draggable="false" /></span>`;
    }
  }

  return `<span class="game-icon${extraClass}" data-icon-id="${id}" style="--icon-size:${size}px;--icon-color:${color}"${titleAttr}>${buildInlineSvgHTML(id)}</span>`;
}

/**
 * Renders a tier-framed icon box using the Option A convention:
 * - Frame border reflects rarity tier (I: gray #94a3b8, II: blue #38bdf8, III: gold #facc15)
 * - Bottom-right micro Roman numeral badge (`I`, `II`, `III`) or custom badge (`≥II`, `×2`)
 */
export function renderFramedIconHTML(
  id: IconId,
  options: FramedIconOptions = {}
): string {
  const tier = options.tier ?? null;
  const tierStyle = tier ? TIER_FRAME_STYLE[tier] : null;
  const boxSize = options.boxSize ?? 36;
  const iconSize = options.iconSize ?? Math.round(boxSize * 0.58);
  const badgeText = options.customBadge ?? tierStyle?.roman ?? '';
  const borderColor = tierStyle?.borderColor ?? 'rgba(148, 163, 184, 0.42)';
  const badgeBg = tierStyle?.badgeBg ?? '#334155';
  const badgeColor = tierStyle?.badgeText ?? '#e2e8f0';
  const extraClass = options.extraClass ? ` ${options.extraClass}` : '';
  const tierClass = tier ? ` is-frame-t${tier}` : '';
  const titleAttr = options.title ? ` title="${escapeAttr(options.title)}"` : '';

  const badgeHtml = badgeText
    ? `<span class="gi-tier-badge" style="--gi-badge-bg:${badgeBg};--gi-badge-color:${badgeColor}">${badgeText}</span>`
    : '';

  return `
    <span class="gi-frame${tierClass}${extraClass}" style="--gi-box:${boxSize}px;--gi-border:${borderColor}"${titleAttr}>
      ${renderIconHTML(id, { size: iconSize, color: options.color })}
      ${badgeHtml}
    </span>
  `;
}

/**
 * Renders a composite twin-frame badge for an Awakening Class by combining two root branch icons
 * with their Roman tier badges (`[Primary Branch III] + [Secondary Branch II]`) — zero custom Awakening icon files needed.
 */
export function renderAwakeningTwinBadgeHTML(
  primaryIcon: CoreIconId,
  secondaryIcon: CoreIconId,
  options: {
    boxSize?: number;
    accentColor?: string;
    primaryMet?: boolean;
    secondaryMet?: boolean;
    extraClass?: string;
  } = {}
): string {
  const boxSize = options.boxSize ?? 30;
  const accent = options.accentColor ?? '#facc15';
  const extraClass = options.extraClass ? ` ${options.extraClass}` : '';
  const priDim = options.primaryMet === false ? ' is-unmet' : '';
  const secDim = options.secondaryMet === false ? ' is-unmet' : '';

  return `
    <span class="gi-twin-frame${extraClass}" style="--gi-twin-accent:${accent}">
      ${renderFramedIconHTML(primaryIcon, {
        tier: 3,
        boxSize,
        extraClass: `gi-twin-half${priDim}`,
      })}
      <span class="gi-twin-plus">+</span>
      ${renderFramedIconHTML(secondaryIcon, {
        tier: 2,
        boxSize,
        extraClass: `gi-twin-half${secDim}`,
      })}
    </span>
  `;
}

function buildInlineSvgHTML(id: IconId): string {
  const svgBody = SVG_PATHS[id] ?? SVG_PATHS['ui-circuit'];
  return `<svg class="game-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgBody}</svg>`;
}

/**
 * Capture-phase image error fallback: if any declared icon file fails to load at runtime,
 * automatically swaps it back to its crisp inline SVG vector with zero broken-image glyphs.
 */
function ensureFallbackErrorListener(): void {
  if (fallbackListenerInstalled || typeof window === 'undefined') {
    return;
  }
  fallbackListenerInstalled = true;

  window.addEventListener(
    'error',
    (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) {
        return;
      }
      const iconId = target.dataset.fallbackIcon as IconId | undefined;
      if (!iconId || !isCoreIconId(iconId)) {
        return;
      }
      failedAssetIds.add(iconId);
      const wrapper = target.closest<HTMLElement>('.game-icon');
      if (wrapper) {
        wrapper.classList.remove('has-custom-art');
        wrapper.innerHTML = buildInlineSvgHTML(iconId);
      }
    },
    true
  );
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
