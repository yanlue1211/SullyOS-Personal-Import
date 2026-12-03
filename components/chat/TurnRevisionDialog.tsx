import React, { useEffect, useRef, useState } from 'react';
import TurnRevisionPanel, { type TurnRevisionControls } from './TurnRevisionPanel';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { RevisionMode } from '../../utils/chatTurnRevision';

export default function TurnRevisionDialog({ onClose, ...controls }: TurnRevisionControls & { onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null), savingRef = useRef(false);
    const [saving, setSaving] = useState(false), [mode, setMode] = useState<RevisionMode>('reroll');
    const close = () => { if (!savingRef.current) onClose(); };
    useLocalBackHandler(() => { close(); return true; }, 80);
    useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close(); }, []);
    return <dialog ref={dialog} aria-label="对话校准" className="m-auto w-[min(94vw,36rem)] max-h-[88dvh] overflow-y-auto rounded-3xl border border-white/20 bg-slate-900 p-5 text-white shadow-2xl"
        onCancel={e => { e.preventDefault(); close(); }}>
        <header className="flex items-center justify-between"><h1>对话校准</h1><button type="button" onClick={close} disabled={saving} aria-label="关闭对话校准">关闭</button></header>
        <nav className="mt-4 flex gap-4" aria-label="校准方式">
            <button type="button" disabled={saving} aria-pressed={mode === 'reroll'} onClick={() => setMode('reroll')}>重写回复</button>
            <button type="button" disabled={saving} aria-pressed={mode === 'format'} onClick={() => setMode('format')}>修复格式</button>
        </nav>
        <TurnRevisionPanel key={mode} {...controls} mode={mode} onDone={onClose} setSaving={value => { savingRef.current = value; setSaving(value); }} />
    </dialog>;
}
