import React,{useState} from 'react';
import {PaperStar} from './BottleArt';
import {visible,type Bottle,type Star,type WishState} from './model';
type Props={state:WishState;bottle?:Bottle;charName:string;kept:boolean;selectedStarId?:string;onRead:(bottle:Bottle,star:Star)=>void};
const date=(n:number)=>new Date(n).toLocaleDateString('zh-CN');
export default function StarCollection({state,bottle,charName,kept,selectedStarId,onRead}:Props){
 const [author,setAuthor]=useState<'all'|'user'|'char'>('all');
 const [limit,setLimit]=useState(60);
 const entries=state.bottles.filter(b=>visible(b,'user')&&(kept||b.id===bottle?.id)).flatMap(b=>b.stars.filter(s=>!!s.openedAt&&(!kept||!!s.charCollectedAt)).map(star=>({bottle:b,star})));
 const filtered=entries.filter(e=>author==='all'||e.star.author===author);
 const album=state.charCollectionName||charName+'的收藏册';
 return <>
 {kept&&<section className="swish-kept-heading"><p className="swish-eyebrow">LITTLE STARS, KEPT CLOSE</p><h1 className="swish-detail-title">心尖拾光</h1><p>{charName}亲自挑选的珍藏</p></section>}
 <section className={'swish-album-cover '+(kept?'swish-kept-cover':'')}><div><small>{kept?'被认真留下的心意':'已拆星星'}</small><h2>{kept?album:bottle?.albumName||bottle?.name||'我们的星星'}</h2><p>{entries.length} 颗星星 · {kept&&state.charCollectionName?'由'+charName+'命名':'每一颗，都保留最初的颜色'}</p></div></section>
 <nav className="swish-tabs swish-star-filters" aria-label="星星作者">{([['all','全部'],['user','我写下的'],['char',charName+'写下的']] as const).map(([key,label])=><button key={key} aria-pressed={author===key} onClick={()=>{setAuthor(key);setLimit(60);}}>{label}</button>)}</nav>
 <div className={'swish-star-grid '+(kept?'swish-constellation':'')} aria-label={kept?'珍藏的星星':'本瓶已拆星星'}>{filtered.slice(0,limit).map(({bottle:b,star},i)=><button className="swish-collection-entry swish-star-tile" key={b.id+':'+star.id} aria-pressed={selectedStarId===star.id} aria-label={star.text+' · '+b.name+' · '+date(star.writtenAt)} onClick={()=>onRead(b,star)}><PaperStar color={star.color}/><span className="swish-star-sr">{star.text}</span><span className="swish-star-index">{i+1}</span>{!!star.notes?.length&&<span className="swish-star-note-dot" aria-hidden="true"/>}</button>)}</div>
 {!filtered.length&&<p className="swish-album-empty">{kept?'这里还没有珍藏的星星。':'这里慢慢等下一颗星星。'}</p>}
 {filtered.length>limit&&<button className="swish-button swish-more-stars" onClick={()=>setLimit(n=>n+60)}>再看一些星星（{filtered.length-limit}）</button>}
 <p className="swish-footer-note">轻轻点开一颗星星，读读那时的心意。</p></>;
}
