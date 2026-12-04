import React from 'react';
import {PaperStar} from './BottleArt';
import {visible,type Bottle,type Star,type WishState} from './model';
type Props={state:WishState;bottle?:Bottle;charName:string;kept:boolean;onRead:(bottle:Bottle,star:Star)=>void};
const date=(n:number)=>new Date(n).toLocaleDateString('zh-CN');
export default function StarCollection({state,bottle,charName,kept,onRead}:Props){
 const entries=state.bottles.filter(b=>visible(b,'user')&&(kept||!bottle||b.id===bottle.id)).flatMap(b=>b.stars.filter(s=>!!s.openedAt&&(!kept||!!s.charCollectedAt)).map(star=>({bottle:b,star})));
 const album=state.charCollectionName||`${charName}的收藏册`;
 return <><p className="swish-eyebrow">A BOOK OF MEMORIES</p><h1 className="swish-detail-title">{kept?'心尖拾光':'星星收藏册'}</h1>

 <section className={`swish-album-cover ${kept?'swish-kept-cover':''}`}><div><small>{kept?'被认真留下的心意':'读过的话，也留在瓶子里'}</small><h2>{kept?album:bottle?.albumName||bottle?.name||'我们的星星'}</h2><p>{kept?`${charName}亲自挑选 · ${state.charCollectionName?'亲自命名的收藏册':'单颗星星的珍藏'}`:'每一颗，仍是最初的颜色与笔迹'}</p></div></section>
 {(['char','user'] as const).map(author=>{const list=entries.filter(e=>e.star.author===author);return <section className="swish-author-section" key={author} aria-label={author==='user'?'我写下的星星':`${charName}写下的星星`}><h2><span>{author==='user'?'我写下的':`${charName}写下的`}</span><small>{list.length} 颗</small></h2>{list.length?list.map(({bottle:b,star})=><button className="swish-collection-entry" key={star.id} onClick={()=>onRead(b,star)}><PaperStar color={star.color}/><div><p>{star.text.length>110?star.text.slice(0,110)+'…':star.text}</p><small className="swish-entry-meta"><span>{b.name}</span><span>写于 {date(star.writtenAt)}</span>{!!star.notes?.length&&<span>{star.notes.length} 则星旁小笺</span>}{star.charCollectedAt&&<span>珍藏于 {date(star.charCollectedAt)}</span>}</small></div></button>):<p className="swish-album-empty">{kept?`${charName}还没有珍藏这一侧的星星`:'这里慢慢等下一颗星星'}</p>}</section>;})}
 <p className="swish-footer-note">星星还在原来的瓶子里，想看时再翻开。</p></>;
}
