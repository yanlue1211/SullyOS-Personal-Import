import { nowInTimeZone } from '../timezone';
import type { SocialSettings } from './social';

export type Quiet = { start: string; end: string; off?: boolean };
export const defaultQuiet: Quiet = { start: '00:30', end: '08:30' };
export function groupRest(
  s: SocialSettings,
  id: string,
  at: number,
  zone?: string,
) {
  const override = s.memberQuiet?.[id];
  const q = override ?? s.quiet ?? defaultQuiet;
  if (q.off) return false;
  const local = nowInTimeZone(zone, new Date(at));
  const stamp = (v: string) =>
    /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
      ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3))
      : NaN;
  const start = stamp(q.start),
    end = stamp(q.end),
    now = local.getHours() * 60 + local.getMinutes();
  if (!Number.isFinite(start + end)) return true;
  return (
    start === end ||
    (start < end ? now >= start && now < end : now >= start || now < end)
  );
}
