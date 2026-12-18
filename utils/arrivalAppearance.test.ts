import { describe, expect, it } from 'vitest';
import { ARRIVAL_THEMES, scopeArrivalCss } from './arrivalAppearance';

describe('主动来访卡片装扮', () => {
    it('提供三款主题并限定逗号列表和媒体查询中的选择器', () => {
        expect(Object.values(ARRIVAL_THEMES)).toEqual(['绿色小羊', '蓝色小狗', '黄色狐狸']);
        const css = '@media (max-width: 400px) { .sully-arrival-card-title, .sully-arrival-card-body { font-size: 16px } }';
        expect(scopeArrivalCss(css, '[data-arrival-scope="preview"]')).toContain(
            '[data-arrival-scope="preview"] .sully-arrival-card-title, [data-arrival-scope="preview"] .sully-arrival-card-body',
        );
    });

    it('拒绝应用级选择器、外部样式导入和损坏的规则', () => {
        for (const css of ['.sully-arrival-card, body {}', '@import "other.css";', '.sully-arrival-card {']) {
            expect(() => scopeArrivalCss(css, '.preview')).toThrow();
        }
    });
});
