import React, { useEffect, useRef, useState } from "react";
import { buildDocument, readRpc, YIYU_SANDBOX } from "../features/yiyu/runner";
import { type Design, type Item } from "../features/yiyu/schema";
import {drawingPresentation} from "../features/yiyu/presentation";
import {doodleSvg} from "../features/yiyu/doodle";
import { readPhotoPreview } from "../features/yiyu/photoPreview";
import { list, getItem, type View } from "../features/yiyu/storage";
import YiyuCardPlayer from './YiyuCardPlayer';
import {cardKind} from '../features/yiyu/cardPlayback';
import { deliverYiyuFonts } from '../features/yiyu/fonts';
export default function YiyuRunner({
  charId,
  design,
  preview = false,
  view = "current",
  charName = "",
  cabinetPage,
  onItem,
  onAction,
  onView,
  onError,
}: {
  charId: string;
  design: Design;
  preview?: boolean;
  view?: View;
  charName?: string;
  /** A host-selected page, including synthetic preview rows only. */
  cabinetPage?: Item[];
  onItem: (id: string, original?:boolean) => void;
  onAction?: (id: string) => void;
  onView: (view: View) => void;
  onError?: (error: string) => void;
}) {
  const [slot,setSlot]=useState<{item:Item;press:number;session:string;port:MessagePort}>();
  const ref = useRef<HTMLIFrameElement>(null),
    bind = useRef<() => void>(),
    callbacks = useRef({ onItem, onAction, onView, onError });
  callbacks.current = { onItem, onAction, onView, onError };
  // IndexedDB refreshes return new objects even for the same published design.
  // Do not tear down a live worker or race its MessageChannel on those refreshes.
  const designKey = JSON.stringify(design);
  const cabinetKey = cabinetPage === undefined ? "" : JSON.stringify(cabinetPage);
  const [doc, setDoc] = useState<{ html: string; session: string }>(),
    [stopped, setStopped] = useState(false);
  useEffect(() => {
    let active = true,
      loads = 0,
      count = 0,
      start = performance.now();
    let port: MessagePort | undefined;
    let queue = Promise.resolve();
    let last = 0;
    const listed=new Set<string>();
    let layout=0;
    setSlot(undefined);
    const photoIds=new Set<string>();
    const photos=new Map<string,string|undefined>();
    const doodleIds=new Set<string>();
    const session = crypto.randomUUID();
    const fontController=new AbortController();
    const stop = () => {
      active = false;
      fontController.abort();
      port?.close();
    };
    bind.current = () => {
      if (!active) return;
      if (++loads > 1) {
        stop();
        setStopped(true);
        return;
      }
      const channel = new MessageChannel();
      port = channel.port1;
      port.onmessage = (e) => {
        if (!active) return;
        // This port belongs only to the trusted iframe renderer, never to theme JS.
        if(!preview&&typeof e.data?.mediaPress==='string'){
          const id=e.data.mediaPress,press=++layout;
          if(!listed.has(id))return;
          void getItem(charId,id).then(item=>{
            if(active&&press===layout&&cardKind(item))setSlot({item,press,session,port:channel.port1});
          }).catch(()=>{if(active)callbacks.current.onError?.('作品已变化，请重新打开')});
          return;
        }
        if(e.data?.mediaClosed===true){layout++;setSlot(undefined);return}
        const r = readRpc(e.data);
        if (!r || Number(r.id) <= last) {
          stop();
          setStopped(true);
          return;
        }
        last = Number(r.id);
        if (performance.now() - start > 10000) {
          start = performance.now();
          count = 0;
        }
        if (++count > 60) {
          stop();
          setStopped(true);
          return;
        }
        queue = queue.then(async () => {
          if (!active) return;
          try {
            let value: unknown;
            if (r.method === "reportError") {
              if (typeof r.args[0] !== "string" || r.args[0].length > 2000)
                throw Error("运行错误格式无效");
              callbacks.current.onError?.(r.args[0]);
              value = true;
            } else if (r.method === "reportReady") value = true;
            else if (r.method === "getSpace")
              value = { name: design.name, description: design.description, view, capacity: design.sceneCapacity ?? 20, charName };
            else if (r.method === "list") {
              const a = r.args[0] || {};
              if (
                !["current", "history", "all", "favorites", "charFavorites", "mine"].includes(
                  a.view || "current",
                ) ||
                (a.cursor !== undefined &&
                  (!Array.isArray(a.cursor) ||
                    a.cursor.length !== 2 ||
                    !Number.isFinite(a.cursor[0]) ||
                    typeof a.cursor[1] !== "string")) ||
                (a.query !== undefined && typeof a.query !== "string") ||
                (a.limit !== undefined &&
                  (!Number.isInteger(a.limit) || a.limit < 1 || a.limit > 30))
              )
                throw Error("列表参数无效");
              value = cabinetPage !== undefined
                ? {items:cabinetPage.filter(i=>preview||i.charId===charId).slice(0,20)}
                : preview
                ? { items: [] }
                : await list(charId, {
                    view: a.view,
                    cursor: a.cursor,
                    query: a.query,
                    limit: a.limit,
                  });
              for(const i of (value as {items:Item[]}).items){
                if((preview||i.charId===charId)&&i.type==="doodle"&&i.drawing){
                  if(doodleIds.size>=60&&!doodleIds.has(i.id))doodleIds.delete(doodleIds.values().next().value!);
                  doodleIds.add(i.id);
                }
              }
              const page=value as {items:Item[]};
              value={...page,items:page.items.map(drawingPresentation)};
              if(!preview){
                for(const i of (value as {items:Item[]}).items){
                  if(i.charId===charId&&cardKind(i)){
                    if(listed.size>=100&&!listed.has(i.id))listed.delete(listed.values().next().value!);
                    listed.add(i.id);
                  }
                  if(i.charId===charId&&i.author==="user"&&i.type==="photo"){
                    if(photoIds.size>=60&&!photoIds.has(i.id))photoIds.delete(photoIds.values().next().value!);
                    photoIds.add(i.id);
                  }
                }
              }
            } else if (r.method==="photoPreview") {
              const id=r.args[0];
              if(preview||typeof id!=="string"||!photoIds.has(id))throw Error("图片不在已读取的当前角色列表");
              if(!photos.has(id)){
                if(photos.size>=60)throw Error("本次图片预览达到上限");
                const i=await getItem(charId,id);
                if(i.author!=="user"||i.type!=="photo")throw Error("不是真实User图片留言");
                photos.set(id,await readPhotoPreview(charId,id).catch(()=>undefined));
              }
              value=photos.get(id)||null;
            } else if(r.method==="doodlePreview"){
              const id=r.args[0];
              if(typeof id!=="string"||!doodleIds.has(id))throw Error("涂鸦不在已读取的当前角色列表");
              const item=preview?cabinetPage?.find(i=>i.id===id):await getItem(charId,id);
              if(!item||item.type!=="doodle"||!item.drawing)throw Error("暂无真实涂鸦");
              value="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(doodleSvg(item.drawing));
            } else if (r.method === "openItem" || r.method === "openActions" || r.method==="openDoodleOriginal") {
              if (preview) throw Error("预览不打开私人内容");
              if (typeof r.args[0] !== "string") throw Error("内容ID无效");
              if(cabinetPage!==undefined&&!cabinetPage.some(i=>i.charId===charId&&i.id===r.args[0]))throw Error("不在当前整理柜页");
              const item=await getItem(charId, r.args[0]);
              if(r.method==="openDoodleOriginal"&&(item.type!=="doodle"||!item.drawing||!doodleIds.has(item.id)))throw Error("涂鸦原件不在当前列表");
              if(active){
                if(r.method==="openActions")(callbacks.current.onAction||callbacks.current.onItem)(r.args[0]);
                else callbacks.current.onItem(r.args[0],r.method==="openDoodleOriginal");
              }
              value = true;
            } else {
              if (preview || cabinetPage!==undefined) throw Error("此视图不执行导航");
              if (
                !["current", "history", "all", "favorites", "charFavorites", "mine"].includes(r.args[0])
              )
                throw Error("入口无效");
              if (active) callbacks.current.onView(r.args[0]);
              value = true;
            }
            if (active) port?.postMessage({ id: r.id, ok: true, value });
          } catch (e) {
            if (active)
              port?.postMessage({
                id: r.id,
                ok: false,
                error: e instanceof Error ? e.message : "空间操作失败",
              });
          }
        });
      };
      ref.current?.contentWindow?.postMessage({ yiyuSession: session }, "*", [
        channel.port2,
      ]);
      void deliverYiyuFonts(design,channel.port1,fontController.signal);
    };
    setStopped(false);
    setDoc({ html: buildDocument(design, session), session });
    return () => {
      stop();
      bind.current = undefined;
    };
  }, [charId, designKey, preview, view, charName,cabinetKey]);
  return stopped ? (
    <p role="status">这套美化已停止运行，可从管理菜单切换版本。</p>
  ) : doc ? (
    <>
    <iframe
      key={doc.session}
      ref={ref}
      title={cabinetPage!==undefined?"一隅整理柜物件":preview ? "一隅美化预览" : "一隅个人空间"}
      sandbox={YIYU_SANDBOX}
      referrerPolicy="no-referrer"
      allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'"
      srcDoc={doc.html}
      onLoad={() => bind.current?.()}
      className="yy-frame"
    />
    {!preview&&slot&&slot.session===doc.session&&slot.item.charId===charId&&
      <YiyuCardPlayer key={slot.item.id} item={slot.item} press={slot.press}
        notify={(state,label)=>slot.port.postMessage({mediaState:{id:slot.item.id,state,label}})}/>}
    </>
  ) : null;
}
