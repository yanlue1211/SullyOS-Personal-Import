import React, { useState, useEffect, useRef } from 'react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { chatCharacterDisplayName } from '../utils/characterRemark';
import { isChatPreviewMessage } from '../utils/chatMessageVisibility';
import { inboxTime, preview, inboxOrder, groupPreview, inboxScope, inboxHint } from '../utils/inbox';
import { validateScopedCss } from '../utils/scopedCss';
import TokenImg from '../components/os/TokenImg';
import './Inbox.css';

type Summary = { time: number; body: string };
export default function Inbox() {
  const {
    characters,
    groups,
    closeApp,
    enterConversation,
    theme,
    updateTheme,
    unreadMessages,
    lastMsgTimestamp,
    addToast,
  } = useOS();
  const [query, search] = useState('');
  const [data, setData] = useState<Record<string, Summary>>({});
  const [menu, select] = useState('');
  const [css, edit] = useState<string>();
  const timer = useRef<number>();
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const pins = theme.inboxPins || [];
  const names = new Map(characters.map((c) => [c.id, chatCharacterDisplayName(c)]));
  const rows = [
    ...characters.map((c) => ({
      key: c.id,
      id: c.id,
      name: names.get(c.id)!,
      alias: c.name,
      avatar: c.avatar,
      group: false,
    })),
    ...groups.map((g) => ({
      key: 'group:' + g.id,
      id: g.id,
      name: g.name,
      alias: '',
      avatar: g.avatar,
      group: true,
    })),
  ];
  const signature = JSON.stringify(rows.map((r) => [r.key, r.name]));
  useEffect(() => {
    let disposed = false;
    const load = async () => {
      const next: Record<string, Summary> = {};
      await Promise.all(
        rows.map(async (r) => {
          const [m] = (
            r.group
              ? await DB.getRecentGroupMessagesWithCount(r.id, 1, groupPreview)
              : await DB.getRecentMessagesWithCount(r.id, 1, isChatPreviewMessage)
          ).messages;
          const sender = r.group && m ? (m.role === 'user' ? '我' : names.get(m.charId)) : '';
          next[r.key] = { time: m?.timestamp || 0, body: (sender ? sender + '：' : '') + preview(m) };
        }),
      );
      if (!disposed) setData(next);
    };
    const refresh = () =>
      void load().catch(() => {
        if (!disposed) addToast('消息预览读取失败', 'error');
      });
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      window.removeEventListener('focus', refresh);
    };
  }, [signature, lastMsgTimestamp]);
  const visible = rows
    .map((r) => ({ ...r, ...data[r.key], pinned: pins.includes(r.key), count: unreadMessages[r.key] || 0 }))
    .filter((r) => (r.name + r.alias + (r.body || '')).toLowerCase().includes(query.trim().toLowerCase()))
    .sort(inboxOrder);
  const total = Object.values(unreadMessages).reduce((a, b) => a + b, 0);
  return (
    <div className="absolute inset-0 bg-white text-slate-800">
      <main className="sully-inbox">
        <style>{theme.inboxCss}</style>
        <header className="sully-inbox-header">
          <button aria-label="返回桌面" onClick={closeApp}>
            ‹
          </button>
          <b>消息{total ? ' (' + total + ')' : ''}</b>
          <button onClick={() => edit(theme.inboxCss || '')}>美化</button>
        </header>
        <input
          type="search"
          aria-label="搜索会话"
          className="sully-inbox-search"
          placeholder="搜索昵称、群名或最新消息"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <section className="sully-inbox-list">
          {visible.map((r) => (
            <button
              key={r.key}
              data-pinned={r.pinned}
              data-kind={r.group ? 'group' : 'private'}
              className="sully-inbox-row"
              onPointerDown={() => {
                stop();
                held.current = false;
                timer.current = window.setTimeout(() => {
                  held.current = true;
                  select(r.key);
                }, 500);
              }}
              onPointerMove={(e) => {
                if (Math.abs(e.movementY) > 4) stop();
              }}
              onPointerUp={stop}
              onPointerCancel={stop}
              onPointerLeave={stop}
              onContextMenu={(e) => {
                e.preventDefault();
                stop();
                held.current = true;
                select(r.key);
              }}
              onClick={() => {
                if (!held.current) enterConversation(r.id, r.group);
                held.current = false;
              }}
            >
              <span className="relative">
                {r.avatar ? (
                  <TokenImg className="sully-inbox-avatar" alt="" value={r.avatar} />
                ) : (
                  <span className="sully-inbox-avatar">{r.group ? '群' : r.name[0]}</span>
                )}
                {r.count > 0 && <span className="sully-inbox-badge">{r.count > 99 ? '99+' : r.count}</span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <strong className="sully-inbox-name truncate">{r.name}</strong>
                  <time className="sully-inbox-time">{inboxTime(r.time)}</time>
                </span>
                <span className="sully-inbox-preview block truncate">{r.body}</span>
              </span>
            </button>
          ))}
          {!visible.length && <p className="text-center mt-12 opacity-60">暂无匹配会话</p>}
        </section>
      </main>
      {(menu || css !== undefined) && (
        <div
          className="absolute inset-0 z-50 bg-black/25 flex items-end"
          onClick={() => {
            select('');
            edit(undefined);
          }}
        >
          <section
            role="dialog"
            className="w-full rounded-t-3xl bg-white p-6 pb-safe flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
            {menu ? (
              <button
                onClick={() => {
                  void updateTheme({
                    inboxPins: pins.includes(menu) ? pins.filter((p) => p !== menu) : [...pins, menu],
                  });
                  select('');
                }}
              >
                {pins.includes(menu) ? '取消置顶' : '置顶聊天'}
              </button>
            ) : (
              <>
                <b>消息列表美化</b>
                <textarea
                  className="h-52 text-sm border rounded-xl p-3"
                  placeholder="粘贴协同工作的消息列表 CSS"
                  value={css}
                  onChange={(e) => edit(e.target.value)}
                />
                <button
                  onClick={() => {
                    const v = validateScopedCss(css || '', inboxScope, inboxHint);
                    if (css?.trim() && !v.isValid) return addToast(v.errors[0], 'error');
                    void updateTheme({ inboxCss: css });
                    edit(undefined);
                  }}
                >
                  保存
                </button>
              </>
            )}
            <button
              className="pb-5"
              onClick={() => {
                select('');
                edit(undefined);
              }}
            >
              取消
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
