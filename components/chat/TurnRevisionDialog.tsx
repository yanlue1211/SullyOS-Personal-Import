import WaterlineCalibrationModal from './WaterlineCalibrationModal';
import { DB } from '../../utils/db';
import type { Message } from '../../types';
import React, { useEffect, useRef, useState } from 'react';
import TurnRevisionPanel, { type TurnRevisionControls } from './TurnRevisionPanel';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { RevisionMode } from '../../utils/chatTurnRevision';

export default function TurnRevisionDialog({ onClose, charId, charName, ...controls }: TurnRevisionControls & { onClose: () => void; charId: string; charName: string }) {
    const dialog = useRef<HTMLDialogElement>(null), savingRef = useRef(false);
    const [saving, setSaving] = useState(false), [mode, setMode] = useState<RevisionMode>('reroll');
    const [calibration, setCalibration] = useState<Message[] | null>(null), [notice, setNotice] = useState('');
    const close = () => { if (!savingRef.current) onClose(); };
    useLocalBackHandler(() => { close(); return true; }, 80);
    useEffect(() => { if (!calibration) dialog.current?.showModal(); else dialog.current?.close(); return () => dialog.current?.close(); }, [!!calibration]);
    return <><dialog ref={dialog} aria-label="对话校准" className="m-auto w-[min(94vw,36rem)] max-h-[88dvh] overflow-y-auto rounded-3xl border border-white/20 bg-slate-900 p-5 text-white shadow-2xl"
        onCancel={e => { e.preventDefault(); close(); }}>
        <header className="flex items-center justify-between"><h1>对话校准</h1><button type="button" onClick={close} disabled={saving} aria-label="关闭对话校准">关闭</button></header>
        <nav className="mt-4 flex gap-4" aria-label="校准方式">
            <button type="button" disabled={saving} aria-pressed={mode === 'reroll'} onClick={() => setMode('reroll')}>重写回复</button>
            <button type="button" disabled={saving} aria-pressed={mode === 'format'} onClick={() => setMode('format')}>修复格式</button>
        </nav>
        <TurnRevisionPanel key={mode} {...controls} mode={mode} onDone={onClose} setSaving={value => { savingRef.current = value; setSaving(value); }} />
        <details className="mt-6 border-t border-white/15 pt-4"><summary>高级工具</summary>
            <button type="button" disabled={saving} className="mt-3" onClick={async () => {
                try { setCalibration(await DB.getMessagesByCharId(charId, true)); }
                catch { setNotice('读取聊天失败，请重试。'); }
            }}>手动校准记忆水位</button><p className="mt-2 text-xs opacity-70">只标记已整理范围，不生成或补写记忆。</p>
        </details>{notice && <p role="alert">{notice}</p>}
    </dialog>
    {calibration && <WaterlineCalibrationModal charId={charId} name={charName} messages={calibration} onClose={() => setCalibration(null)} onSaved={() => { setCalibration(null);setNotice('水位已更新。'); }}/>}</>;
}
