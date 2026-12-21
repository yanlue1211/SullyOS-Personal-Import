import { safeResponseJson } from './safeApi';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit, MIN_FIXED_OUTPUT_TOKENS, readFinishReason } from './outputLimit';

// Keep fixed-limit handling local until the shared API supports it.
export async function readHomeFixedResponse(response: Response) {
    const data = await safeResponseJson(response);
    if (isEmptyCompletionAtOutputLimit(data)) {
        throw createOutputLimitError({
            finishReason: readFinishReason(data),
            maxTokens: MIN_FIXED_OUTPUT_TOKENS,
            fixed: true,
        });
    }
    return data;
}
