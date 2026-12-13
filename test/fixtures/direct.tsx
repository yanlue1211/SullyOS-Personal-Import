import React from 'react';
import {createRoot} from 'react-dom/client';
import YiyuRunner from '../../components/YiyuRunner';
import {defaultDesign} from '../../features/yiyu/schema';
import {transact} from '../../features/yiyu/storage';
import {DB} from '../../utils/db';

export async function mount(){
  const charId='yiyu-b';
  await DB.saveAssetRaw('songwriting:haimian-voice:'+charId,{id:'42',state:'ready'});
  await transact(charId,true,async s=>{s.put({id:'item:direct',kind:'item',charId,at:Date.now(),
    shelf:'current',author:'char',type:'singing',title:'窗边',text:'今天阳光很好',score:'12345671'})});
  const root=document.createElement('div');
  document.body.replaceChildren(root);
  const design={...defaultDesign,html:'<section>窗边<button>打开播放</button></section><button data-yy-play="item:direct" class="record">♫</button>' ,
    css:'section{padding:30px}button{padding:10px}section{animation:lift .7s both}@keyframes lift{from{transform:translateY(60px);opacity:.3}to{transform:none;opacity:1}}.record[data-yy-state=playing]{color:rgb(100, 30, 40)}',js:'(async()=>{await yiyu.list({view:"current"})})()'};
  createRoot(root).render(<div className="yy-app"><div className="yy-stage" style={{height:400,flex:'none'}}>
    <YiyuRunner charId={charId} design={design} onItem={()=>{}} onAction={id=>root.dataset.action=id} onView={()=>{}}/>
  </div></div>);
}
