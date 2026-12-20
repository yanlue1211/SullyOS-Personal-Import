import { parse } from 'postcss';
import halo from '../presets/chat/silver-halo-backdrop.generated.json';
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

// Adapt stock artwork at render time only. Keep the personal composer rules.
export function resolveHaloDisplayCss(css: string): string {
    const spaced = adaptHaloTextSpacing(css);
    if (!spaced.includes('--halo-v:') || !spaced.includes('100cqh')) return spaced;
    try {
        const root = parse(spaced);
        // Only the original Silver Halo design scale uses this denominator.
        // Do not freeze authored layout heights or unrelated container units.
        root.walkDecls('--halo-v', decl => {
            decl.value = decl.value.replace(/\b100cqh(?=\s*\/\s*1670\b)/g, 'var(--sully-halo-height, 100cqh)');
        });
        // Only prepaint the original gradients. Keep the vector lines
        // between them sharp, including any custom --halo-orbits.
        root.walkDecls('background', decl => {
            if (decl.parent?.type !== 'rule' || decl.parent.selector.trim() !== '.sully-chat-root' ||
                !decl.value.includes('var(--halo-orbits)') || decl.value.replace(/\s+/g, ' ') !== halo.stack) return;
            const size = ' top center / 100% max(100%, var(--sully-halo-height, 100%)) no-repeat';
            decl.value = 'url("' + halo.front + '")' + size + ', var(--halo-orbits)' + size +
                ', url("' + halo.back + '")' + size + ' #eae9f2';
        });
        return root.toString();
    } catch {
        return spaced;
    }
}
