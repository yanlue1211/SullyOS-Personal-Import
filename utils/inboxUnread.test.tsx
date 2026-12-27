// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { useInboxUnread, UNREAD_KEY } from '../hooks/useInboxUnread';

let state: ReturnType<typeof useInboxUnread>;
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
function Shell() {
  state = useInboxUnread();
  return null;
}
function boot() {
  root = createRoot(host);
  act(() => root.render(<StrictMode><Shell/></StrictMode>));
}
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
});
afterEach(() => { act(() => root.unmount()); localStorage.clear(); });

it('writes before page exit, restores private and group badges, and clears only the read chat', () => {
  boot();
  act(() => {
    for (const id of ['a', 'group:b', 'a']) {
      state[1](old => ({...old, [id]: (old[id] || 0) + 1}));
    }
    expect(JSON.parse(localStorage.getItem(UNREAD_KEY)!)).toEqual({a:2,'group:b':1});
  });
  act(() => root.unmount());
  boot();
  expect(state[0]).toEqual({a:2,'group:b':1});
  act(() => state[1](old => { const next={...old}; delete next.a; return next; }));
  act(() => root.unmount());
  boot();
  expect(state[0]).toEqual({'group:b':1});
  act(() => state[1](() => ({})));
  expect(localStorage.getItem(UNREAD_KEY)).toBeNull();
});

it('ignores corrupt counters and accepts read changes from another window', () => {
  localStorage.setItem(UNREAD_KEY, '{"a":-1,"b":"oops","c":3}');
  boot();
  expect(state[0]).toEqual({c:3});
  localStorage.removeItem(UNREAD_KEY);
  act(() => { window.dispatchEvent(new StorageEvent('storage',{key:UNREAD_KEY})); });
  expect(state[0]).toEqual({});
});
