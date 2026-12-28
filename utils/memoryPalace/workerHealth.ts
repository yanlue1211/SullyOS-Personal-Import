import { isAmsg2WorkerActive, AMSG_GLOBAL_CONFIG_EVENT } from '../amsgGlobalGate';

// Device-only, never exported with account or memory settings.
const KEY = 'local_worker_outage_v1';
const PLATES = 'local_cloud_plates_opt_in_v1';
export const WORKER_HEALTH_EVENT = 'sully-worker-health';
export const THREE_DAYS = 72 * 3600_000;
type Endpoint = {workerUrl:string;enabled?:boolean;userId?:string};
type Outage = {scope:string;first:number;last:number;notified?:number};
export const cloudPlatesEnabled = () => {
    try { return localStorage.getItem(PLATES) === '1'; } catch { return false; }
};
export function setCloudPlates(enabled:boolean) {
    if (enabled) localStorage.setItem(PLATES,'1');
    else localStorage.removeItem(PLATES);
}
function scope(config:Endpoint) {
    // No address, token or account identifier in the outage record.
    let n=0;
    for (const c of config.workerUrl.trim().replace(/\/+$/,'')+'|'+(config.userId||'')) n=(Math.imul(n,31)+c.charCodeAt(0))|0;
    return String(n);
}
function read():Outage|null {
    try {
        const item=JSON.parse(localStorage.getItem(KEY)||'null');
        return Number.isFinite(item?.first)&&Number.isFinite(item?.last)?item:null;
    } catch { return null; }
}
function write(next:Outage|null) {
    try {
        if(next) localStorage.setItem(KEY,JSON.stringify(next));
        else localStorage.removeItem(KEY);
        window.dispatchEvent(new Event(WORKER_HEALTH_EVENT));
    } catch { /* A status indicator must never break a request. */ }
}
export function resetWorkerHealth(config:Endpoint) {
    const item=read();
    if(item && (!isAmsg2WorkerActive(config)||item.scope!==scope(config))) write(null);
}
export function recordWorkerContact(config:Endpoint,ok:boolean,now=Date.now()) {
    const item=read();
    if(!isAmsg2WorkerActive(config)) return;
    if(ok) { if(item?.scope===scope(config)) write(null); return; }
    if(!item || item.scope!==scope(config) || item.first>now) write({scope:scope(config),first:now,last:now});
    else if(now-item.last>=60000 || (now-item.first>=THREE_DAYS && item.last-item.first<THREE_DAYS)) write({...item,last:now});
}
export function workerStalled() {
    const item=read();
    return !!item && item.last-item.first>=THREE_DAYS;
}
export function watchWorkerHealth(notify:()=>void) {
    const reset=(e:Event)=>resetWorkerHealth((e as CustomEvent).detail);
    const check=async()=>{
        if(document.visibilityState==='hidden') return;
        const item=read();
        if(!item) return;
        const {ActiveMsgStore}=await import('../activeMsgStore');
        const config=await ActiveMsgStore.getGlobalConfig();
        resetWorkerHealth(config);
        const current=read();
        if(!current || !workerStalled() || Date.now()-(current.notified||0)<86400000) return;
        write({...current,notified:Date.now()});
        notify();
    };
    const run=()=>{void check().catch(()=>{});};
    window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT,reset);
    window.addEventListener(WORKER_HEALTH_EVENT,run);
    document.addEventListener('visibilitychange',run);
    run();
    return ()=>{
        window.removeEventListener(AMSG_GLOBAL_CONFIG_EVENT,reset);
        window.removeEventListener(WORKER_HEALTH_EVENT,run);
        document.removeEventListener('visibilitychange',run);
    };
}
