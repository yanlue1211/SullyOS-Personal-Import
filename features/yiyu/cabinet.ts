import type { Design, Item } from "./schema";
/** A single bounded page in the existing sandbox, not arbitrary CSS/JS in React.
 * The host chooses all rows, navigation and permissions. Theme only draws nodes. */
export function cabinetDesign(design:Design,check=false):Design {
  const art=design.cabinetArt;
  if(!art)throw Error("缺少整理柜自定义美化");
  return {name:design.name,description:design.description,frameTheme:design.frameTheme,
    html:'<main id="cabinet-scroll"><section id="cabinet-rows"></section></main><section id="cabinet-detail" hidden><div class="cabinet-detail-card"><button id="cabinet-close" type="button">收起</button><div id="cabinet-art"></div><div id="cabinet-original"></div><button id="cabinet-media" type="button">操作</button></div></section>',
    css:art.css+"\n"+CABINET_LAYOUT,
    js:art.js+"\n;"+cabinetBoot(check)
  };
}
const CABINET_LAYOUT = `
html,body,#yy-root{margin:0!important;width:100%!important;height:100%!important;min-height:0!important;overflow:hidden!important;background:transparent!important}
#cabinet-scroll{position:relative!important;width:100%!important;height:100%!important;overflow:auto!important;padding:5px 5px 12px!important;overscroll-behavior:contain;color:#675f53}
#cabinet-rows{display:grid!important;gap:12px!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;align-items:start!important}
.cabinet-day{grid-column:1/-1!important;font:600 12px/1.4 system-ui!important;color:#837e75!important;border-bottom:1px solid #9f968344!important;padding:8px 0 5px!important;margin:0!important}
button.cabinet-object{position:relative!important;display:block!important;width:100%!important;min-width:0!important;max-width:100%!important;height:auto!important;min-height:44px!important;overflow:hidden!important;padding:4px!important;margin:0!important;border:0!important;box-shadow:none!important;background:none!important;transform:none!important;text-align:initial!important;touch-action:pan-y!important;user-select:none!important}
.cabinet-object>*{max-width:100%!important;min-width:0!important}
.cabinet-object[data-type=lyrics]{grid-column:1/-1!important}
#cabinet-detail[hidden]{display:none!important}
#cabinet-detail:not([hidden]){display:flex!important;position:absolute!important;inset:0!important;z-index:100!important;background:#4d443a77!important;align-items:center!important;justify-content:center!important;padding:10px!important;overflow:hidden!important}
.cabinet-detail-card{position:relative!important;max-height:100%!important;width:100%!important;max-width:520px!important;overflow:auto!important;background:#fffdf8!important;color:#514b42!important;padding:12px!important;border-radius:15px!important;overflow-wrap:anywhere!important}
#cabinet-close,#cabinet-media{position:static!important;display:block!important;min-height:40px!important;margin:4px 0 8px auto!important;padding:6px 12px!important;border:1px solid #c9c0b1!important;border-radius:12px!important;background:#fffdf8!important;color:#514b42!important}
#cabinet-original{font:14px/1.6 system-ui!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important}
#cabinet-original details{margin:8px 0!important}
.cabinet-fallback{display:block;padding:12px;background:#fffdf8;border:1px solid #dcd4c7;border-radius:8px;color:#514b42;overflow-wrap:anywhere;white-space:pre-wrap}
`;
function cabinetBoot(check:boolean){return `
(async function(){
 const $=s=>document.querySelector(s);
 const node=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e};
 const clear=e=>{while(e.firstChild)e.removeChild(e.firstChild)};
 const sp=await yiyu.getSpace(), page=await yiyu.list({limit:20});
 const rows=Array.isArray(page.items)?page.items:[], root=$('#cabinet-rows'), detail=$('#cabinet-detail');
 const context=(i,mode)=>({charName:sp.charName||'角色',author:i.author==='user'?'你':sp.charName||'角色',special:!!(i.pinned||i.wasPinned||i.charCollected),mode});
 const fallback=(i,mode)=>{const e=node('div',mode==='detail'?'':i.title||String(i.text||'').slice(0,60));e.className='cabinet-fallback';return e};
 function art(i,mode){
   try {const f=mode==='detail'?renderDetail:renderObject, e=f(i,context(i,mode));
      if(!e||e.nodeType!==1||e.tagName==='BUTTON')throw Error('物件需返回普通DOM元素');
      return e;
   }catch(e){${check?"throw e;":"return fallback(i,mode);"}}
 }
 function expand(i){
   const body=$('#cabinet-art'), original=$('#cabinet-original');clear(body);clear(original);
   body.append(art(i,'detail'));
   const charDrawing=i.type==='doodle'&&i.author==='char'&&!!(i.drawing||i.hasDrawing);
   if(charDrawing&&!body.querySelector('img[data-yy-doodle]')){
     const img=node('img');img.setAttribute('data-yy-doodle',i.id);img.alt='真实涂鸦';img.style.cssText='display:block;width:100%;max-width:360px;height:auto;object-fit:contain;margin:8px auto';
     const old=Array.from(body.querySelectorAll('svg[viewBox]')).filter(el=>/^0[ ,]+0[ ,]+256[ ,]+256$/.test(el.getAttribute('viewBox')||''));
     if(old.length===1)old[0].replaceWith(img);else body.append(img);
   }
   // A reliable original is always available, even when custom art omits it.
   $('#cabinet-detail').setAttribute('data-yy-item',i.id);
   const source=node('details');source.append(node('summary','完整原文'));
   if(i.title)source.append(node('strong',i.title));
   if(!charDrawing&&i.type==='doodle'&&(i.hasDrawing||i.drawing)){const img=node('img');img.setAttribute('data-yy-doodle',i.id);img.alt='真实涂鸦';img.style.maxWidth='100%';img.style.height='auto';source.append(img);}
   source.append(node('p',i.text||''),node('small',context(i,'detail').author+' · '+new Date(i.at).toLocaleString()));
   if(!charDrawing)original.append(source);
   else if(i.caption&&!String(body.textContent||'').includes(i.caption))original.append(node('p',i.caption));
   if(Array.isArray(i.responses)&&i.responses.length){
     const replies=node('details');replies.append(node('summary','回应 · '+i.responses.length));
     for(const r of i.responses){const e=node('div');e.append(node('small',(r.author==='user'?'你':sp.charName||'角色')+' · '+new Date(r.at).toLocaleString()),node('p',r.text));replies.append(e);}
     original.append(replies);
   }
   if(charDrawing){$('#cabinet-media').textContent='看原稿';$('#cabinet-media').setAttribute('data-yy-doodle-original',i.id);}
   else{$('#cabinet-media').textContent='操作';$('#cabinet-media').removeAttribute('data-yy-doodle-original');}
   if(i.music||i.score||i.singingTask)$('#cabinet-media').setAttribute('data-yy-play',i.id);
   else $('#cabinet-media').removeAttribute('data-yy-play');
   $('#cabinet-media').onclick=()=>yiyu.openItem(i.id).catch(()=>{});
   detail.removeAttribute('hidden');
 }
 $('#cabinet-close').onclick=()=>detail.setAttribute('hidden','');
 let day='';
 for(const i of rows){
   const date=new Date(i.at).toLocaleDateString();
   if(date!==day){day=date;const h=node('h3',date);h.className='cabinet-day';root.append(h);}
   const b=node('button');b.type='button';b.className='cabinet-object';b.setAttribute('data-yy-item',i.id);b.setAttribute('data-type',i.type);b.setAttribute('aria-label',i.title||String(i.text||'').slice(0,60)||'物件');
   ${check?"art(i,'detail');":""}
   b.append(art(i,'object'));b.onclick=()=>expand(i);root.append(b);
 }
})().catch(e=>{document.querySelector('#cabinet-rows').textContent='暂时无法展示，请切换兼容列表';throw e});
`;}
export function cabinetSamples():Item[]{
 const base={charId:"preview",kind:"item" as const,author:"char" as const,at:Date.UTC(2026,0,1),pinned:false,archived:true,shelf:"history" as const,requestId:"preview"};
 return [{...base,id:"sample-one",type:"text",title:"",text:"今天也有好天气",wasPinned:true,responses:[{id:"sample-reply",author:"user",at:base.at,text:"收到啦"}]},
 {...base,id:"sample-two",type:"lyrics",title:"一段歌词",text:"风吹过来\n星星亮起来"},
 {...base,id:"sample-three",type:"photo",title:"",text:"示例照片（非真实原图）"}];
}
