import postcss from 'postcss';
import { splitCssSelectors } from './cssRuleSelectors';

export const ARRIVAL_THEMES = {
    lamb: '绿色小羊',
    puppy: '蓝色小狗',
    fox: '黄色狐狸',
} as const;

export interface ArrivalAppearance {
    theme: keyof typeof ARRIVAL_THEMES;
    customCss?: string;
}

export const DEFAULT_ARRIVAL_APPEARANCE: ArrivalAppearance = { theme: 'lamb' };

export function scopeArrivalCss(css: string, scope: string): string {
    const rules = postcss.parse(css);
    rules.walkAtRules(rule => {
        if (!['media', 'supports', 'container'].includes(rule.name.toLowerCase())) {
            throw new Error('仅支持卡片样式及 @media、@supports、@container。');
        }
    });
    rules.walkRules(rule => {
        const selectors = splitCssSelectors(rule.selector);
        rule.selector = selectors.map(selector => {
            const trimmed = selector.trim();
            if (!/^\.sully-arrival-card(?:-[\w-]+)?\b/.test(trimmed)) {
                throw new Error('选择器请以 .sully-arrival-card 或其子部件类名开头。');
            }
            return scope + ' ' + trimmed;
        }).join(', ');
    });
    return rules.toString();
}
