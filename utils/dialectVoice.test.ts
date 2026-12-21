import { describe, expect, it } from 'vitest';
import { markedDialect, dialectText, punctuate, dialects } from './dialectVoice';

describe('方言语音条',()=>{
    it('只认语音开标签中的四种方言，不猜普通话或其他文本',()=>{
        for(const x of dialects)expect(markedDialect('<语音 dialect="'+x+'">嗯</语音>')).toBe(x);
        expect(markedDialect('<语音 emotion="happy">啷个嘛</语音>')).toBeUndefined();
        expect(markedDialect('<语音 dialect="粤语">嗯</语音>')).toBeUndefined();
    });
    it('只转换已知演出标签，保留口头语',()=>{
        expect(dialectText('嗯(laughs)<#0.4#>(sighs)(gasps)（抬手）哎')).toBe('嗯[laughing][sighing]哎');
    });
    it('连续标点只停一次，保留时间、小数与 XML 特殊字符',()=>{
        expect(punctuate('12:30，3.14？！好&呀。')).toBe('<speak>12:30，<break time="110ms"/>3.14？！<break time="240ms"/>好&amp;呀。</speak>');
    });
});
