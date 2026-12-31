import React from 'react';
import { Palette } from '@phosphor-icons/react';
import { PERSONAL_THEMES, PERSONAL_THEME_NAMES, isPersonalTheme, type PersonalTheme } from './appearance';
import './thread.css';

/** The native picker stays accessible and fits next to a long character name. */
export function ThreadPicker({ label, theme, onChange }: {
  label:string; theme:PersonalTheme; onChange:(theme:PersonalTheme)=>void;
}) {
  return <label className="thread-picker" title={PERSONAL_THEME_NAMES[theme]}>
    <Palette size={21} aria-hidden="true"/>
    <select aria-label={label} value={theme} onChange={e=>{
      if (isPersonalTheme(e.target.value)) onChange(e.target.value);
    }}>
      {PERSONAL_THEMES.map(t=><option key={t} value={t}>{PERSONAL_THEME_NAMES[t]}</option>)}
    </select>
  </label>;
}
