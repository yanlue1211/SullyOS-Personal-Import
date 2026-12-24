/* Trusted iframe renderer. Theme JS is never evaluated in this browsing context.
 * Only inert, allowlisted HTML/SVG is copied into the real DOM. */
function startYiyuRenderer(config) {
  const root = document.getElementById('yy-root');
  const style = document.getElementById('yy-style');
  let port, sequence = 0, alive = true, heartbeat = performance.now();
  const pending = new Map(), waiting = [];
  // Bounded thumbnails stay in the trusted renderer, never in worker DOM or RPC responses.
  const photoPreviews=new Map(),doodlePreviews=new Map();
  const originalLabels=/^(?:看原稿|查看原稿|查看原件|查看原图|打开原稿|打开原件)$/;
  function enhanceLegacyDoodles(){
    for(const button of root.querySelectorAll('button,[role=button]')){
      const explicit=button.getAttribute('data-yy-doodle-original');
      if(!explicit&&!originalLabels.test(String(button.textContent||'').replace(/\s+/g,'')))continue;
      const box=button.closest('[data-yy-item]');
      const id=explicit||box?.getAttribute('data-yy-item');
      if(!id||!known.get(id)?.hasDrawing)continue;
      button.setAttribute('data-yy-doodle-original',id);
      if(!box||box.querySelector('img[data-yy-doodle]'))continue;
      // Only replace a recognizable old 256-unit drawing, never arbitrary themed SVG decoration.
      const old=[...box.querySelectorAll('svg[viewBox]')].filter(el=>/^0[ ,]+0[ ,]+256[ ,]+256$/.test(el.getAttribute('viewBox')||''));
      const image=document.createElement('img');
      image.setAttribute('data-yy-doodle',id);image.alt='真实涂鸦';
      image.style.cssText='display:block;width:100%;height:auto;max-width:360px;max-height:60vh;object-fit:contain;margin:8px auto;';
      if(old.length===1)old[0].replaceWith(image);
      else button.before(image);
    }
  }
  root.addEventListener('click',e=>{
    let button=e.target.closest?.('[data-yy-doodle-original]');
    if(!e.isTrusted||!alive)return;
    const tappedImage=e.target.closest?.('img[data-yy-doodle]');
    if(!button&&tappedImage){
      const box=tappedImage.closest('[data-yy-item]');
      // A thumbnail is not the original action; only an already expanded
      // artwork with the matching original button receives tap-to-open.
      button=[...box?.querySelectorAll('[data-yy-doodle-original]')||[]].find(b=>b.getAttribute('data-yy-doodle-original')===tappedImage.getAttribute('data-yy-doodle'));
    }
    if(button){
      const id=button.getAttribute('data-yy-doodle-original');
      if(!known.get(id)?.hasDrawing)return;
      e.preventDefault();e.stopImmediatePropagation();void rpc('openDoodleOriginal',[id]).catch(err=>report(err.message));return;
    }
    const box=e.target.closest?.('[data-yy-item]');
    const id=box?.getAttribute('data-yy-item');
    // A legacy design may have no way to draw a new rich SVG. Show the real
    // work's native first view rather than a blank/misleading placeholder.
    if(id&&known.get(id)?.richDrawing&&!box.querySelector('img[data-yy-doodle]')&&box.id!=='cabinet-detail'&&
       !box.classList.contains('cabinet-object')){
      e.preventDefault();e.stopImmediatePropagation();void rpc('openItem',[id]).catch(err=>report(err.message));
    }
  },true);
  function fillDoodles(){
    for(const img of root.querySelectorAll('img[data-yy-doodle]')){
      const id=img.getAttribute('data-yy-doodle');
      if(!id||id.length>1000)continue;
      if(!doodlePreviews.has(id)){
        if(doodlePreviews.size>=60)continue;
        doodlePreviews.set(id,rpc('doodlePreview',[id]).catch(()=>null));
      }
      void doodlePreviews.get(id).then(data=>{
        if(!alive||!img.isConnected||img.getAttribute('data-yy-doodle')!==id)return;
        if(typeof data==='string'&&data.length<=300000&&data.startsWith('data:image/svg+xml;charset=utf-8,')&&/^[A-Za-z0-9_.!~*'()%\-]+$/.test(data.slice('data:image/svg+xml;charset=utf-8,'.length))){
          img.src=data;img.setAttribute('data-yy-doodle-ready','true');
        }else{img.removeAttribute('data-yy-doodle-ready');img.removeAttribute('src');}
      });
    }
  }
  function fillPhotos(){
    for(const img of root.querySelectorAll('img[data-yy-photo]')){
      const id=img.getAttribute('data-yy-photo');
      if(!id||id.length>1000)continue;
      const apply=data=>{
        if(!alive||!img.isConnected||img.getAttribute('data-yy-photo')!==id)return;
        if(typeof data==='string'&&data.length<=200000&&data.startsWith('data:image/jpeg;base64,')&&/^[a-zA-Z0-9+/=]+$/.test(data.slice('data:image/jpeg;base64,'.length))){
          img.src=data;img.setAttribute('data-yy-photo-ready','true');
        }else{img.removeAttribute('data-yy-photo-ready');img.removeAttribute('src');}
      };
      if(!photoPreviews.has(id)){
        if(photoPreviews.size>=60)continue;
        photoPreviews.set(id,rpc('photoPreview',[id]).catch(()=>null));
      }
      void photoPreviews.get(id).then(apply);
    }
  }
  // Presentation-only drag state. Never reaches the theme worker or database.
  const dragPositions = new Map();
  let drag = null, dragTimer = 0, suppressClick = false;
  const dragSelector = 'button[data-yy-drag]';
  const itemSelector = '[data-yy-item],button[data-yy-drag]';
  const dragNode = key => Array.from(root.querySelectorAll(dragSelector)).find(n => n.getAttribute('data-yy-drag') === key);
  const dragZone = node => node?.closest('[data-yy-drag-zone]');
  const clamp = (n, lo, hi) => Math.min(Math.max(n,lo),Math.max(lo,hi));
  function place(node, x, y) {
    const zone = dragZone(node);
    if (!zone || !zone.clientWidth || !zone.clientHeight || !node.getClientRects().length) return;
    node.style.translate = 'none';
    const b = node.getBoundingClientRect(), z = zone.getBoundingClientRect();
    // Bounds use actual rotated card size and include the safe margins.
    if (b.width > z.width || b.height > z.height) return;
    const dx = clamp(x*z.width,z.left-b.left,z.right-b.right);
    const dy = clamp(y*z.height,z.top-b.top,z.bottom-b.bottom);
    node.style.translate = dx+'px '+dy+'px';
    return {x:dx/z.width,y:dy/z.height};
  }
  function restoreDrag() {
    for (const n of root.querySelectorAll(dragSelector)) {
      if (!dragZone(n)) continue;
      n.style.touchAction = 'none';
      n.style.userSelect = 'none';
      const pos = dragPositions.get(n.getAttribute('data-yy-drag'));
      if (pos) place(n,pos.x,pos.y);
    }
  }
  function endDrag() {
    clearTimeout(dragTimer); dragTimer = 0;
    const d = drag; drag = null;
    if (d?.active) {
      suppressClick = true;
      if (root.hasPointerCapture(d.pointer)) root.releasePointerCapture(d.pointer);
    }
  }
  root.addEventListener('pointerdown', e => {
    if (!alive || !e.isPrimary || e.button !== 0) return;
    endDrag(); suppressClick = false;
    if(e.target.closest?.('input,textarea,select'))return;
    let n=e.target.closest?.(itemSelector);
    if(!n){
      // Legacy expanded cards: infer only a unique, previously listed object.
      for(let box=e.target;box&&box!==root;box=box.parentElement){
        if(box.querySelectorAll('[data-yy-item],button[data-yy-drag]').length>1)break;
        const buttons=box.querySelectorAll('button[data-yy-play]');
        if(buttons.length===1&&byButton.has(buttons[0])&&box.querySelectorAll('button').length<=4){n=box;n.setAttribute('data-yy-item',byButton.get(buttons[0]));break}
        const text=norm(box.innerText);
        if(!text||text.length>18000)continue;
        const matches=[...known.values()].filter(i=>i.note&&text.includes(i.note)&&(!i.title||text.includes(i.title)));
        if(matches.length===1){n=box;n.setAttribute('data-yy-item',matches[0].id);break}
        if(matches.length>1)break;
      }
    }
    const zone=dragZone(n);
    if (!n) return;
    const key = n.getAttribute('data-yy-drag') || n.getAttribute('data-yy-item');
    const itemId = n.getAttribute('data-yy-item') || key;
    if (!key || key.length > 1000 || !itemId || itemId.length > 1000) return;
    const movable = !!(n.hasAttribute('data-yy-drag') && zone?.clientWidth && zone?.clientHeight);
    const pos = dragPositions.get(key) || {x:0,y:0};
    drag = {key,itemId,movable,pointer:e.pointerId,x:e.clientX,y:e.clientY,pos,active:false,moved:false};
    dragTimer = setTimeout(() => {
      if (!drag || !n.isConnected) return;
      drag.active = true;
      try { root.setPointerCapture(drag.pointer); } catch { endDrag(); }
    },350);
  },true);
  root.addEventListener('pointermove',e=>{
    const d=drag;
    if (!d || e.pointerId !== d.pointer) return;
    if (!d.active) { if (Math.hypot(e.clientX-d.x,e.clientY-d.y)>8) endDrag(); return; }
    if (!d.moved && Math.hypot(e.clientX-d.x,e.clientY-d.y)<=8) return;
    d.moved=true;
    if (!d.movable) return;
    const n=dragNode(d.key), z=dragZone(n)?.getBoundingClientRect();
    if (!n || !z?.width || !z.height) { endDrag(); return; }
    e.preventDefault();
    const pos=place(n,d.pos.x+(e.clientX-d.x)/z.width,d.pos.y+(e.clientY-d.y)/z.height);
    if (pos) {
      if (dragPositions.size>=60 && !dragPositions.has(d.key)) dragPositions.delete(dragPositions.keys().next().value);
      dragPositions.set(d.key,pos);
    }
  },true);
  for (const type of ['pointerup','pointercancel','lostpointercapture']) root.addEventListener(type,e=>{
    const d=drag;
    if(d?.pointer!==e.pointerId)return;
    const open=type==='pointerup'&&d.active&&!d.moved;
    endDrag();
    if(d.active){e.preventDefault();e.stopImmediatePropagation();}
    if(open)void rpc('openActions',[d.itemId]).catch(err=>report(err.message));
  },true);
  root.addEventListener('click',e=>{if(suppressClick){suppressClick=false;e.preventDefault();e.stopImmediatePropagation();}},true);
  root.addEventListener('contextmenu',e=>{if(e.target.closest?.(itemSelector))e.preventDefault();});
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
    const fonts=new Set();
    let penReady, supplementReceived=false;
    port.onmessage = e => {
      // Binary FontFace loads in the trusted renderer only; CSP font-src remains none.
      const supplement=e.data?.finePenSupplement;
      if(supplement){
        if(!penReady||supplementReceived||!(supplement.bytes instanceof ArrayBuffer)||
           !supplement.bytes.byteLength||supplement.bytes.byteLength>12*1024*1024||
           typeof supplement.range!=='string'||supplement.range.length>24000)return;
        supplementReceived=true;
        // Add last so the narrow range takes precedence over the old fallback.
        void penReady.then(async()=>{
          if(!alive)return;
          const face=await new FontFace('YiyuFinePen',supplement.bytes,{
            unicodeRange:supplement.range,sizeAdjust:'95.24%',weight:'400'
          }).load();
          if(alive)document.fonts.add(face);
        }).catch(()=>{});
        return;
      }
      const font=e.data?.fontData;
      if(font){
        if(fonts.size>=2||fonts.has(font.family)||typeof font.family!=='string'||!/^(?:YiyuFinePen|YiyuLongCang|YiyuYozai|YiyuHandwritten|YiyuCasual|YiyuRounded|YiyuSaved_[a-f0-9]{64})$/.test(font.family)||!(font.bytes instanceof ArrayBuffer)||font.bytes.byteLength===0||font.bytes.byteLength>12*1024*1024||!['400','700'].includes(font.weight))return;
        fonts.add(font.family);
        try{
          const ready=new FontFace(font.family,font.bytes,{weight:font.weight}).load().then(face=>{if(alive)document.fonts.add(face)});
          if(font.family==='YiyuFinePen')penReady=ready;
          void ready.catch(()=>{});
        }catch{}
        return;
      }
      if(e.data?.mediaState){if(e.data.mediaState.id===activeId){current=e.data.mediaState;paint()}return}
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
    endDrag(); dragPositions.clear();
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
        if (name === 'data-yy-photo-ready'||name==='data-yy-doodle-ready') continue;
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
  // Theme scripts can draw buttons, but only a real click in this trusted
  // document can cross the private MessagePort. No geometry or floating UI.
  const listed=new Map(),known=new Map();
  let current,activeId;
  const norm=s=>String(s||'').replace(/\s+/g,'');
  const byButton=new WeakMap();
  function paint(){
    let present=false;
    for(const el of root.querySelectorAll('button[data-yy-play]')){
      const id=byButton.get(el),item=listed.get(id);
      if(!item)continue;
      if(id===activeId)present=true;
      const info=current?.id===id?current:{state:'idle',label:item.label};
      el.setAttribute('data-yy-state',info.state);
      el.setAttribute('aria-label',info.label);
      el.setAttribute('aria-pressed',String(info.state==='playing'));
      el.title=info.label;
      const status=el.nextElementSibling;
      if(status?.hasAttribute('data-yy-feedback')){
        status.textContent=['loading','error'].includes(info.state)?info.label:info.label.includes('首次消耗')?'首次耗积分':'';
        status.hidden=!status.textContent;
      }
    }
    if(activeId&&!present){activeId=current=undefined;port?.postMessage({mediaClosed:true})}
  }
  function decorate(){
    if(!listed.size)return;
    for(const el of root.querySelectorAll('button')){
      if(byButton.has(el))continue;
      let id=el.getAttribute('data-yy-play');
      const legacy=!id&&/^(?:[▶▷♫♪►]?打开播放|播放歌曲)$/.test(norm(el.textContent));
      if(legacy){
        for(let box=el.parentElement;box&&box!==root;box=box.parentElement){
          const text=norm(box.innerText);
          if(!text||text.length>18000)continue;
          let matches=[...listed.values()].filter(i=>i.title?text.includes(i.title):i.note&&text.includes(i.note));
          if(matches.length>1)matches=matches.filter(i=>i.note&&text.includes(i.note));
          if(matches.length===1){id=matches[0].id;break}
          if(matches.length>1)break;
        }
      }
      if(!listed.has(id))continue;
      el.setAttribute('data-yy-play',id);
      byButton.set(el,id);
      if(legacy||el.id==='cabinet-media'){
        el.setAttribute('data-yy-star','');
        el.textContent='★';
        const detail=document.createElement('button');
        detail.setAttribute('data-yy-details',id);
        detail.setAttribute('data-yy-more','');
        detail.setAttribute('aria-label','作品详情');
        detail.textContent='•••';
        el.after(detail);
      }
      const status=document.createElement('small');
      status.setAttribute('data-yy-feedback','');
      status.setAttribute('role','status');
      status.hidden=true;
      el.after(status);
    }
    paint();
  }
  root.addEventListener('click',e=>{
    const el=e.target.closest?.('button[data-yy-play],button[data-yy-details]');
    if(!el||!alive||!port)return;
    const id=byButton.get(el),detail=el.getAttribute('data-yy-details');
    if(!listed.has(id||detail))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.isTrusted||el.disabled)return;
    if(!id){void rpc('openItem',[detail]).catch(err=>report(err.message));return}
    if(current?.id===id&&current.state==='loading')return;
    activeId=id;
    port.postMessage({mediaPress:id});
  },true);
  style.textContent=config.design.css+`
    #yy-root button:is([data-yy-star],[data-yy-more]){display:inline-grid!important;place-items:center!important;vertical-align:middle!important;min-width:44px!important;min-height:44px!important;padding:0!important;margin:0!important;border:none!important;background:transparent!important;box-shadow:none!important;line-height:1!important}
    #yy-root button[data-yy-star]{font-size:34px!important;color:#ffe9a0!important;-webkit-text-stroke:1px #b27b27;text-shadow:0 2px 3px #91600924;transition:color .25s,transform .25s}
    #yy-root button[data-yy-star][data-yy-state=playing]{color:#efa316!important;transform:rotate(12deg) scale(1.09);text-shadow:0 0 12px #ffbe34}
    #yy-root button[data-yy-star][data-yy-state=loading]{color:#f5bd53!important;transform:rotate(30deg)}
    #yy-root button[data-yy-more]{color:inherit!important;font-size:14px!important;letter-spacing:2px}
    #yy-root [data-yy-feedback]:not([hidden]){font:12px/1.4 sans-serif;overflow-wrap:anywhere;max-width:100%}
  `;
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
        restoreDrag();
        enhanceLegacyDoodles();fillPhotos();fillDoodles();decorate();
        const find = id => [...root.querySelectorAll('[data-yy-node]')].find(n => n.getAttribute('data-yy-node') === id);
        for (const [id, top, left] of positions) { const n = find(id); if (n) { n.scrollTop = top; n.scrollLeft = left; } }
        if (focusId) { const n = find(focusId); n?.focus({ preventScroll: true }); if (selection && n?.setSelectionRange) { try { n.setSelectionRange(...selection); } catch {} } }
      } catch (e) { stop(String(e.message || e)); }
    } else if (m.kind === 'rpc') {
      if (!Number.isSafeInteger(m.id) || m.id < 1 || !['getSpace', 'list', 'openItem', 'openView'].includes(m.method) ||
          !Array.isArray(m.args) || m.args.length > 1 || JSON.stringify(m).length > 4000) return stop('美化接口格式无效');
      try { const value = await rpc(m.method, m.args);
        if(m.method==='list'&&Array.isArray(value?.items)){
          doodlePreviews.clear();
          for(const i of value.items){
            if(known.size>=100&&!known.has(i.id))known.delete(known.keys().next().value);
            known.set(i.id,{id:i.id,title:norm(i.title),note:norm(i.text).slice(0,100),hasDrawing:i.type==="doodle"&&!!(i.hasDrawing||i.drawing),richDrawing:i.type==="doodle"&&i.hasDrawing===true&&!i.drawing});
            const hasTask=!!i.singingTask;
            delete i.singingTask;delete i.singingPending;
            if(!i.music&&!i.score&&!hasTask)continue;
            if(listed.size>=100&&!listed.has(i.id))listed.delete(listed.keys().next().value);
            const label=hasTask?'播放作品':i.performance||i.score?(i.performance?.mode==='cover'?'播放翻唱':'播放清唱')+' · 首次消耗积分':'播放原曲';
            listed.set(i.id,{id:i.id,label,title:norm(i.title),note:norm(i.text).slice(0,60)});
          }
          decorate();
        }
        if (alive) worker.postMessage({ kind: 'result', id: m.id, ok: true, value }); }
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
  window.addEventListener('resize', () => { if (alive) { endDrag(); restoreDrag(); worker.postMessage({ kind: 'viewport', viewport: viewport() }); } });
  window.addEventListener('pagehide', () => { endDrag(); dragPositions.clear(); worker.terminate(); clearInterval(watchdog); port?.close(); }, { once: true });
}
