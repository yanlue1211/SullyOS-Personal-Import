import {aggregateRuntimeError,buildRuntimeErrorLog} from '../../utils/runtimeErrors';
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import StatusBar from '../../components/os/StatusBar';
import ErrorDialog from '../../components/os/ErrorDialog';
import SystemErrorDiagnosticDetails from '../../components/SystemErrorDiagnosticDetails';
import type {SystemLog} from '../../types';
const advice={title:'音迹身份验证失败',action:'请检查音频设置里的Key。'};
const logs:SystemLog[]=[1,2].map(n=>({id:'a'+n,timestamp:n,type:'network',source:'音迹',message:'HTTP 401',detail:'Bearer abcdefghijklmnopqrstuvwxyz\nError: failed',advice}));
function App(){
 const [items,setItems]=useState(logs),[open,setOpen]=useState(false);
 useEffect(()=>{const receive=(event:ErrorEvent)=>setItems(old=>aggregateRuntimeError(old,buildRuntimeErrorLog(event,'error',{appName:'测试前台'})));window.addEventListener('error',receive);return()=>window.removeEventListener('error',receive);},[]);
 (window as any).diagnosticTest={add:()=>setItems(old=>[{...logs[0],id:'new-'+Date.now()},...old]),passive:()=>setItems([{...logs[0],id:'silent',silent:true}]),items,
 burst:(count:number)=>{for(let i=0;i<count;i++)window.dispatchEvent(new ErrorEvent('error',{message:'Script error.'}));},
 reset:()=>setItems([]),loadScript:(cors:boolean)=>{const script=document.createElement('script');if(cors)script.crossOrigin='anonymous';script.src=`http://127.0.0.1:5184/${cors?'visible':'opaque'}.js`;document.head.append(script);} };
 return <OSPreviewProvider value={{theme:{statusBarMode:'hidden'},virtualTime:{hours:12,minutes:0},systemLogs:items,clearLogs:()=>setItems([])} as any}>
  <StatusBar/>
  <main className="pt-20 px-5 space-y-4 text-sm"><button onClick={()=>setOpen(true)}>打开长报错</button><p data-testid="chat-error">SYSTEM ERROR · 既有聊天报错仍保留</p><SystemErrorDiagnosticDetails/></main>
  <ErrorDialog isOpen={open} title="音迹" advice={advice} details={'HTTP 401\nError: unauthorized\n at main-abc123.js:123:45\nBearer abcdefghijklmnopqrstuvwxyz'} onClose={()=>setOpen(false)}/>
 </OSPreviewProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
