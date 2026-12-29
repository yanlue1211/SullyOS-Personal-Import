"""Actual GroupChat fixture; no live API, no personal data. Run Vite port 5177 first."""
from pathlib import Path
import os
import base64
from playwright.sync_api import sync_playwright
out=Path("output/group-popcorn-qq")
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE", "/usr/bin/chromium"),args=["--no-sandbox","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"],headless=True)
    page=browser.new_page(viewport={"width":390,"height":844},reduced_motion="reduce")
    errors=[]
    calls=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("request",lambda r:calls.append(r.url) if "/chat/completions" in r.url else None)
    page.goto("http://127.0.0.1:5177/test/fixtures/group-chat-input.html",wait_until="domcontentloaded",timeout=90000)
    page.get_by_text("群聊列表",exact=True).wait_for(timeout=90000)
    page.evaluate("""async()=>{const {DB}=await import('/utils/db.ts');let avatar=(emoji,bg)=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" rx="16" fill="'+bg+'"/><text x="40" y="52" text-anchor="middle" font-size="40">'+emoji+'</text></svg>');let people=[['a','小雨','🐶','#e4eeff'],['b','小星','🐱','#fcefd3'],['c','小月','🐰','#eee4ff'],['d','小林','🐻','#f4e6d1'],['e','小鱼','🐟','#d7f1f5'],['f','小鹿','🦌','#f9e8df'],['g','小雪','🐑','#e6f3e5']];for(let [id,name,icon,bg] of people)await DB.saveCharacter({id:'qa-'+id,name,avatar:avatar(icon,bg),systemPrompt:'测试角色'});let base=Date.now()-60000;await DB.saveGroup({id:'qa-popcorn',name:'爆米花小分队',members:people.map(([id])=>'qa-'+id),createdAt:base,avatar:avatar('🍿','#ffdc5d'),social:{whitebox:'qq',qq:true},chromeCustomCss:'.sully-chat-header{background:#d7eada !important;}'});
      for(let [i,[id,text]] of [['a','今晚来一部电影？'],['b','可以呀！我买爆米花'],['c','我要焦糖味的'],['b','记住了'],['d','那我负责挑片'],['a','谁来选座位？'],['user','我来我来']].entries())await DB.saveMessage({groupId:'qa-popcorn',charId:id==='user'?'user':'qa-'+id,role:id==='user'?'user':'assistant',type:'text',content:text,timestamp:base+i*1200});
      localStorage.setItem('sully-chat-input-preferences-v1',JSON.stringify({emojiSuggestions:true,sendButtonGenerates:true,enterToSend:false,autoReply:false}));localStorage.setItem('os_api_config',JSON.stringify({baseUrl:'http://127.0.0.1:5177/mock/v1',apiKey:'qa',model:'qa'}));
    }""")
    page.reload(wait_until="domcontentloaded")
    page.get_by_text("爆米花小分队",exact=True).click(timeout=90000)
    page.get_by_text("我来我来",exact=True).wait_for(timeout=30000)
    root=page.locator(".group-qq")
    assert root.count()==1
    assert page.locator(".sully-chat-header .sully-chat-avatar").is_visible()
    assert page.get_by_role("button",name="群设置",exact=True).is_visible()
    tool=page.locator(".sully-chat-tools")
    assert tool.count()==1
    for w in [390,320]:
        page.set_viewport_size({"width":w,"height":844 if w==390 else 740})
        page.wait_for_timeout(250)
        input=page.locator(".sully-chat-textarea")
        send=page.locator(".sully-chat-send-button")
        emoji=tool.get_by_role("button",name="表情",exact=True)
        more=tool.get_by_role("button",name="更多",exact=True)
        mic=tool.get_by_role("button",name="语音",exact=True)
        photos=tool.get_by_role("button",name="相册",exact=True)
        camera=tool.get_by_role("button",name="相机",exact=True)
        boxes=[x.bounding_box() for x in [input,send,mic,photos,camera,emoji,more]]
        assert all(b and b["x"]>=0 and b["x"]+b["width"]<=w+1 for b in boxes),boxes
        assert all(x["y"]>=boxes[0]["y"]+boxes[0]["height"]-1 for x in boxes[2:]),boxes
        assert all(x["width"]>=44 for x in boxes[2:]),boxes
        assert not page.get_by_role("button",name="聊天功能",exact=True).is_visible()
        assert not page.evaluate("document.documentElement.scrollWidth>innerWidth")
        page.screenshot(path=str(out/f"normal-{w}.png"))
        input.fill("这个位置很舒服")
        page.screenshot(path=str(out/f"typing-{w}.png"))
        input.fill("")
        input.blur()
        more.click()
        page.get_by_role("group",name="群聊功能面板").wait_for()
        page.wait_for_timeout(275)
        page.screenshot(path=str(out/f"panel-{w}.png"))
        more.click()
        page.wait_for_timeout(250)
        emoji.click()
        page.wait_for_timeout(250)
        assert page.locator(".sully-chat-panel").evaluate("(e)=>e.getBoundingClientRect().height>0")
        emoji.click()
        mic.click()
        page.get_by_role("tab",name="真实语音").wait_for()
        page.get_by_role("button",name="按住录音").wait_for()
        page.screenshot(path=str(out/f"voice-{w}.png"))
        page.get_by_role("button",name="关闭语音面板").click()
        camera.click()
        page.get_by_role("dialog",name="拍照").wait_for()
        page.get_by_role("button",name="关闭相机").click()
    # Shared shortcuts use actual group data paths. Chromium fake microphone,
    # generated test photo; no personal audio or external paid model.
    page.set_viewport_size({"width":390,"height":844})
    photos=tool.get_by_role("button",name="相册",exact=True)
    data=page.evaluate("""()=>{const c=document.createElement('canvas');c.width=c.height=32;const x=c.getContext('2d');x.fillStyle='#ffe9a4';x.fillRect(0,0,32,32);return c.toDataURL('image/png').split(',')[1]}""")
    with page.expect_file_chooser() as chooser:
        photos.click()
    chooser.value.set_files({"name":"qa-popcorn.png","mimeType":"image/png","buffer":base64.b64decode(data)})
    page.wait_for_function("""async()=>{const {DB}=await import('/utils/db.ts');return (await DB.getGroupMessages('qa-popcorn')).some(x=>x.type==='image'&&x.role==='user')}""",timeout=20000)
    tool.get_by_role("button",name="语音",exact=True).click()
    rec=page.get_by_role("button",name="按住录音")
    rec.wait_for()
    box=rec.bounding_box()
    page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
    page.mouse.down()
    page.get_by_text("松开结束",exact=False).wait_for(timeout=10000)
    page.wait_for_timeout(1100)
    page.mouse.up()
    page.get_by_role("button",name="重新录制").wait_for(timeout=15000)
    page.screenshot(path=str(out/"recorded-390.png"))
    page.locator(".sully-media-composer").get_by_role("button",name="发送",exact=True).click()
    page.wait_for_function("""async()=>{const {DB}=await import('/utils/db.ts');return (await DB.getGroupMessages('qa-popcorn')).some(x=>x.type==='audio'&&x.role==='user')}""",timeout=30000)
    page.get_by_role("button",name="群设置",exact=True).click()
    page.get_by_role("button",name="外观",exact=False).filter(has_text="白框").click()
    page.get_by_role("button",name="跟随装扮",exact=True).click()
    page.get_by_role("button",name="保存修改",exact=True).click()
    page.locator(".sully-chat-root:not(.group-qq)").wait_for()
    assert page.locator(".sully-chat-header").evaluate("(e)=>getComputedStyle(e).backgroundColor")== "rgb(215, 234, 218)"
    assert page.locator(".sully-chat-composer").evaluate("(e)=>getComputedStyle(e).display")!="grid"
    assert page.locator(".sully-chat-tools").count()==0
    assert page.get_by_role("button",name="聊天功能",exact=True).is_visible()
    page.screenshot(path=str(out/"custom-320.png"))
    assert not calls,calls
    assert not errors,errors
    print("PASS actual group chat 320/390, avatar/settings, QQ five toolbar actions, typed input, mock microphone recording and photo send, camera dialog, custom CSS, zero API calls.")
    browser.close()
