import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { BubbleStyle } from '../../types';
import ChatVoiceBar from './ChatVoiceBar';

vi.mock('../../utils/analytics', () => ({ trackEvent: vi.fn() }));
const props = {
    id: 1, styleConfig: {voiceBarTextColor:'#443322'} as BubbleStyle,
    showVoiceText: true, setShowVoiceText: () => {}, hasVoiceTag: true,
    voiceTagText: '啷个嘛', displayContent: '', generatedVoiceText: '啷个嘛',
    generatedVoiceSubtitle: '怎么啦',
};
it('renders the same dialect badge before and after synthesis', () => {
    for (const voiceData of [undefined, {url:'blob:mock', lang:'重庆话', spokenText:'啷个嘛', originalText:'怎么啦'}]) {
        const html = renderToStaticMarkup(<ChatVoiceBar {...props} compact dialect="重庆话"
            voiceData={voiceData} extraSubtitle="怎么啦" />);
        expect(html.match(/重庆话/g)).toHaveLength(1);
        expect(html).toContain('啷个嘛');
        expect(html).toContain('怎么啦');
        expect(html).toContain('sully-voice-bar-transcript');
        expect(html).toContain('#443322');
    }
});
it('leaves ordinary speech unmarked and collapsed text private', () => {
    const html = renderToStaticMarkup(<ChatVoiceBar {...props} showVoiceText={false}/>);
    expect(html).not.toContain('sully-voice-transcript-dialect');
    expect(html).not.toContain('啷个嘛');
    expect(html).toContain('转文字');
});
