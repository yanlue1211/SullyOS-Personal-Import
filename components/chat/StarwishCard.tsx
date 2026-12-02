import {requestWishOpen} from '../../features/starwish/launch';
import React from 'react';
import {useOS} from '../../context/OSContext';
import {AppID,type Message} from '../../types';
import {BottleArt} from '../../features/starwish/BottleArt';
import {PALETTES,type Outcome} from '../../features/starwish/model';
import '../../apps/StarwishApp.css';
export default function StarwishCard({message}:{message:Message}){
 const os=useOS();const e=message.metadata?.wishEvent as Outcome|undefined;if(!e)return <p>{message.content}</p>;const p=PALETTES[e.palette||'grape'];
 return <article className="sw-card" style={{'--sw-bg':p.bg,'--sw-ink':p.ink} as React.CSSProperties}><small>星愿瓶 · {e.action==='archive'?'永久珍藏':e.action==='gift'?'一瓶心意':'日常里的一点星光'}</small><BottleArt small bottle={{shape:e.shape||'star',palette:e.palette||'grape',stars:Array.from({length:Math.min(e.stats?.unopened||0,30)},(_,i)=>({id:'thumbnail-'+i,author:'char' as const,text:'',color:p.colors[i%p.colors.length],writtenAt:e.at})),capacity:e.stats?.capacity||52}}/><strong>{e.title}</strong><p>{e.detail}</p>{e.stats&&<small>积攒{e.stats.total}颗 · 已拆{e.stats.opened}颗 · 未拆{e.stats.unopened}颗<br/>实现了{e.stats.fulfilled}个愿望</small>}{e.stars&&<details open={e.stars.length===1}><summary>{e.stars.length}张展开的纸条</summary>{e.stars.map(s=><div key={s.id} className="sw-card-letter">{s.text}<br/><small>写于 {new Date(s.writtenAt).toLocaleDateString('zh-CN')}</small></div>)}</details>}{e.action==='archive'&&<p><small>珍藏于 {new Date(e.at).toLocaleDateString('zh-CN')}</small></p>}<button className="sw-button" style={{marginTop:14,width:'100%'}} onClick={()=>{if(!e.bottleId)return;requestWishOpen(message.charId,e.bottleId);os.setActiveCharacterId(message.charId);os.openApp(AppID.Starwish);}}>去收藏架看看</button></article>;
}
