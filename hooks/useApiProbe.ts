import { useCallback, useLayoutEffect, useRef } from 'react';

// Only the latest request for this draft may update the picker or status.
// Some transports finish even after abort(), so also guard after parsing.
export function useApiProbe(url: string, key: string, type: string, model: string, stream: boolean) {
    const pending = useRef<AbortController | null>(null);
    const cancel = useCallback(() => {
        const previous = pending.current;
        pending.current = null;
        previous?.abort();
    }, []);
    useLayoutEffect(() => cancel, [url, key, type, model, stream, cancel]);
    return useCallback(() => {
        cancel();
        const controller = new AbortController();
        pending.current = controller;
        return { signal: controller.signal, current: () => pending.current === controller };
    }, [cancel]);
}
