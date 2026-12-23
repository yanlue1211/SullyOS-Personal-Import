import React,{useState,useRef} from 'react';
import type {StoryTheaterEntry} from '../../../types';
import Modal from '../../os/Modal';
import {deleteStoryTail,previewStoryTail,unpackLatestStoryArchive} from '../../../utils/storyTail';

export default function StoryTailActions({entry,box,floor,disabled,onDone}:{
    entry:StoryTheaterEntry;box?:string;floor?:number;disabled:boolean;
    onDone:(next:StoryTheaterEntry)=>void|Promise<void>;
}){
    const [preview,setPreview]=useState<Awaited<ReturnType<typeof previewStoryTail>>>();
    const [unpack,setUnpack]=useState(false);
    const [error,setError]=useState('');
    const [working,setWorking]=useState(false);
    const batch=box&&entry.archives.find(item=>item.id===box);
    const grouped=batch&&batch.reviewItems&&batch.reviewItems.length>1;
    const lock=useRef(false);
    const close=()=>{if(!lock.current){setPreview(undefined);setUnpack(false);setError('');}};
    async function run(commit:boolean){
        if(lock.current||disabled)return;
        lock.current=true;setWorking(true);setError('');
        try{
            if(!commit){
                setPreview(await previewStoryTail(entry,box?{box}:{floor:floor!}));
                return;
            }
            const next=unpack?(await unpackLatestStoryArchive(entry.id,box)).entry:await deleteStoryTail(preview!);
            setPreview(undefined);setUnpack(false);
            await onDone(next);
        }catch(e){setError(e instanceof Error?e.message:'操作失败，请刷新后重试');}
        finally{lock.current=false;setWorking(false);}
    }
    const open=unpack||!!preview;
    return <div className="text-xs py-1">
        {box&&<button disabled={disabled||working} className="min-h-[44px] mr-4 text-violet-700 font-semibold" onClick={()=>{setError('');setUnpack(true);}}>{grouped?'拆开本批事件盒':'拆开事件盒'}</button>}
        <button disabled={disabled||working} className="min-h-[44px] text-rose-600 font-semibold" onClick={()=>void run(false)}>{box?(grouped?'删除本批及之后全部':'删除本盒及之后全部'):'删除这一层及之后全部'}</button>
        {!open&&error&&<p role="alert">{error}</p>}
        <Modal portal isOpen={open} title={unpack?'拆开最新事件盒？':'确认删除剧情后续？'} onClose={close} footer={<>
            <button className="flex-1 py-3 text-sm rounded-xl bg-slate-100" disabled={working} onClick={close}>取消</button>
            <button className="flex-1 py-3 text-sm rounded-xl text-white bg-rose-600" disabled={working||disabled||!!error} onClick={()=>void run(true)}>{unpack?'拆开并保留原文':'永久删除'}</button>
        </>}>
            <div className="space-y-2 text-sm">
                {grouped&&<p>本批的 {batch.reviewItems!.length} 条事件共用同一段原文，将一起处理。</p>}
                {unpack?<p>移除本盒摘要，原文恢复成普通楼层，重新参与续写。</p>:preview&&<>
                    <p>从{box?'最新事件盒开头':'所选楼层'}到末尾共 {preview.tail.length} 层{box?'，包括本盒摘要':''}。删除后无法撤销，不会自动生成新剧情。</p>
                    <p className="break-all">起点：{preview.tail[0].content.slice(0,60)}</p>
                    <p className="break-all">末尾：{preview.tail.at(-1)?.content.slice(0,60)}</p>
                    {!!preview.mirrors.size&&<p>同时删除 {preview.mirrors.size} 条未归档的角色侧记录。</p>}
                </>}
                {box&&<p>已转化的角色记忆会保留，再次转化可能重复。</p>}
                {error&&<p role="alert">{error}</p>}
            </div>
        </Modal>
    </div>;
}
