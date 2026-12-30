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
    let pending: number | undefined;
    let revision=0;
    const synced=new Map<string,number>();
    const sync = async () => {
      if (
        disposed ||
        document.visibilityState !== 'visible' ||
        latest.current.sysOperation.status !== 'idle'
      )
        return;
      const groups = latest.current.groups.filter(
        (g) => g.social?.enabled && g.social.cloudRevision && g.social.cloud,
      );
      if (!groups.length) return;
      try {
        const { syncCloud } = await import('../utils/groupChat/cloudClient');
        for (const g of groups)
          if (!disposed) {
            const token=revision;
            await syncCloud(g, latest.current, token!==(synced.get(g.id)||0)).then(done=>{
              if(done)synced.set(g.id,token);
            }).catch(()=>{});
          }
      } catch {
        /* Keep cloud ownership on network failure. Never start local duplicates. */
      }
    };
    const changed = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(sync, 500);
    };
    const calendarChanged=()=>{revision++;changed();};
    window.addEventListener('itinerary-changed',calendarChanged);
    const cloudTimer = window.setInterval(sync, 60000);
    window.addEventListener('group-rest-change', changed);
    window.addEventListener('group-presence-change', changed);
    document.addEventListener('visibilitychange', changed);
    void sync();
    const timer = window.setInterval(check, 60000);
    void check();
    window.addEventListener('inbox-group-message', follow);
    return () => {
      disposed = true;
      window.clearTimeout(pending);
      window.clearInterval(cloudTimer);
      window.removeEventListener('itinerary-changed',calendarChanged);
      window.removeEventListener('group-rest-change', changed);
      window.removeEventListener('group-presence-change', changed);
      document.removeEventListener('visibilitychange', changed);
      window.clearInterval(timer);
      window.removeEventListener('inbox-group-message', follow);
    };
  }, [enabled]);
}
