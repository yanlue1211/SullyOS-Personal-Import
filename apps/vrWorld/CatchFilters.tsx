import React from 'react';
import { FISH_CATALOG } from '../../utils/vrWorld/fishingMarket';
import type { CatchFilter } from '../../utils/vrWorld/catchView';
import './catch-filters.css';

type Props = {
    value: CatchFilter;
    view: { counts: Map<string, number>; fishCount: number; visibleFish: number };
    onChange: (filter: CatchFilter) => void;
    fixedSpecies?: boolean;
};

export function CatchFilters({ value, view, onChange, fixedSpecies }: Props) {
    return <div className="catch-filters" role="group" aria-label="鱼获筛选与排序">
        <div className="catch-filter-row">
            <strong aria-live="polite">鱼获 · {view.visibleFish} 条</strong>
            {!fixedSpecies && <select aria-label="选择鱼种" value={value.species} onChange={e=>onChange({...value,species:e.target.value})}>
                <option value="">全部种类</option>
                <option value="*">全部鱼类 · {view.fishCount} 条</option>
                {FISH_CATALOG.filter(f=>f.category==='fish').map(f=><option key={f.id} value={f.id}>{f.name} · {view.counts.get(f.id) ?? 0} 条</option>)}
            </select>}
        </div>
        <div className="catch-filter-row">
            <select aria-label="帽子筛选" value={value.hat} onChange={e=>onChange({...value,hat:e.target.value as CatchFilter['hat']})}>
                <option value="all">不限装扮</option><option value="hatted">只看戴帽</option>
                <option value="christmas">圣诞帽</option><option value="halloween">万圣帽</option><option value="plain">不戴帽</option>
            </select>
            <button type="button" onClick={()=>onChange({...value,ascending:!value.ascending})}>
                {value.ascending ? '低星优先 · 小到大 ↑' : '高星优先 · 大到小 ↓'}
            </button>
        </div>
    </div>;
}
