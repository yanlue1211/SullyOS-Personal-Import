import {it,expect} from 'vitest';
import type {APIConfig} from '../types';
import {dialogueMaxTokens,resolveDialogueApi} from './characterApi';
import {ownOutputLimit,taskMaxTokens} from './taskOutputLimit';
import {groupApi} from './groupChat/social';

const main = {baseUrl:'https://main.test',model:'a',apiKey:'k',maxTokens:16000} as APIConfig;
const slot = {baseUrl:'https://other.test',model:'b',apiKey:'b'};
it('独立配置不借主 API 的输出上限，聊天自己的继承规则不变',()=>{
    const independent=resolveDialogueApi(main,undefined,slot);
    expect(taskMaxTokens(independent,4000)).toBe(4000);
    expect(dialogueMaxTokens(independent)).toBe(16000);
    expect(taskMaxTokens(resolveDialogueApi(main,undefined,{...slot,maxTokens:1024}),4000)).toBe(1024);
    expect(taskMaxTokens(resolveDialogueApi(main,{dialogueApi:{...slot,maxTokens:1024}}),4000)).toBe(4000);
    expect(taskMaxTokens(main,4000)).toBe(16000);
    expect(taskMaxTokens(main,24000)).toBe(24000);
    expect(ownOutputLimit(slot)).toEqual({});
    expect(ownOutputLimit({maxTokens:32000})).toEqual({max_tokens:32000});
    for(const maxTokens of [0,-1,1.1,Infinity,NaN,'1234']) expect(taskMaxTokens({maxTokens},4000)).toBe(4000);
});
it('群话题总结走独立预设，导演保持主 API',()=>{
    const presets = [{id:'p',name:'summary',config:{...slot,maxTokens:2000}}] as Parameters<typeof groupApi>[1];
    const social = {summaryPreset:'p'};
    expect(taskMaxTokens(groupApi(main,presets,social,'summary'),4000)).toBe(2000);
    expect(groupApi(main,presets,social,'director')).toBe(main);
});
