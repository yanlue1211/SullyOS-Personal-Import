import {prepareRestoreStartup} from './utils/restoreGeneration';
prepareRestoreStartup().then(()=>import('./index')).catch(error=>{
 const root=document.getElementById('root')||document.body;
 const message=document.createElement('p'),retry=document.createElement('button');
 message.textContent='无法安全打开存档。'+(error?.message||'请重试');
 retry.textContent='重新打开';retry.onclick=()=>location.reload();
 root.replaceChildren(message,retry);
});
