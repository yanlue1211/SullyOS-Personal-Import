import React, { useEffect, useRef, useState } from 'react';
import { groupAlias, groupLabel } from '../../utils/groupChat/social';
import type { CharacterProfile, Message } from '../../types';
import { useChatDraftText, type ChatDraft } from '../../hooks/useChatDraft';
import { useBlobRefUrl } from '../../utils/blobRef';
export function GroupMentionPicker({
  draft,
  members,
  insert,
}: {
  draft: ChatDraft;
  members: CharacterProfile[];
  insert: (c?: CharacterProfile) => void;
}) {
  const text = useChatDraftText(draft);
  const match = text.match(/[@＠]([^@＠\s]{0,24})$/);
  if (!match) return null;
  const q = match[1].toLowerCase();
  return (
    <div
      className="bg-white px-4 py-1 overflow-auto shrink-0 border-t"
      style={{ maxHeight: '25vh' }}
    >
      {(!q || '全体成员'.includes(q)) && (
        <button
          className="py-2 block text-sm font-bold"
          onClick={() => insert()}
        >
          @全体成员
        </button>
      )}
      {members
        .filter((m) =>
          [groupLabel(m), groupAlias(m), m.name].some((n) =>
            n.toLowerCase().includes(q),
          ),
        )
        .map((m) => (
          <button
            key={m.id}
            className="w-full flex gap-2 py-2 text-sm"
            onClick={() => insert(m)}
          >
            <b className="truncate">{groupLabel(m)}</b>
            <span className="text-stone-500 truncate">@{groupAlias(m)}</span>
          </button>
        ))}
    </div>
  );
}
export function useAvatarHold(insert?: () => void) {
  const hold = useRef<ReturnType<typeof setTimeout>>();
  const start = useRef([0, 0]);
  const stop = () => clearTimeout(hold.current);
  useEffect(() => stop, []);
  return insert
    ? {
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button !== 0) return;
          stop();
          start.current = [e.clientX, e.clientY];
          e.currentTarget.setPointerCapture?.(e.pointerId);
          hold.current = setTimeout(insert, 520);
        },
        onPointerUp: stop,
        onPointerCancel: stop,
        onLostPointerCapture: stop,
        onPointerMove: (e: React.PointerEvent) => {
          if (
            Math.hypot(
              e.clientX - start.current[0],
              e.clientY - start.current[1],
            ) > 9
          )
            stop();
        },
      }
    : {};
}
export function RecordingBar({ message: m }: { message: Message }) {
  const url = useBlobRefUrl(m.metadata?.audioCleared ? undefined : m.content);
  return (
    <div className="sully-bubble-user p-2 rounded-xl max-w-full">
      {url ? (
        <audio
          style={{ width: 'min(55vw,225px)', height: 36 }}
          src={url}
          controls
          preload="none"
        />
      ) : (
        '录音不可用'
      )}
      {m.metadata?.audioDescription && (
        <details className="text-xs mt-2">
          <summary>查看字幕</summary>
          {m.metadata.audioDescription}
        </details>
      )}
    </div>
  );
}
export function GroupVoiceBar({
  play,
  state,
  url,
  children,
}: {
  play?: () => void;
  state?: string;
  url?: string;
  children: React.ReactNode;
}) {
  const [open, toggle] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const playing = state === '停止播放';
  useEffect(() => {
    if (!url) return;
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration))
        setSeconds(Math.ceil(audio.duration));
    };
    audio.src = url;
    return () => {
      audio.onloadedmetadata = null;
      audio.removeAttribute('src');
    };
  }, [url]);
  if (!play) return <>{children}</>;
  return (
    <div
      className="sully-voice-bar-shell"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="sully-voice-bar flex items-center gap-2"
        style={{ width: Math.min(212, 126 + 3 * seconds), maxWidth: '54vw' }}
      >
        <button
          className="flex items-center flex-1 gap-2 min-w-0"
          aria-label={state}
          onClick={play}
          disabled={state === '生成中'}
        >
          <span className="sully-voice-bar-button shrink-0 rounded-full w-7 h-7 grid place-items-center text-[11px] bg-black/10">
            {playing ? 'Ⅱ' : state === '生成中' ? '…' : '▶'}
          </span>
          <span className="sully-voice-bar-wave flex-1 flex gap-[3px] items-center overflow-hidden">
            {[
              7, 12, 18, 10, 6, 14, 19, 12, 8, 11, 15, 9, 6, 12, 8, 10, 16, 9,
              12, 7, 14, 8,
            ].map((h, i) => (
              <i
                key={i}
                className={
                  'sully-voice-bar-wave-segment rounded-full shrink-0 bg-current ' +
                  (playing ? 'animate-pulse' : '')
                }
                style={{ height: h, width: 2, animationDelay: i * 65 + 'ms' }}
              />
            ))}
          </span>
          {seconds > 0 && <span className="text-xs">{seconds}″</span>}
        </button>
        <button
          className="sully-voice-bar-toggle text-xs p-1"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          {open ? '收起' : '文'}
        </button>
      </div>
      {open && (
        <div className="sully-voice-bar-transcript border-t border-black/10 mt-2 pt-2 text-sm">
          {children}
        </div>
      )}
    </div>
  );
}
