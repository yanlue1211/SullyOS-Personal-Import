import {it,expect} from 'vitest';
import {buildPromptBreakdown,captureApiRequestOnce} from './apiCallLog';
it('long relation fields with headings stay in the relationship statistics section',()=>{const content='### 人物关系网 · 个人关系资料\nA 对 B：正文\n### 用户原文标题\n段落\n[人物关系网分区结束]\n\n### 记忆系统\n记忆正文';const blocks=buildPromptBreakdown({messages:[{role:'system',content}]})!;expect(blocks.some(b=>b.label.includes('人物关系网')&&b.chars>50)).toBe(true);expect(blocks.some(b=>b.label==='用户原文标题')).toBe(false);});
