import { useEffect, useState } from 'react';
import {
    CORRECTION_REQUEST_EVENT, getCorrectionSearches, type CorrectionSearchRecord,
} from '../../utils/memoryPalace/characterCorrection';

const labels: Record<CorrectionSearchRecord['status'], string> = {
    searching: '正在核对旧记忆…',
    pending: '已找到旧记忆 · 待审核',
    unchanged: '已核对旧记忆 · 暂不纠错',
    missing: '未找到对应记忆',
    failed: '记忆核对失败',
    confirmed: '记忆纠错已确认',
    rejected: '本次纠错未采纳',
};

export function useMemoryCorrectionTraces(charId?: string) {
    const [state, setState] = useState<{ charId: string; records: CorrectionSearchRecord[] }>();
    useEffect(() => {
        if (!charId) return;
        let live = true;
        let generation = 0;
        const refresh = (event?: Event) => {
            if (event && (event as CustomEvent).detail !== charId) return;
            const request = ++generation;
            void getCorrectionSearches(charId).then(records => {
                if (live && request === generation) setState({ charId, records });
            }).catch(error => console.warn('[MemoryPalace] 读取核对记录失败', error));
        };
        refresh();
        window.addEventListener(CORRECTION_REQUEST_EVENT, refresh);
        return () => {
            live = false;
            window.removeEventListener(CORRECTION_REQUEST_EVENT, refresh);
        };
    }, [charId]);
    return state?.charId === charId ? state?.records : undefined;
}

export function MemoryCorrectionTrace({ record }: { record: CorrectionSearchRecord }) {
    return <details className="mb-2 ml-12 mr-4 max-w-[80%] text-xs opacity-80">
        <summary className="cursor-pointer py-1">🧠 {labels[record.status]}</summary>
        <div className="space-y-2 rounded-xl border border-current/10 p-2">
            <p className="break-words">搜索关键词 · {record.query}</p>
            {record.candidates.map(candidate => <div key={candidate.id}>
                <p>{new Date(candidate.createdAt).toLocaleDateString('zh-CN')}</p>
                <p className="whitespace-pre-wrap break-words">{candidate.content}</p>
            </div>)}
            {record.reason && <p className="break-words">{record.reason}</p>}
        </div>
    </details>;
}
