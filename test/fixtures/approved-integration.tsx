import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import AmsgCloudGenSettings,{mergeCloudGenSwitch} from '../../components/settings/AmsgCloudGenSettings';
import TurnRevisionDialog from '../../components/chat/TurnRevisionDialog';
import type {Message} from '../../types';
const original={id:1,charId:'qa',role:'assistant',type:'text',content:'原回复保持在这里。',timestamp:1} as Message;
function App(){
 const [cloudGen,setCloudGen]=useState({dream:{enabled:true,notify:true}}),[instant,setInstant]=useState(true),[dialog,setDialog]=useState(false),[content,setContent]=useState(original.content);
 return <main><AmsgCloudGenSettings prefix="qa" instantOn={instant} instantDisabled={false} onToggleInstant={()=>setInstant(v=>!v)} cloudGen={cloudGen} disabled={false} onChangeCloudGen={(purpose,patch)=>setCloudGen(saved=>mergeCloudGenSwitch(saved,purpose,patch) as typeof saved)}/><p data-current>{content}</p><button onClick={()=>setDialog(true)}>打开对话校准</button>{dialog&&<TurnRevisionDialog charId="qa" charName="角色" canRevise roundRows={[original]} onClose={()=>setDialog(false)} onPreview={async(mode,guidance)=>({mode,originals:[original],bubbles:[{type:'text',content:`候选回复：${guidance}`,metadata:{innerVoice:{state:'放下杯子',thoughts:'不说出口的新想法',undercurrent:''}}} ]})} onAccept={async preview=>setContent(preview.bubbles[0].content)}/>}</main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
