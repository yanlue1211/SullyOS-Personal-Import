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
export function PersonalMotif({theme,className,variant='primary',weight=0.16,size}:{theme:PersonalTheme;size?:number;weight?:number;className?:string;variant?:'primary'|'alternate'|'accent'}){
  const pattern=variant==='accent'?stitchAccents[theme]:stitchMotifs[(variant==='alternate'?alternate:primary)[theme]];
  return <svg style={size ? {width:size,height:size,maxWidth:"100%",flexShrink:0,verticalAlign:"middle"} : undefined} className={className} data-stitch-motif={variant==='accent'?`${theme}-accent`:(variant==='alternate'?alternate:primary)[theme]} viewBox={`0 0 ${pattern.width} ${pattern.height}`} aria-hidden="true" focusable="false" fill="none">
    {/* 浅色衬布只铺在针脚内，保留天空和轮廓外的透明区域。 */}
    {variant==='primary' && theme==='green' && <>
      <path fill="#fff6e0" fillOpacity=".34" d="M4 34H6V32H9V28H11V27H16V26H24V28H28V30H31V32H33V40H32V42H30V44H28V46H26V45H22V46H18V45H14V47H12V44H11V42H9V39H6V38H4Z"/>
      <path fill="#fff2ce" fillOpacity=".72" d="M2 20H4V19H7V18H9V17H13V18H14V19H17V20H18V23H2Z"/>
    </>}
    {variant==='primary' && theme==='blue' && <>
      <path fill="#fff4e0" fillOpacity=".36" d="M19 18H21V17H26V18H28V20H30V22H31V24H29V26H26V27H19ZM16 33H20V34H22V36H25V35H27V34H28V37H26V38H24V42H22V39H19V38H17V40H18V42H15V40H14V36H15V34H16Z"/>
      <path fill="#d9eff8" fillOpacity=".72" d="M27 8H28V7H29V6H31V5H32V4H36V5H37V6H39V7H41V10H27Z"/>
    </>}
    {pattern.paths.map(({color,d})=><path key={color} d={d} stroke={color} strokeWidth={weight} strokeLinecap="round"/>)}
  </svg>;
}

/** 书封款仅作装饰，不写入封面字段。 */
export function CollectionPatch({theme,size=56}:{theme:PersonalTheme;size?:number}) {
  return <PersonalMotif variant="alternate" theme={theme} size={size} weight={size<52 ? 0.42 : 0.34}/>;
}
