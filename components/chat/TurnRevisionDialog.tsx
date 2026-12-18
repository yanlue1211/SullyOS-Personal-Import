import { X } from '@phosphor-icons/react';
import { memoryRepairStyles } from './memoryRepairStyles';
import React, { useEffect, useRef, useState } from 'react';
import TurnRevisionPanel, { type TurnRevisionControls } from './TurnRevisionPanel';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { RevisionMode } from '../../utils/chatTurnRevision';

export default function TurnRevisionDialog({ onClose, charId: _charId, charName: _charName, ...controls }: TurnRevisionControls & { onClose: () => void; charId: string; charName: string }) {
    const dialog = useRef<HTMLDialogElement>(null), savingRef = useRef(false);
    const [saving, setSaving] = useState(false), [mode, setMode] = useState<RevisionMode>('reroll');
    const close = () => { if (!savingRef.current) onClose(); };
    useLocalBackHandler(() => { close(); return true; }, 80);
    useEffect(() => { const node = dialog.current; node?.showModal(); return () => node?.close(); }, []);
    return <dialog ref={dialog} aria-label="对话校准" className="memory-repair-root turn-revision-dialog" style={{ margin: 0, width: '100%', maxWidth: 'none', height: '100%', maxHeight: 'none', border: 0, padding: 0 }}
        onCancel={e => { e.preventDefault(); close(); }}>
        <style>{memoryRepairStyles}</style>
        <div className="memory-top">
            <button className="memory-icon-btn" type="button" onClick={close} disabled={saving} aria-label="关闭对话校准"><X size={19}/></button>
            <span className="text-[11px] tracking-[.18em] text-white/45">对话校准</span>
        </div>
        <div className="memory-repair-scroll"><main className="memory-repair-shell">
        <nav aria-label="对话校准工具" className="flex gap-1 p-1 rounded-2xl bg-white/10">
            {([['format', '修复格式'], ['reroll', '重新生成']] as const).map(([value, label]) =>
                <button key={value} type="button" disabled={saving} aria-pressed={mode === value}
                    className={`flex-1 rounded-xl min-h-11 text-sm ${mode === value ? 'bg-violet-100 text-slate-900 font-bold' : 'text-white/75'}`}
                    onClick={() => setMode(value)}>{label}</button>)}
        </nav>
        <TurnRevisionPanel key={mode} {...controls} mode={mode} onDone={onClose} setSaving={value => { savingRef.current = value; setSaving(value); }} />
        </main></div>
    </dialog>;
}
