import { StoryArt } from '../../features/personal/StoryArt';
import React from 'react';
import {PersonalMotif,type PersonalTheme} from '../../features/personal/appearance';
import {NOVEL_THEMES,novelThemeStyle} from '../../utils/novelUtils';

export const NOVEL_DEFAULT_THEME='moon-sheep';
const motifs:Record<string,PersonalTheme>={'moon-sheep':'green','ocean-dog':'blue','star-fox':'yellow'};
export function novelMotif(id:string):PersonalTheme|undefined {
    return Object.prototype.hasOwnProperty.call(motifs,id)?motifs[id]:undefined;
}
export function NovelMotif({id,className}:{id:string;className:string}){
    const theme=novelMotif(id);
    if(!theme) return null;
    if(className==='novel-header-motif') return <PersonalMotif theme={theme} className={className} variant="accent"/>;
    return <StoryArt theme={theme} className={className} variant={className==='novel-cover-motif'?'alternate':'primary'}/>;
}
export default function NovelThemePicker({value,onChange,labelPrefix=''}:{value:string;onChange:(id:string)=>void;labelPrefix?:string}){
    const personal=NOVEL_THEMES.filter(t=>novelMotif(t.id));
    const legacy=NOVEL_THEMES.filter(t=>!novelMotif(t.id));
    return <div className="novel-theme-picker">
        <div className="novel-personal-themes">{personal.map(t=><button type="button" key={t.id} style={novelThemeStyle(t.id)} aria-label={labelPrefix+t.name} aria-pressed={value===t.id} onClick={()=>onChange(t.id)}><NovelMotif id={t.id} className="novel-theme-motif"/><span>{t.name}</span></button>)}</div>
        <p className="novel-legacy-label">其他内页风格</p>
        <div className="novel-legacy-themes">{legacy.map(t=><button type="button" key={t.id} style={novelThemeStyle(t.id)} aria-label={labelPrefix+t.name} aria-pressed={value===t.id} onClick={()=>onChange(t.id)}>{t.name}</button>)}</div>
    </div>;
}
