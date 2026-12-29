import { withReasoningEffort } from './reasoningEffort';
import type { APIConfig, CharacterProfile } from '../types';
import { resolveBlobRefsInRequestBody } from './apiBlobRefs';
import { dialogueMaxTokens, resolveDialogueApi } from './characterApi';
import { extractContent, safeResponseJson } from './safeApi';
import type { ApiMessage } from './datePrompts';

export async function requestDateReply(
    apiConfig: APIConfig,
    messages: ApiMessage[],
    temperature: number,
    speaker?: CharacterProfile,
    signal?: AbortSignal,
): Promise<string> {
    const dialogueApi = resolveDialogueApi(apiConfig, speaker);
    const body = await resolveBlobRefsInRequestBody(JSON.stringify(withReasoningEffort({
        model: dialogueApi.model,
        messages,
        temperature,
        max_tokens: dialogueMaxTokens(dialogueApi),
        stream: dialogueApi.stream ?? false,
    }, dialogueApi)));
    const response = await fetch(`${dialogueApi.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dialogueApi.apiKey}` },
        body,
        signal,
    });
    if (!response.ok) throw new Error(`API Error ${response.status}`);
    const content = extractContent(await safeResponseJson(response));
    if (!content) throw new Error('模型返回了空回复，请重试或检查渠道/模型设置');
    return content;
}
