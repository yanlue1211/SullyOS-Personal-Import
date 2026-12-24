import React, { useRef, useState } from "react";
import { DOODLE_SIZE, DOODLE_STROKES, DOODLE_POINTS, validDoodle, doodleSvg,
  type DoodleDrawing, type DoodlePoint } from "../features/yiyu/doodle";
import { shareOrDownloadBlob } from "../utils/shareExport";

const palette = ["#53564a", "#789477", "#7c9fb6", "#e2a16a", "#d88992", "#9d87b9"];
const canvasStyle: React.CSSProperties = {
  display: "block", width: "100%", maxWidth: 360, height: "auto",
  margin: "8px auto", background: "#fffdf8", border: "1px solid #deded3",
  borderRadius: 12,
};
function Strokes({ drawing }: { drawing: DoodleDrawing }) {
  return <>{drawing.map((s, n) => s.points.length === 1
    ? <circle key={n} cx={s.points[0][0]} cy={s.points[0][1]} r={s.width / 2} fill={s.color} />
    : <polyline key={n} points={s.points.map(p => p.join(",")).join(" ")}
        fill="none" stroke={s.color} strokeWidth={s.width}
        strokeLinecap="round" strokeLinejoin="round" />)}</>;
}
export function YiyuDoodleEditor({ value, onChange, disabled }: {
  value: DoodleDrawing; onChange: (v: DoodleDrawing) => void; disabled?: boolean;
}) {
  const [color, setColor] = useState(palette[0]);
  const [width, setWidth] = useState(3);
  const current = useRef(value);
  current.current = value;
  const pointer = useRef<number>();
  const used = value.reduce((n, s) => n + s.points.length, 0);
  const change = (next: DoodleDrawing) => { current.current = next; onChange(next); };
  const point = (e: React.PointerEvent<SVGSVGElement>): DoodlePoint => {
    const r = e.currentTarget.getBoundingClientRect();
    const bound = (v: number) => Math.round(Math.max(0, Math.min(DOODLE_SIZE, v)));
    return [bound((e.clientX-r.left)/Math.max(1,r.width)*DOODLE_SIZE),
      bound((e.clientY-r.top)/Math.max(1,r.height)*DOODLE_SIZE)];
  };
  const finish = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointer.current === e.pointerId) pointer.current = undefined;
  };
  return <section>
    <svg viewBox="0 0 256 256" aria-label="涂鸦画板" role="img"
      style={{ ...canvasStyle, touchAction: "none", cursor: disabled ? "default" : "crosshair" }}
      onPointerDown={e => {
        if (disabled || !e.isPrimary || e.button !== 0 || pointer.current !== undefined ||
          current.current.length >= DOODLE_STROKES ||
          current.current.reduce((n,s)=>n+s.points.length,0) >= DOODLE_POINTS) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = e.pointerId;
        change([...current.current, {color, width, points:[point(e)]}]);
      }}
      onPointerMove={e => {
        if (disabled || pointer.current !== e.pointerId) return;
        const rows = current.current, last = rows[rows.length-1];
        if (!last || rows.reduce((n,s)=>n+s.points.length,0) >= DOODLE_POINTS) return;
        const p = point(e), prev = last.points[last.points.length-1];
        if (p[0] === prev[0] && p[1] === prev[1]) return;
        change([...rows.slice(0,-1), {...last, points:[...last.points,p]}]);
      }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      <Strokes drawing={value}/>
    </svg>
    <div className="yy-actions" aria-label="画笔颜色">
      {palette.map((c, i) => <button type="button" key={c} aria-label={"颜色"+(i+1)}
        aria-pressed={color===c} disabled={disabled} onClick={()=>setColor(c)}
        style={{color:c, minWidth:40, minHeight:40, border:color===c?"2px solid currentColor":undefined}}>●</button>)}
    </div>
    <label>笔粗 <input type="range" min={1} max={12} value={width} disabled={disabled}
      onChange={e=>setWidth(Number(e.target.value))}/></label>
    <div className="yy-actions">
      <button type="button" disabled={disabled||!value.length} onClick={()=>{pointer.current=undefined;change(value.slice(0,-1));}}>撤销一笔</button>
      <button type="button" disabled={disabled||!value.length} onClick={()=>{pointer.current=undefined;change([]);}}>清空画板</button>
    </div>
    <small>{value.length}/{DOODLE_STROKES} 笔 · {used}/{DOODLE_POINTS} 个点；画满可撤销或清空。</small>
  </section>;
}

export function YiyuDoodleImage({drawing,thumbnail=false}:{drawing:unknown;thumbnail?:boolean}){
  if(!validDoodle(drawing))return null;
  const style=thumbnail?{...canvasStyle,maxWidth:128,maxHeight:120,objectFit:"contain" as const,margin:0}:{...canvasStyle,maxHeight:"65vh",objectFit:"contain" as const};
  return (!Array.isArray(drawing)||drawing.some(s=>Object.keys(s).length>3))
    ?<img alt="真实涂鸦" aria-label="真实涂鸦" style={style} src={"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(doodleSvg(drawing))}/>
    :<svg viewBox="0 0 256 256" aria-label="真实涂鸦" role="img" style={style}><Strokes drawing={drawing}/></svg>;
}
export function YiyuDoodleView({ drawing, title, showDownload=true,onOpenOriginal }: { drawing: unknown; title: string;showDownload?:boolean;onOpenOriginal?:()=>void }) {
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  if (!validDoodle(drawing)) return <p>这张涂鸦无法显示，原有描述仍保留。</p>;
  const download=async()=>{
    setBusy(true);setStatus("");
    try {
      const blob=new Blob([doodleSvg(drawing)],{type:"image/svg+xml"});
      const name=title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").trim().slice(0,80)||"一隅涂鸦";
      const result=await shareOrDownloadBlob({blob,fileName:name+".svg",shareTitle:title||"一隅涂鸦"});
      if(result!=="cancelled")setStatus(result==="shared"?"已打开系统分享":"已发起下载");
    } catch(e){setStatus(e instanceof Error?e.message:"涂鸦导出失败");}
    finally{setBusy(false);}
  };
  return <section>
    {onOpenOriginal&&!showDownload?<button type="button" aria-label="查看涂鸦原稿" onClick={onOpenOriginal} style={{display:"block",width:"100%",margin:"0 auto",border:0,background:"transparent",padding:0,cursor:"pointer"}}><YiyuDoodleImage drawing={drawing}/></button>:<YiyuDoodleImage drawing={drawing}/>}
    {showDownload&&<button type="button" disabled={busy} onClick={()=>void download()}>下载涂鸦</button>}
    {status&&<p role="status">{status}</p>}
  </section>;
}
