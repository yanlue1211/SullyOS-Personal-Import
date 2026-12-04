import { X } from '@phosphor-icons/react';
import { memoryRepairStyles } from './memoryRepairStyles';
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
    return <><dialog ref={dialog} aria-label="对话校准" className="memory-repair-root turn-revision-dialog" style={{ margin: 0, width: '100%', maxWidth: 'none', height: '100%', maxHeight: 'none', border: 0, padding: 0 }}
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
        <details className="mt-6 border-t border-white/15 pt-4"><summary>高级工具</summary>
            <button type="button" disabled={saving} className="mt-3" onClick={async () => {
                try { setCalibration(await DB.getMessagesByCharId(charId, true)); }
                catch { setNotice('读取聊天失败，请重试。'); }
            }}>手动校准记忆水位</button><p className="mt-2 text-xs opacity-70">只标记已整理范围，不生成或补写记忆。</p>
        </details>{notice && <p role="alert">{notice}</p>}
        </main></div>
    </dialog>
    {calibration && <WaterlineCalibrationModal charId={charId} name={charName} messages={calibration} onClose={() => setCalibration(null)} onSaved={() => { setCalibration(null);setNotice('水位已更新。'); }}/>}</>;
}
