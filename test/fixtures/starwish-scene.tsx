import AutoSceneStars from '../../features/starwish/AutoSceneStars';
import {takeSceneWishAction} from '../../features/starwish/sceneAction';
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import SceneStars from '../../features/starwish/SceneStars';
import {DB} from '../../utils/db';
import {perform,readState} from '../../features/starwish/storage';
import {buildStoryHistory} from '../../utils/storyTheater';
import '../../components/chat/chatRuntime.generated.css';
const chars=[{id:'scene-preview-a',name:'甲'},{id:'scene-preview-b',name:'乙'}];
function Preview(){const [ready,setReady]=useState(false),[open,setOpen]=useState(!new URLSearchParams(location.search).has('auto')),[rows,setRows]=useState<any[]>([]),[finished,setFinished]=useState(false);const story=new URLSearchParams(location.search).has('story');
 useEffect(()=>{void(async()=>{for(const c of chars){await DB.saveCharacter(c as any);if(!(await readState(c.id)).bottles.length){await perform(c.id,'user',{action:'settings',enabled:true});const b=(await perform(c.id,'user',{action:'create',name:c.name+'的瓶子',kind:'shared',capacity:10,shape:'star',palette:'honey'})).bottleId!;await perform(c.id,'char',{action:'write',bottleId:b,texts:[c.name+'的真实纸条：一起去看海。']});await perform(c.id,'user',{action:'write',bottleId:b,texts:['给'+c.name+'的纸条。']});}}(window as any).sceneQA={DB,readState,buildStoryHistory};setReady(true);})();},[]);
 const scene=story?{source:'story_theater' as const,scopeId:'story-theater:qa',theaterId:'qa'}:{source:'date' as const,scopeId:chars[0].id,dateEncounterId:'qa'};
 const reload=async()=>setRows(await DB.getMessagesByCharId(scene.scopeId,true));
 const generate=async()=>{const c=story?chars[1]:chars[0],state=await readState(c.id);const parsed=takeSceneWishAction('他拿起瓶子，准备拆开。<星愿瓶>'+JSON.stringify({action:'open',charId:c.id,bottleId:state.bottles[0].id,count:1})+'</星愿瓶>',chars);await DB.saveMessage({charId:scene.scopeId,role:'assistant',type:'text',content:parsed.text,metadata:{source:scene.source,dateEncounterId:scene.source==='date'?'qa':undefined,theaterId:story?'qa':undefined,sceneWishAction:parsed.action}});await reload();};
 return ready?<><button onClick={()=>setOpen(true)}>打开</button>{new URLSearchParams(location.search).has('auto')&&<><button onClick={()=>void generate()}>模拟本轮回复</button><p>{rows.find(r=>r.role==='assistant')?.content}</p><button onClick={()=>setFinished(true)}>剧情显示完毕</button><AutoSceneStars messages={rows} ready={finished} scene={scene} characters={chars} onSaved={reload}/></>}{open&&<SceneStars characters={story?chars:[chars[0]]} scene={story?{source:'story_theater',scopeId:'story-theater:qa',theaterId:'qa'}:{source:'date',scopeId:chars[0].id,dateEncounterId:'qa'}} onSaved={async()=>{}} onClose={()=>setOpen(false)}/>}</>:<p>准备中…</p>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
