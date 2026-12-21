import { describe, expect, it, vi } from 'vitest';
import { adaptDialectCues, dialectInput, dialectProfile, dialectSpeech, routedDialect, voiceStatus, markedDialect, dialectText, punctuate, dialects } from './dialectVoice';

describe('方言语音条',()=>{
    it('只认语音开标签中的四种方言，不猜普通话或其他文本',()=>{
        for(const x of dialects)expect(markedDialect('<语音 dialect="'+x+'">嗯</语音>')).toBe(x);
        expect(markedDialect('<语音 emotion="happy">啷个嘛</语音>')).toBeUndefined();
        expect(markedDialect('<语音 dialect="粤语">嗯</语音>')).toBeUndefined();
    });
    it('只转换已知演出标签，保留口头语',()=>{
        expect(dialectText('嗯(laughs)<#0.4#>(sighs)(gasps)（抬手）哎')).toBe('嗯[laughing][sighing][gasp]哎');
    });
    it('连续标点只停一次，保留时间、小数与 XML 特殊字符',()=>{
        expect(punctuate('12:30，3.14？！好&呀。')).toBe('<speak>12:30，<break time="110ms"/>3.14？！<break time="240ms"/>好&amp;呀。</speak>');
    });
    const d={enabled:true,language:'重庆话',voiceId:'f',rates:{重庆话:1.2},plusVoiceId:'p',plusRates:{重庆话:0.95}} as const;
    const plus={...d,model:'plus'} as const;
    it('旧数据保留 Flash，Plus 不借用旧 ID 或语速',()=>{
        expect(dialectProfile(d).id).toBe('f');
        expect(dialectProfile({...plus,plusVoiceId:undefined}).id).toBe('');
        expect(dialectInput('嗯','重庆话',d).rate).toBe(1.2);
        expect(dialectInput('嗯','重庆话',plus,'happy')).toMatchObject({voice:'p',rate:.95,instruction:'请讲重庆话。开心自然，带点笑意。'});
    });
    it('拟声互转，扩展语气不出现在普通话或字幕',()=>{
        const line='[sarcastic]嗯[giggles]哎[snorts]';
        expect(adaptDialectCues(line,true)).toBe('嗯(chuckle)哎(snorts)');
        expect(adaptDialectCues(line)).toBe('嗯哎');
        expect(dialectText('哎(chuckle)(clear-throat)(coughs)')).toBe('哎[giggles][clears throat][cough]');
        expect(dialectInput(line,'重庆话',plus,'calm').text).toBe(line);
    });
    it('每一轮独立路由，切换模型、关闭、外语、未标记和其他方言均不串用',async()=>{
        vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify({workspace:'test',key:'mock'})});
        const tag='<语音 dialect="重庆话" emotion="happy">啷个嘛</语音>';
        try {
            expect(routedDialect(tag,plus)).toBe('重庆话');
            expect(routedDialect('下一句',plus)).toBeUndefined();
            expect(routedDialect(tag,plus,'en')).toBeUndefined();
            expect(routedDialect(tag,{...plus,enabled:false})).toBeUndefined();
            expect(routedDialect(tag,{...plus,language:'四川话'})).toBeUndefined();
            expect(routedDialect(tag,{...plus,plusVoiceId:''})).toBeUndefined();
            const send=vi.fn(async (_url:string,_init:RequestInit)=>new Response(JSON.stringify({output:{audio:{url:'https://example.org/sample.mp3'},target_model:'qwen-audio-3.1-tts-flash'}})));
            vi.stubGlobal('fetch',send);
            await dialectSpeech('嗯','重庆话',plus);
            await dialectSpeech('嗯','重庆话',d);
            expect(send.mock.calls.map(c=>JSON.parse(String(c[1].body)).model)).toEqual(['qwen-audio-3.1-tts-plus','qwen-audio-3.1-tts-flash']);
            await expect(voiceStatus('f',plus)).rejects.toThrow('Plus');
        }finally{vi.unstubAllGlobals();}
    });
});
