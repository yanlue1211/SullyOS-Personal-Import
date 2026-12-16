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
/** Trusted decorative vectors; no role content, network assets or sandbox code. */
export function PersonalMotif({theme,className}:{theme:PersonalTheme;className?:string}){
 return <svg className={className} viewBox="0 0 120 80" aria-hidden="true" focusable="false" fill="none">
  {theme==='green'?<>
    <path d="M94 7a19 19 0 1 0 15 27A20 20 0 0 1 94 7Z" fill="#efdc99" stroke="currentColor" strokeWidth="1.2"/>
    <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M35 58q-9-9 1-15-3-12 11-13 7-12 18-4 13-8 23 2 13 0 12 12 12 10 0 18-12 14-65 0Z" fill="#fffdf5"/><path d="M48 41q-15-8-16 2-1 7 14 8M85 41q15-8 16 2 1 7-14 8" fill="#e8dcc5"/><ellipse cx="66" cy="51" rx="20" ry="17" fill="#f2e5ce"/><path d="M56 49v2m20-2v2m-12 7 2 2 2-2" strokeLinecap="round"/></g>
    <path d="M15 16v8m-4-4h8M20 61v7m-3.5-3.5h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
  </>:theme==='blue'?<>
    <path d="M3 66q14-9 28 0t28 0 28 0 28 0M3 75q14-9 28 0t28 0 28 0 28 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity=".65"/>
    <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M40 28Q13 18 22 50q10 11 21-10M80 28q27-10 18 22-10 11-21-10" fill="#c8ab88"/><path d="M35 34q-3-21 25-21t25 21q10 30-25 31T35 34Z" fill="#f6e9d0"/><ellipse cx="60" cy="48" rx="14" ry="11" fill="#fffaf0" stroke="none"/><path d="M48 39v3m24-3v3m-15 7h6l-3 3Zm3 3q-5 5-9 0m9 0q5 5 9 0" strokeLinecap="round"/></g>
    <circle cx="101" cy="13" r="5" stroke="currentColor"/><circle cx="11" cy="32" r="3" stroke="currentColor"/>
  </>:<>
    <path d="m17 8 3 9 10 1-8 6 3 10-8-6-8 6 3-10-8-6 10-1Zm83 2 2 6 7 1-5 4 2 7-6-4-6 4 2-7-5-4 7-1Z" fill="#f5d683" stroke="currentColor" strokeWidth="1"/>
    <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M32 39 29 12q20 1 28 20h8q8-19 27-20l-4 28q10 24-27 29-35-3-29-30Z" fill="#eab67d"/><path d="m35 22 3 15 12-5m36-10-3 15-12-5" fill="#f1cfb1"/><path d="M34 45q14-1 27 13 13-14 26-13-1 21-26 24-25-3-27-24Z" fill="#fff9ea"/><path d="M48 43v3m26-3v3m-16 10h6l-3 3Z" strokeLinecap="round"/></g>
  </>}
 </svg>;
}
