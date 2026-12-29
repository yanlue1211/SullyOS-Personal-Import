// A stop applies to this character's calendar date. A later explicit retry is allowed.
const memory = new Map<string, {date:string; at:number}>();
const key = (id:string) => 'personal_schedule_stop_v1:' + id;
export function stoppedAt(id:string,date:string) {
    let at = memory.get(id)?.date===date ? memory.get(id)!.at : 0;
    try {
        const v=JSON.parse(localStorage.getItem(key(id)) || 'null');
        if(v?.date===date && Number.isFinite(v.at)) at=Math.max(at,v.at);
    } catch { /* private browsing */ }
    return at;
}
export function stopDay(id:string,date:string) {
    const value={date,at:Date.now()};
    memory.set(id,value);
    try { localStorage.setItem(key(id),JSON.stringify(value)); } catch { /* retain for this tab */ }
    notifySchedule();
}
export const rounds=new Map<string,AbortController>();
export const roundKey=(id:string,date:string)=>id+':'+date;
export function notifySchedule(){
    if(typeof window!=='undefined') window.dispatchEvent(new Event('schedule-round-change'));
}
