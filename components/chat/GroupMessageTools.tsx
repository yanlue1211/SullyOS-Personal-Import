import React, { useEffect, useRef, useState } from 'react';
import { groupAlias, groupLabel } from '../../utils/groupChat/social';
import type { CharacterProfile, Message } from '../../types';
import { mentionQuery } from './groupInput';
import { type ChatDraft } from '../../hooks/useChatDraft';
import ChatVoiceBar, { type VoicePresentation } from './ChatVoiceBar';
import { markedDialect, dialectText } from '../../utils/dialectVoice';
import { parseVoiceOutput, cleanVoiceMarkupForDisplay } from '../../utils/minimaxTts';
import { stripFishCuesForDisplay } from '../../utils/fishAudioTts';
import type { BubbleStyle } from '../../types';
export function GroupMentionPicker({
  draft,
  members,
  insert,
}: {
  draft: ChatDraft;
  members: CharacterProfile[];
  insert: (c?: CharacterProfile) => void;
}) {
  const read = () => mentionQuery(draft.read());
  const q = React.useSyncExternalStore(draft.subscribe, read, read);
  if (q === null) return null;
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

export function GroupVoiceBar({ message, play, state, data, theme, allowedDialect }: {
  message: Message;
  play?: (id: number) => void;
  state?: string;
  data?: VoicePresentation;
  theme: BubbleStyle;
  allowedDialect?: string;
}) {
  const [open, toggle] = useState(false);
  const parsed = parseVoiceOutput(message.content);
  // A saved recording keeps its language even if today's settings have changed.
  const marked = markedDialect(message.content);
  const dialect = marked && marked === (data ? data.lang : allowedDialect) ? marked : undefined;
  const clean = (value?: string) => stripFishCuesForDisplay(cleanVoiceMarkupForDisplay(value || '')).trim();
  const words = (dialect ? dialectText(parsed.rawSpeech) : clean(parsed.speech)) || clean(parsed.display);
  const spoken = clean(data?.spokenText) || words;
  const subtitle = clean(data?.originalText || parsed.subtitle);
  return <div className="w-[min(54vw,250px)] max-w-full break-words" onClick={e=>e.stopPropagation()}>
    <ChatVoiceBar compact id={message.id} styleConfig={theme} dialect={dialect}
      voiceData={data} voiceLoading={state==='生成中'} isVoicePlaying={state==='停止播放'}
      onPlayVoice={play} playLabel={play ? state : '暂无可播放音频'}
      showVoiceText={open} setShowVoiceText={toggle} hasVoiceTag
      voiceTagText={words || subtitle} displayContent=""
      extraSubtitle={words && subtitle !== words ? subtitle : undefined}
      generatedVoiceText={spoken} generatedVoiceSubtitle={subtitle === spoken ? '' : subtitle} />
  </div>;
}
