import {requestWishOpen} from '../../features/starwish/launch';
import React from 'react';
import {type Message} from '../../types';
import {BottleArt,PaperStar} from '../../features/starwish/BottleArt';
import {readState} from '../../features/starwish/storage';
import {visible,type Star} from '../../features/starwish/model';
import {PALETTES,type Outcome} from '../../features/starwish/model';
import '../../apps/StarwishApp.css';
function ReviewCard({event,charId}:{event:Outcome & {id?:string};charId:string}){
 const [papers,setPapers]=React.useState<Star[]>();
 const [error,setError]=React.useState(false);
 const [expanded,setExpanded]=React.useState(false);
 React.useEffect(()=>{
  if(!expanded)return;
  let active=true;
  readState(charId).then(state=>{
   const receipt=event.id?.startsWith('char:')&&state.operations[event.id]?.result;
   const bottle=state.bottles.find(b=>b.id===event.bottleId&&b.charId===charId&&visible(b,'user'));
   if(!receipt||!bottle||receipt.action!=='review'||receipt.bottleId!==event.bottleId)throw Error();
   const ids=new Set(receipt.reviewIds||receipt.stars?.map(s=>s.id));
   const stars=bottle.stars.filter(s=>ids.has(s.id)&&(s.author==='user'||!!s.openedAt&&s.openedAt<=receipt.at));
   if(active)setPapers(stars);
  }).catch(()=>{if(active)setError(true)});
  return ()=>{active=false};
 },[expanded,event,charId]);
 const palette=PALETTES[event.palette||'grape'];
 return <details style={{'--swish-bg':palette.bg,'--swish-ink':palette.ink} as React.CSSProperties} className="swish-card" onToggle={e=>{setExpanded(e.currentTarget.open);setPapers(undefined);setError(false)}}>
  <summary style={{cursor:'pointer',overflowWrap:'anywhere'}}>回顾 · {event.title} · {event.reviewCount} 颗</summary>
  {expanded&&<div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'45vh',overflowY:'auto'}}>
   {error?'暂时无法读取这份回顾':!papers?'正在读取…':papers.length?papers.map(s=><p key={s.id}><PaperStar color={s.color} style={{width:18,height:18}}/> {s.text}</p>):'没有可共同查看的星星'}
  </div>}
 </details>;
}
export default function StarwishCard({message,characterName='伙伴'}:{message:Message;characterName?:string}){
 const e=message.metadata?.wishEvent as Outcome|undefined;if(!e)return <p>{message.content}</p>;if(e.action==='review')return <ReviewCard key={message.id} event={e} charId={message.charId}/>;const p=PALETTES[e.palette||'grape'];
 return <article className="swish-card" style={{'--swish-bg':p.bg,'--swish-ink':p.ink} as React.CSSProperties}><small>星愿瓶 · {e.action==='archive'?'永久珍藏':e.action==='gift'?'一瓶心意':'日常里的一点星光'}</small>{e.action==='collection'?<div className="swish-mini-album"><PaperStar color={p.colors[1]} style={{width:52,height:52}}/></div>:<BottleArt small bottle={{shape:e.shape||'star',palette:e.palette||'grape',stars:Array.from({length:Math.min(e.stats?.total||0,30)},(_,i)=>({id:'thumbnail-'+i,author:'char' as const,text:'',color:p.colors[i%p.colors.length],writtenAt:e.at})),capacity:e.stats?.capacity||52}}/>}<strong>{e.title}</strong><p>{e.detail.replace(/\bTA\b/g,characterName).replace(/\bUser\b/g,'我')}</p>{e.stats&&<small>积攒{e.stats.total}颗 · 已拆{e.stats.opened}颗 · 未拆{e.stats.unopened}颗</small>}{e.stars&&<details open={e.stars.length===1}><summary>{e.stars.length}张展开的纸条</summary>{e.stars.map(s=><div key={s.id} className="swish-card-letter">{s.text}<br/><small>写于 {new Date(s.writtenAt).toLocaleDateString('zh-CN')}</small>{s.notes?.map(n=><div className={`swish-note swish-note-${n.author}`} style={{marginTop:12}} key={n.id}><header><strong>{n.author==='char'?characterName:'我'}</strong><time>{new Date(n.at).toLocaleString('zh-CN')}</time></header><p>{n.text}</p></div>)}</div>)}</details>}{e.action==='archive'&&<p><small>{e.createdAt&&<>{new Date(e.createdAt).toLocaleDateString('zh-CN')} — </>}珍藏于 {new Date(e.at).toLocaleDateString('zh-CN')}</small></p>}{e.bottleId&&<button className="swish-button" style={{marginTop:14,width:'100%'}} onClick={()=>{if(!e.bottleId)return;requestWishOpen(message.charId,e.bottleId);}}>去收藏架看看</button>}</article>;
}
