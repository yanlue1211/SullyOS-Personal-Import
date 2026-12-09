/* Trusted iframe renderer. Theme JS is never evaluated in this browsing context.
 * Only inert, allowlisted HTML/SVG is copied into the real DOM. */
function startYiyuRenderer(config) {
  const root = document.getElementById('yy-root');
  const style = document.getElementById('yy-style');
  let port, sequence = 0, alive = true, heartbeat = performance.now();
  const pending = new Map(), waiting = [];
  const rpc = (method, args = []) => new Promise((resolve, reject) => {
    if (!alive || pending.size >= 30) return reject(Error('空间请求不可用'));
    const id = String(++sequence);
    const timer = setTimeout(() => { pending.delete(id); reject(Error('空间接口超时')); }, 10000);
    pending.set(id, { resolve, reject, timer });
    const message = { id, method, args };
    port ? port.postMessage(message) : waiting.push(message);
  });
  function init(e) {
    if (e.source !== parent || e.data?.yiyuSession !== config.session || !e.ports[0] || port) return;
    port = e.ports[0];
    port.onmessage = e => {
      const p = pending.get(e.data?.id);
      if (!p) return;
      pending.delete(e.data.id); clearTimeout(p.timer);
      e.data.ok ? p.resolve(e.data.value) : p.reject(Error(String(e.data.error || '接口失败')));
    };
    window.removeEventListener('message', init);
    waiting.splice(0).forEach(m => port.postMessage(m));
  }
  window.addEventListener('message', init);
  const workerUrl = URL.createObjectURL(new Blob([config.worker], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  URL.revokeObjectURL(workerUrl);
  const report = message => { void rpc('reportError', [String(message).slice(0, 2000)]).catch(() => {}); };
  const stop = message => {
    if (!alive) return;
    worker.terminate();
    report(message);
    alive = false;
    clearInterval(watchdog);
    root.textContent = message;
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(Error(message)); }
    pending.clear();
    port?.close();
  };
  const watchdog = setInterval(() => { if (performance.now() - heartbeat > 6000) stop('这套美化运行无响应，已停止'); }, 1000);
  const htmlTags = new Set('main section article aside header footer nav div span p h1 h2 h3 h4 h5 h6 button small strong em b i u s br hr pre code blockquote ul ol li dl dt dd figure figcaption img label input textarea select option details summary time table thead tbody tr td th caption colgroup col sup sub'.split(' '));
  const svgTags = new Set('svg g path rect circle ellipse line polyline polygon text tspan defs linearGradient radialGradient stop clipPath mask pattern filter feGaussianBlur feOffset feBlend feColorMatrix feComposite feFlood feMerge feMergeNode feDropShadow use image symbol title desc'.split(' '));
  const svgNS = 'http://www.w3.org/2000/svg';
  function sanitize(markup) {
    // Parsing in an inert <template> prevents resource loads and script execution.
    const template = document.createElement('template');
    template.innerHTML = markup;
    let count = 0;
    function copy(node, depth = 0) {
      if (++count > 10000 || depth > 60) throw Error('美化结构过于复杂');
      if (node.nodeType === 3) return document.createTextNode(node.textContent);
      if (node.nodeType !== 1) return document.createDocumentFragment();
      const tag = node.localName;
      const svg = node.namespaceURI === svgNS;
      if (!(svg ? svgTags : htmlTags).has(tag)) return document.createDocumentFragment();
      const out = svg ? document.createElementNS(svgNS, tag) : document.createElement(tag);
      for (const a of node.attributes) {
        const name = a.name.toLowerCase(), value = a.value;
        if (name.startsWith('on') || /^(?:srcdoc|srcset|ping|action|formaction|form|target|download|nonce|is|autofocus|xmlns|xmlns:xlink)$/.test(name)) continue;
        if (/^(?:href|xlink:href|src)$/.test(name)) {
          if (!(svg && /^(?:href|xlink:href)$/.test(name) && /^#[a-zA-Z_][\w:.-]*$/.test(value)) &&
              !((tag === 'img' || (svg && tag === 'image')) && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/.test(value))) continue;
        }
        if (name === 'type' && tag === 'input' && !['text', 'search', 'range', 'checkbox', 'radio', 'number', 'color'].includes(value)) continue;
        // setAttribute cannot parse markup; all executable/navigable elements are excluded.
        if (a.namespaceURI && a.namespaceURI !== 'http://www.w3.org/1999/xlink') continue;
        out.setAttribute(a.name, value);
      }
      if (tag === 'button') out.setAttribute('type', 'button');
      for (const child of node.childNodes) out.append(copy(child, depth + 1));
      return out;
    }
    const fragment = document.createDocumentFragment();
    for (const child of template.content.childNodes) fragment.append(copy(child));
    return fragment;
  }
  // CSS stays within this opaque frame; CSP blocks all external resource URLs.
  style.textContent = config.design.css;
  let burst = 0, burstAt = performance.now(), renders = 0;
  worker.onmessage = async ({ data: m }) => {
    if (!alive || !m || typeof m !== 'object') return;
    if (performance.now() - burstAt > 1000) { burst = 0; renders = 0; burstAt = performance.now(); }
    if (++burst > 150) return stop('美化消息过于频繁，已停止');
    if (m.kind === 'heartbeat') { heartbeat = performance.now(); return; }
    if (m.kind === 'render') {
      if (typeof m.markup !== 'string' || m.markup.length > 600000 || ++renders > 24) return stop('美化画面过大或更新过快，已停止');
      try {
        const next = sanitize(m.markup);
        // Preserve focus/selection and scroll position for live form input.
        const focused = document.activeElement;
        const focusId = focused?.getAttribute('data-yy-node');
        const selection = focusId && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null;
        const positions = [...root.querySelectorAll('[data-yy-node]')].filter(n => n.scrollTop || n.scrollLeft)
          .map(n => [n.getAttribute('data-yy-node'), n.scrollTop, n.scrollLeft]);
        root.replaceChildren(next);
        const find = id => [...root.querySelectorAll('[data-yy-node]')].find(n => n.getAttribute('data-yy-node') === id);
        for (const [id, top, left] of positions) { const n = find(id); if (n) { n.scrollTop = top; n.scrollLeft = left; } }
        if (focusId) { const n = find(focusId); n?.focus({ preventScroll: true }); if (selection && n?.setSelectionRange) { try { n.setSelectionRange(...selection); } catch {} } }
      } catch (e) { stop(String(e.message || e)); }
    } else if (m.kind === 'rpc') {
      if (!Number.isSafeInteger(m.id) || m.id < 1 || !['getSpace', 'list', 'openItem', 'openView'].includes(m.method) ||
          !Array.isArray(m.args) || m.args.length > 1 || JSON.stringify(m).length > 4000) return stop('美化接口格式无效');
      try { const value = await rpc(m.method, m.args); if (alive) worker.postMessage({ kind: 'result', id: m.id, ok: true, value }); }
      catch (e) { if (alive) worker.postMessage({ kind: 'result', id: m.id, ok: false, error: String(e.message || e) }); }
    } else if (m.kind === 'error') report(m.message);
    else if (m.kind === 'ready') { void rpc('reportReady').catch(() => {}); }
  };
  worker.onerror = e => { report(e.message); e.preventDefault(); };
  const viewport = () => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
  worker.postMessage({ kind: 'start', design: config.design, viewport: viewport() });
  for (const type of ['click', 'input', 'change', 'pointerdown', 'pointerup', 'keydown']) root.addEventListener(type, e => {
    const node = e.target.closest?.('[data-yy-node]');
    if (!node || !alive) return;
    worker.postMessage({ kind: 'event', type, id: node.getAttribute('data-yy-node'),
      value: typeof node.value === 'string' ? node.value.slice(0, 30000) : undefined,
      checked: typeof node.checked === 'boolean' ? node.checked : undefined,
      clientX: e.clientX, clientY: e.clientY, key: e.key });
  });
  window.addEventListener('resize', () => { if (alive) worker.postMessage({ kind: 'viewport', viewport: viewport() }); });
  window.addEventListener('pagehide', () => { worker.terminate(); clearInterval(watchdog); port?.close(); }, { once: true });
}
