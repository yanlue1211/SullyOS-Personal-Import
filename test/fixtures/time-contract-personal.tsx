import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import TimeContractCalendar from '../../components/schedule/TimeContractCalendar';
import ScheduleApp from '../../apps/ScheduleApp';
import Launcher from '../../apps/Launcher';
import {OSPreviewProvider} from '../../context/OSContext';
import {MusicPreviewProvider} from '../../context/MusicContext';
import {DB} from '../../utils/db';
import {getLocalDateKey} from '../../utils/localDate';
const today=getLocalDateKey();
function Fixture(){
 const [view,setView]=useState('calendar'),[ready,setReady]=useState(false),[data,setData]=useState<any>({tasks:[],anniversaries:[]});
 const refresh=async()=>setData({tasks:await DB.getAllTasks(),anniversaries:await DB.getAllAnniversaries()});
 useEffect(()=>{void(async()=>{for(let i=0;i<75;i++)await DB.saveTask({id:'qa-task-'+i,title:'生活待办 '+i,deadline:today,supervisorId:'',tone:'gentle',createdAt:i,isCompleted:i===74});await DB.saveAnniversary({id:'qa-event',title:'值得纪念的一天',date:today,charId:''});await refresh();setReady(true);})();},[]);
 useEffect(()=>{window.addEventListener('time-contract-changed',refresh);return()=>window.removeEventListener('time-contract-changed',refresh);},[]);
 const os:any={theme:{},updateTheme:()=>{},openApp:setView,closeApp:()=>setView('calendar'),characters:[],characterGroups:[],apiConfig:{apiKey:'',baseUrl:'',model:''},userProfile:{name:'测试用户'},addToast:()=>{},activeCharacterId:null,isDataLoaded:true,unreadMessages:{},lastMsgTimestamp:0,customIcons:{},virtualTime:{hours:9,minutes:0}};
 return <OSPreviewProvider value={os}><MusicPreviewProvider value={{current:null,playing:false,progress:0,duration:0} as any}><div className="h-full flex flex-col"><nav className="shrink-0 p-2"><button onClick={()=>setView('calendar')}>桌面日历</button><button onClick={()=>setView('launcher')}>完整桌面</button><button onClick={()=>setView('schedule')}>时光契约</button></nav><div className="flex-1 min-h-0 overflow-hidden">{ready&&(view==='calendar'?<TimeContractCalendar contentColor="#475569" openApp={setView} {...data} characters={[]} mode="minimal"/>:view==='launcher'?<Launcher/>:<ScheduleApp/>)}</div></div></MusicPreviewProvider></OSPreviewProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
