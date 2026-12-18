import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import Gallery from '../../apps/Gallery';
import DateSettings from '../../components/date/DateSettings';
import DateSession from '../../components/date/DateSession';
import {DB} from '../../utils/db';
import type {CharacterProfile} from '../../types';
import '../../components/chat/chatRuntime.generated.css';
const svg=(fill:string)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="8" height="16" fill="${fill}"/></svg>`);
const mode=new URLSearchParams(location.search).get('surface')||'settings';
const initial={id:'batch2-char',name:'相册测试',description:'界面验收角色',systemPrompt:'仅供本地界面验收',avatar:svg('#f00'),dateBackground:svg('#0f0'),sprites:{},memories:[]} as CharacterProfile;
await DB.saveCharacter(initial);
function Fixture(){
 const [char,setChar]=useState(initial);
 const updateCharacter=async(_id:string,patch:Partial<CharacterProfile>|((c:CharacterProfile)=>Partial<CharacterProfile>))=>{const next={...char,...(typeof patch==='function'?patch(char):patch)};await DB.saveCharacter(next);setChar(next);};
 const noop=()=>{};
 const state={characters:[char],theme:{},userProfile:{name:'用户'},apiConfig:{},apiPresets:[],appearancePresets:[],updateCharacter,updateTheme:noop,addToast:noop,registerBackHandler:()=>noop,closeApp:noop};
 return <OSPreviewProvider value={state as any}><div style={{height:'100dvh',width:'100%',margin:0}}>
 {mode==='gallery'?<Gallery/>:mode==='session'?<DateSession char={char} userProfile={{name:'用户'} as any} messages={[]} peekStatus="" onSendMessage={async()=>''} onReroll={async()=>''} onExit={noop} onEditMessage={noop} onDeleteMessage={noop} onDeleteMessages={async()=>{}} onSettings={noop}/>:<DateSettings char={char} onBack={noop}/>}
 </div></OSPreviewProvider>;
}
document.body.style.margin='0';
createRoot(document.getElementById('root')!).render(<Fixture/>);
