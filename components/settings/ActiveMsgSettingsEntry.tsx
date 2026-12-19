import React from 'react';
import Switch from '../os/Switch';

export type AmsgSettingsPage = 'overview' | 'config' | 'push' | 'features';
const SectionIcon = ({ name }: { name: AmsgSettingsPage }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
  {name === 'features' ? <><path strokeLinecap="round" d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="3" fill="currentColor" /><circle cx="16" cy="17" r="3" fill="currentColor" /></>
    : name === 'push' ? <><path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 6v5c0 5 8 10 8 10s8-5 8-10V6l-8-3Z" /><path strokeLinecap="round" strokeLinejoin="round" d="m8 12 3 3 5-6" /></>
      : <><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" d="M12 7v5l3 2" /></>}
</svg>;
export function ActiveMsgSettingsEntry({ onOpen, connected = false, enabled, cronPaused = false, toggling, onToggle }: { onOpen: (page: AmsgSettingsPage) => void; connected?: boolean; enabled?: boolean; cronPaused?: boolean; toggling?: boolean; onToggle?: (enabled: boolean) => void }) {
  return <div className="amsg-settings-entry-row"><button type="button" className="amsg-settings-entry" data-has-toggle={enabled !== undefined || undefined} onClick={() => onOpen(connected ? 'overview' : 'config')}>
    <span className="amsg-entry-icon"><SectionIcon name="config" /></span>
    <span className="min-w-0 flex-1 text-left">
      <span className="block text-sm font-semibold text-slate-600 tracking-wider">主动消息 2.0</span>
      {connected && enabled !== false && cronPaused ? (
        <span className="mt-0.5 inline-block rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">后台任务已暂停</span>
      ) : null}
    </span>
    <svg className="amsg-entry-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" /></svg>
  </button>{enabled !== undefined && <Switch checked={enabled} aria-label="主动消息 2.0 总开关" disabled={toggling} onChange={next => onToggle?.(next)} className="amsg-entry-switch" />}</div>;
}
