import React from 'react';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import type { MemoryNode } from '../../utils/memoryPalace/types';
import MemoryResultCard from './MemoryResultCard';

export type Decision = 'accept' | 'retry' | 'cancel';

export default function ExtractionReview({ name, count, nodes, unpins, corrections, userName, finish }: {
    name: string; count: number; nodes: MemoryNode[]; unpins: number; corrections: string[];
    userName?: string; finish: (decision: Decision) => void;
}) {
    useModalOpenMarker(true);
    return <div className="relative flex flex-col overflow-hidden" style={{maxHeight:'82dvh', overflowWrap:'anywhere'}}>
        <style>{`
            .memory-review::backdrop { background:rgba(15,23,42,.55) }
            @media (max-height:480px) {
                .memory-review .review-heading { padding:8px 16px }
                .memory-review .review-heading > div { display:none }
            }
        `}</style>
        <div
            className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none"
            style={{ background: 'linear-gradient(90deg, transparent, #6366f1, #a5b4fc, #6366f1, transparent)' }}
        />
        <div className="review-heading px-6 pt-7 pb-4 text-center">
            <div
                className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3"
                style={{
                    background: 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(129,140,248,0.06))',
                    border: '1px solid rgba(99,102,241,0.15)',
                }}
            >
                <span style={{ fontSize: 26 }}>🗂️</span>
            </div>
            <div className="text-[10px] tracking-[0.25em] uppercase font-semibold" style={{ color: '#6366f1' }}>Memory Palace</div>
            <p className="text-[17px] font-bold mt-1" style={{ color: '#0f172a' }}>记忆整理确认</p>
            <p className="text-[11px] text-slate-400 mt-1 truncate">{name} · {count} 条聊天 · 待核对 {nodes.length} 条</p>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pb-4 space-y-2 no-scrollbar" style={{overscrollBehavior:'contain', outline:'none'}}>
            {nodes.map((memory,i) => <MemoryResultCard key={i} memory={memory} userName={userName} />)}
            {!nodes.length && <p className="text-center text-xs text-slate-400 py-4">本次未提取到新记忆</p>}
            {unpins > 0 && <p className="text-xs text-slate-600">将摘下 {unpins} 张便利贴</p>}
            {corrections.map((note,i) => <p key={i} className="text-xs text-slate-600">纠正建议 · {note}</p>)}
            <p className="text-[11px] text-slate-500 leading-relaxed">确认后推进整理进度。重新提取会再次调用模型处理这批聊天。取消将保留原文，自动整理暂停 30 分钟。</p>
        </div>
        <div className="flex gap-2 px-4 pb-5 pt-2 text-[13px] font-bold">
            <button className="px-3 py-3 rounded-2xl text-slate-500" onClick={() => finish('cancel')}>取消</button>
            <button className="flex-1 py-3 rounded-2xl text-indigo-600 bg-indigo-50" onClick={() => finish('retry')}>重新提取</button>
            <button className="flex-1 py-3 rounded-2xl text-white" style={{background:'linear-gradient(135deg,#6366f1,#4f46e5)',boxShadow:'0 6px 18px -6px rgba(79,70,229,0.5)'}} onClick={() => finish('accept')}>{nodes.length ? '确认存入' : '确认完成'}</button>
        </div>
    </div>;
}
