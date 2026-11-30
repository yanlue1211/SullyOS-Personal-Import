import { describe, it, expect } from 'vitest';
import { stripEmotionTags, cleanTextForTts, parseVoiceOutput, insertSpeechBreaks, cleanVoiceMarkupForDisplay, buildMiniMaxTtsPayload, VOICE_ACTING_GUIDE, VALID_INTERJECTION_TAGS } from './minimaxTts';

describe('stripEmotionTags', () => {
  it('removes [emotion] / 【emotion】 tags anywhere, leaves prose', () => {
    expect(stripEmotionTags('[angry] 你怎么还不睡')).toBe(' 你怎么还不睡');
    expect(stripEmotionTags('喂？【calm】快去睡觉')).toBe('喂？快去睡觉');
    expect(stripEmotionTags('开头[happy]中间[sad]结尾')).toBe('开头中间结尾');
  });
  it('does not touch non-emotion brackets', () => {
    expect(stripEmotionTags('[备注] 还在')).toBe('[备注] 还在');
  });
});

describe('cleanTextForTts', () => {
  it('strips emotion tags and Chinese stage cues, keeps whitelisted sound tags', () => {
    const out = cleanTextForTts('[angry] 说话呀笨蛋(sighs)（叹气）');
    expect(out).not.toMatch(/\[angry\]/);
    expect(out).not.toContain('（叹气）');
    expect(out).toContain('(sighs)');
  });
  it('uses <语音> content (with attribute) when present', () => {
    expect(cleanTextForTts('显示文字<语音 emotion="happy">spoken (chuckle)</语音>')).toBe('spoken (chuckle)');
  });
});

describe('parseVoiceOutput', () => {
  it('extracts display, speech and a valid emotion attribute', () => {
    const r = parseVoiceOutput('外面的话<语音 emotion="sad">里面的话</语音>');
    expect(r.hasVoiceTag).toBe(true);
    expect(r.display).toBe('外面的话');
    expect(r.speech).toBe('里面的话');
    expect(r.emotion).toBe('sad');
  });
  it('drops an invalid emotion value', () => {
    expect(parseVoiceOutput('<语音 emotion="excited">嗨</语音>').emotion).toBeUndefined();
  });
  it('handles plain messages with no tag', () => {
    const r = parseVoiceOutput('就是一句话');
    expect(r.hasVoiceTag).toBe(false);
    expect(r.display).toBe('就是一句话');
  });

  // ─── 掉格式自愈 (normalizeVoiceTags 集成) ───
  it('salvages an unclosed <语音> tag (model forgot the close)', () => {
    const r = parseVoiceOutput('外面的话\n<语音 emotion="calm">うん、そのままでいい。');
    expect(r.hasVoiceTag).toBe(true);
    expect(r.display).toBe('外面的话');
    expect(r.speech).toBe('うん、そのままでいい。');
    expect(r.emotion).toBe('calm');
  });
  it('tolerates missing space before emotion attribute', () => {
    const r = parseVoiceOutput('<语音emotion="happy">hi there</语音>');
    expect(r.hasVoiceTag).toBe(true);
    expect(r.speech).toBe('hi there');
    expect(r.emotion).toBe('happy');
  });
  it('tolerates full-width quotes in the emotion attribute', () => {
    const r = parseVoiceOutput('<语音 emotion=“sad”>ごめんね</语音>');
    expect(r.hasVoiceTag).toBe(true);
    expect(r.emotion).toBe('sad');
    expect(r.speech).toBe('ごめんね');
  });
  it('tolerates spaced / cross-variant closing tags', () => {
    expect(parseVoiceOutput('<语音>你好</ 语音 >').speech).toBe('你好');
    expect(parseVoiceOutput('<语音>你好</語音>').speech).toBe('你好');
  });
  it('tolerates full-width angle brackets', () => {
    const r = parseVoiceOutput('＜语音 emotion="calm"＞落ち着いて＜/语音＞');
    expect(r.hasVoiceTag).toBe(true);
    expect(r.speech).toBe('落ち着いて');
    expect(r.emotion).toBe('calm');
  });
  it('strips an orphan closing tag instead of leaking it', () => {
    const r = parseVoiceOutput('前半句话</语音>后半句话');
    expect(r.hasVoiceTag).toBe(false);
    expect(r.display).toBe('前半句话后半句话');
  });

  // ─── <字幕> 显式翻译标签 ───
  it('extracts <字幕> as subtitle; display excludes both tags', () => {
    const r = parseVoiceOutput('随口聊一句\n<语音 emotion="calm">Take a rest, okay?</语音>\n<字幕>好好休息，好吗？</字幕>');
    expect(r.hasVoiceTag).toBe(true);
    expect(r.subtitle).toBe('好好休息，好吗？');
    expect(r.speech).toBe('Take a rest, okay?');
    expect(r.display).toBe('随口聊一句');
    expect(r.emotion).toBe('calm');
  });
  it('subtitle absent → undefined (老格式兼容)', () => {
    expect(parseVoiceOutput('<语音>hi</语音>').subtitle).toBeUndefined();
  });
  it('unclosed voice followed by subtitle → subtitle not swallowed into speech', () => {
    const r = parseVoiceOutput('<语音>Take a rest.\n<字幕>好好休息。</字幕>');
    expect(r.speech).toBe('Take a rest.');
    expect(r.subtitle).toBe('好好休息。');
  });
  it('cleanTextForTts never reads subtitle aloud', () => {
    expect(cleanTextForTts('<语音>spoken</语音><字幕>字幕文字</字幕>')).toBe('spoken');
    expect(cleanTextForTts('没有语音标签<字幕>字幕文字</字幕>')).toBe('没有语音标签');
  });
});

describe('cleanVoiceMarkupForDisplay', () => {
  it('strips <#x#> pause markers and whitelisted action tags for display', () => {
    const out = cleanVoiceMarkupForDisplay('(sighs) 唉，<#0.4#> 真是的。<#0.5#> (chuckle) 算了。');
    expect(out).not.toContain('<#');
    expect(out).not.toContain('(sighs)');
    expect(out).not.toContain('(chuckle)');
    expect(out).toContain('唉');
    expect(out).toContain('算了');
  });
  it('leaves non-whitelisted parentheses untouched', () => {
    expect(cleanVoiceMarkupForDisplay('备注(2026) 还在')).toBe('备注(2026) 还在');
  });
  it('handles empty / undefined input', () => {
    expect(cleanVoiceMarkupForDisplay('')).toBe('');
    expect(cleanVoiceMarkupForDisplay(undefined)).toBe('');
  });
});

describe('insertSpeechBreaks', () => {
  it('caps pause length at 0.6s and inserts pause markers', () => {
    const out = insertSpeechBreaks('真的吗……好吧。');
    expect(out).toMatch(/<#0\.\d+#>/);
    const maxPause = Math.max(...[...out.matchAll(/<#([\d.]+)#>/g)].map(m => parseFloat(m[1])));
    expect(maxPause).toBeLessThanOrEqual(0.6);
  });
});

describe('classic automatic and explicit pauses together', () => {
  it('preserves the original classic rhythm without manual markers', () => {
    expect(insertSpeechBreaks('你好，回来啦。')).toBe('你好，<#0.10#>回来啦。<#0.22#>');
  });

  it('honors explicit pauses around a sigh, keeping unrelated automatic pauses', () => {
    const raw = '今天真的太累了。<#0.4#>(sighs)<#0.7#>算了，不说了。';
    expect(insertSpeechBreaks(raw)).toBe('今天真的太累了。<#0.4#>(sighs)<#0.7#>算了，<#0.10#>不说了。<#0.22#>');
    expect(cleanVoiceMarkupForDisplay(raw)).toBe('今天真的太累了。算了，不说了。');
    expect(parseVoiceOutput('<语音>' + raw + '</语音>').speech).toBe(raw);
  });

  it('honors a shorter explicit pause instead of the automatic duration', () => {
    expect(insertSpeechBreaks('是吗？<#0.1#>我知道了。')).toBe('是吗？<#0.1#>我知道了。<#0.22#>');
  });

  it('does not insert automatic pauses inside punctuation next to an explicit pause', () => {
    expect(insertSpeechBreaks('我想想……<#0.8#>好吧。')).toBe('我想想……<#0.8#>好吧。<#0.22#>');
    expect(insertSpeechBreaks('真的吗？！ <#0.5#>好吧。')).toBe('真的吗？！ <#0.5#>好吧。<#0.22#>');
  });

  it('collapses adjacent manual pauses without the legacy automatic cap', () => {
    expect(insertSpeechBreaks('我知道。<#0.4#> <#1.0#>等一下。')).toBe('我知道。<#1#>等一下。<#0.22#>');
  });

  it('does not double insert around line breaks and preserves manual pauses without punctuation', () => {
    expect(insertSpeechBreaks('第一句。\n<#0.7#>\n第二句。')).toBe('第一句。\n<#0.7#>\n第二句。<#0.22#>');
    expect(insertSpeechBreaks('我<#0.3#>知道了。')).toBe('我<#0.3#>知道了。<#0.22#>');
  });
});

describe('MiniMax official Sound Tag compatibility', () => {
  it('preserves burps and sneezes through parsing and both payload versions but hides them from subtitles', () => {
    const raw = '等一下。<#0.4#>(sneezes)<#0.5#>不好意思，(burps)我继续。';
    expect(cleanTextForTts(raw)).toBe(raw);
    const parsed = parseVoiceOutput('<语音>' + raw + '</语音>');
    expect(parsed.speech).toBe(raw);
    for (const vp of [undefined, { voiceId: 'test', minimaxParamVersion: 'natural-v2' } as const]) {
      const prepared = buildMiniMaxTtsPayload(parsed.speech, vp).text;
      expect(prepared).toContain('(sneezes)<#0.5#>');
      expect(prepared).toContain('(burps)');
    }
    expect(cleanVoiceMarkupForDisplay(raw)).toBe('等一下。不好意思，我继续。');
  });
  it('still removes unsupported sound tags from TTS without changing ordinary display parentheses', () => {
    expect(cleanTextForTts('你好(whistles)(applause)(crying)再见')).toBe('你好再见');
    expect(cleanVoiceMarkupForDisplay('备注(2026)')).toBe('备注(2026)');
  });
});

describe('built-in MiniMax guide tag semantics', () => {
  it('describes every supported sound tag and preserves the personal usage guardrails', () => {
    for (const tag of VALID_INTERJECTION_TAGS) {
      expect(VOICE_ACTING_GUIDE).toContain('- (' + tag + ')：');
    }
    expect(VOICE_ACTING_GUIDE).toContain('不用于轻咳暗示、换气、强调');
    expect(VOICE_ACTING_GUIDE).toContain('日常闲聊、已有明确答案时不要插入');
    expect(VOICE_ACTING_GUIDE).toContain('不强制再停顿');
    expect(VOICE_ACTING_GUIDE).toContain('不是必须填写的字段');
    expect(VOICE_ACTING_GUIDE).toContain('禁止在 (exhale) 前使用省略号');
    expect(VOICE_ACTING_GUIDE).not.toContain('不要用省略号');
    expect(VOICE_ACTING_GUIDE).not.toContain('错误示例');
  });
});
