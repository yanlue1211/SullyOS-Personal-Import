"""Local-only private Chat entry regression. Run pnpm dev --host 127.0.0.1 --port 5183,
then python3 scripts/test-private-chat-typing.py (Python Playwright + Chromium).
CHROMIUM_PATH may point at a local Chromium. --baseline reports counts on an older checkout.
The dev-server response is instrumented in the isolated browser, never in shipping code.
"""
import os,re,sys,json
from playwright.sync_api import sync_playwright
mode='old' if '--baseline' in sys.argv else 'new'
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH') or None)
 p=b.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
 errors=[]; p.on('pageerror',lambda e:errors.append(str(e)[:220]))
 def route(r):
  u=r.request.url
  if not u.startswith('http://127.0.0.1:5183/'): return r.abort()
  if 'tailwind.cdn.js' in u: return r.fulfill(body=open('public/vendor/tailwind-3.4.17.js','rb').read(),content_type='application/javascript')
  if '/components/chat/ChatInputArea.tsx' in u:
   res=r.fetch();s=res.text()
   marker='const chatImageInputRef ='
   assert marker in s
   return r.fulfill(response=res,body=s.replace(marker,'window.chatCounts.panel++; '+marker,1))
  if '/apps/Chat.tsx' not in u:return r.continue_()
  res=r.fetch();s=res.text()
  s,i=re.subn(r'(const Chat = \(\{\s*homePhone\s*\}\) => \{)',r'\1 window.chatCounts.parent++;',s,count=1)
  s,j=re.subn(r'(renderedMessages\.map\(\(m, i\) => \{)',r'\1 window.chatCounts.rows++;',s,count=1)
  assert i==1 and j==1,(i,j)
  r.fulfill(response=res,body=s)
 p.clock.install(time="2026-12-25T09:30:00Z")
 p.route('**/*',route)
 p.add_init_script("window.chatCounts={parent:0,rows:0,panel:0};window.cc=[];document.addEventListener('compositionstart',()=>window.cc.push('start'));document.addEventListener('compositionend',()=>window.cc.push('end'))")
 p.goto('http://127.0.0.1:5183/test/fixtures/chat-stream-handover.html',wait_until='domcontentloaded',timeout=120000)
 p.wait_for_function('!!window.streamQA',timeout=90000)
 p.evaluate("""async()=>{const d=streamQA.DB;for(const id of ['type-a','type-b'])await d.saveCharacter({id,name:id,avatar:'',systemPrompt:'测试',chromeCustomCss:'.sully-chat-root .sully-chat-message-avatar {border-radius:20%;}',memories:[]});
  for(let i=0;i<180;i++)await d.saveMessage({charId:'type-a', role:i%2?'assistant':'user',type:i%5===0?'score_card':'text',content:i%5===0?JSON.stringify({type:'diary_card',title:'合成日记',content:'合成卡片内容·'+i}):'合成长聊天 '+i,timestamp:1700000000000+i*1000});
  localStorage.setItem('os_last_active_char_id','type-a');localStorage.setItem('sully-chat-input-preferences-v1',JSON.stringify({autoReply:false,enterToSend:true,emojiSuggestions:true}));}""")
 p.reload(wait_until='domcontentloaded',timeout=90000); t=p.locator('textarea.sully-chat-textarea');t.wait_for(timeout=60000)
 p.wait_for_function("document.querySelectorAll('[id^=chat-msg-]').length >= 20");t.focus();p.wait_for_timeout(850)
 if mode=='new':
  port=p.locator('[data-chat-scrollport]')
  port.evaluate('n=>n.style.overflowAnchor="none"')
  for _ in range(2):
   port.evaluate('n=>n.scrollTop=0');p.wait_for_timeout(250)
   rows=p.locator('[id^=chat-msg-]');count=rows.count()
   first=rows.first.element_handle();before=first.bounding_box()['y']
   p.locator('.sully-chat-history-load').tap()
   p.wait_for_function("count=>document.querySelectorAll('[id^=chat-msg-]').length>count",arg=count)
   p.wait_for_timeout(400)
   assert abs(first.bounding_box()['y']-before)<2,(before,first.bounding_box())
  print('PASS: two older batches retain reading offset',flush=True)
  port.evaluate('n=>n.scrollTop=n.scrollHeight');t.focus();p.wait_for_timeout(350)
 # Isolate input-triggered work from unrelated minute ticks and entry animations.
 p.clock.pause_at('2026-12-25T10:00:00Z');p.wait_for_timeout(500)
 n=p.locator('[id^=chat-msg-]').count()
 p.evaluate('window.chatCounts={parent:0,rows:0,panel:0}'); cd=p.context.new_cdp_session(p)
 cd.send('Input.imeSetComposition',dict(text='ni',selectionStart=2,selectionEnd=2));cd.send('Input.insertText',dict(text='你'))
 target='你'+'好今天一起去散步吧'*3
 for ch in target[1:]:p.keyboard.insert_text(ch)
 p.wait_for_timeout(200)
 assert t.input_value()==target
 actual=p.evaluate("({counts:chatCounts,ime:cc,draft:localStorage.getItem('chat_draft_type-a')})"); assert actual['draft']==target and actual['ime']==['start','end']
 if mode=='new': assert actual['counts']=={'parent':0,'rows':0,'panel':0},actual
 print(json.dumps(dict(mode=mode,count=len(target),rows=n,**actual,errors=errors),ensure_ascii=False),flush=True)
 p.clock.resume();p.reload(wait_until='domcontentloaded',timeout=60000);t.wait_for();p.wait_for_function("document.querySelector('textarea.sully-chat-textarea')?.value===localStorage.getItem('chat_draft_type-a')")
 t.press('Enter');p.wait_for_function("document.querySelector('textarea.sully-chat-textarea')?.value===''")
 p.wait_for_function("async x=>(await streamQA.DB.getMessagesByCharId('type-a',true)).filter(m=>m.content===x).length===1",arg=target)
 assert p.evaluate("localStorage.getItem('chat_draft_type-a')")==None
 if mode=='new':
  p.evaluate("""()=>{const orig=streamQA.DB.saveMessage;streamQA.DB.saveMessage=async(m)=>{if(m.content==='保存失败的第一段')await new Promise((_,rej)=>{window.rejectTyping=()=>rej(Error('QA save failure'))});return orig(m)}}""")
  t.fill('  保存失败的第一段  ');t.press('Enter');p.wait_for_function('!!window.rejectTyping')
  t.fill('新写的第二段');p.locator('.sully-chat-identity').evaluate('e=>e.click()')
  p.locator('.sully-chat-switch-item').filter(has_text='type-b').evaluate('e=>e.click()')
  p.wait_for_function("document.querySelector('textarea.sully-chat-textarea')?.value===''")
  t.fill('B 的草稿');p.evaluate('rejectTyping()')
  p.wait_for_function("localStorage.getItem('chat_draft_type-a')==='  保存失败的第一段  \\n新写的第二段'")
  assert t.input_value()=='B 的草稿'
  p.locator('.sully-chat-identity').evaluate('e=>e.click()')
  p.locator('.sully-chat-switch-item').filter(has_text='type-a').evaluate('e=>e.click()')
  p.wait_for_function("document.querySelector('textarea.sully-chat-textarea')?.value===localStorage.getItem('chat_draft_type-a')")
  assert t.input_value()=='  保存失败的第一段  \n新写的第二段'
  print('PASS: rejected async save with later text and switch; separate drafts.',flush=True)
 assert not errors, errors
 print('PASS: reload, one persisted send, local draft clear.',flush=True)
 b.close()
