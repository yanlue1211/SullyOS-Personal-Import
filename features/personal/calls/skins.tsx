import React from 'react';
import type { OSTheme } from '../../../types';
import './skins.css';

// The final palette is used only when following the lavender whitebox.
export const callPalettes = {
  sheep: ['月亮小羊','#e9f2d6','#374d2c','#819764','#bdd596','☾'],
  ocean: ['海洋小狗','#d6ecff','#193c69','#5184b6','#92cffa','⚓'],
  fox: ['星星狐狸','#fff0c8','#663510','#b66b2b','#ffcc77','✦'],
  bunny: ['粉兔','#ffe0eb','#702c50','#b96687','#ffaeca','♡'],
  bear: ['红熊','#ffe0db','#682331','#ae4751','#ffaaa1','♥'],
  wolf: ['灰狼','#e6ebf4','#313d56','#66758f','#cfdbf5','☽'],
  snow: ['萨摩耶','#e1f5fa','#16475b','#428ca4','#99e4ee','❄'],
  lilac: ['浅紫色','#eee6ff','#43366c','#8170ac','#cfbcff','✧'],
} as const;
export type CallSkin = keyof typeof callPalettes;
const whitebox = new Map<string,CallSkin>([
  ['green','sheep'],['blue','snow'],['gold','fox'],['pink','bunny'],
  ['silver','wolf'],['red','bear'],['purple','lilac'],
]);
export function resolveCallSkin(theme: Pick<OSTheme,'callSkins'|'chatSkins'> | undefined, id:string): CallSkin | undefined {
  const choice = theme?.callSkins?.[id] || 'follow';
  if (choice === 'follow') return whitebox.get(theme?.chatSkins?.[id] || '');
  return Object.hasOwn(callPalettes, choice) ? choice as CallSkin : undefined;
}
export function callVars(skin?: CallSkin): React.CSSProperties | undefined {
  if (!skin) return;
  const [,paper,ink,tone,glow] = callPalettes[skin];
  return {'--tel-paper':paper,'--tel-ink':ink,'--tel-tone':tone,'--tel-glow':glow} as React.CSSProperties;
}
export function CallStamp({skin}:{skin:CallSkin}) {
  // Embroidered corner details share one small canvas with the history cards.
  const shapes:Record<CallSkin,string> = {
    sheep:'M28 6A14 14 0 1 0 39 27A16 16 0 0 1 28 6Z',
    ocean:'M21 5V28H6Z M25 12L37 28H25Z M5 31H40L34 37H12Z',
    fox:'M28 5l4 9 10 1-8 7 2 10-8-5-9 5 2-10-8-7 11-1Z M16 23Q7 25 3 33Q12 28 16 28Z',
    bunny:'M15 20C0 -3 19 -2 20 18Q22 17 24 18C25 -3 44 -3 29 20C53 45 -8 45 15 20Z',
    bear:'M12 13A6 6 0 1 1 18 10Q22 9 26 10A6 6 0 1 1 32 13C55 48 -11 48 12 13Z',
    wolf:'M6 6L17 13Q22 11 27 13L38 6L36 27L22 37L8 27Z',
    snow:'M7 20Q0 1 16 10Q22 7 28 10Q44 1 37 20Q47 26 36 29Q34 39 22 36Q10 39 8 29Q-3 26 7 20Z',
    lilac:'M22 4Q24 18 39 20Q24 22 22 37Q20 22 5 20Q20 18 22 4Z',
  };
  return <svg className="tel-stamp" viewBox="0 0 44 42" aria-hidden="true">
    <path d={shapes[skin]} fill="var(--tel-paper)" stroke="var(--tel-tone)" strokeWidth="1.9" strokeLinejoin="round"/>
    {['bunny','bear','wolf','snow'].includes(skin) && <path d="M16 23v1m12-1v1m-8 4q2 3 4 0" stroke="var(--tel-ink)" strokeWidth="2.5" fill="none" strokeLinecap="round"/>}
    <path d="M7 7h6m-3-3v6m25 22h6m-3-3v6" stroke="#e3b448" strokeWidth="2" strokeLinecap="round"/>
  </svg>;
}
export function CallSkinPicker({theme,id,choose}:{theme:OSTheme;id:string;choose:(choice:string)=>void}) {
  const choice = theme.callSkins?.[id] || 'follow';
  const skin = resolveCallSkin(theme,id);
  return <details className="tel-picker">
    <summary>通话美化 · {choice==='follow'?'跟随白框':skin?callPalettes[skin][0]:'原版'}</summary>
    <div role="group" aria-label="当前角色通话美化">
      {['follow','original', ...Object.keys(callPalettes).filter(key=>key!=='lilac')].map(key=>{
        const item = Object.hasOwn(callPalettes,key) ? key as CallSkin : undefined;
        return <button type="button" key={key} aria-pressed={key===choice} style={callVars(item)} onClick={()=>choose(key)}>
          {item && <CallStamp skin={item}/>}
          {item ? callPalettes[item][0] : key==='follow'?'跟随白框':'原版'}
        </button>;
      })}
    </div>
    <p>当前角色 · {skin?callPalettes[skin][0]:'原版'} · 来电、拨出、通话和记录卡</p>
  </details>;
}
