import {GroupAssessment} from '../character/RestEditor';
import React from 'react';
import { groupLabel, type SocialSettings } from '../../utils/groupChat/social';
import { defaultQuiet, type Quiet } from '../../utils/groupChat/quiet';
import type { CharacterProfile } from '../../types';
export function GroupRestSettings({
  s,
  patch,
  members,
}: {
  s: SocialSettings;
  patch: (fields: Partial<SocialSettings>) => void;
  members: CharacterProfile[];
}) {
  const times = (label: string, q: Quiet, set: (v: Quiet) => void) => (
    <div className="flex items-center gap-2 mt-2">
      <input
        className="flex-1 min-w-0"
        type="time"
        aria-label={label + '休息开始'}
        value={q.start}
        onChange={(e) => set({ ...q, start: e.target.value })}
      />
      至
      <input
        className="flex-1 min-w-0"
        type="time"
        aria-label={label + '休息结束'}
        value={q.end}
        onChange={(e) => set({ ...q, end: e.target.value })}
      />
    </div>
  );
  const q = s.quiet ?? defaultQuiet;
  return (
    <>
      <GroupAssessment members={members}/>
      <section>
        <h3>默认休息时间</h3>
        <label>
          <input
            type="checkbox"
            checked={!q.off}
            onChange={(e) => patch({ quiet: { ...q, off: !e.target.checked } })}
          />{' '}
          休息时不自主看群
        </label>
        {!q.off && times('默认', q, (quiet) => patch({ quiet }))}
        <p>按成员当地时间</p>
      </section>
      <section>
        <h3>成员作息</h3>
        {members.map((c) => {
          const own = s.memberQuiet?.[c.id],
            name = groupLabel(c);
          const set = (v?: Quiet) => {
            const memberQuiet = { ...s.memberQuiet };
            if (v) memberQuiet[c.id] = v;
            else delete memberQuiet[c.id];
            patch({ memberQuiet });
          };
          return (
            <div
              className="py-3 border-b border-stone-100 last:border-0"
              key={c.id}
            >
              <label className="flex justify-between items-center gap-2">
                <span className="truncate">{name}</span>
                <select
                  aria-label={name + '的作息'}
                  value={!own ? 'follow' : own.off ? 'off' : 'custom'}
                  onChange={(e) =>
                    set(
                      e.target.value === 'follow'
                        ? undefined
                        : { ...q, off: e.target.value === 'off' },
                    )
                  }
                >
                  <option value="follow">跟随默认</option>
                  <option value="custom">单独设置</option>
                  <option value="off">不设时段</option>
                </select>
              </label>
              {own && !own.off && times(name, own, set)}
            </div>
          );
        })}
      </section>
    </>
  );
}
