import React, {useEffect,useState} from 'react';
import {CommerceOrder,orderStatus} from '../../utils/personalCommerce';
export default function OrderCard({order:o,delivered=false,historical=false}:{order:CommerceOrder;delivered?:boolean;historical?:boolean}){
 const [now,setNow]=useState(Date.now());const [expanded,setExpanded]=useState(false);
 useEffect(()=>{if(historical)return;const id=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(id);},[historical]);
 const food=o.product.kind==='meituan';
 const lines=o.batchItems?.length?o.batchItems:[o];
 const total=lines.reduce((sum,line)=>sum+(line.unitPrice??line.product.price)*(line.quantity||1),0);
 return <button onClick={()=>setExpanded(v=>!v)} className="block w-full text-left rounded-2xl overflow-hidden border border-black/10 shadow-sm" style={{maxWidth:300,background:food?'#fffbdd':'#fff4eb',color:'#382a20'}}>
 <div className="px-4 py-2 text-xs font-bold" style={{background:food?'#ffd84a':'#ffb682'}}>{food?'美团':'淘宝'} · 订单 <span className="float-right">{delivered?(food?'已送达':'已签收'):historical?'已下单':orderStatus(o,now)}</span></div>
 <div className="p-4"><div className="text-xs opacity-60 mb-1">{o.buyer==='char'?o.charName:o.userName} → {o.recipient==='char'?o.charName:o.userName}</div><p className="text-xs opacity-70 my-2">{o.product.shop}</p>{lines.map(line=><div key={line.id} className="mb-2"><strong className="block text-sm">{line.product.title}{(line.quantity||1)>1?' ×'+line.quantity:''}</strong>{line.selectedOptions&&<p className="text-xs opacity-70 mt-1">{Object.entries(line.selectedOptions).map(([k,v])=>k+'：'+v).join(' · ')}</p>}<p className="text-xs opacity-70">¥{(line.unitPrice??line.product.price).toFixed(2)}{(line.quantity||1)>1?' ×'+line.quantity:''}</p></div>)}<p className="text-sm font-bold my-2">合计 ¥{total.toFixed(2)}</p><div className="text-xs">{delivered?'已于':'预计'} {new Date(o.eta).toLocaleString()} {delivered?'送达':''}</div>
 {expanded&&<div className="text-xs mt-3 pt-3 border-t border-black/10 leading-relaxed">{lines.map(line=><p key={line.id}>{line.product.title}：{line.product.detail}</p>)}<p>下单时间：{new Date(o.createdAt).toLocaleString()}</p><p>接单 → {food?'制作 → 配送':'发货 → 运输 → 派送'} → 送达</p></div>}</div></button>;
}
