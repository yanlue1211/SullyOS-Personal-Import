import { afterEach, describe, expect, it } from 'vitest';
import { registerScheduledMcpCheck, resolveScheduledSampling } from './amsgScheduledThinking';

const char = { id: 'char', showThinkingChain: true };
const api = { baseUrl: 'https://compatible.example/v1', model: 'claude-test', maxTokens: 8000, temperature: 0.6 };

afterEach(() => registerScheduledMcpCheck(() => false));

describe('scheduled thinking', () => {
  it('requests thinking without temperature and observes the existing scheduled token override', () => {
    expect(resolveScheduledSampling(char, api, { maxTokens: 2048 })).toMatchObject({
      model: 'claude-test-thinking', maxTokens: 2048, temperature: null,
      llmExtraBody: { thinking: { type: 'enabled', budget_tokens: 2047 } },
    });
    expect(resolveScheduledSampling(char, { ...api, apiType: 'anthropic' }).model).toBe('claude-test');
  });

  it('clears thinking on regular replies, small budgets, Gemini and MCP tool mode', () => {
    expect(resolveScheduledSampling({ ...char, showThinkingChain: false }, api)).toMatchObject({
      model: api.model, temperature: 0.6, llmExtraBody: null,
    });
    expect(resolveScheduledSampling(char, api, { maxTokens: 1024 }).llmExtraBody).toBeNull();
    expect(resolveScheduledSampling(char, { ...api, model: 'google/gemini-test' }).llmExtraBody).toBeNull();
    registerScheduledMcpCheck(id => id === char.id);
    expect(resolveScheduledSampling(char, api).llmExtraBody).toBeNull();
  });
});
