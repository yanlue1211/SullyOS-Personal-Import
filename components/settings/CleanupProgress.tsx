import React from 'react';

// Existing cleaners report per-stage counts. Scans without totals stay indeterminate.
export default function CleanupProgress({ label }: { label: string }) {
    const counts = label.match(/（(\d+)\/(\d+)）/);
    const total = Number(counts?.[2]);
    const done = Number(counts?.[1]);
    return <div className="mt-3 space-y-1 text-xs text-slate-600">
        <div role="status">{label}</div>
        <progress aria-label={label} className="block w-full h-2 rounded-full"
            style={{ accentColor: '#0d9488' }}
            {...(total > 0 && done <= total ? { max: total, value: done } : {})} />
    </div>;
}
