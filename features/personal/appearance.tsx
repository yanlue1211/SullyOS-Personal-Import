import {stitchMotifs,stitchAccents,type StitchName} from './stitchMotifs';
import React,{useState} from 'react';

export const PERSONAL_THEMES = ['green','blue','yellow'] as const;
export type PersonalTheme = typeof PERSONAL_THEMES[number];
export const PERSONAL_THEME_NAMES: Record<PersonalTheme,string> = {green:'月亮小羊',blue:'海洋小狗',yellow:'星星狐狸'};
export function isPersonalTheme(value:unknown):value is PersonalTheme {
  return PERSONAL_THEMES.includes(value as PersonalTheme);
}
const key = (app:string, owner:string) => 'sully:personal-appearance:v1:'+encodeURIComponent(app)+':'+encodeURIComponent(owner);
export function readPersonalTheme(app:string,owner:string):PersonalTheme|undefined {
  if(!owner)return undefined;
  try{const value=localStorage.getItem(key(app,owner));return isPersonalTheme(value)?value:undefined;}catch{return undefined;}
}
export function usePersonalTheme(app:string,owner:string,fallback:PersonalTheme='green') {
  const [session,setSession]=useState<Record<string,PersonalTheme>>({});
  const theme=owner?(session[owner]||readPersonalTheme(app,owner)||fallback):fallback;
  const select=(next:PersonalTheme)=>{
    if(!owner||!isPersonalTheme(next))return;
    // Keep the chosen appearance usable for this session even if storage is unavailable.
    try{localStorage.setItem(key(app,owner),next);}catch{}
    setSession(old=>({...old,[owner]:next}));
  };
  return [theme,select] as const;
}
/** Original cross-stitch motifs; large patterns and compact corner accents. */
const primary:Record<PersonalTheme,StitchName>={green:'moon-sheep',blue:'ocean-dog',yellow:'star-fox'};
const alternate:Record<PersonalTheme,StitchName>={green:'wreath-sheep',blue:'bubble-dog',yellow:'heart-fox'};
export function PersonalMotif({theme,className,variant='primary',weight=0.16}:{theme:PersonalTheme;weight?:number;className?:string;variant?:'primary'|'alternate'|'accent'}){
  const pattern=variant==='accent'?stitchAccents[theme]:stitchMotifs[(variant==='alternate'?alternate:primary)[theme]];
  return <svg className={className} data-stitch-motif={variant==='accent'?`${theme}-accent`:(variant==='alternate'?alternate:primary)[theme]} viewBox={`0 0 ${pattern.width} ${pattern.height}`} aria-hidden="true" focusable="false" fill="none">
    {/* The cloud has its own fabric. Leave the rest of the sky transparent. */}
    {variant==='primary' && theme==='green' &&
      <path fill="#fff5d8" d="M2 22Q1 18 7 18.5Q11 12 15 19Q19 18 19 22L17 23H3Z"/>}
    {variant==='primary' && theme==='blue' &&
      <path fill="#ebf8ff" d="M26 9Q26 5 31 6Q34 0 38 6Q43 6 42 10H27Z"/>}
    {pattern.paths.map(({color,d})=><path key={color} d={d} stroke={color} strokeWidth={weight} strokeLinecap="round"/>)}
  </svg>;
}
