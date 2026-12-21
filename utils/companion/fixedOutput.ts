import { safeFetchJson } from '../safeApi';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit, readFinishReason, readRequestMaxTokens } from '../outputLimit';

// Check after safeFetchJson resolves so an exhausted budget never triggers a retry.
export async function fetchCompanionFixedJson(...args: Parameters<typeof safeFetchJson>) {
  const result = await safeFetchJson(...args);
  if (isEmptyCompletionAtOutputLimit(result)) {
    throw createOutputLimitError({
      fixed: true,
      finishReason: readFinishReason(result),
      maxTokens: readRequestMaxTokens(args[1].body),
    });
  }
  return result;
}
