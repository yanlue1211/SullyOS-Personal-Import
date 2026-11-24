import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkle, X, CaretRight } from '@phosphor-icons/react';
import ChatAnimalIcon from '../../../components/chat/ChatAnimalIcon';
import type { InnerVoice } from './protocol';
import './innerVoiceAppearance.css';

export const INNER_VOICE_THEMES = { default: '默认', lamb: '绿色小羊', puppy: '蓝色小狗', fox: '黄色狐狸' } as const;
export type InnerVoiceTheme = keyof typeof INNER_VOICE_THEMES;

export function InnerVoiceCard({ value, theme = 'default', onClose }: {
  value: InnerVoice;
  theme?: InnerVoiceTheme;
  onClose?: () => void;
}) {
  return <section className="inner-voice-card" data-theme={theme}>
    <header className="inner-voice-card-heading">
      {theme !== 'default' && Object.hasOwn(INNER_VOICE_THEMES, theme) && <span className="inner-voice-card-icon"><ChatAnimalIcon animal={theme}/></span>}
      <span>此刻心声</span>
      {onClose && <button type="button" aria-label="关闭心声" onClick={onClose}><X size={18}/></button>}
    </header>
    {[['此刻', value.state], ['心里', value.thoughts], ...(value.undercurrent ? [['暗流', value.undercurrent]] : [])].map(([label, text]) =>
      <div className="inner-voice-card-entry" key={label}><h4>{label}</h4><p>{text || '—'}</p></div>
    )}
  </section>;
}

export default function InnerVoiceChip({ value, dark = false, theme = 'default' }: { value?: InnerVoice; dark?: boolean; theme?: InnerVoiceTheme }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  if (!value) return null;

  return <span className="inline-flex align-middle">
    <button type="button" data-theme={theme} aria-expanded={open} onClick={event => { event.stopPropagation(); setOpen(true); }}
      className={`inner-voice-chip inline-flex gap-0.5 items-center rounded-full px-1.5 py-0.5 border text-[9px] leading-none ${dark ? 'border-white/10 bg-white/5 text-white/60' : 'border-slate-200/80 bg-white/70 text-slate-500'}`}>
      <Sparkle size={9}/><span>心声</span><CaretRight size={8}/>
    </button>
    {open && createPortal(<div role="dialog" aria-modal="true" aria-label="角色心声" onTouchStart={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}
      className="fixed inset-0 z-[650] bg-black/30 backdrop-blur-sm flex items-end sm:items-center justify-center p-3"
      onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) setOpen(false); }}>
      <InnerVoiceCard value={value} theme={theme} onClose={() => setOpen(false)}/>
    </div>, document.body)}
  </span>;
}
