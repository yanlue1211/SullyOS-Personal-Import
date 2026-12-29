import React, {useEffect,useState} from 'react';
import type {CharacterProfile} from '../../types';
import {getScheduleDateKey} from '../../utils/scheduleTime';
import {cancelCloudGenJob,getCloudGenJob,subscribeCloudGenJobs} from '../../utils/cloudGen/registry';
import {stopDay,stoppedAt,roundKey,rounds} from '../../utils/scheduleStop';

export default function ScheduleStop({char}:{char:CharacterProfile}) {
    const [,update]=useState(0);
    const [error,setError]=useState('');
    useEffect(()=>{
        const refresh=()=>update(n=>n+1);
        const off=subscribeCloudGenJobs(refresh);
        window.addEventListener('schedule-round-change',refresh);
        window.addEventListener('storage',refresh);
        const timer=setInterval(refresh,60000);
        refresh();
        return ()=>{clearInterval(timer);off();window.removeEventListener('schedule-round-change',refresh);window.removeEventListener('storage',refresh)};
    },[char.id]);
    const date=getScheduleDateKey(char);
    const controller=rounds.get(roundKey(char.id,date));
    const job=getCloudGenJob(char.id,'schedule');
    const cloud=job?.status==='running' && (job.context as {date?:string})?.date===date ? job : null;
    if (!controller && !cloud) return error || stoppedAt(char.id,date)
        ? <p className="text-xs text-center py-1">{error||'今天已停止自动生成，仍可手动重排'}</p> : null;
    return <button type="button" className="text-xs py-2 px-3 rounded-full bg-black/5" onClick={()=>{
        stopDay(char.id,date);
        controller?.abort();
        if(cloud) void cancelCloudGenJob(cloud.jobId).catch(()=>setError('已停止接收，后台取消未确认'));
    }}>停止生成今日日程</button>;
}
