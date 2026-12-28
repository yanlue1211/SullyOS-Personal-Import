import React from 'react';
import { REASONING_EFFORTS, REASONING_EFFORT_LABELS, normalizeReasoningEffort, type ReasoningEffort } from '../../utils/reasoningEffort';

export default function ReasoningEffortField({value, onChange}: {
    value?: ReasoningEffort;
    onChange: (effort?: ReasoningEffort) => void;
}) {
    return <label className="block text-xs text-slate-600">
        推理强度
        <select aria-label="推理强度" className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={normalizeReasoningEffort(value) ?? 'auto'}
            onChange={event => onChange(normalizeReasoningEffort(event.target.value))}>
            <option value="auto">自动</option>
            {REASONING_EFFORTS.map(key => <option key={key} value={key}>{REASONING_EFFORT_LABELS[key]}</option>)}
        </select>
        <span className="block mt-1 text-[10px] text-slate-400">自动沿用原请求方式。指定档位独立于心象显示，较高档位可能增加耗时和费用。</span>
    </label>;
}
