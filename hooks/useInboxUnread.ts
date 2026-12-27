import { useCallback, useEffect, useRef, useState } from 'react';

export const UNREAD_KEY = 'sully.inbox.unread.v1';
type Counts = Record<string, number>;
function loadCounts(): Counts {
  try {
    const raw = JSON.parse(localStorage.getItem(UNREAD_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(
      ([key, n]) => key && typeof n === 'number' && Number.isSafeInteger(n) && n > 0
    )) as Counts;
  } catch { return {}; }
}

// Save in the delivery/read event itself. A mobile WebView may never fire pagehide.
export function useInboxUnread() {
  const [counts, render] = useState(loadCounts);
  const current = useRef(counts);
  const update = useCallback((change: (before: Counts) => Counts) => {
    const next = change(current.current);
    if (next === current.current) return;
    current.current = next;
    try {
      if (Object.keys(next).length) localStorage.setItem(UNREAD_KEY, JSON.stringify(next));
      else localStorage.removeItem(UNREAD_KEY);
    } catch { /* Storage restricted or full. Keep unread state in this session. */ }
    render(next);
  }, []);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key !== null && e.key !== UNREAD_KEY) return;
      current.current = loadCounts();
      render(current.current);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return [counts, update] as const;
}
