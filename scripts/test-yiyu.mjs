import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");
for (const width of [320, 390]) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.YIYU_CHROMIUM || undefined,
    args:
      process.env.YIYU_SINGLE_PROCESS === "1"
        ? ["--single-process", "--no-zygote"]
        : [],
  });
  try {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => {
      if (!e.message.includes("启动错误示例")) errors.push(e.message);
    });
    const fixture="http://127.0.0.1:5183/test/fixtures/yiyu.html";
    const families=width===320?["YiyuFinePen","YiyuLongCang"]:["YiyuYozai","YiyuCasual"];
    const probe=await browser.newPage({viewport:{width,height:844}});
    await probe.goto(fixture+(width===320?"?pen":"?yozai"));
    await probe.waitForFunction(()=>window.yiyuQA?.ready);
    await probe.getByLabel("当前角色").selectOption("yiyu-a");
    await probe.frameLocator("iframe").first().locator("#items button").first().waitFor();
    await probe.frames().find(f=>f.parentFrame()===probe.mainFrame()).waitForFunction(
      names=>names.every(name=>[...document.fonts].some(f=>f.family===name&&f.status==="loaded")),families);
    if(width===320){
      const frame=probe.frames().find(f=>f.parentFrame()===probe.mainFrame());
      await frame.waitForFunction(()=>[...document.fonts].filter(f=>f.family==='YiyuFinePen'&&f.status==='loaded').length===2);
      assert.deepEqual(await frame.evaluate(async()=>Promise.all(['说','着'].map(async ch=>
        (await document.fonts.load('18px YiyuFinePen',ch)).length))),[2,1]);
    }
    await probe.close();
    // Isolated mobile browser generation: two actual UI calls, a failed cabinet,
    // reload, then resume only the missing stage without publishing automatically.
    const staged=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
    let requests=0,homeSource="";
    await staged.route("https://design.yiyu.invalid/v1/chat/completions",async route=>{
      const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST,OPTIONS"};
      if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
      requests++;
      const body=route.request().postDataJSON();
      let content="";
      if(requests===1){
        const d=await staged.evaluate(()=>window.yiyuQA.defaultDesign);
        d.name="分阶段测试空间";
        homeSource=d.js;
        content=["name","description","html","css","js"].map(k=>"<yiyu-"+k+">"+d[k]+"</yiyu-"+k+">").join("")+"<yiyu-layout>4</yiyu-layout>";
      }else{
        assert.ok(body.messages.some(m=>typeof m.content==="string"&&m.content.includes(homeSource)));
        if(requests===2)content="<yiyu-cabinet-css>.object{color:#567}</yiyu-cabinet-css>";
        else {
          assert.ok(body.messages.some(m=>typeof m.content==="string"&&m.content.includes(".object{color:#567}")));
          content='<yiyu-cabinet-js>function renderObject(item,ctx){const el=document.createElement("div");el.textContent=item.text;return el} function renderDetail(item,ctx){return renderObject(item,ctx)}</yiyu-cabinet-js>';
        }
      }
      return route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify({choices:[{message:{content},finish_reason:"stop"}]})});
    });
    const openDecoration=async()=>{
      await staged.waitForFunction(()=>window.yiyuQA?.ready);
      await staged.getByLabel("当前角色").selectOption("yiyu-a");
      await staged.getByRole("button",{name:"系统管理"}).click();
      await staged.getByRole("button",{name:"美化与装修"}).click();
    };
    await staged.goto(fixture+"?staged");
    await openDecoration();
    await staged.getByRole("button",{name:"请测试角色一个长名字设计",exact:true}).click();
    await staged.getByRole("alert").filter({hasText:"整理柜"}).waitFor();
    assert.equal(requests,2);
    await staged.getByText("已保存 1/2 个阶段。继续使用原装修要求。",{exact:true}).waitFor();
    await staged.getByRole("button",{name:"导出装修源码",exact:true}).waitFor();
    await staged.getByRole("button",{name:"查看／修补未完成代码",exact:true}).click();
    assert.ok((await staged.getByLabel("修补本阶段源码").inputValue()).includes(".object{color:#567}"));
    await staged.reload();
    await openDecoration();
    await staged.getByRole("button",{name:"继续上次装修",exact:true}).click();
    await staged.getByRole("heading",{name:"分阶段测试空间 · 草稿预览"}).waitFor();
    assert.equal(requests,3);
    assert.ok(await staged.evaluate(async()=>{const v=await window.yiyuQA.S.getSpace("yiyu-a");return v.draft.design.name==="分阶段测试空间"&&v.version.design.name!=="分阶段测试空间"&&!v.space.decoration}));
    await staged.close();
    await page.goto(fixture);
    await page.waitForFunction(() => window.yiyuQA?.ready);
    await page.getByLabel("当前角色").selectOption("yiyu-a");
    const frame = page.frameLocator('iframe[title="一隅个人空间"]');
    try { await frame.getByRole("heading").waitFor(); }
    catch(e){ console.error("initial theme diagnostic",errors,await page.locator(".yy-stage").innerText().catch(()=>""),await frame.locator("body").innerText({timeout:1000}).catch(()=>""));throw e; }
    await frame.locator("#items button").first().waitFor();
    assert.equal(await frame.locator("#items button").count(), 20);
    // A real bundled Chinese font reaches only the trusted iframe via the private port.
    const fontFrame=page.frames().find(f=>f.parentFrame()===page.mainFrame());
    assert.ok(fontFrame);
    await fontFrame.waitForFunction(()=>[...document.fonts].some(f=>f.family==="YiyuCasual"&&f.status==="loaded"));
    await fontFrame.waitForFunction(()=>[...document.fonts].some(f=>f.family==="YiyuHandwritten"&&f.status==="loaded"));
    assert.ok(await fontFrame.evaluate(()=>getComputedStyle(document.querySelector("#items button")).fontFamily.startsWith("YiyuHandwritten")));
    assert.ok(
      await page.evaluate(
        () =>
          document.querySelector(".yy-bar").getBoundingClientRect().bottom <=
          innerHeight + 1,
      ),
    );
    const live = page
      .frames()
      .find((f) => f.parentFrame() === page.mainFrame());
    assert.equal(
      await live.evaluate(() => {
        try {
          return parent.document.body ? "leaked" : "empty";
        } catch {
          return "denied";
        }
      }),
      "denied",
    );
    assert.equal(
      await live.evaluate(async () => {
        try {
          await fetch("https://yiyu-canary.invalid");
          return "leaked";
        } catch {
          return "denied";
        }
      }),
      "denied",
    );
    assert.equal(
      await live.evaluate(() => typeof window.workroom),
      "undefined",
    );
    if (process.env.YIYU_SCREENSHOT_DIR)
      await page.screenshot({
        path: process.env.YIYU_SCREENSHOT_DIR + "/yiyu-" + width + ".png",
      });

    await page.getByRole("button", { name: "历史", exact: true }).click();
    await page.getByRole("heading", { name: "历史归档" }).waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll(".yy-item").length === 20,
    );
    assert.equal(await page.locator(".yy-item").count(), 20);
    await page.getByRole("button", { name: "继续加载" }).click();
    await page.waitForFunction(
      () => document.querySelectorAll(".yy-item").length === 40,
    );
    assert.equal(await page.locator(".yy-item").count(), 40);
    await page.locator(".yy-item").first().click();
    await page.getByRole("button", { name: "操作", exact: true }).click();
    await page.getByRole("button", { name: "收藏物件", exact: true }).click();
    await page.getByRole("dialog",{name:"物件操作"}).getByRole("button",{name:"关闭",exact:true}).click();
    await page.getByRole("button", { name: "收藏", exact: true }).click();
    await page.locator(".yy-item").waitFor();
    assert.equal(await page.locator(".yy-item").count(), 1);
    await page.getByRole("button", { name: "留下", exact: true }).click();
    await page.getByLabel("留下的内容").fill("新留下的一张纸条");
    await page.getByRole("button", { name: "放在这里" }).click();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await page.getByRole("button", { name: "历史", exact: true }).click();
    await page.getByLabel("搜索空间", { exact: true }).fill("新留下");
    await page.waitForFunction(()=>document.querySelectorAll(".yy-item").length===1 && document.querySelector(".yy-item")?.textContent.includes("新留下"));
    assert.equal(await page.locator(".yy-item").count(), 1);
    await page.getByRole("button", { name: "系统管理" }).click();
    await page.getByRole("button",{name:"开启后台预约"}).waitFor();
    await page.evaluate(async()=>{
      await window.yiyuQA.DB.saveAssetRaw("songwriting:haimian-voice:yiyu-a",{id:"42",state:"ready"});
      localStorage.setItem("songwriting:haimian-credentials:v1",JSON.stringify({token:"fake-only",cookie:"fixture"}));
    });
    let charges=0,downloads=0;
    const resultWav=Buffer.alloc(96000*8+44);
    resultWav.write('RIFF');resultWav.write('WAVEfmt ',8);resultWav.write('data',36);
    for(const [off,v] of [[4,resultWav.length-8],[16,16],[24,48000],[28,96000],[40,resultWav.length-44]])resultWav.writeUInt32LE(v,off);
    for(const [off,v] of [[20,1],[22,1],[32,2],[34,16]])resultWav.writeUInt16LE(v,off);
    async function replay(clearLabel){
      const before=downloads;
      const player=page.getByRole('group',{name:'成品播放器'});
      await player.getByRole('button',{name:'播放成品'}).click();
      await player.getByRole('button',{name:'暂停成品'}).waitFor();
      assert.equal(downloads,before+1);
      await page.getByRole('button',{name:clearLabel,exact:true}).click();
      await player.getByRole('button',{name:'播放成品'}).waitFor();
      assert.equal(await player.locator('audio').getAttribute('src'),null);
      assert.equal(downloads,before+1);
      await player.getByRole('button',{name:'播放成品'}).click();
      await player.getByRole('button',{name:'暂停成品'}).waitFor();
      assert.equal(downloads,before+2);
    }
    await page.route("https://nuomi-haimian.yanlue.workers.dev/**",async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path.endsWith('original-status'))return route.fulfill({json:{state:'complete'}});
      if(path.endsWith('original-file')){downloads++;return route.fulfill({contentType:'audio/wav',body:resultWav})}
      if(path!=="/music/reference-sing")return route.abort();
      const body=route.request().postDataJSON();
      assert.equal(body.voiceId,"42");
      assert.ok(body.confirmSpend&&body.confirmUpload);
      const wav=Buffer.from(body.audioBase64,"base64");
      assert.equal(wav.readUInt32LE(24),48000);
      assert.ok(wav.length<=2880044);
      charges++;
      return route.fulfill({json:{songTaskId:"fixture-id",deductedCredit:5}});
    });
    await page.getByRole("button",{name:/试听清唱测试曲/}).click();
    await page.getByLabel("参考音频").waitFor();
    assert.equal(charges,0);
    const submit=page.getByRole("button",{name:/用专属音色清唱/});
    page.once("dialog",dialog=>dialog.dismiss());
    await submit.click();
    assert.equal(charges,0);
    page.once("dialog",dialog=>dialog.accept());
    await submit.click();
    await replay('清理音频缓存');
    assert.equal(charges,1);
    await page.getByRole("button", { name: "美化与装修" }).click();
    await page.getByRole("button", { name: "拾星", exact: true }).click();
    await page.locator('.yy-app[data-frame-theme="yellow"]').waitFor();
    await page.getByRole("button", { name: "继续修改" }).click();
    await page.locator('.yy-app[data-frame-theme="green"]').waitFor();
    await page.getByRole("button", { name: "浅海", exact: true }).click();
    await page.locator('.yy-app[data-frame-theme="blue"]').waitFor();
    await page.getByRole("heading", { name: "一隅 · 草稿预览" }).waitFor();
    assert.equal(
      await page.frameLocator("iframe").locator("#items button").count(),
      0,
    );
    await page.getByRole("button", { name: "保存为正式美化" }).click();
    await page.locator('.yy-app[data-frame-theme="blue"]').waitFor();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await page
      .frameLocator("iframe")
      .locator("#items button")
      .first()
      .waitFor();
    assert.equal(
      await page.frameLocator("iframe").locator("#items button").count(),
      20,
    );
    await page.getByRole("button", { name: "我的留言" }).click();
    await page.locator(".yy-item").first().waitFor();
    assert.ok((await page.locator(".yy-item").count()) > 0);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByRole("button",{name:"小隅",exact:true}).click();
    await frame.locator("#items button").first().waitFor();
    await page.evaluate(() =>
      window.yiyuQA.perform(
        "yiyu-a",
        { action: "leave", items: [{ type: "text", text: "角色静默留下" }] },
        "browser-char-leave",
      ),
    );
    assert.equal(await page.getByLabel("一隅读取提示").count(), 0);
    await frame.getByText("角色静默留下",{exact:false}).first().waitFor();
    const userId = await page.evaluate(async () => {
      const p = await window.yiyuQA.S.list("yiyu-a", { view: "mine" });
      return p.items[0].id;
    });
    await page.evaluate(
      (id) =>
        window.yiyuQA.perform(
          "yiyu-a",
          { action: "read", ids: [id] },
          "browser-read",
        ),
      userId,
    );
    await page.getByLabel("一隅读取提示").waitFor();
    await page.getByRole("button", { name: "知道了", exact: true }).click();
    await page.getByLabel("一隅读取提示").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "留下", exact: true }).click();
    await page.getByRole("heading", {name:"留下一点东西"}).waitFor();
    await page.getByRole("combobox", {name:"类型",exact:true}).selectOption("doodle");
    const drawing=page.getByLabel("涂鸦画板");
    await drawing.scrollIntoViewIfNeeded();
    const box=await drawing.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x+box.width*0.25,box.y+box.height*0.25);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*0.65,box.y+box.height*0.65,{steps:5});
    await page.mouse.up();
    assert.equal(await drawing.locator("polyline").count(),1);
    await page.getByLabel("留下的内容").fill("手绘测试");
    await page.getByRole("button",{name:"放在这里"}).click();
    await page.frameLocator("iframe").getByRole("heading").waitFor();
    await page.getByRole("button",{name:"我的留言"}).click();
    await page.getByText("手绘测试",{exact:true}).click();
    await page.getByLabel("真实涂鸦").locator("polyline").waitFor();
    await page.getByRole("button", { name: "系统管理" }).click();
    assert.equal(await page.locator(".yy-theme-settings svg").count(),1);
    assert.equal(await page.getByRole("button",{name:"清空",exact:true}).count(),2);
    await page.getByRole("button", { name: "计算空间占用" }).click();
    await page.getByText(/按文字与代码序列化大小计算/).waitFor();
    const reports = await page.evaluate(async () => {
      const { smokeTest, defaultDesign } = window.yiyuQA;
      const good = await smokeTest(defaultDesign, new AbortController().signal);
      const bad = await smokeTest(
        { ...defaultDesign, js: 'throw Error("启动错误示例")' },
        new AbortController().signal,
      );
      return { good, bad };
    });
    assert.equal(reports.good.errors.length, 0);
    assert.ok(reports.bad.errors.some((s) => s.includes("启动错误示例")));
    await page.evaluate(async()=>{
      const {S,defaultDesign}=window.yiyuQA;
      const sp=await S.getSpace("yiyu-a");
      const d=await S.saveDraft("yiyu-a",{...defaultDesign,sceneCapacity:6,
        name:"有界主题验收",
        html:'<main><h1 id="view"></h1><section id="items" data-yy-drag-zone=""></section><button id="action" type="button">展开操作</button></main>',
        css:'html,body,#yy-root,main{width:100%;height:100%;margin:0;overflow:hidden}section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding:24px;min-height:240px;position:relative}button{min-height:40px}',
        js:'(async()=>{const sp=await yiyu.getSpace();document.querySelector("#view").textContent=sp.view+" · "+sp.charName;const p=await yiyu.list({view:sp.view,limit:6});for(const i of p.items){const b=document.createElement("button");b.textContent=i.title||i.text;b.setAttribute("data-yy-drag",i.id);b.onclick=()=>{document.querySelector("#action").textContent="展开操作";document.querySelector("#action").onclick=()=>yiyu.openItem(i.id)};document.querySelector("#items").append(b)}})()'
      });
      await S.publish("yiyu-a",sp.space.revision,d.at);
    });
    // Wait for the published version to reach the actual host, not just IndexedDB.
    await page.getByRole("heading",{name:"有界主题验收",exact:true}).waitFor();
    await page.getByRole("button",{name:"小隅",exact:true}).click();
    try {
      await page.frameLocator("iframe").locator("#view").filter({hasText:"current · 测试角色一个长名字"}).waitFor();
    } catch (e) {
      console.error("theme startup diagnostic",await page.locator(".yy-stage").innerText().catch(()=>""),await page.locator(".yy-error").allTextContents(),await page.frameLocator("iframe").locator("body").innerText({timeout:1000}).catch(()=>""),errors);
      throw e;
    }
    await page.waitForFunction(async()=> (await window.yiyuQA.S.list("yiyu-a")).items.length===6);
    const draggable=page.frameLocator("iframe").locator("#items button").first();
    await draggable.waitFor();
    const beforeDrag=await draggable.boundingBox(); assert.ok(beforeDrag);
    await page.mouse.move(beforeDrag.x+beforeDrag.width/2,beforeDrag.y+beforeDrag.height/2);
    await page.mouse.down(); await page.waitForTimeout(450);
    await page.mouse.move(beforeDrag.x+beforeDrag.width/2+13,beforeDrag.y+beforeDrag.height/2+12,{steps:4});
    await page.mouse.up();
    const moved=await draggable.boundingBox(); assert.ok(moved&&moved.x>beforeDrag.x+5&&moved.y>beforeDrag.y+5);
    assert.equal(await page.getByRole("dialog",{name:"物件操作"}).count(),0);
    await page.mouse.move(moved.x+moved.width/2,moved.y+moved.height/2);
    await page.mouse.down();await page.waitForTimeout(450);await page.mouse.up();
    await page.getByRole("dialog",{name:"物件操作"}).getByRole("button",{name:"关闭",exact:true}).click();
    await draggable.click();
    await page.frameLocator("iframe").getByRole("button",{name:"展开操作"}).click();
    await page.getByRole("dialog",{name:"物件操作"}).getByRole("button",{name:"关闭",exact:true}).click();
    await page.getByRole("button",{name:"历史",exact:true}).click();
    await page.locator(".yy-cabinet .yy-item").first().waitFor();
    assert.equal(await page.locator("iframe").count(),0);
    await page.getByRole("button",{name:"文字",exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll(".yy-cabinet .yy-kind-text").length>0&&document.querySelectorAll(".yy-cabinet .yy-item:not(.yy-kind-text)").length===0);
    await page.getByRole("button",{name:"全部",exact:true}).click();
    await page.locator(".yy-cabinet .yy-item").first().click();
    await page.getByRole("button",{name:"操作",exact:true}).waitFor();
    await page.getByRole("button",{name:"返回",exact:true}).click();
    await page.locator(".yy-cabinet .yy-item").first().waitFor();
    await page.getByRole("button",{name:"收藏",exact:true}).click();
    await page.locator(".yy-cabinet").waitFor();
    await page.getByRole("button",{name:"测试角色一个长名字的收藏",exact:true}).click();
    await page.getByRole("heading",{name:"测试角色一个长名字的收藏",exact:true}).waitFor();
    assert.equal(await page.locator("iframe").count(),0);
    // Returning to the scene starts a fresh arrangement, not persisted User edits.
    await page.getByRole("button",{name:"小隅",exact:true}).click();
    await page.frameLocator("iframe").getByText("current · 测试角色一个长名字",{exact:true}).waitFor();
    const resetCard=page.frameLocator("iframe").locator("#items button").first();
    await resetCard.waitFor();
    const resetBox=await resetCard.boundingBox();
    assert.ok(resetBox&&Math.abs(resetBox.x-beforeDrag.x)<3&&Math.abs(resetBox.y-beforeDrag.y)<3);

    // Custom cabinet is a single isolated, host-filtered page with its own object and detail design.
    await page.evaluate(async()=>{
      const {S,defaultDesign}=window.yiyuQA,sp=await S.getSpace("yiyu-a");
      const d=await S.saveDraft("yiyu-a",{...defaultDesign,name:"云朵整理柜",cabinetArt:{
        css:".cloud{border-radius:60%;background:#dceefa;padding:15px;min-height:52px}",
        js:"function renderObject(i,c){const e=document.createElement('div');e.className='cloud';e.textContent=i.title||i.text.slice(0,25);return e}function renderDetail(i,c){const e=document.createElement('div');e.className='cloud-expanded';e.textContent=i.text;return e}"
      }});
      await S.publish("yiyu-a",sp.space.revision,d.at);
    });
    await page.getByRole("heading",{name:"云朵整理柜",exact:true}).waitFor();
    await page.getByRole("button",{name:"历史",exact:true}).click();
    const cloud=page.frameLocator('iframe[title="一隅整理柜物件"]');
    await cloud.locator(".cloud").first().waitFor();
    assert.equal(await cloud.locator("button.cabinet-object").count(),20);
    assert.ok(await cloud.locator(".cabinet-day").count()>0);
    await cloud.locator("button.cabinet-object").first().click();
    await cloud.locator(".cloud-expanded").waitFor();
    await cloud.getByRole("button",{name:"收起",exact:true}).click();
    // Theme events cross the worker/renderer bridge; clicking close does not
    // synchronously remove the overlay. Wait for its real rendered state.
    await cloud.locator("#cabinet-detail").waitFor({state:"hidden"});
    const obj=cloud.locator("button.cabinet-object").first();
    await obj.scrollIntoViewIfNeeded();
    await obj.click({trial:true});
    const ob=await obj.boundingBox();assert.ok(ob);
    await page.mouse.move(ob.x+ob.width/2,ob.y+ob.height/2);
    await page.mouse.down();await page.waitForTimeout(450);await page.mouse.up();
    const cabinetActions=page.getByRole("dialog",{name:"物件操作"});
    await cabinetActions.waitFor();
    await cabinetActions.getByRole("button",{name:"编辑",exact:true}).click();
    await cabinetActions.getByLabel("正文").waitFor();
    await cabinetActions.getByRole("button",{name:"取消",exact:true}).click();
    await cabinetActions.getByRole("button",{name:"分享",exact:true}).click();
    await cabinetActions.getByRole("button",{name:"复制文字"}).waitFor();
    await cabinetActions.getByRole("button",{name:"关闭",exact:true}).click();
    await page.getByRole("button",{name:"下一页",exact:true}).click();
    await page.getByRole("button",{name:"上一页",exact:true}).waitFor();
    await cloud.locator(".cloud").first().waitFor();
    await page.getByRole("button",{name:"上一页",exact:true}).click();
    await page.getByRole("button",{name:"上一页",exact:true}).waitFor({state:"detached"});
    await page.getByRole("button",{name:"小隅",exact:true}).click();
    // Actual file selection auto-recognizes once, stores original, renders only trusted thumbnail.
    let photoRequests=0;
    await page.route("https://vision.yiyu.invalid/v1/chat/completions",async route=>{
      const headers={"access-control-allow-origin":"*","access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"*"};
      if(route.request().method()==="OPTIONS"){await route.fulfill({status:204,headers});return;}
      photoRequests++;
      await route.fulfill({status:200,headers,contentType:"application/json",body:JSON.stringify({choices:[{message:{content:"照片上的字：测试图片文字"}}],usage:{prompt_tokens:12,completion_tokens:6,total_tokens:18}})});
    });
    const png=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=120;c.height=60;const ctx=c.getContext("2d");ctx.fillStyle="#728ac9";ctx.fillRect(0,0,120,60);return c.toDataURL("image/png").split(",")[1]});
    await page.getByRole("button",{name:"留下",exact:true}).click();
    await page.getByLabel("类型",{exact:true}).selectOption("photo");
    await page.locator('input[type="file"][accept^="image/"]').setInputFiles({name:"sample.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="留下的内容"]')?.value==="照片上的字：测试图片文字");
    assert.equal(photoRequests,1);
    await page.getByRole("button",{name:"放在这里",exact:true}).click();
    const thumb=page.frameLocator('iframe[title="一隅个人空间"]').locator('img[data-yy-photo-ready="true"]');
    await thumb.first().waitFor();
    await thumb.first().evaluate(i=>i.decode());
    assert.equal(await thumb.first().evaluate(i=>i.naturalWidth/i.naturalHeight),2);
    await page.getByRole("button",{name:"我的留言",exact:true}).click();
    await page.getByRole("button",{name:"兼容列表",exact:true}).click();
    await page.locator(".yy-photo-preview").first().waitFor();
    await page.locator(".yy-cabinet-item").filter({hasText:"测试图片文字"}).first().click();
    await page.locator(".yy-owned-media img").waitFor();
    await page.getByText("照片上的字：测试图片文字",{exact:false}).last().waitFor();
    assert.equal(photoRequests,1);
    await page.getByRole("button",{name:"小隅",exact:true}).click();
    await page.getByRole("button",{name:"留下",exact:true}).click();
    await page.getByLabel("类型",{exact:true}).selectOption("text");
    await page.getByLabel("留下的内容").fill("A的未发纸条");
    await page.getByLabel("当前角色").focus();
    assert.equal(await page.getByLabel("当前角色").evaluate(e=>getComputedStyle(e).outlineStyle),"none");
    await page.getByLabel("当前角色").selectOption("yiyu-b");
    await page
      .getByText("这里还没有正式美化。先接入，再让另一个角色设计自己的空间。")
      .waitFor();
    assert.equal(await page.locator("iframe").count(), 0);
    await page.locator('.yy-app[data-frame-theme="green"]').waitFor();
    await page.evaluate(async()=>{const {S,defaultDesign}=window.yiyuQA;await S.connect("yiyu-b");const d=await S.saveDraft("yiyu-b",defaultDesign);await S.publish("yiyu-b",1,d.at);});
    for(const [id,expected] of [["yiyu-b",""],["yiyu-a","A的未发纸条"]]){
      if(expected)await page.getByLabel("当前角色").selectOption(id);
      await page.getByRole("button",{name:"留下",exact:true}).click();
      assert.equal(await page.getByLabel("留下的内容").inputValue(),expected);
    }
    await page.route("https://nuomi-haimian.yanlue.workers.dev/**",async route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      if(path.endsWith('original-file')){downloads++;return route.fulfill({contentType:'audio/wav',body:resultWav})}
      if(path.endsWith("reference-limits"))return route.fulfill({json:{seconds:300,binary:1}});
      if(path.endsWith("original-status"))return route.fulfill({json:{state:"complete"}});
      if(path.endsWith("original-download"))return route.fulfill({json:{mediaUrl:"https://example.invalid/test.mp3"}});
      if(!path.endsWith("reference-sing"))return route.abort();
      if(charges>=2)return route.fallback();
      const bytes=request.postDataBuffer();
      const pos=bytes.readUInt32BE()+4;
      const data=JSON.parse(bytes.subarray(4,pos).toString());
      assert.equal(data.voiceId,"42");
      assert.ok(data.confirmSpend&&data.confirmUpload&&data.prompt.includes("伴奏"));
      assert.equal(bytes.length-pos,36*96000+44);
      charges++;
      return route.fulfill({json:{songTaskId:"fixture-cover"}});
    });
    await page.evaluate(async()=>{await (await import('/test/fixtures/cover.tsx')).mount()});
    await page.getByLabel('我的歌单').selectOption('one');
    await page.getByLabel('搜索本地歌单').fill('测试');
    await page.getByRole('button',{name:/测试歌/}).click();
    await page.getByLabel('翻唱角色').selectOption('yiyu-a');
    await page.getByText('载入原曲与歌词').click();
    await page.locator('audio').waitFor();
    assert.equal(await page.getByLabel('翻唱歌词').inputValue(),'测试歌词');
    assert.equal(charges,1);
    page.once('dialog',d=>d.accept());
    await page.getByText(/确认翻唱/).click();
    // The approved cover history keeps task actions in a collapsed details panel.
    // Exercise the same tap-to-expand path as a phone user, not a forced hidden click.
    const management=page.locator('.sw-records details').filter({hasText:'下载与任务管理'});
    const summary=management.locator('summary');
    const queryLink=management.getByRole('button',{name:'查询并获取链接'});
    const link=management.getByRole('link',{name:'打开临时下载链接'});
    await summary.waitFor();
    assert.equal(await management.evaluate(el=>el.open),false);
    assert.equal(await queryLink.isVisible(),false);
    await summary.click();
    await queryLink.waitFor();
    await management.getByRole('button',{name:'下载成品'}).waitFor();
    await queryLink.click();
    await link.waitFor();
    assert.equal(await link.getAttribute('href'),'https://example.invalid/test.mp3');
    await summary.click();
    assert.equal(await management.evaluate(el=>el.open),false);
    await replay('清理缓存');
    await summary.click();
    await queryLink.waitFor();
    assert.equal(await link.count(),0);
    await queryLink.click();
    await link.waitFor();
    assert.equal(await link.getAttribute('href'),'https://example.invalid/test.mp3');
    assert.equal(charges,2);
    await page.evaluate(async()=>{await (await import('/test/fixtures/direct.tsx')).mount()});
    const direct=frame.locator('button[data-yy-star]');
    await direct.waitFor();
    assert.equal(await direct.textContent(),'★');
    const tone=()=>direct.evaluate(el=>getComputedStyle(el).color);
    const pale=await tone();
    assert.equal(await page.locator('.yy-song-inline').count(),0);
    await direct.evaluate(button=>button.click());
    await page.waitForTimeout(100);
    assert.equal(charges,2);
    await frame.locator('section').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    const expanded=await frame.locator('section').boundingBox();assert.ok(expanded);
    await page.mouse.move(expanded.x+10,expanded.y+10);
    await page.mouse.down();await page.waitForTimeout(450);await page.mouse.up();
    await page.waitForFunction(()=>document.querySelector('[data-action="item:direct"]'));
    assert.equal(charges,2);
    await direct.click();
    await frame.locator('[data-yy-star][data-yy-state=playing]').waitFor();
    assert.equal(charges,3);
    await page.waitForTimeout(350);
    assert.notEqual(await tone(),pale);
    await direct.click();
    await frame.locator('[data-yy-state=paused],[data-yy-state=idle]').first().waitFor();
    const before=downloads;
    await page.evaluate(()=>window.dispatchEvent(new Event('yiyu:clear:'+JSON.stringify(['yiyu-b','item:direct']))));
    const custom=frame.locator('.record');
    await custom.click();
    await frame.locator('.record[data-yy-state=playing]').waitFor();
    assert.equal(await custom.textContent(),'♫');
    assert.equal(await custom.evaluate(el=>getComputedStyle(el).color),'rgb(100, 30, 40)');
    assert.equal(downloads,before+1);
    assert.equal(charges,3);
    assert.deepEqual(errors, []);
    console.log(
      `PASS ${width}px: frame, archive pagination, private favorites, placement, search, preview, publish, switching, overflow, silent activities, explicit-read notice, storage, startup observation`,
    );
    await context.close();
  } finally {
    await browser.close();
  }
}
