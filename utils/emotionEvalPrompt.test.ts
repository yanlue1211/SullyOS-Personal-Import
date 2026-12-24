import { describe, it, expect } from 'vitest';
import { buildEmotionEvalPrompt } from './emotionEvalPrompt';
import { restoreEvalPrompt } from './emotionEvalCore';

const char = { id:'a', name:'角色A', activeBuffs: [{id:'buff1', name:'tired',label:'有点累',intensity:2,description:'排练之后'}] } as any;
const user = {name:'用户'} as any;
const system = 'PERSONA / WORLD_BOOK / RECALL';
describe('natural emotion instructions, local and cloud share a single template',()=>{
    it.each([
        ['普通闲聊', ['吃了吗', '哦']],
        ['真实降温', ['哈哈哈你太好玩啦', '你怎么还这样啊', '哦']],
        ['正常吐槽', ['你这嘴还是蛮欠的哈哈哈哈']],
        ['事实纠正', ['不是昨天，是上周五']],
        ['真实分歧', ['你别替我决定了，我不同意']],
        ['严重困扰', ['今天身体不舒服，我很害怕，想找人帮忙']],
    ])('%s keeps evidence and the freedom to respond, without a behavioral checklist',(_,turns)=>{
        const messages = turns.map(content=>({role:'user',content}));
        const local = buildEmotionEvalPrompt(char,user,system,messages,true,'EXTRA_TASK');
        const template = buildEmotionEvalPrompt(char,user,'',[],false,'EXTRA_TASK');
        expect(restoreEvalPrompt(template,[{role:'system',content:system},...messages],char.name)).toBe(local);
        for(const content of turns) expect(local).toContain(content);
        expect(local).toContain('足以改变情绪底色的明显事件');
        expect(local).toContain('明显的语气转折');
        expect(local).toContain('只是弱线索，不是证明');
        expect(local).toContain('不清点问号给对方听');
        expect(local).toContain('用户提供新事实就修正原判断');
        expect(local).toContain('不强制认错、揽责、安抚、追问或继续旧话题');
        expect(local).toContain('必要时鼓励现实帮助');
        expect(local).toContain('{"changed":false}');
        expect(local).toContain('homeBehavior');
        expect(local).toContain('"id": "buff1"');
        expect(local).toContain('EXTRA_TASK');
        expect(local).not.toMatch(/镜像型|锚定型|找补机制|至少 2 个降温信号|列出3-5条|50-150字/);
    });
    it('preserves mindful and lifestyle variants with no forced mental narration length',()=>{
        const mindful = buildEmotionEvalPrompt({...char,scheduleStyle:'mindful'},user,'',[]);
        expect(mindful).toContain('不编造物理行程或身体活动');
        const life = buildEmotionEvalPrompt(char,user,'',[]);
        expect(life).toContain('不必每轮想对方');
        expect(life).toContain('没有新想法就省略');
    });
});
