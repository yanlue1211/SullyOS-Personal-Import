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
  const [toneOpen,setToneOpen] = useState(false);
  const hasText = !!(words || analysis);
  const toggle = () => {
    setExpanded(value=>!value);
    setToneOpen(false);
  };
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
      <button type="button" style={{color:theme?.voiceBarBtnColor}} onClick={action} disabled={!playable&&!hasText} aria-label={playable?(playing?'暂停语音':'播放语音'):'查看语音条文字'}
        className="sully-voice-bar-button shrink-0 w-7 h-7 rounded-full bg-slate-400/20 flex items-center justify-center active:scale-95">
        <svg viewBox="0 0 20 20" aria-hidden="true" className="w-3 h-3 fill-current"><path d={playing?'M4 3h4v14H4zM12 3h4v14h-4z':'M5 2L18 10 5 18Z'}/></svg>
      </button>
      <div aria-hidden="true" className="sully-voice-bar-wave flex-1 flex items-center gap-[3px] h-5 overflow-hidden" onClick={action}>
        {wave.map((h,i)=><div key={i} className="sully-voice-bar-wave-segment shrink-0 w-[2.5px] rounded-full bg-current" style={{backgroundColor:theme?.voiceBarWaveColor,height:Math.max(2,h*(playing?1:.4)),opacity:playing?.9:.55}}/>)}
      </div>
      <span className="text-xs tabular-nums">{seconds}″</span>
      {hasText && <button type="button" className="sully-voice-bar-toggle rounded-lg px-2 py-1 bg-black/5 text-[10px]" aria-expanded={expanded} onClick={toggle}>{expanded?'收起':'转文字'}</button>}
    </div>
    {!virtual && (!playable||failed) && <p className="text-xs">{cleared?'录音文件已清理':'录音文件暂不可用'}</p>}
    {expanded && hasText && <div style={transcriptStyle} className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed whitespace-pre-wrap break-words">
      {words && <div>{words}</div>}
      {analysis && <>
        <button type="button" aria-label={toneOpen?'收起语气':'展开语气'} aria-expanded={toneOpen}
          className="flex w-full min-h-7 items-center justify-center -mb-1 border-0 bg-transparent text-current"
          onClick={()=>setToneOpen(value=>!value)}>
          <svg aria-hidden="true" width="10" height="6" viewBox="0 0 10 6" fill="none" className={toneOpen?'rotate-180':''}>
            <path d="M1 1l4 4 4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        {toneOpen && <div className="pt-1 opacity-80">{analysis}</div>}
      </>}
    </div>}
    {playable && <audio ref={player} hidden preload="metadata" src={url!} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>setFailed(true)}/>}
  </div>;
}
