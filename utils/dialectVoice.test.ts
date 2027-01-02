import { describe, expect, it, vi } from 'vitest';
import { selectedDialects, dialectPrompt, voiceStatusText, adaptDialectCues, dialectInput, dialectProfile, dialectSpeech, routedDialect, voiceStatus, markedDialect, dialectText, punctuate, dialects } from './dialectVoice';

describe('方言语音条',()=>{
    it('只认语音开标签中的已支持的方言，不猜普通话或其他文本',()=>{
        for(const x of dialects)expect(markedDialect('<语音 dialect="'+x+'">嗯</语音>')).toBe(x);
        expect(markedDialect('<语音 emotion="happy">啷个嘛</语音>')).toBeUndefined();
        expect(markedDialect('<语音 dialect="粤语">嗯</语音>')).toBeUndefined();
    });
    it('移除演出标签，保留口头语',()=>{
        expect(dialectText('嗯(laughs)<#0.4#>(sighs)(gasps)（抬手）哎')).toBe('嗯哎');
    });
    it('连续标点只停一次，保留时间、小数与 XML 特殊字符',()=>{
        expect(punctuate('12:30，3.14？！好&呀。')).toBe('<speak>12:30，<break time="110ms"/>3.14？！<break time="240ms"/>好&amp;呀。</speak>');
    });
    const d={enabled:true,language:'重庆话',voiceId:'f',rates:{重庆话:1.2},plusVoiceId:'p',plusRates:{重庆话:0.95}} as const;
    const plus={...d,model:'plus'} as const;
    it('武汉口音只允许千问 Plus，切换模型时不误用',()=>{
        const cfg:import('./dialectVoice').SecondVoice={...plus,languages:['武汉话','山东话'],plusRates:{武汉话:.85}};
        const input=dialectInput('你过早了冒？','武汉话',cfg);
        expect(input).toMatchObject({voice:'p',rate:.85,instruction:expect.stringMatching(/湖北话.*武汉/)});
        for(const model of [undefined,'flash','cosyFlash','cosyPlus','seed'] as const){
            expect(selectedDialects({...cfg,model})).toEqual(['山东话']);
            expect(()=>dialectInput('你好','武汉话',{...cfg,model})).toThrow('不支持');
        }
        expect(selectedDialects(cfg)).toEqual(['武汉话','山东话']);
    });
    it('旧数据保留 Flash，Plus 不借用旧 ID 或语速',()=>{
        expect(dialectProfile(d).id).toBe('f');
        expect(dialectProfile({...plus,plusVoiceId:undefined}).id).toBe('');
        expect(dialectInput('嗯','重庆话',d).rate).toBe(1.2);
        expect(dialectInput('嗯','重庆话',plus,'happy')).toMatchObject({voice:'p',rate:.95,instruction:'请讲重庆话。'});
    });
    it('拟声互转，扩展语气不出现在普通话或字幕',()=>{
        const line='[sarcastic]嗯[giggles]哎[snorts]';
        expect(adaptDialectCues(line,true)).toBe('嗯(chuckle)哎(snorts)');
        expect(adaptDialectCues(line)).toBe('嗯哎');
        expect(dialectText('哎(chuckle)(clear-throat)(coughs)')).toBe('哎');
        for(const voice of [plus,d]){
            expect(dialectInput(line,'重庆话',voice,'calm')).toMatchObject({text:'<speak>嗯哎</speak>',instruction:'请讲重庆话。'});
            expect(()=>dialectInput('[happy](laughs)','重庆话',voice)).toThrow('缺少台词');
        }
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
    it('旧单选兼容，取消全部不会从旧字段复活',()=>{
        expect(selectedDialects(d)).toEqual(['重庆话']);
        expect(selectedDialects({...d,languages:[]})).toEqual([]);
        expect(selectedDialects({...d,languages:['四川话','四川话']})).toEqual(['四川话']);
    });
    it('私聊和通话只注入已选口音，混用时只走一次主口音合成',async()=>{
        vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify({workspace:'test',key:'mock'})});
        const both: import('./dialectVoice').SecondVoice={...plus,languages:['四川话','重庆话'],plusRates:{四川话:1.15,重庆话:.95}};
        const char={secondVoice:both} as import('../types').CharacterProfile;
        const send=vi.fn(async (_url:string,_init:RequestInit)=>new Response(JSON.stringify({output:{audio:{url:'https://example.org/sample.mp3'}}})));
        vi.stubGlobal('fetch',send);
        try{
            for(const call of [false,true]){
                const prompt=dialectPrompt(char,call);
                expect(prompt).toContain('四川话、重庆话');
                expect(prompt).toContain('混用');
                expect(prompt).toContain('仅方言语音不加情绪属性');
                expect(prompt).not.toMatch(/sarcastic|可按当下语气/);
                expect(prompt).not.toContain('山东话');
            }
            expect(routedDialect('<语音 dialect="山东话">嗯</语音>',both)).toBeUndefined();
            expect(routedDialect('<语音 dialect="重庆话">嗯</语音>',both)).toBe('重庆话');
            const main=routedDialect('<语音 dialect="四川话">啷个嘛</语音>',both);
            expect(main).toBe('四川话');
            await dialectSpeech('啷个嘛',main!,both);
            expect(send).toHaveBeenCalledTimes(1);
            expect(JSON.parse(String(send.mock.calls[0][1].body)).input).toMatchObject({voice:'p',rate:1.15,instruction:'请讲四川话。'});
        }finally{vi.unstubAllGlobals();}
    });
    it('音色状态说明区分审核中、成功和失败',()=>{
        expect(voiceStatusText('DEPLOYING')).toContain('无需重复复刻');
        expect(voiceStatusText('OK')).toContain('已就绪');
        expect(voiceStatusText('UNDEPLOYED')).toContain('未通过');
    });
    it('青岛话与山东话分开选择和调速，共用同一音色',()=>{
        const cfg={...plus,plusRates:{山东话:1.05,青岛话:.9}};
        const qd=dialectInput('去哪儿','青岛话',cfg);
        expect(markedDialect('<语音 dialect="青岛话">去哪儿</语音>')).toBe('青岛话');
        expect(qd).toMatchObject({rate:.9,voice:'p'});
        expect(qd.instruction).toContain('青岛本地口音');
        expect(dialectInput('去哪儿','山东话',cfg)).toMatchObject({rate:1.05,voice:'p',instruction:'请讲山东话。'});
    });
    it('CosyVoice 只开放三种方言，独立选项不改千问',async()=>{
        const cfg: import('./dialectVoice').SecondVoice={...plus,model:'cosyPlus',languages:[...dialects],cosyPlusVoiceId:'cp'};
        expect(selectedDialects(cfg)).toEqual(['四川话','山东话','河南话']);
        cfg.cosyLanguages=['河南话','重庆话'];
        expect(selectedDialects(cfg)).toEqual(['河南话']);
        expect(selectedDialects({...cfg,model:'plus'})).toEqual(dialects);
        vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify({workspace:'test',key:'mock'})});
        try{
            const char={secondVoice:cfg} as import('../types').CharacterProfile;
            for(const call of [false,true]){
                expect(dialectPrompt(char,call)).toContain('河南话');
                expect(dialectPrompt(char,call)).not.toMatch(/青岛话|重庆话|山东话/);
            }
            expect(routedDialect('<语音 dialect="重庆话">嗯</语音>',cfg)).toBeUndefined();
            expect(routedDialect('<语音 dialect="河南话">嗯</语音>',cfg)).toBe('河南话');
            await expect(dialectSpeech('嗯','青岛话',cfg)).rejects.toThrow('不支持');
        }finally{vi.unstubAllGlobals();}
    });
    it('CosyVoice 两版音色与语速互相独立，拟声及情绪不进入朗读正文',()=>{
        const cfg={...plus,model:'cosyPlus',cosyPlusVoiceId:'cp',cosyPlusRates:{四川话:1.15}} as const;
        const flash={...cfg,model:'cosyFlash'} as const;
        expect(dialectProfile(flash).id).toBe('');
        expect(dialectProfile(cfg).model).toBe('cosyvoice-v3.5-plus');
        expect(dialectInput('[sarcastic]嗯(laughs)好嘛','四川话',cfg)).toMatchObject({text:'<speak>嗯好嘛</speak>',enable_ssml:true,instruction:'请讲四川话。',voice:'cp',rate:1.15});
        expect(dialectInput('行','山东话',{...flash,cosyFlashVoiceId:'cf'},'happy')).toMatchObject({text:'<speak>行</speak>',voice:'cf',rate:1,instruction:'请讲山东话。'});
    });
    it('CosyVoice 保留显式停顿、长短断句并忽略拟声，连续标点不叠加',()=>{
        for(const model of ['cosyPlus','cosyFlash'] as const){
            const result=dialectInput('[whispers]嗯，(sighs)等一下？！<#0.6#>12:30，3.14。哎&呀…','河南话',{model},'calm');
            expect(result.text).toBe('<speak>嗯，<break time="140ms"/>等一下？！<break time="600ms"/>12:30，<break time="140ms"/>3.14。<break time="280ms"/>哎&amp;呀…</speak>');
            expect(result.instruction).toBe('请讲河南话。');
        }
    });
    it('清嗓和咳嗽不转为演绎指令，不把控制字符读出来',()=>{
        const out=dialectInput('嗯(clear-throat)你听我说，(coughs)等会儿。','四川话',{model:'cosyPlus'},'happy');
        expect(out.text).not.toMatch(/clear-throat|coughs/);
        expect(out.instruction).toBe('请讲四川话。');
    });
});

it('方言保留括号中的日期和时刻，忽略表演提示',()=>{
 expect(dialectText('票买好了（周五晚八点）[happy]（停顿一秒）')).toBe('票买好了，周五晚八点');
});
