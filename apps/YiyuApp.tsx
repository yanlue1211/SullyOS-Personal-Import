import { CollectionPatch } from '../features/personal/appearance';
import { shareOrDownloadBlob } from '../utils/shareExport';
import { StoryArt } from '../features/personal/StoryArt';
import YiyuCardPlayer from '../components/YiyuCardPlayer';
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarBlank,
  Star,
  Feather,
  ChatText,
  House,
} from "@phosphor-icons/react";
import { useOS } from "../context/OSContext";
import { useLocalBackHandler } from "../hooks/useLocalBackHandler";
import TokenImg from "../components/os/TokenImg";
import YiyuRunner from "../components/YiyuRunner";
import YiyuLimitsEditor from "../components/YiyuLimitsEditor";
import YiyuSinging from "../components/YiyuSinging";
import YiyuMusicPlayer from "../components/YiyuMusicPlayer";
import {YiyuOwnedMedia,YiyuMediaManager,YiyuPhotoPreview} from "../components/YiyuOwnedMedia";
import {leaveOwnedPhoto} from "../features/yiyu/mediaRetention";
import {usableBlob} from "../features/yiyu/mediaContract";
import {describePhoto} from "../features/yiyu/mediaRequests";
import YiyuVoiceRecorder from "../components/YiyuVoiceRecorder";
import {hasRealCharDrawing} from "../features/yiyu/doodle";
import { YiyuDoodleEditor, YiyuDoodleView, YiyuDoodleImage } from "../components/YiyuDoodle";
import type { DoodleDrawing } from "../features/yiyu/doodle";
import { BackgroundApiEditor } from "../components/settings/BackgroundApiEditor";
import { resolveDialogueApi } from "../utils/characterApi";
import {
  YIYU_CHANGED,
  defaultDesign,
  builtinDesign,
  FRAME_THEMES,
  FRAME_NAMES,
  frameTheme,
  cabinetMotif,
  CABINET_MOTIFS,
  CABINET_NAMES,
  type CabinetMotif,
  importDesign,
  portableDesign,
  type ContentType,
  type Design,
  type FrameTheme,
  type Item,
  MAX_RESPONSE_TEXT, MAX_ITEM_RESPONSES,
} from "../features/yiyu/schema";
import * as S from "../features/yiyu/storage";
import { generateDesign, decorationStages, decorationCompletedCount, decorationStageName, exportDecorationSource, saveRepairedDecorationStage } from "../features/yiyu/creation";
import type { DecorationMode } from "../features/yiyu/schema";
import { cabinetDesign, cabinetSamples } from "../features/yiyu/cabinet";
import { readableTitle } from "../features/yiyu/presentation";
import "./YiyuApp.css";
const labels: Record<ContentType, string> = {
  text: "文字",
  photo: "虚拟照片",
  video: "虚拟视频",
  music: "音乐描述",
  lyrics: "歌词",
  voice: "语音描述",
  singing: "清唱",
  doodle: "涂鸦",
  object: "小物件",
};
type Panel =
  | "space"
  | "manage"
  | "design"
  | "preview"
  | "leave"
  | "search"
  | "detail"
  | S.View;
function FrameMotif({ theme, className }: { theme: FrameTheme; className: string }) {
  return <svg className={className} viewBox="0 0 120 80" fill="none" aria-hidden="true" focusable="false">
    {theme === "yellow" ? <>
      <path d="M60 8l8 24 25 1-20 15 7 24-20-15-20 15 7-24-20-15 25-1z" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
      <path d="M12 20v14m-7-7h14M106 49v16m-8-8h16M23 61v8m-4-4h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      <path d="M8 55Q43 80 110 18" stroke="currentColor" strokeDasharray="3 5" strokeOpacity=".55"/>
    </> : theme === "blue" ? <>
      <path d="M4 58q14-12 28 0t28 0 28 0 28 0M4 69q14-12 28 0t28 0 28 0 28 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
      <path d="M60 49C37 49 20 32 31 22q7-7 15 0c0-18 28-18 28 0q8-7 15 0c11 10-6 27-29 27Z" fill="currentColor" fillOpacity=".12" stroke="currentColor" strokeWidth="1.6"/>
      <path d="M60 49 39 26m21 23V15m0 34 21-23" stroke="currentColor" strokeOpacity=".55" strokeWidth="1.4"/>
      <circle cx="99" cy="9" r="4" stroke="currentColor"/><circle cx="17" cy="39" r="3" stroke="currentColor"/>
    </> : <>
      <path d="M69 10a29 29 0 1 0 25 44A30 30 0 0 1 69 10Z" fill="currentColor" fillOpacity=".22" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
      <path d="M91 9v12m-6-6h12M21 20v10m-5-5h10M102 63v8m-4-4h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      <circle cx="26" cy="59" r="2" fill="currentColor" fillOpacity=".45"/>
    </>}
  </svg>;
}
export default function YiyuApp() {
  const os = useOS(),
    [charId, setCharId] = useState(""),
    [panel, setPanel] = useState<Panel>("space"),
    [snapshot, setSnapshot] =
      useState<Awaited<ReturnType<typeof S.getSpace>>>(),
    [items, setItems] = useState<Item[]>([]),
    [cursor, setCursor] = useState<[number, string]>(),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState<ContentType | "">(""),
    [detailFrom,setDetailFrom]=useState<Panel>("space"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [immersive, setImmersive] = useState(false),
    [design, setDesign] = useState<Design>(defaultDesign),
    [instructions, setInstructions] = useState(""),
    [text, setText] = useState(""),
    [title, setTitle] = useState(""),
    [type, setType] = useState<ContentType>("text"),
    [selected, setSelected] = useState<Item>(),
    [actionSheet, setActionSheet] = useState(false),
    [actionMode,setActionMode]=useState<"menu"|"edit"|"delete"|"respond"|"share"|"detail">("menu"),
    [editTitle,setEditTitle]=useState(""),
    [editText,setEditText]=useState(""),
    [sceneTick,setSceneTick]=useState(0),
    [collected, setCollected] = useState(false),
    [versions, setVersions] = useState<
      Awaited<ReturnType<typeof S.versionPage>>["versions"]
    >([]),
    [calls, setCalls] = useState<Awaited<ReturnType<typeof S.recentCalls>>>([]);
  // Unsaved material belongs to its role for this App session; never share a form across roles.
  const leaveDrafts = useRef(new Map<string, {text:string; title:string; type:ContentType; photoFile?:File; drawing:DoodleDrawing; instructions:string; requestId:string}>());
  const [decorationMode,setDecorationMode]=useState<DecorationMode>("standard");
  const [decorationProgress,setDecorationProgress]=useState("");
  const [repair,setRepair]=useState<{id:string;at:number;text:string}>();
  const repairFile=useRef<HTMLInputElement>(null);
  const [photoFile,setPhotoFile]=useState<File>();
  const [photoRecognizing,setPhotoRecognizing]=useState(false);
  const [drawing,setDrawing]=useState<DoodleDrawing>([]);
  const [versionCursor, setVersionCursor] = useState<[number, string]>();
  const [usage, setUsage] =
    useState<Awaited<ReturnType<typeof S.storageUsage>>>();
  const [activities, setActivities] = useState<
    Awaited<ReturnType<typeof S.recentActivities>>
  >([]);
  const [cabinetFallback,setCabinetFallback]=useState("");
  const [cabinetTrail,setCabinetTrail]=useState<([number,string]|undefined)[]>([undefined]);
  const [cabinetPreview,setCabinetPreview]=useState(false);
  const cabinetPress = useRef<{id:string;at:number;x:number;y:number}|null>(null);
  const cabinetSuppress = useRef(false);
  const previewGuard = useRef({ at: 0, revision: 0 });
  useEffect(() => {
    if (panel === "preview") {
      setCabinetPreview(false);
      previewGuard.current = {
        at: snapshot?.draft?.at || 0,
        revision: snapshot?.space?.revision || 0,
      };
    }
  }, [panel]);
  const alive = useRef(true),
    scope = useRef(charId),
    epoch = useRef(0),
    controller = useRef<AbortController>(),
    running = useRef(false),
    requestId = useRef(crypto.randomUUID()),
    file = useRef<HTMLInputElement>(null);
  scope.current = charId;
  const char = os.characters.find((c) => c.id === charId),
    current = snapshot?.version?.design;
  const themedView = false; // History and collections are trusted, scrollable cabinet views.
  const motif = cabinetMotif(current);
  const cabinetKey=JSON.stringify([charId,snapshot?.version?.id,panel,query,filter]);
  const customCabinet=!!current?.cabinetArt&&cabinetFallback!==cabinetKey;
  const isCabinet = ["current","history","favorites","charFavorites","mine","search"].includes(panel);
  const collectionView = panel === "favorites" || panel === "charFavorites";
  const theme = frameTheme((panel === "preview" ? design : current)?.frameTheme);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (charId && !char) {
      controller.current?.abort();
      setCharId("");
      setSnapshot(undefined);
      setItems([]);
    }
  }, [charId, char]);
  const refresh = async (id: string) => {
    const next = await S.getSpace(id);
    if (alive.current && scope.current === id) setSnapshot(next);
    return next;
  };
  useEffect(() => {
    if (!charId) return;
    let active = true;
    const run = () => {
      void S.getSpace(charId)
        .then((v) => {
          if (active) setSnapshot(v);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    };
    run();
    window.addEventListener(YIYU_CHANGED, run);
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(YIYU_CHANGED)
        : undefined;
    if (channel) channel.onmessage = run;
    return () => {
      active = false;
      window.removeEventListener(YIYU_CHANGED, run);
      channel?.close();
    };
  }, [charId]);
  useEffect(()=>{
    if(!charId||panel!=="space")return;
    let timer:number;
    const update=(id:string)=>{
      if(id!==charId)return;
      clearTimeout(timer);
      timer=window.setTimeout(()=>setSceneTick(n=>n+1),120);
    };
    const local=(e:Event)=>update((e as CustomEvent).detail);
    const channel=typeof BroadcastChannel!=="undefined"?new BroadcastChannel("yiyu-items"):undefined;
    if(channel)channel.onmessage=e=>update(e.data);
    window.addEventListener("yiyu-items",local);
    return ()=>{clearTimeout(timer);channel?.close();window.removeEventListener("yiyu-items",local);};
  },[charId,panel]);
  const operate = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const back = () => {
    if (actionSheet) {if(actionMode==="menu"||actionMode==="detail")setActionSheet(false);else setActionMode("menu");return;}
    if (immersive) {
      setImmersive(false);
      return;
    }
    if (panel === "detail") {setPanel(detailFrom);return;}
    if (panel !== "space") {
      if(panel==="leave"||panel==="design")controller.current?.abort();
      setPanel("space");
      return;
    }
    os.closeApp();
  };
  useLocalBackHandler(() => {
    if (actionSheet || immersive || panel !== "space") {
      back();
      return true;
    }
    return false;
  }, 60);
  const openView = (view: S.View | "search") => {
    setActionSheet(false);
    setPanel(view === "all" ? "history" : view === "current" && current?.sceneCapacity ? "space" : view);
    setQuery("");
    setFilter("");
    setItems([]);
    setCursor(undefined);
  };
  useEffect(() => {
    if (
      !charId ||
      !snapshot?.space || themedView ||
      !["current", "history", "favorites", "charFavorites", "mine", "search"].includes(panel)
    )
      return;
    const token = ++epoch.current;
    setCabinetTrail([undefined]);
    setItems([]);
    setCursor(undefined);
    void S.list(charId, {
      view: panel === "search" || panel === "history" ? "all" : (panel as S.View),
      type: filter || undefined,
      query: ["search", "history", "favorites", "charFavorites"].includes(panel) ? query : undefined,
    })
      .then((v) => {
        if (alive.current && token === epoch.current) {
          setItems(v.items);
          setCursor(v.cursor);
        }
      })
      .catch((e) => {
        if (token === epoch.current) setError(e.message);
      });
    return () => {
      epoch.current++;
    };
  }, [charId, panel, query, filter, snapshot, themedView]);
  const [doodleOriginal,setDoodleOriginal]=useState(false);
  const openItem = (id: string, actions = false, original=false) => {
    void operate(async () => {
      const owner = charId,
        i = await S.getItem(owner, id),
        f = await S.isFavorite(owner, id);
      if (scope.current !== owner) return;
      setSelected(i);
      setDoodleOriginal(original);
      setCollected(f);
      setActionMode(actions?"menu":"detail");
      if (actions || (current?.sceneCapacity && (panel === "space" || themedView))) setActionSheet(true);
      else {setDetailFrom(panel);setPanel("detail");}
    });
  };
  const openActions = (id:string) => openItem(id,true);
  const generation = snapshot?.space?.generation;
  const saveItemAction = (mode:"edit"|"delete"|"respond") => {
    if (!selected || !generation) return;
    const item=selected, owner=charId;
    void operate(async()=>{
      if(mode==="delete"){
        await S.deleteItem(owner,item,generation);
        if(scope.current!==owner)return;
        setSelected(undefined);setActionSheet(false);
        if(panel==="detail")setPanel(detailFrom);
      }else{
        const updated=mode==="edit"?await S.editItem(owner,item,generation,{title:editTitle,text:editText}):
          await S.respondItem(owner,item,generation,editText,crypto.randomUUID());
        if(scope.current!==owner)return;
        setSelected(updated);setActionMode("menu");
      }
    });
  };
  const responses = (item:Item) => item.responses?.length ? <details className="yy-responses" key={item.id}>
    <summary>回应 · {item.responses.length}</summary>
    {item.responses.map(r=><div className="yy-response" key={r.id} data-author={r.author}><small>{r.author==="user"?"你":char?.name||"角色"} · {new Date(r.at).toLocaleString()}</small><p>{r.text}</p></div>)}
  </details>:null;
  const earlier=(item:Item)=>item.revisions?.length?<details className="yy-responses">
    <summary>历次创作 · {item.revisions.length}</summary>
    {item.revisions.map(v=><article key={v.at}><small>{new Date(v.at).toLocaleString()}</small>
      {v.drawing&&<YiyuDoodleView drawing={v.drawing} title={item.title}/>} {v.caption&&<p>{v.caption}</p>}<p style={{whiteSpace:"pre-wrap"}}>{v.text}</p></article>)}
  </details>:null;
  const manage = () => {
    setActionSheet(false);
    if(panel==="leave")controller.current?.abort();
    setPanel("manage");
    void operate(async () => {
      if (!charId || !snapshot?.space) return;
      const owner = charId,
        [v, c, a] = await Promise.all([
          S.versionPage(owner),
          S.recentCalls(owner),
          S.recentActivities(owner),
        ]);
      if (scope.current === owner) {
        setVersions(v.versions);
        setVersionCursor(v.cursor);
        setActivities(a);
        setCalls(c);
      }
    });
  };
  const clearManagement = (kind:"versions"|"records") => {
    const owner=charId, sp=snapshot?.space;
    if(!sp||busy)return;
    if(!window.confirm(kind==="versions"?"清空其他历史美化版本？当前美化与未发布草稿保留，清空后不能回退到已删除版本。":"清空当前角色的活动与调用显示记录？已发生的记忆、待读通知及当日额度不受影响。"))return;
    void operate(async()=>{
      if(kind==="versions"){
        await S.clearVersions(owner,sp.generation,sp.revision);
        const v=await S.versionPage(owner);
        if(scope.current===owner){setVersions(v.versions);setVersionCursor(v.cursor);}
      }else{
        await S.clearActivityRecords(owner,sp.generation);
        const [c,a]=await Promise.all([S.recentCalls(owner),S.recentActivities(owner)]);
        if(scope.current===owner){setCalls(c);setActivities(a);}
      }
      await refresh(owner);
    });
  };
  const recognizePhoto=(blob:File)=>{
    const owner=charId,generation=snapshot?.space?.generation;
    if(!generation){setError("空间未就绪");return;}
    void operate(async()=>{
      const ac=new AbortController();controller.current?.abort();controller.current=ac;
      setPhotoRecognizing(true);
      try{
        const description=await describePhoto(owner,generation,blob,os.apiConfig,ac.signal);
        if(alive.current&&scope.current===owner&&!ac.signal.aborted)setText(description);
      }catch(e){
        if(!ac.signal.aborted)throw e;
      }finally{
        if(controller.current===ac)controller.current=undefined;
        if(alive.current)setPhotoRecognizing(false);
      }
    });
  };
  const saveFile = () => {
    if (!current) return;
    void shareOrDownloadBlob({
      blob: new Blob([JSON.stringify(portableDesign(current), null, 2)], { type: "application/json" }),
      fileName: "一隅美化.json", nativeChunked: true, preferDownloadOnWeb: true,
    }).catch(() => setError("一隅美化导出失败，请重试"));
  };
  const choose = (id: string) => {
    if (charId) leaveDrafts.current.set(charId, {text,title,type,photoFile,drawing,instructions,requestId:requestId.current});
    const draft = leaveDrafts.current.get(id);
    controller.current?.abort();
    epoch.current++;
    setCharId(id);
    setSnapshot(undefined);
    setPanel("space");
    setItems([]);
    setFilter("");setQuery("");
    setSelected(undefined);
    setActionSheet(false);
    setText(draft?.text || "");
    setTitle(draft?.title || "");
    setType(draft?.type || "text");
    setPhotoFile(draft?.photoFile);
    setDrawing(draft?.drawing || []);
    setInstructions(draft?.instructions || "");setDecorationProgress("");setDecorationMode("standard");setRepair(undefined);
    setUsage(undefined);
    setError("");
    setImmersive(false);
    requestId.current = draft?.requestId || crypto.randomUUID();
  };
  const exportUnfinishedDecoration=()=>{
    const cp=snapshot?.space?.decoration;
    if(!cp)return;
    void shareOrDownloadBlob({
      blob: new Blob([exportDecorationSource(cp)], {type:"text/plain;charset=utf-8"}),
      fileName: "一隅装修源码-"+(char?.name||"角色").replace(/[\\/:*?"<>|]/g,"_")+".txt",
      nativeChunked: true, preferDownloadOnWeb: true,
    }).catch(() => setError("装修源码导出失败，请重试"));
  };
  const previewDraft = () => {
    if (snapshot?.draft) {
      setDesign(snapshot.draft.design);
      setPanel("preview");
    }
  };
  const btn = (label: string, fn: () => void, disabled = false) => (
    <button className="yy-button" disabled={disabled || busy} onClick={fn}>
      {label}
    </button>
  );
  const previewBuiltin = (selectedTheme: FrameTheme) => {
    void operate(async () => {
      const owner = charId, space = snapshot?.space;
      if (!space) throw Error("空间未就绪，请重新打开装修");
      const next = builtinDesign(selectedTheme);
      await S.saveDraft(owner, next, space.revision, snapshot?.draft?.at || 0, space.generation);
      if (scope.current !== owner) return;
      await refresh(owner);
      setDesign(next);
      setPanel("preview");
    });
  };
  return (
    <div className={"yy-app" + (immersive ? " yy-immersive" : "")} data-frame-theme={theme}>
      <header className="yy-header">
        <button aria-label="返回" onClick={back}>
          <ArrowLeft size={23} />
        </button>
        <div>
          <h1>一隅</h1>
          <p>把零碎的小生活，慢慢留在这里</p>
        </div>
        <button className="yy-theme-settings" aria-label="系统管理" onClick={manage}>
          <FrameMotif theme={theme} className="yy-settings-motif" />
        </button>
      </header>
      <section className="yy-person">
        {char?.avatar ? (
          <TokenImg className="yy-avatar" src={char.avatar} alt={char.name} />
        ) : (
          <span className="yy-avatar">{char?.name.slice(0, 1) || "隅"}</span>
        )}
        <select
          aria-label="当前角色"
          value={charId}
          disabled={busy}
          onChange={(e) => {choose(e.target.value);e.currentTarget.blur();}}
        >
          <option value="">选择角色</option>
          {os.characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="yy-description">
          <h2>{current?.name || "等待命名的空间"}</h2>
          <p>{current?.description || (char ? "让"+char.name+"把喜欢的日常留在自己的角落。" : "把喜欢的日常，留在自己的角落。")}</p>
        </div>
      </section>
      {error && (
        <div className="yy-error" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="关闭提示">
            {" "}
            ×{" "}
          </button>
        </div>
      )}
      {collectionView && <div className="yy-collection-tabs" aria-label="收藏分类">{btn("我的收藏",()=>openView("favorites"),panel==="favorites")}{btn((char?.name || "角色")+"的收藏",()=>openView("charFavorites"),panel==="charFavorites")}</div>}
      {panel === "space" || themedView ? (
        <main className={"yy-stage" + (current?.sceneCapacity ? " yy-stage--bounded" : "")}>
          {current && charId ? (
            <>
              <YiyuRunner
                key={charId + snapshot?.version?.id + panel + sceneTick}
                charId={charId}
                charName={char?.name}
                design={current}
                view={themedView ? (panel === "history" ? "all" : panel as S.View) : "current"}
                onItem={(id,original)=>openItem(id,false,original)}
                onAction={openActions}
                onView={openView}
                onError={setError}
              />
              {immersive && (
                <button
                  className="yy-button yy-close"
                  onClick={() => setImmersive(false)}
                >
                  退出沉浸
                </button>
              )}
            </>
          ) : (
            <div className="yy-empty">
              <StoryArt theme={theme} className="yy-empty-motif" variant="alternate" />
              <p>
                {char
                  ? "这里还没有正式美化。先接入，再让"+char.name+"设计自己的空间。"
                  : "选一位角色，进入自己的小角落。"}
              </p>
              {char &&
                btn("接入与美化", () => {
                  void operate(async () => {
                    await S.connect(charId);
                    const v = await refresh(charId);
                    setDesign(v.draft?.design || v.version?.design || defaultDesign);
                    setPanel("design");
                  });
                })}
            </div>
          )}
        </main>
      ) : (
        <main key={panel} className={"yy-panel yy-panel--" + panel + (isCabinet?" yy-cabinet":"")} data-cabinet-motif={motif}>
          {panel === "manage" && (
            <>
              <section className="yy-card yy-overview">
              <h2>空间管理</h2>
              <p className="yy-intro">
                角色可在私聊、见面与真实时间陪伴中使用一隅。
                开启后台预约后，关掉网页也可以留下作品。
                支持真实歌曲、User原图与录音、Char语音点播和涂鸦；虚拟照片及旧描述仍可保留。
              </p>
              {!char ? (
                <p>请先选择角色。</p>
              ) : (
                <>
                  {snapshot?.space?.enabled && current && <section className="yy-intro">
                    <strong>后台预约 · {snapshot.space.background ? "已开启" : "未开启"}</strong>
                    <p>通过你的主动消息 2.0 Worker，上传预约时的角色上下文和一隅 API 凭据。每天最多一次，预占执行日一次活动和一次模型调用。允许什么都不留，不发送聊天通知。</p>
                    {snapshot.space.background?.pending ? <>
                      <p>预约时间（本机） {new Date(snapshot.space.background.pending.due).toLocaleString()}</p>
                      <div className="yy-actions">{[false,true].map(cancel=><React.Fragment key={String(cancel)}>{btn(cancel?"取消预约":"同步作品",()=>void operate(async()=>{
                        const {syncBooking}=await import("../features/yiyu/background");
                        await syncBooking(charId,cancel,snapshot.space?.background?.pending?.id);await refresh(charId);
                      }))}</React.Fragment>)}</div>
                    </> : btn(snapshot.space.background?"关闭后台预约":"开启后台预约",()=>void operate(async()=>{
                      const {toggleBookings}=await import("../features/yiyu/background");
                      await toggleBookings(char,!snapshot.space?.background);await refresh(charId);
                    }))}
                  </section>}
                  <div className="yy-actions">
                    {btn(snapshot?.space ? "美化与装修" : "接入空间", () => {
                      void operate(async () => {
                        await S.connect(charId);
                        const v = await refresh(charId);
                        setDesign(
                          v.draft?.design || v.version?.design || defaultDesign,
                        );
                        setPanel("design");
                      });
                    })}
                    {current && btn("导出美化", saveFile)}
                    {snapshot?.space &&
                      btn(
                        snapshot.space.enabled
                          ? "关闭角色接入"
                          : "开启角色接入",
                        () => {
                          void operate(async () => {
                            await S.setEnabled(
                              charId,
                              !snapshot.space!.enabled,
                            );
                            await refresh(charId);
                          });
                        },
                      )}
                    {current &&
                      btn("沉浸模式", () => {
                        setPanel("space");
                        setImmersive(true);
                      })}
                  </div>
                  <div className="yy-notes"><p>
                    关闭接入会保留空间、美化与历史。私人查看和收藏不会通知角色。
                  </p>
                  <p>
                    清唱沿用「写歌 → 海绵音乐」里为当前角色绑定的专属音色，
                    可以先试听，确认后才上传和扣分。每个角色每天最多一次。
                  </p>
                  {snapshot?.space?.enabled&&<YiyuSinging key={charId} charId={charId} task={snapshot.space.singingTask}/>}
                  </div></>
              )}</section>
              {char && <>
                  <div className="yy-api-card"><BackgroundApiEditor
                    title="一隅独立API"
                    help="空间创作的额外请求使用此配置；配置失败不回退。留空跟随角色API。"
                    value={os.apiConfig.yiyuApi}
                    inheritedApi={resolveDialogueApi(os.apiConfig, char)}
                    presets={os.apiPresets}
                    onSave={(v) => os.updateApiConfig({ yiyuApi: v })}
                  /></div>
                  {snapshot?.space && (
                    <>
                      <YiyuLimitsEditor key={charId} space={snapshot.space} capacity={current?.sceneCapacity} busy={busy} onSave={async values=>{
                        const owner=charId;
                        let failure:unknown;
                        await operate(async()=>{try{await S.setSpaceLimits(owner,values);await refresh(owner);}catch(e){failure=e;throw e;}});
                        if(failure)throw failure;
                      }}/>
                      <section className="yy-card yy-storage"><h3>存储管理</h3>
                      {btn("计算空间占用", () => {
                        void operate(async () => {
                          const owner = charId,
                            requestEpoch = epoch.current,
                            v = await S.storageUsage(owner);
                          if (alive.current && scope.current === owner && epoch.current === requestEpoch) setUsage(v);
                        });
                      })}
                      {usage?.ownerId === charId && (
                        <div>
                          <p>
                            当前角色 {(usage.ownerBytes / 1024).toFixed(1)} KB ·
                            一隅全部 {(usage.totalBytes / 1024).toFixed(1)} KB。
                            按文字与代码序列化大小计算。
                          </p>
                          <p>当前角色内容分类（含标题、描述及记录信息；不是实际媒体文件大小）</p>
                          {usage.ownerItemTypes.filter(entry => entry.count > 0).map(entry => (
                            <div className="yy-actions" key={entry.type}>
                              <span>{labels[entry.type]}</span>
                              <span>{entry.count} 件 · {(entry.bytes / 1024).toFixed(1)} KB</span>
                            </div>
                          ))}
                          {!usage.ownerItemTypes.some(entry => entry.count > 0) && <p>暂无内容记录。</p>}
                        </div>
                      )}
                      </section>
                      <YiyuMediaManager key={charId} charId={charId}/>
                      <section className="yy-card yy-history"><div className="yy-history-head"><h3>美化历史版本</h3>{btn("清空",()=>clearManagement("versions"),!versionCursor&&!versions.some(v=>v.id!==snapshot.space?.current))}</div>
                      {versions.map((v) => (
                        <div className="yy-actions" key={v.id}>
                          <span>
                            {v.design.name} · {new Date(v.at).toLocaleString()}
                          </span>
                          {btn(
                            "回退到此版本",
                            () => {
                              void operate(async () => {
                                await S.rollback(
                                  charId,
                                  v.id,
                                  snapshot.space!.revision,
                                );
                                await refresh(charId);
                                setPanel("space");
                              });
                            },
                            v.id === snapshot.space?.current,
                          )}
                        </div>
                      ))}
                      {versionCursor &&
                        btn("更早的美化版本", () => {
                          void operate(async () => {
                            const owner = charId,
                              v = await S.versionPage(owner, versionCursor);
                            if (scope.current === owner) {
                              setVersions((prev) => [...prev, ...v.versions]);
                              setVersionCursor(v.cursor);
                            }
                          });
                        })}
                      </section><section className="yy-card yy-history"><div className="yy-history-head"><h3>活动与调用记录</h3>{btn("清空",()=>clearManagement("records"),!activities.length&&!calls.length)}</div>
                      {activities.map((a) => (
                        <details key={a.id}>
                          <summary>
                            {new Date(a.at).toLocaleString()} ·{" "}
                            {(
                              {
                                leave: "留下内容",
                                browse: "翻看目录",
                                read: "打开内容",
                                pin: "固定展示",
                                unpin: "取消固定",
                                archive: "归档",
                                display: "重新展示",
                                collect: "角色收藏",
                                respond: "角色回应",
                                uncollect: "取消收藏",
                              } as Record<string, string>
                            )[a.action] || a.action}
                          </summary>
                          <p className="yy-detail">{a.text}</p>
                        </details>
                      ))}
                      {calls.length ? (
                        calls.map((c) => (
                          <p key={c.id}>
                            {new Date(c.at).toLocaleString()} · {c.model} · {c.manualDecoration?"手动装修 · ":""}{" "}
                            {c.status === "success"
                              ? "成功"
                              : c.status === "failed"
                                ? "未完成"
                                : "已预留额度"}
                            {c.usage?.total !== undefined
                              ? ` · ${c.usage.total} Token`
                              : ""}
                            {c.usage?.cached !== undefined
                              ? ` · 缓存读 ${c.usage.cached}`
                              : ""}
                            {c.usage?.cacheWrite !== undefined
                              ? ` · 缓存写 ${c.usage.cacheWrite}`
                              : ""}
                            {c.decorationStage?" · "+c.decorationStage:""}
                            {c.requestBytes!==undefined?" · 请求体 "+(c.requestBytes/1024).toFixed(1)+" KiB":""}
                            {c.requestMessages!==undefined?" · "+c.requestMessages+" 条消息":""}
                            {c.error ? " · " + c.error : ""}
                          </p>
                        ))
                      ) : (
                        <p>还没有额外模型调用。</p>
                      )}</section>
                    </>
                  )}
                </>}
            </>
          )}
          {panel === "design" && (
            <>
              <section className="yy-card yy-design-card"><h2>让空间长成{char?.name || "角色"}的样子</h2>
              <p>
                可以交给{char?.name || "角色"}自由设计，也可以写下你们讨论过的方向。生成后先预览草稿。
              </p>
              <textarea
                aria-label="美化方向"
                placeholder={"可留空，交给"+(char?.name || "角色")+"决定"}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
              <div className="yy-actions">
                {snapshot?.space?.decoration && <>
                  <p role="status">已保存 {decorationCompletedCount(snapshot.space.decoration)}/{decorationStages(snapshot.space.decoration.mode).length} 个阶段。继续使用原装修要求。</p>
                  {(snapshot.space.decoration.parts.length>0||snapshot.space.decoration.partial)&&btn("导出装修源码",exportUnfinishedDecoration)}
                  {snapshot.space.decoration.partial&&<section className="yy-notes">
                    <p>{decorationStageName(snapshot.space.decoration)}未完成，已收到的源码已保存（{snapshot.space.decoration.partial.raw.length.toLocaleString()} 字符）。{snapshot.space.decoration.partial.limited?"超出本地保存上限，部分截取。":""}</p>
                    <p>可直接续写，或导出源码请其他模型修复，再粘贴或导入完整的当前阶段标签。</p>
                    {btn("查看／修补未完成代码",()=>{
                      const cp=snapshot.space!.decoration!,p=cp.partial!;
                      setRepair({id:cp.id,at:p.at,text:p.raw});
                    })}
                    {repair?.id===snapshot.space.decoration.id&&repair.at===snapshot.space.decoration.partial.at&&<>
                      <textarea aria-label="修补本阶段源码" value={repair.text} disabled={busy} rows={12} spellCheck={false} onChange={e=>setRepair({...repair,text:e.target.value})}/>
                      {btn("导入修补代码",()=>repairFile.current?.click())}
                      <input type="file" ref={repairFile} accept=".txt,.html,.css,.js,.xml,text/plain" hidden onChange={e=>{
                        const file=e.target.files?.[0];e.target.value="";if(!file)return;
                        const edit=repair,owner=charId;
                        void operate(async()=>{
                          if(file.size>6400000)throw Error("修补文件过大");
                          const value=await file.text();
                          if(scope.current===owner&&alive.current)setRepair({...edit,text:value});
                        });
                      }}/>
                      {btn("保存修补结果（不调用模型）",()=>void operate(async()=>{
                        const owner=charId;
                        await saveRepairedDecorationStage(owner,repair.id,repair.at,repair.text);
                        if(scope.current===owner&&alive.current){setRepair(undefined);await refresh(owner);}
                      }))}
                      {btn("收起源码",()=>setRepair(undefined))}
                    </>}
                  </section>}
                </>}
                <label>装修方式 <select aria-label="装修方式" disabled={busy} value={decorationMode} onChange={e=>setDecorationMode(e.target.value as DecorationMode)}>
                  <option value="standard">标准 · 两阶段</option><option value="detailed">复杂 · 五阶段</option>
                  {(snapshot?.draft||snapshot?.version)&&<><option value="homeOnly">仅重做主页</option><option value="cabinetOnly">仅重做整理柜</option></>}
                </select></label>
                <p>每阶段独立调用模型，成功自动保存，失败可继续。手动装修不占日常额度。</p>
                {decorationMode==="homeOnly"&&<p>保留原整理柜；若更换整体主题，建议完整装修。</p>}
                {decorationProgress&&<p role="status">{decorationProgress}</p>}
                {(["new","resume","rewrite"] as const).filter(action=>action==="new"||(action==="resume"&&!!snapshot?.space?.decoration)||(action==="rewrite"&&!!snapshot?.space?.decoration?.partial)).map(action=><div key={action}>
                  {btn(busy?"正在创作…":action==="rewrite"?"重写本阶段":action==="resume"?"继续上次装修":"请"+(char?.name||"角色")+"设计",()=>{
                    const resume=action!=="new";
                    if(!resume&&snapshot?.space?.decoration&&!window.confirm("开始新的装修？上次未完成的阶段会被替换，正式美化及完整草稿保留。"))return;
                    if(action==="rewrite"&&!window.confirm("重新生成当前未完成阶段？已完成的阶段保留。可先导出未完成源码。"))return;
                    void operate(async()=>{
                      const owner=charId,abort=new AbortController();controller.current=abort;
                      try{
                        const d=await generateDesign({charId:owner,text:instructions,api:os.apiConfig,user:os.userProfile,signal:abort.signal,
                          mode:decorationMode,resume,rewriteStage:action==="rewrite",onProgress:(i,total,name)=>{if(scope.current===owner&&alive.current)setDecorationProgress(i+"/"+total+" "+name)},
                          context:{realtimeConfig:os.realtimeConfig,groups:os.groups,emojis:[],categories:[]}});
                        if(scope.current!==owner||!alive.current||abort.signal.aborted)return;
                        await refresh(owner);setRepair(undefined);setDesign(d);setPanel("preview");
                      }catch(e){if(!abort.signal.aborted)throw e;}
                      finally{
                        if(controller.current===abort)controller.current=undefined;
                        if(scope.current===owner&&alive.current){setDecorationProgress("");await refresh(owner);}
                      }
                    });
                  })}
                </div>)}
                {busy&&decorationProgress&&<button className="yy-button" onClick={()=>controller.current?.abort()}>停止，保留已完成阶段</button>}
                {btn("导入美化包", () => file.current?.click())}
                {snapshot?.draft && btn("预览已存草稿", previewDraft)}
                {btn("恢复默认美化为草稿", () => {
                  void operate(async () => {
                    await S.saveDraft(charId, defaultDesign);
                    await refresh(charId);
                    setDesign(defaultDesign);
                    setPanel("preview");
                  });
                })}
              </div>
              </section>
              <section className="yy-card yy-presets"><h3>内置美化</h3><p>外框与空间一起换装，先预览再采用。</p>
                <div className="yy-theme-grid">{FRAME_THEMES.map(t => <button key={t} type="button" className="yy-theme-option" data-preset={t} disabled={busy || !snapshot?.space} onClick={() => previewBuiltin(t)}><FrameMotif theme={t} className="yy-swatch-motif"/><span>{FRAME_NAMES[t]}</span></button>)}</div>
              </section>
              <input
                ref={file}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  void operate(async () => {
                    if (f.size > 2000000) throw Error("美化包过大");
                    const d = importDesign(JSON.parse(await f.text()));
                    await S.saveDraft(charId, d);
                    await refresh(charId);
                    setDesign(d);
                    setPanel("preview");
                  });
                }}
              />
              <details>
                <summary>手动修改代码</summary>
                <label>旧包兼容物件<select aria-label="整理柜物件" value={cabinetMotif(design)} onChange={e=>setDesign({...design,cabinetMotif:e.target.value as CabinetMotif})}>{CABINET_MOTIFS.map(t=><option key={t} value={t}>{CABINET_NAMES[t]}</option>)}</select></label>
                <label>外框主题<select aria-label="外框主题" value={frameTheme(design.frameTheme)} onChange={e=>setDesign({...design,frameTheme:frameTheme(e.target.value)})}>{FRAME_THEMES.map(t=><option key={t} value={t}>{FRAME_NAMES[t]}</option>)}</select></label>
                <label>
                  空间名称
                  <input
                    value={design.name}
                    onChange={(e) =>
                      setDesign({ ...design, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  空间简介
                  <textarea
                    value={design.description}
                    onChange={(e) =>
                      setDesign({ ...design, description: e.target.value })
                    }
                  />
                </label>
                {(["html", "css", "js"] as const).map((k) => (
                  <label key={k}>
                    {k.toUpperCase()}
                    <textarea
                      spellCheck={false}
                      value={design[k]}
                      onChange={(e) =>
                        setDesign({ ...design, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <label>整理柜自定义CSS<textarea spellCheck={false} value={design.cabinetArt?.css||""} onChange={e=>setDesign({...design,cabinetArt:{css:e.target.value,js:design.cabinetArt?.js||""}})}/></label>
                <label>整理柜自定义JS<textarea spellCheck={false} value={design.cabinetArt?.js||""} onChange={e=>setDesign({...design,cabinetArt:{css:design.cabinetArt?.css||"",js:e.target.value}})}/></label>
                {design.cabinetArt&&btn("移除自定义整理柜代码",()=>setDesign({...design,cabinetArt:undefined}))}
                {btn("保存草稿并预览", () => {
                  void operate(async () => {
                    await S.saveDraft(charId, design);
                    await refresh(charId);
                    setPanel("preview");
                  });
                })}
              </details>
            </>
          )}
          {panel === "preview" && (
            <>
              <h2>{design.name} · 草稿预览</h2>
              {snapshot?.draft?.startupReport && (
                <p>
                  {snapshot.draft.startupReport.notes}
                  {snapshot.draft.startupReport.errors.length
                    ? " 观察到问题：" +
                      snapshot.draft.startupReport.errors.join("；")
                    : ""}
                </p>
              )}
              <p>{design.description}</p>
              {design.cabinetArt&&<div className="yy-actions">{btn("主页预览",()=>setCabinetPreview(false),!cabinetPreview)}{btn("整理柜预览",()=>setCabinetPreview(true),cabinetPreview)}</div>}
              <div style={{ height: "min(65vh,600px)", minHeight: 280 }}> 
                <YiyuRunner
                  charId={charId}
                  key={cabinetPreview?"cabinet":"scene"}
                  design={cabinetPreview&&design.cabinetArt?cabinetDesign(design):design}
                  cabinetPage={cabinetPreview&&design.cabinetArt?cabinetSamples():undefined}
                  charName={char?.name}
                  preview
                  onItem={() => {}}
                  onView={() => {}}
                  onError={setError}
                />
              </div>
              <div className="yy-actions">
                {btn("保存为正式美化", () => {
                  void operate(async () => {
                    if (!snapshot?.draft || !snapshot.space)
                      throw Error("草稿已变化，请重新打开预览");
                    await S.publish(
                      charId,
                      previewGuard.current.revision,
                      previewGuard.current.at,
                    );
                    await refresh(charId);
                    setPanel("space");
                  });
                })}
                {btn("继续修改", () => setPanel("design"))}
              </div>
            </>
          )}
          {panel === "leave" && (
            <>
              <h2>留下一点东西</h2>
              <p>{char?.name || "角色"}主动查看时才会知道你留下了什么。</p>
              <label>类型
                <select aria-label="类型" value={type} disabled={busy} onChange={e=>{controller.current?.abort();setType(e.target.value as ContentType);setPhotoFile(undefined);setDrawing([]);setText("")}}>
                  {(["text","photo","voice","video","object","doodle"] as ContentType[]).map(t=><option key={t} value={t}>{t==="voice"?"录音留言":t==="photo"?"图片留言":labels[t]}</option>)}
                </select>
              </label>
              {type==="photo"&&<label>原图（选择后自动识图，不压缩原文件）
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" disabled={busy} onChange={e=>{
                  const chosen=e.target.files?.[0];setText("");
                  if(chosen&&!usableBlob("photo",chosen)){setError("图片格式不支持或超过32 MB");e.target.value="";setPhotoFile(undefined);return}
                  setPhotoFile(chosen);setError("");if(chosen)recognizePhoto(chosen);
                }}/>
                {photoFile&&<small>{photoFile.name} · {(photoFile.size/1048576).toFixed(2)} MB</small>}
                <small>选图即使用原识图API（1次额外额度），失败可手填或手动重试。识图单次限8 MB；原图保存限32 MB。</small>
              </label>}
              {photoRecognizing&&<p role="status">正在识别图片与文字…</p>}
              {type==="photo"&&photoFile&&!photoRecognizing&&!text.trim()&&btn("重新识图（计1次额外额度）",()=>recognizePhoto(photoFile))}
              <label>标题（可不填）<input value={title} disabled={busy} onChange={e=>setTitle(e.target.value)} maxLength={300}/></label>
              {type==="voice" ? (snapshot?.space?.enabled&&snapshot.space.generation&&current ?
                <YiyuVoiceRecorder key={charId+":"+snapshot.space.generation} charId={charId} generation={snapshot.space.generation} title={title} api={os.apiConfig} onSaved={()=>{setText("");setTitle("");setPanel("space")}}/>
                :<p>请先开启空间并完成首次美化。</p>) : <>
                {type==="doodle"&&<YiyuDoodleEditor value={drawing} onChange={setDrawing} disabled={busy}/>}
                <label>{type==="photo"&&photoFile?"图片识别结果（可修改）":type==="doodle"?("涂鸦描述（"+(char?.name || "角色")+"实际读取时可知）"):"内容"}
                  <textarea aria-label="留下的内容" value={text} disabled={busy} onChange={e=>setText(e.target.value)} maxLength={16000}/>
                </label>
                {btn("放在这里",()=>void operate(async()=>{
                  if(type==="photo"&&photoFile){
                    if(!snapshot?.space?.generation)throw Error("请重新打开空间");
                    await leaveOwnedPhoto(charId,{title,text,requestId:requestId.current,blob:photoFile,generation:snapshot.space.generation});
                  }else {
                    if(type==="doodle"&&drawing.length&&!snapshot?.space?.generation)throw Error("请重新打开空间");
                    await S.leave(charId,{type,title,text,requestId:requestId.current,
                      ...(type==="doodle"&&drawing.length?{drawing,expectedGeneration:snapshot?.space?.generation}:{})});
                  }
                  requestId.current=crypto.randomUUID();setText("");setTitle("");setPhotoFile(undefined);setDrawing([]);setPanel("space");
                }),!current||!text.trim())}
              </>}
            </>
          )}
          {["current", "history", "favorites", "charFavorites", "mine", "search"].includes(
            panel,
          ) && (
            <>
              <h2 style={collectionView && !customCabinet ? {display:'flex',alignItems:'center',gap:12,overflowWrap:'anywhere'} : undefined}>
                {collectionView && !customCabinet && <CollectionPatch theme={theme} size={54}/>}
                {
                  (
                    {
                      current: "当前展示",
                      history: "历史归档",
                      favorites: "我的收藏",
                      charFavorites: (char?.name || "角色") + "的收藏",
                      mine: "我的留言",
                      search: "搜索空间",
                    } as Record<string, string>
                  )[panel]
                }
              </h2>
              {["search", "history", "favorites", "charFavorites"].includes(panel) && (
                <input
                  aria-label="搜索空间"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索空间内容"
                />
              )}
              <div className="yy-cabinet-filters" aria-label="内容类型筛选">
                {(["", "text", "photo", "voice", "music", "lyrics", "doodle", "object", "video", "singing"] as const).map(t=>
                  <button key={t} type="button" aria-pressed={filter===t} onClick={()=>setFilter(t)}>{t?labels[t]:"全部"}</button>)}
              </div>
              {customCabinet&&current&&items.length>0?<><div className="yy-custom-cabinet"><YiyuRunner key={cabinetKey} charId={charId} charName={char?.name} design={cabinetDesign(current)} cabinetPage={items} onItem={(id,original)=>original?openItem(id,false,true):openActions(id)} onAction={openActions} onView={()=>{}} onError={()=>setCabinetFallback(cabinetKey)}/></div><div className="yy-actions">{btn("兼容列表",()=>setCabinetFallback(cabinetKey))}</div></>:<div className="yy-cabinet-shelf">
              {items.map((i,n) => {
                const date=new Date(i.at).toLocaleDateString();
                const prev=n>0?new Date(items[n-1].at).toLocaleDateString():"";
                const icon=i.type==="music"?"♫":i.type==="voice"||i.type==="singing"?"▷":i.type==="photo"||i.type==="video"?"▧":i.type==="lyrics"?"♪":i.type==="doodle"?"✎":null;
                return <React.Fragment key={i.id}>
                {date!==prev&&<h3 className="yy-cabinet-date"><CalendarBlank size={17}/>{date}</h3>}
                <button className={"yy-item yy-cabinet-item yy-kind-"+i.type}
                  onPointerDown={e=>{cabinetSuppress.current=false;cabinetPress.current={id:i.id,at:performance.now(),x:e.clientX,y:e.clientY};}}
                  onPointerMove={e=>{const press=cabinetPress.current;if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)cabinetPress.current=null;}}
                  onPointerCancel={()=>{cabinetPress.current=null;}}
                  onPointerUp={()=>{const press=cabinetPress.current;cabinetPress.current=null;if(press?.id===i.id&&performance.now()-press.at>=350){cabinetSuppress.current=true;openActions(i.id);}}}
                  onContextMenu={e=>{e.preventDefault();}}
                  onClick={()=>{if(cabinetSuppress.current){cabinetSuppress.current=false;return;}openItem(i.id);}}>
                  {i.type==="photo"&&i.author==="user"&&<YiyuPhotoPreview item={i}/>} {hasRealCharDrawing(i)?<YiyuDoodleImage drawing={i.drawing} thumbnail/>:<span className="yy-cabinet-object" aria-hidden="true">{icon || (motif==="shell"?"":motif==="star"?"✦":motif==="leaf"?"❧":motif==="bottle"?"◇":motif==="ticket"?"":null)}</span>}
                  <span className="yy-cabinet-copy">
                    <small>{i.performance?.mode==="cover"?"翻唱":i.performance?"清唱":i.type==="doodle"&&!i.drawing?"涂鸦描述":labels[i.type]} · {i.author==="user"?"你":char?.name||"角色"} · {new Date(i.at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small>
                    {!hasRealCharDrawing(i)&&readableTitle(i)&&<strong>{readableTitle(i)}</strong>}
                    <p>{hasRealCharDrawing(i)?i.caption||"":i.text}</p>
                  </span>
                  {(i.pinned||i.wasPinned||i.charCollected)&&<Star weight="fill" size={16} className="yy-cabinet-star"/>}
                </button>
                </React.Fragment>;
              })}
              </div>}
              {!items.length && !cursor && <p>这里还没有内容。</p>}
              {customCabinet&&cabinetTrail.length>1&&btn("上一页",()=>void operate(async()=>{
                const token=epoch.current, trail=cabinetTrail.slice(0,-1);
                const v=await S.list(charId,{view:panel==="search"||panel==="history"?"all":panel as S.View,type:filter||undefined,query:["search","history","favorites","charFavorites"].includes(panel)?query:undefined,cursor:trail[trail.length-1]});
                if(token===epoch.current){setItems(v.items);setCursor(v.cursor);setCabinetTrail(trail);}
              }))}
              {cursor &&
                btn(customCabinet?"下一页":"继续加载", () => {
                  void operate(async () => {
                    const token = epoch.current,
                      v = await S.list(charId, {
                        view: panel === "search" || panel === "history" ? "all" : (panel as S.View),
                        type: filter || undefined,
                        query: ["search", "history", "favorites", "charFavorites"].includes(panel) ? query : undefined,
                        cursor,
                      });
                    if (token === epoch.current) {
                      if(customCabinet){setItems(v.items);setCabinetTrail(t=>[...t,cursor]);}
                      else setItems((prev) => [...prev, ...v.items]);
                      setCursor(v.cursor);
                    }
                  });
                })}
            </>
          )}
          {panel === "detail" && selected && (
            <>
              <h2>{hasRealCharDrawing(selected)&&!doodleOriginal?labels[selected.type]:readableTitle(selected) || (selected.type==="doodle"&&!selected.drawing?"涂鸦描述":labels[selected.type])}</h2>
              <small>{new Date(selected.at).toLocaleString()}</small>
              {(selected.type==="photo"||selected.type==="voice")&&<YiyuOwnedMedia key={selected.id} item={selected} api={os.apiConfig}/>}
              {selected.type==="singing"&&selected.score&&<YiyuCardPlayer key={selected.id} item={selected}/>}
              {selected.type === "music" && selected.music && <YiyuMusicPlayer key={selected.id} item={selected} />}
              {selected.type==="doodle"&&selected.drawing&&<YiyuDoodleView key={selected.id} drawing={selected.drawing} title={selected.title} showDownload={!hasRealCharDrawing(selected)||doodleOriginal} onOpenOriginal={hasRealCharDrawing(selected)?()=>setDoodleOriginal(true):undefined}/>}
              {hasRealCharDrawing(selected)&&selected.caption&&<p className="yy-detail">{selected.caption}</p>}
              {hasRealCharDrawing(selected)&&!doodleOriginal?<div className="yy-actions">{btn("看原稿",()=>setDoodleOriginal(true))}</div>:<div className="yy-detail">{selected.type==="photo"&&selected.author==="user"&&<small className="yy-photo-caption">图片描述 / 识别文字</small>}{selected.text}</div>}
              {(!hasRealCharDrawing(selected)||doodleOriginal)&&earlier(selected)}{responses(selected)}
              <div className="yy-actions">{btn("操作",()=>{setActionMode("menu");setActionSheet(true);})}</div>
            </>
          )}
        </main>
      )}
      {actionSheet && selected && <div className="yy-sheet-shade" data-mode={actionMode} role="dialog" aria-modal="true" aria-label="物件操作">
        <button className="yy-sheet-dismiss" aria-label="关闭操作" onClick={()=>setActionSheet(false)} />
        <div className="yy-sheet-card">
          <div className="yy-sheet-head"><strong>{hasRealCharDrawing(selected)&&!doodleOriginal?labels[selected.type]:selected.title || labels[selected.type]}</strong>{btn("关闭",()=>setActionSheet(false))}</div>
          {error&&<p role="alert" className="yy-sheet-error">{error}</p>}
          {actionMode==="detail"&&<>
            {(selected.type==="photo"||selected.type==="voice")&&<YiyuOwnedMedia key={selected.id} item={selected} api={os.apiConfig}/>}
            {selected.type==="singing"&&selected.score&&<YiyuCardPlayer key={selected.id} item={selected}/>}
              {selected.type === "music" && selected.music && <YiyuMusicPlayer key={selected.id} item={selected} />}
            {selected.type==="doodle"&&selected.drawing&&<YiyuDoodleView key={selected.id} drawing={selected.drawing} title={selected.title} showDownload={!hasRealCharDrawing(selected)||doodleOriginal} onOpenOriginal={hasRealCharDrawing(selected)?()=>setDoodleOriginal(true):undefined}/>}
            {hasRealCharDrawing(selected)&&selected.caption&&<p className="yy-detail">{selected.caption}</p>}
              {hasRealCharDrawing(selected)&&!doodleOriginal?<div className="yy-actions">{btn("看原稿",()=>setDoodleOriginal(true))}</div>:<div className="yy-detail">{selected.type==="photo"&&selected.author==="user"&&<small className="yy-photo-caption">图片描述 / 识别文字</small>}{selected.text}</div>}
            {(!hasRealCharDrawing(selected)||doodleOriginal)&&earlier(selected)}{responses(selected)}
          </>}
          {(actionMode==="menu"||actionMode==="detail")&&<div className="yy-item-actions">
              {actionMode==="menu"&&btn("查看详情",()=>setActionMode("detail"))}
              {btn(collected?"取消收藏":"收藏物件",()=>void operate(async()=>{
                await S.favorite(charId,selected.id,!collected,generation);setCollected(!collected);
              }),!generation)}
              {btn("编辑",()=>{setEditTitle(selected.title);setEditText(selected.text);setActionMode("edit");})}
              {btn("回应",()=>{setEditText("");setActionMode("respond");},(selected.responses?.length||0)>=MAX_ITEM_RESPONSES)}
              {btn("分享",()=>setActionMode("share"))}
              {btn("删除",()=>setActionMode("delete"))}
            </div>}
          {actionMode==="share"&&<>
            <div className="yy-detail">{selected.text}</div>
            <small>只分享标题和文字，不包含回应、原始文件或私人收藏。</small>
            <div className="yy-item-actions">
              {btn("复制文字",()=>void operate(async()=>{
                await navigator.clipboard.writeText([selected.title,selected.text].filter(Boolean).join("\n"));
                os.addToast("已复制","success");setActionMode("menu");
              }))}
              {btn("发送到与"+(char?.name||"TA")+"的私聊",()=>void operate(async()=>{
                if(!generation)return;
                await S.shareItem(charId,selected,generation);
                os.addToast("已分享到私聊","success");setActionSheet(false);
              }),!generation)}
              {btn("返回",()=>setActionMode("menu"))}
            </div>
          </>}
          {actionMode==="edit"&&<div className="yy-item-editor">
            {selected.author==="char"&&<small>同步修改关联的聊天记录和分享卡。已提取的记忆和已生成的音频保持原样。</small>}
            <label>{selected.music?"原曲名":"标题"}<input readOnly={!!selected.music} value={editTitle} maxLength={300} onChange={e=>setEditTitle(e.target.value)}/></label>
            <label>正文<textarea value={editText} maxLength={16000} readOnly={selected.author==="user"&&(selected.type==="photo"||selected.type==="voice")} onChange={e=>setEditText(e.target.value)}/></label>
            <div className="yy-item-actions">{btn("取消",()=>setActionMode("menu"))}{btn("保存修改",()=>saveItemAction("edit"),!editText.trim()||!generation)}</div>
          </div>}
          {actionMode==="respond"&&<div className="yy-item-editor">
            <label>回应<textarea value={editText} maxLength={MAX_RESPONSE_TEXT} onChange={e=>setEditText(e.target.value)} placeholder="留下一句话…"/></label>
            <div className="yy-item-actions">{btn("取消",()=>setActionMode("menu"))}{btn("保存回应",()=>saveItemAction("respond"),!editText.trim()||!generation)}</div>
          </div>}
          {actionMode==="delete"&&<div className="yy-item-editor">
            <p>删除此物件及其回应、私人收藏和一隅专属媒体？已发生的聊天与记忆不会被改写。</p>
            <div className="yy-item-actions">{btn("取消",()=>setActionMode("menu"))}{btn("确认删除",()=>saveItemAction("delete"),!generation)}</div>
          </div>}
        </div>
      </div>}
      <nav className="yy-bar" aria-label="一隅基础功能">
        {[
          {
            label: "历史",
            icon: CalendarBlank,
            action: () => openView("history"),
          },
          { label: "收藏", icon: Star, action: () => openView("favorites") },
          { label: "小隅", icon: House, action: () => { if(panel==="leave")controller.current?.abort(); setPanel("space"); setImmersive(false); } },
          { label: "我的留言", icon: ChatText, action: () => openView("mine") },
          {
            label: "留下",
            icon: Feather,
            action: () => setPanel("leave"),
          },
        ].map(({ label, icon: Icon, action }) => (
          <button key={label} aria-current={(label==="历史"&&panel==="history")||(label==="收藏"&&collectionView)||(label==="小隅"&&panel==="space")||(label==="我的留言"&&panel==="mine")||(label==="留下"&&panel==="leave")?"page":undefined} disabled={!current || busy} onClick={()=>{setActionSheet(false);action();}}>
            <Icon size={23} />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
