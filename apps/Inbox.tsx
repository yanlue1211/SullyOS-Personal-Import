import '../features/personal/thread.css';
import { PushPin, MagnifyingGlass, CaretLeft, Plus, UserPlus, UsersThree, Palette } from '@phosphor-icons/react';
import { AppID } from '../types';
import Modal from '../components/os/Modal';
import InboxStyleEditor from '../components/appearance/InboxStyleEditor';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import React, { useState, useEffect, useRef } from 'react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { chatCharacterDisplayName } from '../utils/characterRemark';
import { inboxTime, preview, inboxOrder, inboxCursor } from '../utils/inbox';
import { cachedPreview, readPreview, watchInbox } from '../utils/inboxCache';
import TokenImg from '../components/os/TokenImg';
import './Inbox.css';

import { groupDraft, useChatDraftText } from '../hooks/useChatDraft';
import { hint, privateDraft } from '../utils/inboxHints';

function Summary({id, group, body, alert}: {id:string; group:boolean; body:string; alert:string}) {
  const draft = useChatDraftText(group ? groupDraft(id) : privateDraft(id)).trim();
  return <span className="sully-inbox-preview">
    <span className="sully-inbox-hints">{alert && '[' + alert + ']'}{draft && '[草稿]'}</span>
    <span className="sully-inbox-preview-text">{draft.slice(0,100) || body}</span>
  </span>;
}

let scrollPosition = 0;
export default function Inbox() {
  const {
    characters,
    groups,
    closeApp,
    openInboxTool,
    enterConversation,
    theme,
    updateTheme,
    unreadMessages,
    userProfile,
    addToast,
  } = useOS();
  const custom = !!theme.inboxCss?.trim();
  const [query, search] = useState('');
  const [, redraw] = React.useReducer(value => value + 1, 0);
  const [menu, select] = useState('');
  const [actions, showActions] = useState(false);
  const [beauty, showBeauty] = useState(false);
  useLocalBackHandler(() => { showActions(false); showBeauty(false); select(''); return true; }, 40, actions || beauty || !!menu);
  const list = useRef<HTMLElement>(null);
  const timer = useRef<number>();
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const favorites = theme.inboxFavorites || [];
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
  const signature = JSON.stringify(rows.map(r => r.key));
  React.useLayoutEffect(() => {
    const node = list.current!;
    node.scrollTop = scrollPosition;
    return () => { scrollPosition = node.scrollTop; };
  }, []);
  useEffect(() => {
    let disposed = false;
    let frame = 0;
    const refresh = () => {
      frame = 0;
      const pending = rows.map(r => readPreview(r.key, async () => {
        const cursor = inboxCursor(r.group);
        const [m] = (r.group
          ? await DB.getRecentGroupMessagesWithCount(r.id, 1, cursor.accept)
          : await DB.getRecentMessagesWithCount(r.id, 1, cursor.accept)).messages;
        return { time: cursor.time ?? m?.timestamp ?? 0, body: preview(m),
          sender: r.group && m ? (m.role === 'user' ? '我' : m.charId) : undefined };
      })).filter(Boolean);
      if (pending.length) void Promise.allSettled(pending).then(results => {
        if (disposed) return;
        redraw();
        if (results.some(r => r.status === 'rejected')) addToast('消息预览读取失败', 'error');
      });
    };
    const unsubscribe = watchInbox(rows.map(r => r.key), () => {
      if (!frame) frame = requestAnimationFrame(refresh);
    });
    refresh();
    return () => { disposed = true; unsubscribe(); cancelAnimationFrame(frame); };
  }, [signature]);
  const visible = rows
    .map(r => {
      const item = cachedPreview(r.key);
      const sender = item?.sender === '我' ? '我' : names.get(item?.sender || '');
      return { ...r, time: item?.time || 0, body: (sender ? sender + '：' : '') + (item?.body || ''),
        pinned: pins.includes(r.key), count: unreadMessages[r.key] || 0 };
    })
    .filter((r) => (r.name + r.alias + (r.body || '')).toLowerCase().includes(query.trim().toLowerCase()))
    .sort(inboxOrder);
  const total = Object.values(unreadMessages).reduce((a, b) => a + b, 0);
  const nickname = userProfile?.name?.trim();
  const searchInput = <input
    type="search"
    aria-label="搜索会话"
    className="sully-inbox-search"
    placeholder={custom ? '搜索昵称、群名或最新消息' : '搜索'}
    value={query}
    onChange={(e) => search(e.target.value)}
  />;
  return (
    <div className="absolute inset-0 bg-white text-slate-800">
      <main className="sully-inbox" data-thread={custom ? undefined : 'green'}>
        <style>{theme.inboxCss}</style>
        <header className="sully-inbox-header">
          <button aria-label="返回桌面" onClick={closeApp}>
            {custom ? "‹" : <CaretLeft size={22} className="mx-auto"/>}
          </button>
          {!custom && nickname ? <div className="sully-inbox-identity">
            {userProfile.avatar ? <TokenImg className="sully-inbox-self-avatar" alt="" value={userProfile.avatar}/>
              : <span className="sully-inbox-self-avatar">{nickname[0]}</span>}
            <div className="sully-inbox-account">
              <b>{nickname}</b>
              <span>消息{total ? ' · ' + total + '条未读' : ''}</span>
            </div>
          </div> : <b>消息{total ? ' (' + total + ')' : ''}</b>}
          <button aria-label="更多操作" aria-expanded={actions} onClick={() => showActions(!actions)}>
            <Plus size={25} className="mx-auto"/>
          </button>
        </header>
        {custom ? searchInput : <label className="sully-inbox-search-wrap" data-query={!!query}>
          <MagnifyingGlass className="inbox-lens" size={17} aria-hidden="true"/>
          {searchInput}
        </label>}
        <section ref={list} className="sully-inbox-list">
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
              <span className="shrink-0">
                {r.avatar ? (
                  <TokenImg className="sully-inbox-avatar" alt="" value={r.avatar} />
                ) : (
                  <span className="sully-inbox-avatar">{r.group ? '群' : r.name[0]}</span>
                )}
              </span>
              <span className="sully-inbox-summary">
                <strong className="sully-inbox-name">{!custom && r.pinned && <PushPin weight="fill" aria-label="已置顶" size={14}/>}{r.name}</strong>
                <Summary id={r.id} group={r.group} body={r.body}
                  alert={!r.count ? '' : r.group ? hint(r.key) : favorites.includes(r.id) ? '特别关心' : ''}/>
              </span>
              <span className="sully-inbox-meta">
                <time className="sully-inbox-time" title={r.time ? new Date(r.time).toLocaleString('zh-CN') : undefined}>{inboxTime(r.time)}</time>
                {r.count > 0 && <span aria-label={r.count+'条未读'} className="sully-inbox-badge">{r.count > 99 ? '99+' : r.count}</span>}
              </span>
            </button>
          ))}
          {!visible.length && <p className="text-center mt-12 opacity-60">暂无匹配会话</p>}
        </section>
      </main>
      {actions && <div className="sully-inbox-overlay" onClick={() => showActions(false)}>
        <nav className="sully-inbox-actions" aria-label="消息操作">
          <button onClick={() => openInboxTool(AppID.Character)}><UserPlus/>添加朋友</button>
          <button onClick={() => openInboxTool(AppID.GroupChat)}><UsersThree/>创建群聊</button>
          <button onClick={() => showBeauty(true)}><Palette/>美化设置</button>
        </nav>
      </div>}
      {beauty && <Modal isOpen title="消息列表美化" onClose={() => showBeauty(false)}>
        <InboxStyleEditor onSaved={() => showBeauty(false)}/>
      </Modal>}
      {menu && (
        <div
          className="absolute inset-0 z-50 bg-black/25 flex items-end"
          onClick={() => select('')}
        >
          <section
            role="dialog"
            className="w-full rounded-t-3xl bg-white p-6 pb-safe flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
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
            {characters.some(c => c.id === menu) && <button onClick={() => {
              void updateTheme({ inboxFavorites: favorites.includes(menu)
                ? favorites.filter(id => id !== menu) : [...favorites, menu] });
              select('');
            }}>{favorites.includes(menu) ? '取消特别关心' : '设为特别关心'}</button>}
            <button
              className="pb-5"
              onClick={() => select('')}
            >
              取消
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
