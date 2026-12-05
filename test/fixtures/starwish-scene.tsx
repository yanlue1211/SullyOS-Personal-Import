import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import SceneStars from '../../features/starwish/SceneStars';
import {DB} from '../../utils/db';
import {perform,readState} from '../../features/starwish/storage';
import {buildStoryHistory} from '../../utils/storyTheater';
import '../../components/chat/chatRuntime.generated.css';
const chars=[{id:'scene-preview-a',name:'甲'},{id:'scene-preview-b',name:'乙'}];
function Preview(){const [ready,setReady]=useState(false),[open,setOpen]=useState(true);const story=new URLSearchParams(location.search).has('story');
 useEffect(()=>{void(async()=>{for(const c of chars){await DB.saveCharacter(c as any);if(!(await readState(c.id)).bottles.length){await perform(c.id,'user',{action:'settings',enabled:true});const b=(await perform(c.id,'user',{action:'create',name:c.name+'的瓶子',kind:'shared',capacity:10,shape:'star',palette:'honey'})).bottleId!;await perform(c.id,'char',{action:'write',bottleId:b,texts:[c.name+'的真实纸条：一起去看海。']});await perform(c.id,'user',{action:'write',bottleId:b,texts:['给'+c.name+'的纸条。']});}}(window as any).sceneQA={DB,readState,buildStoryHistory};setReady(true);})();},[]);
 return ready?<><button onClick={()=>setOpen(true)}>打开</button>{open&&<SceneStars characters={story?chars:[chars[0]]} scene={story?{source:'story_theater',scopeId:'story-theater:qa',theaterId:'qa'}:{source:'date',scopeId:chars[0].id,dateEncounterId:'qa'}} onSaved={async()=>{}} onClose={()=>setOpen(false)}/>}</>:<p>准备中…</p>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
