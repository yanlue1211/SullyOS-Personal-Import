import React, { useState } from 'react';
import type { ApiPreset } from '../../types';
import { apiPresetDisplayGroup, matchesApiPreset } from '../../utils/apiPresetDisplayGroup';
import './apiPresets.css';

/** Existing copy-on-select actions are supplied by the caller; grouping is presentation only. */
export default function ApiPresetGroups({ presets, activePresetId, children }: {
  presets: ApiPreset[];
  activePresetId?: string | null;
  children: (preset: ApiPreset) => React.ReactNode;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = new Map<string, ApiPreset[]>();
  for (const preset of presets) {
    if (!matchesApiPreset(preset, query || '')) continue;
    const group = apiPresetDisplayGroup(preset);
    groups.set(group, [...(groups.get(group) || []), preset]);
  }
  const activeGroup = presets.find(p => p.id === activePresetId);
  const searching = !!query?.trim();
  return <div className="api-preset-library">
    <div className="api-preset-search">{query === null
      ? <button type="button" onClick={() => setQuery('')}>搜索预设名称或模型</button>
      : <input type="search" autoFocus autoComplete="off" aria-label="搜索预设名称或模型" placeholder="搜索预设名称或模型" value={query} onChange={event => setQuery(event.target.value)} />}
    </div>
    <div className="api-preset-scroll">{[...groups].map(([name, items]) => {
      const open = searching || (expanded[name] ?? (activeGroup ? apiPresetDisplayGroup(activeGroup) === name : groups.size === 1));
      return <details key={name} open={open} className="group/presets" onToggle={event => {
        if (!searching && event.currentTarget.open !== open) {
          const value = event.currentTarget.open;
          setExpanded(previous => ({ ...previous, [name]: value }));
        }
      }}>
        <summary className="cursor-pointer text-xs text-slate-500 py-2">{name} · {items.length}</summary>
        <div className="api-preset-grid pb-2">{items.map(children)}</div>
      </details>;
    })}{groups.size === 0 && <p className="api-preset-empty">没有匹配的预设</p>}</div>
  </div>;
}
