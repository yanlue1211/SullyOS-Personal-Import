import haloTextSpacing from '../presets/chat/silver-halo-spacing.css?raw';
// Installed whiteboxes keep their own CSS. Insert beside the stock rules so
// later personal edits retain their order. Skip edited layouts and new copies.
const haloBody = '.sully-chat-root :is(.sully-bubble-ai,.sully-bubble-user) > .select-text { font-size: inherit; line-height: inherit; }';
export function adaptHaloTextSpacing(css: string): string {
    if (!css.includes("--halo-v:") || !css.includes("100cqh") || css.includes('--halo-time-height:') || !css.includes(haloBody) ||
        !css.includes('--halo-message-gap: clamp(8px,calc(22 * var(--halo-v)),14px)') ||
        !css.includes('max(calc(90 * var(--halo-v)),calc(7.86cqw + 14px))') ||
        !css.includes('max(calc(74 * var(--halo-v)),calc(7.01cqw + 10px))') ||
        !css.includes('max(calc(78 * var(--halo-v)),calc(74 * var(--halo-u) + 14px))') ||
        !css.includes('margin-bottom: calc(40 * var(--halo-v))')) return css;
    return css.replace(haloBody, haloBody + '\n' + haloTextSpacing);
}
