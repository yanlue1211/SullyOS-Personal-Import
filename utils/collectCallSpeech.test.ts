import { expect, it } from 'vitest';
import { collectCallSpeech } from './collectCallSpeech';
import { normalizeVoiceTags } from './sanitize';
import { cleanTextForTts } from './minimaxTts';
import { stripCallNarration } from '../features/personal/chatMedia/callFormat';
it('reads every paragraph in the spoken track of phone and video calls', () => {
    for (const extra of ['', '<旁白>看向镜头</旁白>']) {
        const raw = '译文一<语音 emotion="happy">第一段。</语音>' + extra + '\n\n译文二<语音>第二段？</语音>';
        const spoken = collectCallSpeech(normalizeVoiceTags(stripCallNarration(raw)));
        expect(cleanTextForTts('<语音>' + spoken + '</语音>')).toBe('第一段。 第二段？');
    }
    expect(collectCallSpeech('<语音>先说</语音><语音>再说</语音>')).toBe('先说，再说');
    expect(cleanTextForTts('第一段。\n\n第二段？')).toBe('第一段。 第二段？');
});
