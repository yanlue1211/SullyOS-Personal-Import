import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSProvider,useOS} from '../../context/OSContext';
import ChatRecordManager from '../../components/chat/ChatRecordManager';
import {DB,openDB} from '../../utils/db';
import {countChatRecords} from '../../utils/chatRecordManagement';
import ChatHistorySearch from '../../components/chat/ChatHistorySearch';
function App(){const [search,setSearch]=useState('closed');const os=useOS(),[owner,setOwner]=useState({id:'record-role',group:false}),[open,setOpen]=useState(true);(window as any).recordQA={ready:os.isDataLoaded,DB,openDB,countChatRecords};return <><button onClick={()=>{setOwner({id:'record-role',group:false});setOpen(true);}}>私聊</button><button onClick={()=>{setOwner({id:'record-group',group:true});setOpen(true);}}>群聊</button>{open&&<ChatRecordManager key={owner.id} owner={owner} name={owner.group?'测试群':'测试角色'} onFind={()=>{setOpen(false);setSearch("open");}} onClose={()=>setOpen(false)} onImported={()=>{}}/>}{search!=='closed'&&<ChatHistorySearch scene={owner.group?'群聊':'私聊'} charId={owner.id} groupId={owner.group?owner.id:undefined} nameOf={()=>"甲"} userName="我" accept={()=>true} onClose={()=>setSearch('closed')} hidden={search==='away'} onJump={async id=>{(window as any).target=id;setSearch('away');return true;}}/>}{search==='away'&&<button onClick={()=>setSearch('open')}>返回搜索结果</button>}</>;}
createRoot(document.getElementById('root')!).render(<OSProvider><App/></OSProvider>);
