import React from 'react';
import type { Message } from '../../types';
import './JournalCard.css';

export function JournalSky({night = false}: {night?: boolean}) {
  return <svg aria-hidden="true" className="journal-sky" viewBox="0 0 170 88" fill="none">
    {night ? <>
      <path d="M112 9a14 14 0 1 0 17 19 14 14 0 0 1-17-19" fill="#fff1cf"/>
      <path d="M43 30l1 4 4 1-4 1-1 4-1-4-4-1 4-1zM142 13l1 5 4 1-4 1-1 5-1-5-4-1 4-1z" fill="#fff8db"/>
      <path d="M21 68H50V52H66V59H79V39H98V53H120V42H135V33H154V55H170V88H21" fill="#827bb3"/>
      <path d="M0 88L0 81 32 72H58V60H76V72H100V55H115V68H125V51H140V63H149V40H170V88" fill="#373558"/>
      <path d="M86 45v8m5-8v8m-26 13v5m42-11v4m24-7v9m5-9v9m20-19v12m6-12v12" stroke="#ffdaa1" strokeWidth="2.5" strokeDasharray="3 2"/>
      <path d="M15 88Q59 50 81 69T170 70V88" fill="#292940"/>
    </> : <>
      <circle cx="111" cy="39" r="31" fill="#ffdda2" opacity=".2"/>
      <circle cx="111" cy="39" r="21" fill="#ffdfaa"/>
      <path d="M20 74L76 41 96 51 141 28 170 41V88H20" fill="#c27563"/>
      <path d="M0 88Q51 44 96 60T170 43V88" fill="#824952"/>
      <path d="M0 88Q81 79 125 54T170 50V88" fill="#523746"/>
      <path d="M49 26q5 0 8 4 2-5 8-6m5-9q4 0 6 3 2-4 6-4" stroke="#ffedcb" strokeWidth="1.5" strokeLinecap="round"/>
    </>}
    <path d="M76 29h.1M26 53h.1M93 10h.1M156 26h.1M61 11h.1" stroke="#fff5d5" strokeWidth="2" strokeLinecap="round"/>
  </svg>;
}

function visibleParts(raw: string) {
  // Render only the saved, visibility-filtered text. Never reopen the original post.
  return raw.replace(/^\[私人朋友圈活动记录[^\n]*\]\n【经历记录[^\n]*】\n/, '')
    .replace(/^动态ID：[^\n]*$/gm,'').replace(/\[发布于 (.*?) \(UTC[^\]]+\)\]/g,'$1 ·').trim();
}

export default function JournalCard({message}: {message: Message}) {
  const night = message.type === 'moments_card';
  const [heading,...lines] = message.content.split('\n');
  const match = !night && heading.match(/^【安愈\s*·\s*([^】]+)】(.*)$/);
  const parts = message.metadata?.momentsActivityParts;
  const snapshot = night && Array.isArray(parts) && parts.some(p => typeof p?.displayText === 'string')
    ? parts.map(p => p.displayText ?? p.text).join('\n\n') : message.content;
  const body = night ? visibleParts(snapshot) : match ? lines.join('\n') : message.content;
  const delta = !night && body.match(/^恢复 [+-][\d.]+ 个百分点$/m)?.[0];
  const title = night ? (body.startsWith('本人发布') ? '发布了新动态' : body.startsWith('本人回复') ? '回复了评论' : body.startsWith('本人评论') ? '留下了评论' : '一段新见闻') : match ? match[1] : '健康记录';
  const pages = night
    ? body.replace(/^本人(?:发布朋友圈|回复了这条朋友圈中的评论|评论了这条朋友圈)(?:；|\n)/, '')
    : delta ? body.replace(/^恢复 [+-][\d.]+ 个百分点$(?:\n)?/m, '').trim() : body;
  const time = message.timestamp ? new Date(message.timestamp).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}) : '';
  return <details className={'journal-note ' + (night ? 'journal-evening' : '')}>
    <summary>
      <div className="journal-cover">
        <JournalSky night={night}/>
        <div className="journal-kicker">{night ? '朋友圈' : '安愈'}<span>·</span>{night ? '动态' : '手账'}</div>
        <strong>{title}</strong>
      </div>
      <div className="journal-strip">
        <span>{match && match[2]} {time}</span>
        {delta && <b>{delta}</b>}
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
      </div>
    </summary>
    <div className="journal-pages">
      {night && message.metadata?.activityImagesCleared && <small>已清理历史配图，保留画面描述</small>}
      {pages.split(/\n\n+/).map((part,i)=><div key={i}>{part}</div>)}
    </div>
  </details>;
}
