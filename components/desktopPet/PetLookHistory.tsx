import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {SESSION_SPACE_ID} from '../../utils/desktopPet/device';
import {deleteLooks,listLooks,readLook,type LookVersion} from '../../utils/desktopPet/lookHistory';
import {loadPetRuntime,type Project} from '../../utils/desktopPet/runtime';

const pageSize=4;
type Action={kind:'clear'}|{kind:'delete'|'restore'|'save';row:LookVersion};
const stamp=(row:LookVersion)=>new Date(row.updatedAt || row.archivedAt).toLocaleString('zh-CN',{hour12:false});

export function PetLookHistory({id,name,close,restore}:{id:string;name:string;close:()=>void;restore:(project:Project)=>void}){
    const dialog=useRef<HTMLDialogElement>(null);
    const [keys,setKeys]=useState<string[]>([]),[rows,setRows]=useState<LookVersion[]>([]);
    const [page,setPage]=useState(0),[action,setAction]=useState<Action|null>(null);
    const [label,setLabel]=useState(''),[notice,setNotice]=useState('正在读取…'),[busy,setBusy]=useState(false);
    const lock=useRef(false);
    const back=()=>{if(!lock.current){if(action){setAction(null);setNotice('');}else close();}return true;};
    useLocalBackHandler(back,95);
    useLayoutEffect(()=>{
        const el=dialog.current!;
        el.showModal();
        return ()=>el.close();
    },[]);
    useEffect(()=>{
        let live=true;
        void listLooks(id).then(items=>{if(live){setKeys(items);setNotice('');}},()=>{if(live)setNotice('读取失败，请重新打开');});
        return ()=>{live=false;};
    },[id]);
    useEffect(()=>{
        let live=true;
        setRows([]);
        void Promise.all(keys.slice(page*pageSize,(page+1)*pageSize).map(key=>readLook(id,key)))
            .then(items=>{
                if(!live)return;
                setRows(items.filter((row):row is LookVersion=>!!row));
                if(items.some(row=>!row))setNotice('部分版本已不可用，请重新打开');
            },()=>{if(live)setNotice('读取失败，请重新打开');});
        return ()=>{live=false;};
    },[id,page,keys]);
    function ask(next:Action){
        setNotice('');
        if(next.kind==='save')setLabel(name+' · '+stamp(next.row));
        setAction(next);
    }
    async function confirmAction(){
        if(!action || lock.current)return;
        lock.current=true;setBusy(true);setNotice('');
        try{
            if(action.kind==='clear' || action.kind==='delete'){
                const remove=action.kind==='clear'?keys:[action.row.key];
                await deleteLooks(id,remove);
                const remaining=action.kind==='clear'?[]:keys.filter(k=>k!==action.row.key);
                setKeys(remaining);setPage(Math.min(page,Math.max(0,Math.ceil(remaining.length/pageSize)-1)));
            }else{
                const row=await readLook(id,action.row.key);
                if(!row)throw Error('版本已删除，请重新打开');
                if(action.kind==='restore'){restore(row.project);return;}
                const runtime=await loadPetRuntime();
                await runtime.petCloset(SESSION_SPACE_ID,row.project).save(label.trim());
                setNotice('服设已存入我的衣柜');
            }
            setAction(null);
        }catch(error){setNotice(error instanceof Error?error.message:'操作失败，请重试');}
        finally{lock.current=false;setBusy(false);}
    }
    return <dialog className="pet-look-history" ref={dialog} aria-label="历史版本" onCancel={e=>{e.preventDefault();back();}}>
        <header><button onClick={back} disabled={busy} aria-label={action?'取消':'关闭历史版本'}>×</button>
            <strong>历史版本</strong>
            {!action && keys.length>0 && <button onClick={()=>ask({kind:'clear'})}>清空</button>}
        </header>
        {action?<form onSubmit={e=>{e.preventDefault();void confirmAction();}}>
            {action.kind==='clear'?<p>清空{name}的全部 {keys.length} 个历史版本？当前造型、草稿和衣柜都会保留。清空后无法撤销。</p>:
            <><p>{stamp(action.row)}</p>
                {action.kind==='delete'?<p>删除这个历史版本？删除后无法撤销。</p>:
                 action.kind==='restore'?<p>回退到这个版本？会替换当前编辑内容和临时草稿，可以撤销。点保存后才会更换桌宠。</p>:
                 <><p>只把服装和配饰存入「我的衣柜」，不改变当前造型。</p>
                    <input aria-label="服设名称" maxLength={60} value={label} onChange={e=>setLabel(e.target.value)}/></>}
            </>}
            <footer><button type="button" disabled={busy} onClick={back}>取消</button>
                <button className="primary" disabled={busy || (action.kind==='save' && !label.trim())}>
                    {busy?'处理中…':({clear:'确认清空',delete:'确认删除',save:'存为服设',restore:'回退到编辑器'})[action.kind]}
                </button></footer>
        </form>:<>
            <p>{name} · 每次保存不同造型时，上一版会留在这里。</p>
            {!keys.length && !notice && <p>暂时没有历史版本</p>}
            {rows.map(row=><article key={row.key}>
                {row.img && /^data:image\//.test(row.img)?<img src={row.img} alt="历史造型"/>:<span>无预览</span>}
                <div><time>{stamp(row)}</time>
                    <footer><button onClick={()=>ask({kind:'restore',row})}>回退</button>
                        <button onClick={()=>ask({kind:'save',row})}>存为服设</button>
                        <button onClick={()=>ask({kind:'delete',row})}>删除</button></footer>
                </div>
            </article>)}
            {keys.length>pageSize && <footer><button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
                {page+1} / {Math.ceil(keys.length/pageSize)}
                <button disabled={(page+1)*pageSize>=keys.length} onClick={()=>setPage(page+1)}>下一页</button></footer>}
        </>}
        {notice && <p role="status">{notice}</p>}
    </dialog>;
}
