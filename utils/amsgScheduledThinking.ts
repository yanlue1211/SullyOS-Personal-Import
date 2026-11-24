import { dialogueMaxTokens, normalizeDialogueMaxTokens } from './characterApi';
import { isAnthropicEndpoint, isGeminiEndpoint } from './llmEndpoint';
import { shouldSendThinkingParams } from './thinkingGate';
import type { APIConfig, ActiveMsg2CharacterConfig, CharacterProfile } from '../types';

let hasCloudMcp = (_charId: string) => false;

export function registerScheduledMcpCheck(check: (charId: string) => boolean) {
  hasCloudMcp = check;
}

export function resolveScheduledSampling(
  char: Pick<CharacterProfile, 'id' | 'showThinkingChain'>,
  api: Pick<APIConfig, 'baseUrl' | 'model' | 'apiType' | 'temperature' | 'maxTokens'>,
  config?: Pick<ActiveMsg2CharacterConfig, 'maxTokens'>,
) {
  const maxTokens = normalizeDialogueMaxTokens(config?.maxTokens) ?? dialogueMaxTokens(api);
  const enabled = maxTokens > 1024 && api.apiType !== 'gemini' && !isGeminiEndpoint(api.baseUrl)
    && shouldSendThinkingParams({
      thinkingActive: !!char.showThinkingChain,
      legacyToolModeActive: hasCloudMcp(char.id),
      // These tasks can acquire native schedule tools after the task was created.
      amsg2ToolsInjected: true,
      model: api.model,
    });
  if (!enabled) return { model: api.model, temperature: api.temperature ?? 0.85, maxTokens, llmExtraBody: null };
  const thinking = { type: 'enabled', budget_tokens: Math.min(4000, maxTokens - 1) };
  const model = api.apiType !== 'anthropic' && !isAnthropicEndpoint(api.baseUrl)
    && /^claude-/i.test(api.model) && !/-thinking$/i.test(api.model) ? `${api.model}-thinking` : api.model;
  return { model, temperature: null, maxTokens, llmExtraBody: { thinking, reasoning_effort: 'medium', extra_body: { thinking } } };
}
