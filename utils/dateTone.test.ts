import { describe, expect, it } from 'vitest';
import { buildDateExperienceBlock } from './dateTone';
import { buildDateActionChoicesPrompt, extractDateActionChoices, getDateActionChoices } from './dateActionChoices';
import { buildCloudArrivalOpeningGuide } from './datePrompts';

describe('meeting experience prompts', () => {
 it('keeps defaults empty and scene text stable across repeated requests', () => {
  expect(buildDateExperienceBlock()).toBe('');
  const config = {sceneSeed:'窗边一起挑电影',tone:'daily_warm' as const};
  expect(buildDateExperienceBlock(config)).toBe(buildDateExperienceBlock(config));
  expect(buildDateExperienceBlock(config)).toContain('窗边一起挑电影');
  expect(buildDateExperienceBlock(config)).toContain('松弛日常');
 });
 it('keeps action suggestions optional and out of character prose', () => {
  expect(buildDateActionChoicesPrompt()).toBe('');
  expect(buildDateActionChoicesPrompt(true)).not.toContain('10～60');
  const result = extractDateActionChoices('[normal] "你好"\n⟦ACTIONS⟧\ndaily｜要不要一起看电影？\n⟦/ACTIONS⟧');
  expect(result.body).toBe('[normal] "你好"');
  expect(result.choices).toEqual([{kind:'daily',text:'要不要一起看电影？'}]);
 });
 it('hides suggestions after their source reply is edited', () => {
  const message = {role:'assistant',content:'原回复',metadata:{dateActionChoicesSource:'原回复',dateActionChoices:[{kind:'daily',text:'一起看电影'}]}} as any;
  expect(getDateActionChoices([message])).toHaveLength(1);
  expect(getDateActionChoices([{...message,content:'改过的回复'}])).toHaveLength(0);
 });
 it('shares chosen tone with cloud opening while keeping action suggestions and reply minimum separate', () => {
  const guide = buildCloudArrivalOpeningGuide({name:'角色',dateStyleConfig:{tone:'direct_affection',minReplyChars:999,actionChoicesEnabled:true}} as any,{name:'用户'} as any);
  expect(guide).toContain('直球偏爱');
  expect(guide).not.toContain('ACTIONS');
  expect(guide).not.toContain('999');
  expect(guide).toContain('120–220');
 });
});
