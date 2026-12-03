import React,{useRef,useState} from 'react';
import type {CharacterProfile} from '../types';
import {useConfirmDialog} from '../hooks/useConfirmDialog';
import {shareOrDownloadBlob} from '../utils/shareExport';
export default function DatabaseRescueActions(){
    const busy=useRef(false),[status,setStatus]=useState('');
    const [candidates,setCandidates]=useState<Array<{id:string;candidate:CharacterProfile|null}>>([]);
    const {requestConfirm,confirmDialog}=useConfirmDialog({portal:true,zIndex:2147483647});
    const run=async(task:(db:IDBDatabase,api:typeof import('../utils/databaseRescueExport'))=>Promise<void>)=>{
        if(busy.current)return;busy.current=true;let db:IDBDatabase|undefined;
        try{const api=await import('../utils/databaseRescueExport');db=await api.openExistingRescueDatabase();await task(db,api);}
        catch(error){setStatus(error instanceof Error?error.message:'操作未完成，请保留原存档后重试。');}
        finally{db?.close();busy.current=false;}
    };
    return <div><div className="database-guard-actions">
        <button type="button" onClick={()=>void run(async(db,api)=>{
            const result=await api.exportDamagedDatabaseRescue(db,setStatus);
            const saved=await shareOrDownloadBlob({blob:result.blob,fileName:'糯米机-只读抢救.zip',preferDownloadOnWeb:true});
            setStatus(saved==='cancelled'?'已取消保存，原存档未改动。':`抢救包已生成。跳过${result.report.skipped.length}条记录、${result.report.missingMedia.length}份素材；请查看包内报告。`);
        })}>只读抢救导出</button>
        <button type="button" onClick={()=>void run(async(db,api)=>{const rows=await api.findCharacterRecoveryCandidates(db);setCandidates(rows);setStatus(rows.length?'请核对候选后逐个决定是否恢复。':'没有找到明确不可读的角色记录，未覆盖任何角色。');})}>查看角色恢复候选</button>
    </div>{candidates.map(row=><div key={row.id}>
        <p>{row.candidate?`${row.candidate.name} · ${row.id}`:`${row.id}：没有可读安全副本，可先导出抢救包。`}</p>
        {row.candidate&&<details><summary>查看候选内容</summary><pre className="whitespace-pre-wrap break-words">{JSON.stringify(row.candidate,null,2)}</pre></details>}
        {row.candidate&&<button type="button" onClick={()=>void run(async(db,api)=>{
            if(!await requestConfirm({title:'恢复这位角色？',message:`只恢复刚才查看的「${row.candidate!.name}」安全副本。聊天与记忆保持原归属，正常或已删除角色不会被覆盖。`,confirmText:'确认恢复'}))return;
            await api.confirmCharacterRecovery(db,row.candidate!);setCandidates(previous=>previous.filter(item=>item.id!==row.id));setStatus('角色副本已恢复。请点重新读取后核对。');
        })}>确认这份候选</button>}
    </div>)}{status&&<p role="status">{status}</p>}{confirmDialog}</div>;
}
