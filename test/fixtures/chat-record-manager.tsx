import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSProvider,useOS} from '../../context/OSContext';
import ChatRecordManager from '../../components/chat/ChatRecordManager';
import {DB,openDB} from '../../utils/db';
import {countChatRecords} from '../../utils/chatRecordManagement';
function App(){const os=useOS(),[owner,setOwner]=useState({id:'record-role',group:false}),[open,setOpen]=useState(true);(window as any).recordQA={ready:os.isDataLoaded,DB,openDB,countChatRecords};return <><button onClick={()=>{setOwner({id:'record-role',group:false});setOpen(true);}}>私聊</button><button onClick={()=>{setOwner({id:'record-group',group:true});setOpen(true);}}>群聊</button>{open&&<ChatRecordManager key={owner.id} owner={owner} name={owner.group?'测试群':'测试角色'} onClose={()=>setOpen(false)} onImported={()=>{}}/>}</>;}
createRoot(document.getElementById('root')!).render(<OSProvider><App/></OSProvider>);
