import React, { useRef, useState } from 'react';

const wave = [4,10,6,14,8,12,5,11,7,13,4,9,6,11,5,8,10,7,12,6];

export default function SentVoiceBar({url,seconds,words,analysis,virtual,cleared,theme}:{
  theme?: import('../../../types').ChatTheme['ai'];
  url?: string|null; seconds:number; words:string; analysis?:string; virtual?:boolean; cleared?:boolean;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [playing,setPlaying] = useState(false);
  const [expanded,setExpanded] = useState(!!cleared);
  const [failed,setFailed] = useState(false);
  const playable = !virtual && !!url && !cleared;
  const toggle = () => setExpanded(value=>!value);
  const action = () => {
    const audio=player.current;
    if (!playable || !audio) return toggle();
    if (!audio.paused) return audio.pause();
    setFailed(false);
    void audio.play().catch(()=>setFailed(true));
  };
  const transcriptStyle = {backgroundColor: theme?.voiceBarBg || 'rgba(0,0,0,0.02)', color: theme?.voiceBarTextColor || '#475569'};
  return <div className="sully-voice-bar-shell w-[min(59vw,250px)] max-w-full text-slate-600" onClick={e=>e.stopPropagation()}>
    <div style={{background: (playing && theme?.voiceBarActiveBg) || theme?.voiceBarBg || undefined, color:theme?.voiceBarTextColor}} className="sully-voice-bar flex items-center gap-2 px-3 py-2 rounded-2xl border border-black/5 bg-gradient-to-br from-black/[.03] to-black/[.06]">
      <button type="button" style={{color:theme?.voiceBarBtnColor}} onClick={action} disabled={!playable&&!words} aria-label={playable?(playing?'暂停语音':'播放语音'):'查看语音条文字'}
        className="sully-voice-bar-button shrink-0 w-7 h-7 rounded-full bg-slate-400/20 flex items-center justify-center active:scale-95">
        <svg viewBox="0 0 20 20" aria-hidden="true" className="w-3 h-3 fill-current"><path d={playing?'M4 3h4v14H4zM12 3h4v14h-4z':'M5 2L18 10 5 18Z'}/></svg>
      </button>
      <div aria-hidden="true" className="sully-voice-bar-wave flex-1 flex items-center gap-[3px] h-5 overflow-hidden" onClick={action}>
        {wave.map((h,i)=><div key={i} className="sully-voice-bar-wave-segment shrink-0 w-[2.5px] rounded-full bg-current" style={{backgroundColor:theme?.voiceBarWaveColor,height:Math.max(2,h*(playing?1:.4)),opacity:playing?.9:.55}}/>)}
      </div>
      <span className="text-xs tabular-nums">{seconds}″</span>
      {words && <button type="button" className="sully-voice-bar-toggle rounded-lg px-2 py-1 bg-black/5 text-[10px]" aria-expanded={expanded} onClick={toggle}>{expanded?'收起':'转文字'}</button>}
    </div>
    {!virtual && (!playable||failed) && <p className="text-xs">{cleared?'录音文件已清理':'录音文件暂不可用'}</p>}
    {expanded && words && <div style={transcriptStyle} className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed space-y-1 whitespace-pre-wrap break-words">{words}</div>}
    {analysis && <details style={transcriptStyle} className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed"><summary>语气</summary><p className="whitespace-pre-wrap break-words mt-2">{analysis}</p></details>}
    {playable && <details className="text-xs mt-1"><summary>原声进度</summary>
      <audio ref={player} controls preload="metadata" src={url!} className="w-full" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>setFailed(true)}/>
    </details>}
  </div>;
}
