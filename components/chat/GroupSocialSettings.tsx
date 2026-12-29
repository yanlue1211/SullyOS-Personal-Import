import React from 'react';
import type { ApiPreset, CharacterProfile } from '../../types';
import {
  groupLabel,
  groupAlias,
  type SocialSettings,
} from '../../utils/groupChat/social';
import {
  quota,
  readLedger,
  remainingVisits,
} from '../../utils/groupChat/visits';
export default function GroupSocialSettings({
  value: s,
  set,
  group,
  members,
  presets,
  monitor,
  page,
  fallback,
}: {
  value: SocialSettings;
  set: (s: SocialSettings) => void;
  group: string;
  members: CharacterProfile[];
  presets: ApiPreset[];
  monitor: () => void;
  page: string;
  fallback: number;
}) {
  const patch = (fields: Partial<SocialSettings>) => set({ ...s, ...fields });
  const plus = members.reduce((n, c) => n + quota(s.extra?.[c.id]), 0);
  const base = quota(s.director, 5) + quota(s.random, 3);
  let ledger: ReturnType<typeof readLedger> | undefined;
  try {
    ledger = readLedger(group);
  } catch {}
  const counter = (label: string, n: number, change: (n: number) => void) => (
    <div className="flex gap-2 items-center shrink-0 rounded-full p-1 bg-white">
      <button
        type="button"
        aria-label={label + '减少'}
        disabled={!n}
        className="rounded-full w-8 h-8 bg-stone-100 disabled:opacity-40"
        onClick={() => change(n - 1)}
      >
        −
      </button>
      <b className="min-w-5 text-center">{n}</b>
      <button
        type="button"
        aria-label={label + '增加'}
        disabled={n >= 24}
        className="rounded-full w-8 h-8 bg-yellow-300 disabled:opacity-40"
        onClick={() => change(n + 1)}
      >
        ＋
      </button>
    </div>
  );
  const route = (
    k: 'preset' | 'singlePreset' | 'summaryPreset' | 'autoPreset',
    label: string,
  ) => (
    <label className="block my-3">
      {label}
      <select
        className="mt-1 w-full rounded-xl p-3 bg-white"
        value={s[k] || ''}
        onChange={(e) => patch({ [k]: e.target.value })}
      >
        <option value="">
          {k === 'preset' ? '沿用原设置（轮询跟随角色）' : '跟随群聊'}
        </option>
        {s[k] && !presets.some((p) => p.id === s[k]) && (
          <option value={s[k]}>预设已失效 · 暂停调用</option>
        )}
        {presets.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.config.model}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section
      className="rounded-3xl p-4 space-y-4 text-sm"
      style={{
        background: '#f6f5f1',
        color: '#282720',
        accentColor: '#c49100',
      }}
    >
      {page === '接口' && (
        <>
          {' '}
          <button
            type="button"
            className="text-left w-full rounded-2xl p-4"
            style={{ background: '#242420', color: '#fff' }}
            onClick={monitor}
          >
            <span className="float-right text-yellow-300">查看 ↗</span>
            <b>群聊调用监控</b>
            <div className="text-xs mt-2 text-stone-300">
              模型 · Token · 缓存 · 交织
            </div>
          </button>
          <details>
            <summary className="cursor-pointer font-bold">
              独立 API ·{' '}
              {presets.find((p) => p.id === s.preset)?.name ||
                (s.preset ? '失效' : '沿用原设置')}
            </summary>
            {route('preset', '群聊主预设')}
            {route('autoPreset', '离开后导演')}
            {route('singlePreset', '轮询、随机与指定成员')}
            {route('summaryPreset', '话题盒与速览')}
            <label>
              <input
                type="checkbox"
                checked={!!s.personalApi}
                onChange={(e) => patch({ personalApi: e.target.checked })}
              />{' '}
              单人成员改用本人私聊 API
            </label>
            <p className="text-xs mt-2">预设失效时暂停</p>
          </details>
        </>
      )}
      {page === '自主' && (
        <>
          {' '}
          <label className="flex justify-between items-center font-bold">
            离开群聊后自主聊天
            <input
              type="checkbox"
              checked={!!s.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
            />
          </label>
          <div className="rounded-2xl p-3 bg-amber-50">
            <label className="flex justify-between font-bold">
              关网页后继续群聊
              <input
                type="checkbox"
                disabled={!s.enabled}
                checked={!!s.enabled && !!s.cloud}
                onChange={(e) => patch({ cloud: e.target.checked })}
              />
            </label>

            {s.enabled && s.cloud && (
              <>
                <label className="block mt-3">
                  <input
                    type="checkbox"
                    checked={!!s.cloudAside}
                    onChange={(e) => patch({ cloudAside: e.target.checked })}
                  />{' '}
                  主动消息和即时对话顺手看群
                </label>
              </>
            )}
          </div>
          <label className="block">
            <input
              type="checkbox"
              checked={!!s.concern}
              onChange={(e) => patch({ concern: e.target.checked })}
            />{' '}
            主动消息 1 小时未回，优先抽本人
          </label>
          <p className="text-xs">每天 1 次 · 占随机额度</p>
          <details>
            <summary className="font-bold">顺手看群 · 复用当前请求</summary>

            {(['chat', 'moments', 'world'] as const).map((k, i) => (
              <label key={k} className="block py-2">
                <input
                  type="checkbox"
                  checked={!!s[k]}
                  onChange={(e) => patch({ [k]: e.target.checked })}
                />{' '}
                {['私聊回复', '朋友圈活动', '彼方活动'][i]}
              </label>
            ))}
          </details>
          <div className="flex justify-between items-center">
            每日导演
            {counter('导演', quota(s.director, 5), (director) =>
              patch({ director }),
            )}
          </div>
          <div className="flex justify-between items-center">
            随机抽取
            {counter('随机', quota(s.random, 3), (random) => patch({ random }))}
          </div>
          <details>
            <summary className="font-bold cursor-pointer">
              成员额外看群 · 每日另加 {plus} 次
            </summary>
            {members.map((c) => (
              <div
                key={c.id}
                className="flex justify-between items-center border-b py-2 gap-2"
              >
                <div className="truncate">
                  <b>{groupLabel(c)}</b>
                  <div className="text-xs truncate">
                    @{groupAlias(c)} · 已用 {ledger?.extra[c.id] || 0}
                  </div>
                </div>
                {counter(c.name, quota(s.extra?.[c.id]), (n) =>
                  patch({ extra: { ...s.extra, [c.id]: n } }),
                )}
              </div>
            ))}
          </details>
          <div
            className="p-3 rounded-xl text-xs"
            style={{ background: '#ffe997' }}
          >
            自主请求每日最多 <b>{base + plus}</b> 次（常规 {base} ＋ 个人 {plus}
            ）
            {!s.enabled ? (
              ' · 当前关闭'
            ) : ledger ? (
              <div className="mt-1">
                按当前设置，今天最多还能看群{' '}
                <b>
                  {remainingVisits(
                    s,
                    ledger,
                    members.map((c) => c.id),
                  )}
                </b>{' '}
                次
                <div>
                  导演已用 {ledger.director} 次 · 随机已用 {ledger.random} 次
                </div>
              </div>
            ) : (
              ' · 今日用量读取失败'
            )}
          </div>
          <label className="block">
            <input
              type="checkbox"
              checked={s.follow !== false}
              onChange={(e) => patch({ follow: e.target.checked })}
            />{' '}
            提问或点名可提前下一次导演机会
          </label>
        </>
      )}
      {page === '外观' && (
        <>
          {' '}
          <label className="flex justify-between">
            群内提示音
            <select
              value={s.mute || 'none'}
              onChange={(e) =>
                patch({ mute: e.target.value as SocialSettings['mute'] })
              }
            >
              <option value="none">全部消息</option>
              <option value="mentions">仅 @ 我</option>
              <option value="all">静音</option>
            </select>
          </label>
        </>
      )}
      {page === '上下文' && (
        <>
          {' '}
          <details open>
            <summary className="font-bold cursor-pointer">成员单独设置</summary>
            <p>含活动卡 · 留空跟随 · 0 关闭</p>
            {members.map((c) => (
              <label
                key={c.id}
                className="flex justify-between items-center my-2"
              >
                <span className="truncate">{groupLabel(c)}</span>
                <input
                  className="w-28 p-2 rounded-lg"
                  type="number"
                  placeholder={fallback ? '跟随 ' + fallback : '跟随默认'}
                  min={0}
                  max={200}
                  value={s.privateLimits?.[c.id] ?? ''}
                  onChange={(e) => {
                    const limits = { ...s.privateLimits };
                    if (e.target.value === '') delete limits[c.id];
                    else
                      limits[c.id] = Math.max(
                        0,
                        Math.min(200, Math.floor(+e.target.value)),
                      );
                    patch({ privateLimits: limits });
                  }}
                />
              </label>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
