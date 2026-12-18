import { expect, it } from 'vitest';
import type { ApiPreset } from '../types';
import { apiPresetDisplayGroup, matchesApiPreset } from './apiPresetDisplayGroup';
const preset=(model:string,group?:string):ApiPreset=>({id:'x',name:'渠道A',group,config:{model,baseUrl:'https://example.invalid',apiKey:'fake'}});
it.each([['anthropic/claude-sonnet-4','Claude'],['gemini-4-argon','Gemini'],['openai/gpt-6','GPT'],['o3-mini','GPT'],['deepseek-v3','DeepSeek'],['custom-model','其他']])('groups %s as %s',(model,group)=>expect(apiPresetDisplayGroup(preset(model))).toBe(group));
it('preserves manually named groups and searches without writing presets',()=>{const value=preset('claude-sonnet','备用');expect(apiPresetDisplayGroup(value)).toBe('备用');expect(matchesApiPreset(value,'SONNET')).toBe(true);expect(matchesApiPreset(value,'渠道')).toBe(true);expect(matchesApiPreset(value,'gemini')).toBe(false);expect(value.group).toBe('备用');});
