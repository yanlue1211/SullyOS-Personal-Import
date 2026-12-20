/** Chromium reports an internal large-value read failure as UnknownError. It
 * can be transient. Never use this predicate to authorize a repair or deletion. */
export function isLargeValueReadError(error: unknown): boolean {
    // exportSystem wraps the original DOMException with a localized Error.
    for (let depth = 0; depth < 5 && error && typeof error === 'object'; depth++) {
        const { name, message, cause } = error as { name?: string; message?: string; cause?: unknown };
        if ((!name || name === 'UnknownError' || name === 'Error') && typeof message === 'string'
            && /^Failed to read large IndexedDB value(?: \[\d+\])?$/i.test(message)) return true;
        error = cause;
    }
    return false;
}

/** Fall back to a key-only cursor and one get at a time, without giving up the
 * readonly transaction. The caller may pause for the ZIP writer before next().
 * An unhandled get error aborts the transaction. Never treat it as an empty row. */
export function scanStoreByKey(
    source: IDBObjectStore, after: IDBValidKey | undefined,
    visit: (row: any, key: IDBValidKey, next: () => void) => void,
    finish: () => void, onError: (error: unknown) => void, acceptKey?: (key: IDBValidKey) => boolean,
) {
    const request = source.openKeyCursor(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true));
    request.onerror = () => onError(request.error);
    request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(); return; }
        const key = cursor.primaryKey;
        if (acceptKey && !acceptKey(key)) { cursor.continue(); return; }
        try {
            const get = source.get(key);
            get.onerror = () => onError(get.error);
            get.onsuccess = () => visit(get.result, key, () => cursor.continue());
        } catch (error) { onError(error); }
    };
}
