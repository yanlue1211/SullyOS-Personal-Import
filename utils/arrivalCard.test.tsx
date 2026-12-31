import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ArrivalCard from '../components/chat/ArrivalCard';

describe('主动到访封面', () => {
    it.each(['lamb', 'puppy', 'fox'] as const)('只呈现 %s 封面，开场不进入折叠正文', theme => {
        const html = renderToStaticMarkup(<ArrivalCard name="示例" location="楼下" timestamp={new Date(2026, 0, 1, 8, 3).getTime()}
            opening={'长文'.repeat(3000)} appearance={{theme}}/>);
        expect(html).toContain('data-theme="' + theme + '"');
        expect(html).toContain('aria-expanded="false"');
        expect(html).toContain('楼下 · 08:03');
        expect(html).not.toContain('长文');
        expect(html).not.toContain('进入见面');
    });
    it('兼容缺少地点及时间的旧消息', () => {
        const html = renderToStaticMarkup(<ArrivalCard name="示例" opening="短句"/>);
        expect(html).toContain('data-theme="lamb"');
        expect(html).not.toContain('sully-arrival-card-location');
        expect(html).not.toContain('短句');
    });
});
