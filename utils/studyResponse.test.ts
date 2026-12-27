import { describe, expect, it } from 'vitest';
import { quizAnswerLabel, studyBody } from './studyResponse';
import { readFileSync } from 'node:fs';

describe('自习室正文', () => {
    it('保留正文和题目 JSON，忽略思考字段、混合块与未闭合思考', () => {
        expect(studyBody({ reasoning_content: '草稿', content: [
            {type:'thinking', thinking:'草稿'}, {type:'text', text:'<think>计算</think>答案<thought>尾部'},
        ]})).toBe('答案');
        expect(studyBody({ content: '<thinking>计划</thinking>{"answer":false}' })).toBe('{"answer":false}');
        expect(studyBody({content:'请解释思考过程。'})).toBe('请解释思考过程。');
    });
    it('无正文不写入，只有思考时不进入空响应的备用请求', () => {
        expect(() => studyBody({reasoning_content:'只有草稿'}, true)).toThrow('思考过程');
        expect(() => studyBody({content:'<think>草稿'}, true)).toThrow('思考过程');
        expect(() => studyBody({content:''})).toThrow('未返回正文');
        expect(studyBody({content:''}, true)).toBe('');
    });
    it('判断题只改变显示文案', () => {
        expect(quizAnswerLabel({type:'true_false'}, 'TRUE')).toBe('正确');
        expect(quizAnswerLabel({type:'true_false'}, 'false')).toBe('错误');
        expect(quizAnswerLabel({type:'true_false'})).toBe('');
        expect(quizAnswerLabel({type:'fill_blank'}, 'false')).toBe('false');
    });
    it('学习各入口不再回退到思考字段，通讯录保留原绑定类型', () => {
        const study = readFileSync('apps/StudyApp.tsx','utf8');
        expect(study).not.toMatch(/reasoning_content/);
        expect(study.match(/studyBody\(data\.choices/g)).toHaveLength(8);
        expect(readFileSync('apps/CheckPhone.tsx','utf8')).toContain("id: 'real', name: '角色'");
    });
});
