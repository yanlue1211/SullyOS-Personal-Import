import { dialogueMaxTokens, normalizeDialogueMaxTokens } from './characterApi';
import { normalizeLlmBaseUrl, isGeminiEndpoint } from './llmEndpoint';
import { resolveDialogueLlmParams } from './dialogueLlmParams';
import type { APIConfig, ActiveMsg2CharacterConfig, CharacterProfile } from '../types';

let hasCloudMcp = (_charId: string) => false;

export function registerScheduledMcpCheck(check: (charId: string) => boolean) {
  hasCloudMcp = check;
}

export function resolveScheduledSampling(
  char: Pick<CharacterProfile, 'id' | 'showThinkingChain'>,
  api: Pick<APIConfig, 'baseUrl' | 'model' | 'apiType' | 'temperature' | 'reasoningEffort' | 'maxTokens'>,
  config?: Pick<ActiveMsg2CharacterConfig, 'maxTokens'>,
) {
  const maxTokens = normalizeDialogueMaxTokens(config?.maxTokens) ?? dialogueMaxTokens(api);
  const gemini = api.apiType === 'gemini' || isGeminiEndpoint(api.baseUrl);
  const params = resolveDialogueLlmParams({
    api: {...api, maxTokens, reasoningEffort: gemini ? undefined : api.reasoningEffort,
      baseUrl:normalizeLlmBaseUrl(api.baseUrl, api.apiType)},
    thinkingActive: !gemini && !!char.showThinkingChain,
    legacyToolModeActive: hasCloudMcp(char.id),
    amsg2ToolsInjected: true,
  });
  return { model:params.model, temperature:params.temperature ?? null, maxTokens, llmExtraBody:params.extraBody ?? null };
}
