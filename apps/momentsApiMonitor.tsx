import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import {
  GROUP_KEY,
  MONITOR_KEY,
  MONITOR_EVENT,
  readMonitor,
  controlMonitor,
  MAX_ROWS,
  scopedRows,
} from '../features/moments/usage';

const labels = {
  pending: '请求中',
  ok: '完成',
  error: '失败',
  aborted: '取消',
  truncated: '截断',
};
const fmt = (n?: number) => (n == null ? '—' : n.toLocaleString('zh-CN'));
export default function MomentsApiMonitor({
  onClose,
  group = false,
}: {
  onClose: () => void;
  group?: boolean;
}) {
  const key = group ? GROUP_KEY : MONITOR_KEY;
  const [state, setState] = useState(() => readMonitor(key));
  const [filter, setFilter] = useState<'day' | 'rolling' | 'all'>('day');
  const [purpose, pick] = useState('');
  const [confirming, confirm] = useState(false);
  const [now, tick] = useState(() => new Date());
  useLocalBackHandler(() => {
    if (confirming) confirm(false);
    else onClose();
    return true;
  }, 110);
  useEffect(() => {
    const refresh = () => {
      setState(readMonitor(key));
      tick(new Date());
    };
    const cross = (e: StorageEvent) => {
      if (e.key === key) refresh();
    };
    const timer = setInterval(() => tick(new Date()), 30000);
    window.addEventListener(MONITOR_EVENT, refresh);
    window.addEventListener('storage', cross);
    return () => {
      clearInterval(timer);
      window.removeEventListener(MONITOR_EVENT, refresh);
      window.removeEventListener('storage', cross);
    };
  }, [key]);
  const all = state?.entries || [];
  const rows = scopedRows(all, filter, now).filter(
    (r) => !purpose || r.purpose === purpose,
  );
  const calls = rows.filter((r) => !r.shared);
  function sum(k: 'input' | 'output' | 'cached' | 'cacheWrite') {
    const known = calls.flatMap((r) => (r[k] == null ? [] : [r[k]!]));
    return fmt(known.length ? known.reduce((a, b) => a + b, 0) : undefined);
  }
  const accent = group ? '#ffda52' : '#9ce6cd';
  const title = (group ? '群聊' : '朋友圈') + '调用监控';
  return createPortal(
    <div
      className="fixed inset-0 flex items-end justify-center bg-black/40"
      style={{ zIndex: 2147483600 }}
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 480,
          maxHeight: '92dvh',
          paddingBottom: 'max(12px,env(safe-area-inset-bottom))',
          background: '#f6f6f4',
          color: '#222529',
          borderRadius: '26px 26px 0 0',
          overflow: 'auto',
          overscrollBehavior: 'contain',
          fontSize: 13,
        }}
      >
        <div
          className="sticky top-0 z-10 px-5 pt-4 pb-3"
          style={{ background: '#f6f6f4' }}
        >
          <div className="flex items-center justify-between">
            <strong className="text-lg">{title}</strong>
            <button
              onClick={onClose}
              className="bg-white rounded-full w-9 h-9 text-xl"
              aria-label="关闭"
            >
              ×
            </button>
          </div>
          <div className="flex p-1 mt-3 bg-white rounded-2xl">
            {(['day', 'rolling', 'all'] as const).map((k, i) => (
              <button
                key={k}
                className="flex-1 rounded-xl py-2 font-semibold"
                aria-pressed={filter === k}
                style={{ background: filter === k ? accent : 'transparent' }}
                onClick={() => setFilter(k)}
              >
                {['今天', '近 24 小时', '全部'][i]}
              </button>
            ))}
          </div>
        </div>
        <div className="px-5 space-y-3">
          <div
            style={{
              background: '#212326',
              color: 'white',
              borderRadius: 22,
              padding: '16px 18px',
            }}
          >
            <div className="flex items-baseline justify-between">
              <span>
                <b style={{ color: accent, fontSize: 32 }}>{calls.length}</b>{' '}
                次请求
              </span>
              <span className="text-xs">
                {
                  calls.filter(
                    (r) => r.state === 'error' || r.state === 'truncated',
                  ).length
                }{' '}
                次失败或截断
              </span>
            </div>
            <div className="grid grid-cols-2 gap-y-3 mt-3">
              {(['input', 'output', 'cached', 'cacheWrite'] as const).map(
                (k, i) => (
                  <div key={k}>
                    <div style={{ fontSize: 11, color: '#c6cbcf' }}>
                      {['输入 Token', '输出 Token', '缓存读取', '缓存写入'][i]}
                    </div>
                    <strong className="text-base tabular-nums">{sum(k)}</strong>
                  </div>
                ),
              )}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            仅汇总接口已返回的用量。
            {calls.filter((x) => x.input != null || x.output != null).length}{' '}
            次报告 Token。{group ? '顺带发言单列，不重复计费。' : ''}
            本机保留最近 {MAX_ROWS} 条，超出自动移除最早记录。
          </p>
          <div className="flex items-center justify-between">
            <select
              aria-label="按用途筛选"
              className="max-w-[65%] rounded-xl p-2 bg-white"
              value={purpose}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">全部用途</option>
              {[...new Set(all.map((r) => r.purpose))].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            {state?.enabled === false ? (
              <button onClick={() => controlMonitor('start', key)}>
                恢复记录
              </button>
            ) : (
              <button
                className="p-2 text-slate-600"
                disabled={!all.length}
                onClick={() => confirm(true)}
              >
                清空记录
              </button>
            )}
          </div>
          {confirming && (
            <div className="rounded-xl bg-white p-3">
              清空本机全部{group ? '群聊' : '朋友圈'}
              监控记录？不会清除消息或重置额度。
              <div className="flex justify-end gap-6 pt-3">
                <button onClick={() => confirm(false)}>取消</button>
                <button
                  className="text-red-600"
                  onClick={() => {
                    controlMonitor('clear', key);
                    pick('');
                    confirm(false);
                  }}
                >
                  确认清空
                </button>
              </div>
            </div>
          )}
          {!rows.length && (
            <p className="text-center py-8 text-slate-500">
              这个时段暂无匹配记录
            </p>
          )}
          {rows.map((r) => (
            <details
              key={r.id}
              className="bg-white rounded-2xl p-4"
              style={{ overflowWrap: 'anywhere' }}
            >
              <summary className="list-none cursor-pointer">
                <div className="flex justify-between gap-2">
                  <strong>{r.purpose}</strong>
                  <span
                    className="shrink-0"
                    style={{ color: r.state === 'ok' ? '#26775f' : '#b45227' }}
                  >
                    {r.shared ? '顺带' : labels[r.state]}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-xs mt-2 text-slate-500">
                  <span>
                    {new Date(r.at).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {r.role}
                  </span>
                  <b>
                    ↑ {fmt(r.input)}　↓ {fmt(r.output)}
                  </b>
                </div>
              </summary>
              <div className="border-t mt-3 pt-3 text-xs leading-6">
                {r.model} · {r.host}
                <br />
                耗时{' '}
                {r.durationMs == null
                  ? '—'
                  : (r.durationMs / 1000).toFixed(2) + ' 秒'}
                　总计 {fmt(r.total)}
                <br />
                缓存读取 {fmt(r.cached)}　写入 {fmt(r.cacheWrite)}
                {r.relations !== undefined && (
                  <div>
                    交织 · {r.relations ? '检测到关系资料' : '未检测到关系区块'}
                  </div>
                )}
                {r.blocks?.map((b, i) => (
                  <div key={i} className="flex justify-between">
                    <span>{b.label}</span>
                    <span>{fmt(b.chars)} 字符</span>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>,
    document.body,
  );
}
