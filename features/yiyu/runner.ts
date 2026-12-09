import { WORKROOM_CSP, WORKROOM_SANDBOX } from "../workroom/runner";
import { readDesign, type Design } from "./schema";
export { WORKROOM_SANDBOX as YIYU_SANDBOX };
export const METHODS = [
  "getSpace",
  "list",
  "openItem",
  "openView",
  "reportError",
  "reportReady",
] as const;
export function readRpc(value: unknown) {
  const v = value as any;
  try {
    if (
      !v ||
      typeof v !== "object" ||
      !/^\d{1,10}$/.test(v.id) ||
      !METHODS.includes(v.method) ||
      !Array.isArray(v.args) ||
      v.args.length > 1 ||
      JSON.stringify(v).length > 4000
    )
      return;
    return v as { id: string; method: (typeof METHODS)[number]; args: any[] };
  } catch {
    return;
  }
}
/** Reuses the workroom opaque-origin sandbox/CSP. A dedicated port grants only read/display capabilities. */
export function buildDocument(design: Design, session: string) {
  readDesign(design);
  const bootstrap = `(()=>{const session=${JSON.stringify(session).replace(/</g, "\\u003c")};let port,seq=0;const pending=new Map(),waiting=[];const call=(method,...args)=>new Promise((resolve,reject)=>{if(pending.size>=30)return reject(Error('请求过多'));const id=String(++seq);const timer=setTimeout(()=>{pending.delete(id);reject(Error('空间接口超时'))},10000);pending.set(id,{resolve,reject,timer});const message={id,method,args};if(port)port.postMessage(message);else waiting.push(message)});Object.defineProperty(window,'yiyu',{value:Object.freeze({getSpace:()=>call('getSpace'),list:options=>call('list',options||{}),openItem:id=>call('openItem',id),openView:view=>call('openView',view)}),writable:false,configurable:false});function init(e){if(e.source!==parent||e.data?.yiyuSession!==session||!e.ports[0]||port)return;port=e.ports[0];port.onmessage=e=>{const r=pending.get(e.data?.id);if(!r)return;pending.delete(e.data.id);clearTimeout(r.timer);e.data.ok?r.resolve(e.data.value):r.reject(Error(e.data.error||'接口失败'))};window.removeEventListener('message',init);waiting.splice(0).forEach(m=>port.postMessage(m))}window.addEventListener('message',init);window.addEventListener('error',e=>{void call('reportError',String(e.message).slice(0,2000)).catch(()=>{})});window.addEventListener('unhandledrejection',e=>{void call('reportError',String(e.reason).slice(0,2000)).catch(()=>{})});window.addEventListener('DOMContentLoaded',()=>{void call('reportReady').catch(()=>{})},{once:true});})();`;
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    WORKROOM_CSP +
    '"><meta name="viewport" content="width=device-width,initial-scale=1"><script>' +
    bootstrap +
    "</script><style>html,body{margin:0;width:100%;min-height:100%;font-family:system-ui}*{box-sizing:border-box}img,video,svg{max-width:100%}button{touch-action:manipulation}</style><style>" +
    design.css +
    "</style></head><body>" +
    design.html +
    "<script>" +
    design.js +
    "</script></body></html>"
  );
}
