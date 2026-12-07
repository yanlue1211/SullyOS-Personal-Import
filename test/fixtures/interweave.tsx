import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import InterweaveApp from '../../apps/InterweaveApp';
import {DB} from '../../utils/db';
import {emptyState,newNetwork,newPerson,newPair} from '../../features/interweave/model';
import {readState,saveState} from '../../features/interweave/storage';
const characters=Array.from({length:8},(_,i)=>({id:'weave-ui-'+i,name:'测试角色'+i,avatar:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#638c7c"/></svg>'),systemPrompt:'测试性格',memories:[]}));
function Fixture(){const [ready,setReady]=useState(false);useEffect(()=>{void(async()=>{for(const c of characters)await DB.saveCharacter(c as any);if(!(await readState()).networks.length){const s=emptyState(),n=newNetwork('测试关系网');s.networks.push(n);for(let i=0;i<7;i++){const p=newPerson('人物'+i);p.id='person'+i;p.charIds=[characters[i].id];if(!i)p.charIds.push(characters[7].id);s.people.push(p);n.personIds.push(p.id);}for(let i=0;i<7;i++)for(let j=i+1;j<7;j++){const p=newPair('person'+i,'person'+j);p.fields={relation:'队友',aToB:('长文态度\n完整第二段。').repeat(60),bToA:'反向独立态度',cpNames:'测试CP'+i+j};n.pairs.push(p);}await saveState(s);}(window as any).weaveQA={DB,readState,saveState,ready:true};setReady(true);})();},[]);return ready?<OSPreviewProvider value={{characters,closeApp:()=>{},addToast:()=>{}} as any}><InterweaveApp/></OSPreviewProvider>:<p>正在准备测试关系网…</p>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
