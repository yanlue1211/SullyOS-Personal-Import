import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkle, X, CaretRight } from '@phosphor-icons/react';
import type { InnerVoice } from './protocol';
import './innerVoiceAppearance.css';

const motifs = {
  cat: { icons: ['🐱', '🍆', '🐈‍⬛', '🪻'], labels: ['猫咪碎念', '猫尾巴藏的话', '猫爪一刻'] },
  bear: { icons: ['🐻', '🌻', '🍓', '🌻'], labels: ['向阳小记', '熊抱里藏的话', '现在的小熊'] },
  lamb: { icons: ['🐑', '🍏', '🌙', '🍕'], labels: ['青苹果碎念', '月亮背面', '草地这一刻'] },
  fox: { icons: ['🦊', '✨', '⭐', '💫'], labels: ['拾星小记', '狐狸藏起来的星星', '星光正好'] },
  puppy: { icons: ['🐶', '🐚', '🌊', '🫧'], labels: ['海螺悄悄话', '潮水底下', '海边此刻'] },
  wolf: { icons: ['🐺', '🌙', '🌘', '🌕'], labels: ['月下独白', '月影深处', '银夜此刻'] },
} as const;
export const INNER_VOICE_THEMES = {
  default: '默认', cat: '紫色小猫', bear: '红色小熊', lamb: '绿色小羊',
  fox: '金色狐狸', puppy: '蓝色小狗', wolf: '银白小狼',
} as const;
export type InnerVoiceTheme = keyof typeof INNER_VOICE_THEMES;

export function InnerVoiceCard({ value, theme = 'default', onClose }: {
  value: InnerVoice;
  theme?: InnerVoiceTheme;
  onClose?: () => void;
}) {
  const animal = theme !== 'default' && Object.hasOwn(motifs, theme) ? motifs[theme] : undefined;
  const sections = [
    { key: 'thoughts', label: animal?.labels[0] ?? '心里', text: value.thoughts, icon: animal?.icons[1] },
    { key: 'undercurrent', label: animal?.labels[1] ?? '暗流', text: value.undercurrent, icon: animal?.icons[2] },
  ];
  const state = { key: 'state', label: animal?.labels[2] ?? '此刻', text: value.state, icon: undefined };
  const entries = animal ? [...sections, state] : [state, ...sections];

  return <section className="inner-voice-card" data-theme={animal ? theme : 'default'}>
    <header className="inner-voice-card-heading">
      {animal && <span aria-hidden="true">{animal.icons[0]}</span>}
      <span>{animal ? '心声' : '此刻心声'}</span>
      {animal && <span className="inner-voice-card-motif" aria-hidden="true">{animal.icons[3]}</span>}
      {onClose && <button type="button" aria-label="关闭心声" onClick={onClose}><X size={18}/></button>}
    </header>
    {entries.filter(entry => entry.key !== 'undercurrent' || entry.text?.trim()).map(({ key, label, text, icon }) =>
      <div className="inner-voice-card-entry" data-entry={key} key={key}>
        <h4>{icon && <span aria-hidden="true">{icon} </span>}{label}</h4><p>{text || '—'}</p>
      </div>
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
