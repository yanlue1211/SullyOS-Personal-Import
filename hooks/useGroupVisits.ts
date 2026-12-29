import { useEffect, useRef } from 'react';
import { useOS } from '../context/OSContext';
import { readLedger, writeLedger } from '../utils/groupChat/visits';
import { viewingGroup } from '../utils/groupChat/presence';
export function useGroupVisits() {
  const os = useOS(),
    latest = useRef(os);
  latest.current = os;
  const enabled = os.isDataLoaded && os.groups.some((g) => g.social?.enabled);
  useEffect(() => {
    if (!enabled) return;
    let running = false,
      disposed = false;
    const check = async () => {
      if (running || disposed || document.visibilityState !== 'visible') return;
      running = true;
      try {
        const { automaticGroupTick } = await import('../utils/groupChat/auto');
        if (!disposed) await automaticGroupTick(() => latest.current);
      } catch {
        /* A failed visit must not interrupt other apps. */
      } finally {
        running = false;
      }
    };
    const follow = (event: Event) => {
      const msg = (event as CustomEvent).detail;
      if (
        !msg?.groupId ||
        viewingGroup(msg.groupId) ||
        !/[?？@＠]/.test(msg.content || '')
      )
        return;
      const g = latest.current.groups.find((x) => x.id === msg.groupId);
      if (!g?.social?.enabled || g.social.follow === false) return;
      try {
        const v = readLedger(g.id);
        v.nextD = Math.min(
          v.nextD,
          Date.now() + (8 + Math.random() * 15) * 60000,
        );
        writeLedger(g.id, v);
      } catch {}
    };
    const timer = window.setInterval(check, 60000);
    void check();
    window.addEventListener('inbox-group-message', follow);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('inbox-group-message', follow);
    };
  }, [enabled]);
}
