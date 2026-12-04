import { useEffect, useRef, useState } from 'react';
import type { SystemLog } from '../types';
import { serializeSystemLogsExport } from '../utils/networkRequestSource';

/** Freeze one export per click. Arriving logs must not cancel permission prompts or manual selection. */
export function useSystemLogCopy(open: boolean, logs: SystemLog[]) {
    const [state, setState] = useState<'idle' | 'pending' | 'copied' | 'manual'>('idle');
    const [text, setText] = useState('');
    const attempt = useRef(0);
    useEffect(() => {
        setState('idle'); setText('');
        return () => { attempt.current++; };
    }, [open]);
    const copy = async (container?: HTMLElement | null) => {
        const id = ++attempt.current;
        const snapshot = serializeSystemLogsExport(logs);
        setText(snapshot); setState('pending');
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                navigator.clipboard.writeText(snapshot),
                new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('clipboard timeout')), 2000); }),
            ]);
            if (id === attempt.current) setState('copied');
        } catch {
            if (id !== attempt.current) return;
            const field = document.createElement('textarea');
            field.value = snapshot;
            field.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
            (container || document.body).appendChild(field);
            try { field.select(); setState(document.execCommand('copy') ? 'copied' : 'manual'); }
            catch { setState('manual'); }
            finally { field.remove(); }
        } finally { if (timer) clearTimeout(timer); }
    };
    const manual = () => {
        attempt.current++;
        if (!text) setText(serializeSystemLogsExport(logs));
        setState('manual');
    };
    return { state, text, copy, manual };
}
