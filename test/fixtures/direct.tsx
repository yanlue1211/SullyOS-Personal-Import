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
  const design={...defaultDesign,html:'<section>窗边<button>打开播放</button></section>',
    css:'section{padding:30px}button{float:right;padding:10px}',js:'(async()=>{await yiyu.list({view:"current"})})()'};
  createRoot(root).render(<div className="yy-app"><div className="yy-stage" style={{height:400,flex:'none'}}>
    <YiyuRunner charId={charId} design={design} onItem={()=>{}} onView={()=>{}}/>
  </div></div>);
}
