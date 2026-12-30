import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import Calendar from '../../features/itinerary/Calendar';
import TimeContractCalendar from '../../components/schedule/TimeContractCalendar';
import {OSPreviewProvider} from '../../context/OSContext';
import {empty,clock,day,type Entry} from '../../features/itinerary/model';
import {getLocalDateKey} from '../../utils/localDate';
import {readPlan,savePlan} from '../../features/itinerary/store';
const chars=[{id:'a',name:'成员甲',avatar:'🐱'},{id:'b',name:'成员乙',avatar:'🐶'},{id:'c',name:'成员丙',avatar:'🐻'},{id:'copy',name:'成员甲',avatar:'🦊'}] as any[];
const current=getLocalDateKey().slice(0,7);const [year,m]=current.split('-').map(Number);const month=new Date(Date.UTC(year,m,1)).toISOString().slice(0,7);
const selected=month+'-02';
const make=(id:string,title:string,members:string[],date:string,start:string,end:string,place:string,kind:Entry['kind']='工作',state:Entry['state']='确定',note?:string):Entry=>({id,title,members,place,start:date+'T'+start,end:date+'T'+end,notice:clock(),kind,state,note});
function Fixture(){
 const [ready,setReady]=useState(false),[show,setShow]=useState('agenda');
 useEffect(()=>{void(async()=>{const plan=await readPlan();await savePlan({...empty(),rev:plan.rev,members:['a','b','c'],follows:{copy:'a'},names:Object.fromEntries(chars.map(c=>[c.id,c.name])),months:[month],entries:[
 make('a1','长沙节目录制',['a'],selected,'00:00','23:59','长沙','工作','确定','时间待定'),
 make('a2','小分队物料',['a','b'],month+'-03','15:00','17:00','北京'),
 make('a3','商务拍摄',['b'],selected,'14:00','18:00','北京'),
 {...make('b1','声乐合练',['b'],selected,'16:00','19:00','北京','模拟'),notice:selected+'T08:00'},
 make('c1','微博营业（随拍）',['c'],selected,'18:00','18:15','北京','模拟'),
 make('p1','私下约饭',['a'],month+'-05','20:00','21:00','北京','私人'),
 make('p2','私人日程',['copy'],month+'-06','12:00','14:00','北京','私人'),
 make('w2','全团舞台排练',['a','b','c'],month+'-10','10:00','17:00','北京','工作','暂定'),
 {...make('concert','演示演唱会',['a'],month+'-25','19:00','22:00','长沙'),performance:'演唱会'},
 ]});setReady(true);})();},[]);
 const os:any={characters:chars,apiPresets:[],apiConfig:{},userProfile:{name:'演示'},addToast:()=>{}};
 return <OSPreviewProvider value={os}><div className="h-full flex flex-col"><nav className="shrink-0 px-3 py-2 text-xs flex gap-3"><button onClick={()=>setShow('agenda')}>行程页</button><button onClick={()=>setShow('desktop')}>桌面日历</button></nav><div className="flex-1 min-h-0 overflow-auto p-2">{ready&&(show==='agenda'?<Calendar date={selected}/>:<TimeContractCalendar characters={chars} mode="minimal" contentColor="#475569" openApp={()=>setShow('agenda')} tasks={[]} anniversaries={[]}/>)}</div></div></OSPreviewProvider>
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
