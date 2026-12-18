export const AMSG_RECALL_FENCE_KEY = 'private_recall_fence';

export function isRecallFenceCurrent(required: unknown, actual: unknown): boolean {
    const floor = typeof required === 'string' && /^\d+$/.test(required) ? Number(required) : 0;
    return floor === 0 || (typeof actual === 'number' && Number.isSafeInteger(actual) && actual >= floor);
}
