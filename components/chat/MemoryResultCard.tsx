import React from 'react';
import { getRoomLabel, type MemoryRoom } from '../../utils/memoryPalace/types';

interface Summary {
    room: string;
    importance: number;
    mood?: string;
    content: string;
    tags?: string[];
}

export default function MemoryResultCard({ memory: m, userName }: { memory: Summary; userName?: string }) {
    const roomMeta: Record<string, { label: string; color: string }> = {
        living_room: { label: '客厅', color: '#f59e0b' },
        bedroom: { label: '卧室', color: '#8b5cf6' },
        study: { label: '书房', color: '#0ea5e9' },
        user_room: { label: '用户房间', color: '#ec4899' },
        self_room: { label: '自我房间', color: '#10b981' },
        attic: { label: '阁楼', color: '#6366f1' },
        windowsill: { label: '窗台', color: '#14b8a6' },
    };
    const meta = roomMeta[m.room] || { label: m.room, color: '#64748b' };
    const roomLabel = getRoomLabel(m.room as MemoryRoom, userName) || meta.label;
    return (
        <div
            className="p-3 rounded-2xl"
            style={{
                background: 'rgba(255,255,255,0.75)',
                border: `1px solid ${meta.color}22`,
                boxShadow: `0 2px 8px ${meta.color}14, inset 0 1px 0 rgba(255,255,255,0.8)`,
            }}
        >
            <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold"
                    style={{ background: `${meta.color}18`, color: meta.color }}
                >
                    {roomLabel}
                </span>
                <span className="text-[10px] text-slate-400">{m.mood}</span>
                <span className="text-[10px] font-bold ml-auto" style={{ color: '#f59e0b' }}>{'★'.repeat(Math.max(0, Math.min(m.importance, 5)))}</span>
            </div>
            <p className="text-[12px] text-slate-700 leading-relaxed">{m.content}</p>
            {m.tags?.length > 0 && (
                <div className="flex gap-1 mt-2 flex-wrap">
                    {m.tags.map((t, j) => (
                        <span key={j} className="text-[9px] px-1.5 py-0.5 rounded-full"
                            style={{ background: 'rgba(148,163,184,0.15)', color: '#64748b' }}
                        >{t}</span>
                    ))}
                </div>
            )}
        </div>
    );
}
