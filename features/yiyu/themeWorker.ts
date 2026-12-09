/** Untrusted theme code runs only in this dedicated, opaque-origin blob worker.
 * LinkeDOM supplies a detached DOM: there is no browser Window to navigate.
 * The trusted renderer independently sanitizes every snapshot. Never import
 * application state, credentials, network clients or database helpers here. */
import { parseHTML } from 'linkedom/worker';
const send = self.postMessage.bind(self);
const listen = self.addEventListener.bind(self);
const timers = { setTimeout: self.setTimeout.bind(self), clearTimeout: self.clearTimeout.bind(self),
  setInterval: self.setInterval.bind(self), clearInterval: self.clearInterval.bind(self) };
let started = false;
listen('message', (event: MessageEvent) => {
  if (started || event.data?.kind !== 'start') return;
  started = true;
  const { design, viewport } = event.data;
  const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  document.body.innerHTML = design.html;
  const byId = new Map<string, any>();
  let nodeSequence = 0, requestSequence = 0, queued = false, lastMarkup = '';
  const ids = new WeakMap<object, string>();
  const pending = new Map<number, { resolve: (value: any) => void; reject: (e: Error) => void; timer: any }>();
  const report = (e: any) => send({ kind: 'error', message: String(e?.message || e).slice(0, 2000) });
  const render = () => {
    queued = false;
    const nodes = document.body.querySelectorAll('*');
    if (nodes.length > 3000) { report(Error('场景元素超过3000个，请简化美化')); return; }
    byId.clear();
    for (const node of nodes) {
      let id = ids.get(node);
      if (!id) { id = String(++nodeSequence); ids.set(node, id); }
      if (node.getAttribute('data-yy-node') !== id) node.setAttribute('data-yy-node', id);
      byId.set(id, node);
    }
    const markup = document.body.innerHTML;
    if (markup.length > 600000) { report(Error('场景内容过大，请分页显示')); return; }
    if (markup !== lastMarkup) { lastMarkup = markup; send({ kind: 'render', markup }); }
  };
  const scheduleRender = () => {
    if (!queued) { queued = true; timers.setTimeout(render, 50); }
  };
  new window.MutationObserver(scheduleRender).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const call = (method: string, ...args: unknown[]) => new Promise<any>((resolve, reject) => {
    if (pending.size >= 30) return reject(Error('空间请求过多'));
    const id = ++requestSequence;
    const timer = timers.setTimeout(() => { pending.delete(id); reject(Error('空间接口超时')); }, 10000);
    pending.set(id, { resolve, reject, timer });
    send({ kind: 'rpc', id, method, args });
  });
  const yiyu = Object.freeze({ getSpace: () => call('getSpace'), list: (options = {}) => call('list', options),
    openItem: (id: string) => call('openItem', id), openView: (view: string) => call('openView', view) });
  // These are compatibility helpers, not a security membrane. The actual
  // boundary is the browser worker + inherited CSP + trusted render filter.
  Object.defineProperty(window, 'yiyu', { value: yiyu });
  Object.defineProperty(window, 'innerWidth', { get: () => viewport.width });
  Object.defineProperty(window, 'innerHeight', { get: () => viewport.height });
  Object.defineProperty(window, 'devicePixelRatio', { value: viewport.dpr });
  Object.defineProperty(window, 'matchMedia', { value: (query: string) => ({ matches: /prefers-reduced-motion/.test(query) && viewport.reducedMotion,
    media: query, addEventListener() {}, removeEventListener() {} }) });
  Object.defineProperty(window, 'requestAnimationFrame', { value: (fn: (t: number) => void) => timers.setTimeout(() => { try { fn(performance.now()); scheduleRender(); } catch (e) { report(e); } }, 33) });
  Object.defineProperty(window, 'cancelAnimationFrame', { value: timers.clearTimeout });
  const onmessage = (event: MessageEvent) => {
    const m = event.data;
    if (m?.kind === 'result') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id); timers.clearTimeout(p.timer);
      m.ok ? p.resolve(m.value) : p.reject(Error(m.error || '空间操作失败'));
    } else if (m?.kind === 'viewport') {
      Object.assign(viewport, m.viewport);
      window.dispatchEvent(new window.Event('resize'));
    } else if (m?.kind === 'event') {
      const node = byId.get(m.id);
      if (!node) return;
      if (typeof m.value === 'string') node.value = m.value;
      if (typeof m.checked === 'boolean') node.checked = m.checked;
      const e = new window.Event(m.type, { bubbles: true, cancelable: true });
      for (const key of ['clientX', 'clientY', 'key']) if (m[key] !== undefined) Object.defineProperty(e, key, { value: m[key] });
      try { node.dispatchEvent(e); } catch (error) { report(error); }
      scheduleRender();
    }
  };
  listen('message', onmessage);
  listen('error', e => report(e));
  listen('unhandledrejection', e => { report((e as PromiseRejectionEvent).reason); });
  timers.setInterval(() => send({ kind: 'heartbeat' }), 1000);
  render();
  try {
    // Only this worker evaluates theme JS; the rendering iframe never does.
    const run = new Function('window', 'document', 'yiyu', 'requestAnimationFrame', 'cancelAnimationFrame',
      'innerWidth', 'innerHeight', 'devicePixelRatio', 'matchMedia', design.js);
    run.call(window, window, document, yiyu, window.requestAnimationFrame, window.cancelAnimationFrame,
      viewport.width, viewport.height, viewport.dpr, window.matchMedia);
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    window.dispatchEvent(new window.Event('load'));
    scheduleRender();
    send({ kind: 'ready' });
  } catch (error) { report(error); }
});
