import { StoryArt } from '../../features/personal/StoryArt';
import React from 'react';
import type { PersonalTheme } from '../../features/personal/appearance';
import '../../features/personal/thread.css';
import type { StudioTheme } from '../../features/songwriting/model';

export const studioColors: Record<StudioTheme, PersonalTheme> = {
  'moon-sheep':'green', 'ocean-dog':'blue', 'star-fox':'yellow',
};
const choices = [
  ['moon-sheep','☾ 小羊','月亮小羊 · 浅绿'],
  ['ocean-dog','≈ 小狗','海洋小狗 · 浅蓝'],
  ['star-fox','✦ 狐狸','星星狐狸 · 金色'],
] as const;

export function StudioMascot({ theme, alternate }: { theme: StudioTheme; alternate?: boolean }) {
  return <StoryArt theme={studioColors[theme]} className="sw-mascot" variant={alternate ? 'alternate' : 'primary'}/>;
}

export function ThemeSwitch({theme,onChange}:{
  theme: StudioTheme; onChange: (theme: StudioTheme) => void;
}) {
  return <div className="sw-theme-switch" aria-label="写歌主题">
    {choices.map(([t,label,title])=>
      <button type="button" key={t} aria-pressed={theme === t} onClick={()=>onChange(t)} title={title}>
        {label}
      </button>)}
  </div>;
}
