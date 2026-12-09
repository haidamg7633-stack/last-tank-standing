import { UI_ASSETS_MANIFEST } from '../config/assetsManifest';

export type TacticalButtonVariant = 'basic' | 'special';
export type TacticalButtonSize = 'md' | 'sm';

export interface TacticalButtonOptions {
  readonly label: string;
  readonly variant: TacticalButtonVariant;
  readonly size?: TacticalButtonSize;
  readonly keycap?: string;
  readonly dataAttr?: string;
  readonly extraClass?: string;
  readonly leadingIconHtml?: string;
  /** Render as non-interactive visual `<div>` when nested inside a clickable card `<button>` */
  readonly asDiv?: boolean;
}

/**
 * Renders the unified military-steel chamfered Tactical Button:
 * - `basic`: sky-blue angled chevron wing (`#6baae6`) for standard actions (`Tùy chỉnh`, `Quay lại`, `Tiếp tục`, `Đóng`, `Chọn`).
 * - `special`: tactical orange-red angled chevron wing (`#e5562c`) for high-impact launch (`Bắt đầu`, `Xuất kích`, `Chơi lại`)
 *   and destructive/exit actions (`Exit`, `Về Menu chính`).
 * Uses `UI_ASSETS_MANIFEST.btnChevron` from `src/config/assetsManifest.ts`.
 */
export function renderTacticalButtonHTML(options: TacticalButtonOptions): string {
  const size = options.size ?? 'md';
  const extraClass = options.extraClass ? ` ${options.extraClass}` : '';
  const dataAttr = options.dataAttr ? ` ${options.dataAttr}` : '';
  const tag = options.asDiv ? 'div' : 'button';
  const typeAttr = options.asDiv ? '' : ' type="button"';

  const iconHtml = options.leadingIconHtml
    ? `<span class="tac-btn-icon" aria-hidden="true">${options.leadingIconHtml}</span>`
    : '';
  const keycapHtml = options.keycap
    ? `<span class="tac-btn-keycap">${options.keycap}</span>`
    : '';

  return `
    <${tag} class="tac-btn tac-btn-${options.variant} tac-btn-${size}${extraClass}"${dataAttr}${typeAttr}>
      <span class="tac-btn-hover-rim" aria-hidden="true"></span>
      <span class="tac-btn-shadow" aria-hidden="true"></span>
      <span class="tac-btn-shell">
        <span class="tac-btn-body">
          <span class="tac-btn-wing" aria-hidden="true">
            <img class="tac-btn-chevron" src="${UI_ASSETS_MANIFEST.btnChevron}" alt="" decoding="async" draggable="false" />
          </span>
          <span class="tac-btn-content">
            ${iconHtml}
            <span class="tac-btn-label">${options.label}</span>
          </span>
          ${keycapHtml}
        </span>
      </span>
    </${tag}>
  `;
}
