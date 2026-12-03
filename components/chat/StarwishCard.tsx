import {requestWishOpen} from '../../features/starwish/launch';
import React from 'react';
import {type Message} from '../../types';
import {BottleArt,PaperStar} from '../../features/starwish/BottleArt';
import {PALETTES,type Outcome} from '../../features/starwish/model';
import '../../apps/StarwishApp.css';
export default function StarwishCard({message,characterName='伙伴'}:{message:Message;characterName?:string}){
 const e=message.metadata?.wishEvent as Outcome|undefined;if(!e)return <p>{message.content}</p>;const p=PALETTES[e.palette||'grape'];
 return <article className="swish-card" style={{'--swish-bg':p.bg,'--swish-ink':p.ink} as React.CSSProperties}><small>星愿瓶 · {e.action==='archive'?'永久珍藏':e.action==='gift'?'一瓶心意':'日常里的一点星光'}</small>{e.action==='collection'?<div className="swish-mini-album"><PaperStar color={p.colors[1]} style={{width:52,height:52}}/></div>:<BottleArt small bottle={{shape:e.shape||'star',palette:e.palette||'grape',stars:Array.from({length:Math.min(e.stats?.total||0,30)},(_,i)=>({id:'thumbnail-'+i,author:'char' as const,text:'',color:p.colors[i%p.colors.length],writtenAt:e.at})),capacity:e.stats?.capacity||52}}/>}<strong>{e.title}</strong><p>{e.detail.replace(/\bTA\b/g,characterName).replace(/\bUser\b/g,'我')}</p>{e.stats&&<small>积攒{e.stats.total}颗 · 已拆{e.stats.opened}颗 · 未拆{e.stats.unopened}颗</small>}{e.stars&&<details open={e.stars.length===1}><summary>{e.stars.length}张展开的纸条</summary>{e.stars.map(s=><div key={s.id} className="swish-card-letter">{s.text}<br/><small>写于 {new Date(s.writtenAt).toLocaleDateString('zh-CN')}</small></div>)}</details>}{e.action==='archive'&&<p><small>{e.createdAt&&<>{new Date(e.createdAt).toLocaleDateString('zh-CN')} — </>}珍藏于 {new Date(e.at).toLocaleDateString('zh-CN')}</small></p>}{e.bottleId&&<button className="swish-button" style={{marginTop:14,width:'100%'}} onClick={()=>{if(!e.bottleId)return;requestWishOpen(message.charId,e.bottleId);}}>去收藏架看看</button>}</article>;
}
