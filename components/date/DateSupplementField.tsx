import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CharacterProfile } from '../../types';
import { useOS } from '../../context/OSContext';
import DateExtraEditor from './DateExtraEditor';
import DateExtraPresets from './DateExtraPresets';

/** Mount with key={char.id}; every exit flushes to the role that owned the draft. */
export default function DateSupplementField({ char }: { char: CharacterProfile }) {
    const { updateCharacter } = useOS();
    const saved = char.dateStyleConfig?.extra || '';
    const [draft, setDraft] = useState(saved);
    const [expanded, setExpanded] = useState(false);
    const pending = useRef<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const update = useRef(updateCharacter);
    update.current = updateCharacter;
    const flush = useCallback(() => {
        clearTimeout(timer.current);
        const extra = pending.current;
        if (extra === null) return;
        pending.current = null;
        update.current(char.id, previous => ({ dateStyleConfig: { ...previous.dateStyleConfig, extra } }));
    }, [char.id]);
    useEffect(() => { if (pending.current === null) setDraft(saved); }, [saved]);
    useEffect(() => {
        const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', flush);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', flush);
            flush();
        };
    }, [flush]);
    const change = (text: string) => {
        setDraft(text);
        pending.current = text;
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, 500);
    };
    return <>
        <DateExtraPresets presets={char.dateExtraPresets || []} value={draft}
            onApply={content => { change(content); flush(); }}
            onChange={dateExtraPresets => updateCharacter(char.id, { dateExtraPresets })} />
        <div className="relative">
            <textarea aria-label="自定义补充" value={draft} onChange={e => change(e.target.value)} onBlur={flush}
                placeholder="比如：多写环境互动；不要写心理活动；对话占比多一些……"
                className="w-full h-28 px-4 pt-3 pb-11 bg-slate-100 text-slate-800 placeholder:text-slate-400 rounded-xl text-sm resize-none focus:ring-1 focus:ring-primary/30 outline-none transition-all leading-relaxed" />
            <button type="button" aria-label="展开自定义补充" onClick={() => setExpanded(true)}
                className="absolute bottom-2 right-2 px-3 py-1.5 rounded-lg bg-white text-xs font-semibold text-primary shadow-sm">↗ 展开</button>
        </div>
        <p className="text-[10px] text-slate-400 mt-1">自动保存到当前角色，从下一条回复起，每次见面都会使用；清空也会保存。</p>
        {expanded && <DateExtraEditor value={draft} onChange={change} onClose={() => { flush(); setExpanded(false); }} />}
    </>;
}
