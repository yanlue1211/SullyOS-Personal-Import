import React, { useState } from 'react';
import { BUILD_LABEL } from '../../utils/buildInfo';
import { clearGroupTiming, groupReport } from '../../utils/groupChat/performance';

const snapshot = () => BUILD_LABEL + '\n' + groupReport();

export default function GroupTiming() {
    const [report, setReport] = useState('');
    const [hint, setHint] = useState('');
    const refresh = () => { const value = snapshot(); setReport(value); setHint(''); return value; };
    const copy = async () => {
        try { await navigator.clipboard.writeText(refresh()); setHint('已复制'); }
        catch { setHint('请长按下方报告全选复制'); }
    };
    return <details className="rounded-2xl bg-yellow-50 p-4 text-sm text-stone-800"
        onToggle={e => { if (e.currentTarget.open) refresh(); }}>
        <summary className="font-bold">群聊性能诊断</summary>
        <p className="my-2 text-xs">进群后自动计时，离开群聊即清空。只记录耗时和数量，不含消息内容或成员信息。</p>
        <div className="flex flex-wrap gap-2 items-center">
            <button type="button" className="rounded-xl bg-yellow-300 px-3 py-2 font-bold" onClick={copy}>复制耗时报告</button>
            <button type="button" className="p-2" onClick={refresh}>刷新</button>
            <button type="button" className="p-2" onClick={()=>{clearGroupTiming();refresh();}}>清空</button>
        </div>
        <div role="status">{hint}</div>
        <textarea aria-label="群聊耗时报告" readOnly className="mt-2 w-full rounded-xl p-2 text-xs select-text" rows={8} value={report} onFocus={e=>e.currentTarget.select()}/>
    </details>;
}
