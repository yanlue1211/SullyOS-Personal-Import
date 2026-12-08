import{createRequire}from'node:module';import assert from'node:assert/strict';
const require=createRequire(import.meta.url);const{chromium}=require('playwright');const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{for(const width of[320,390]){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5186/test/fixtures/sticker-library.html');await page.getByRole('button',{name:'猫猫探头完整名称',exact:true}).click();
 const input=page.getByText('表情名称',{exact:true}).locator('input');await input.fill('改名后完整表情名称');await page.getByRole('button',{name:'保存名称',exact:true}).click();await page.getByRole('button',{name:'改名后完整表情名称',exact:true}).waitFor();
 await page.getByRole('button',{name:'新建分组',exact:true}).click();await page.getByText('分组名称',{exact:true}).locator('input').fill('仅自己收藏');await page.getByRole('button',{name:'保存分组',exact:true}).click();
 await page.getByRole('button',{name:'角色分配',exact:true}).click();const own=page.locator('label.st-check').filter({hasText:'仅自己收藏'});await own.waitFor();assert.equal(await own.getByRole('checkbox').getAttribute('aria-checked'),'false');
 await own.getByRole('checkbox').click();await page.waitForFunction(()=>document.querySelector('[role="checkbox"][aria-checked="true"]'));await page.getByRole('button',{name:'表情库',exact:true}).click();
 await page.getByRole('button',{name:'导入',exact:true}).click();assert(await page.getByText('保留图片原文件和动图，不自动压缩。').isVisible());assert.equal(await page.getByRole('switch',{name:'压缩较大的静态图片'}).count(),0);
 const cancelled=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
 await page.locator('input[type=file][accept="image/*"]').setInputFiles({name:'取消不保存.gif',mimeType:'image/gif',buffer:cancelled});await page.getByRole('button',{name:'确认导入',exact:true}).waitFor();await page.getByRole('button',{name:'返回',exact:true}).click();assert.equal(await page.getByRole('button',{name:'取消不保存',exact:true}).count(),0);await page.getByRole('button',{name:'导入',exact:true}).click();
 const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');await page.locator('input[type=file][accept="image/*"]').setInputFiles({name:'新导入完整名称.gif',mimeType:'image/gif',buffer:gif});
 await page.getByRole('button',{name:'确认导入',exact:true}).click();await page.getByText(/已导入 1 张/).waitFor();await page.getByRole('button',{name:'完成',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'新导入完整名称',exact:true}).count(),1);
 await page.getByRole('button',{name:'选择',exact:true}).click();await page.getByRole('button',{name:'新导入完整名称',exact:true}).click();await page.getByRole('button',{name:'删除',exact:true}).click();await page.getByRole('button',{name:'关闭编辑',exact:true}).click();assert.equal(await page.getByRole('button',{name:'新导入完整名称',exact:true}).count(),1);
 await page.getByRole('button',{name:'删除',exact:true}).click();await page.getByRole('button',{name:'确认删除',exact:true}).click();await page.getByText('已删除 1 张',{exact:true}).waitFor();
 await page.getByRole('button',{name:'本机空间',exact:true}).click();assert.equal(await page.getByText(/一键清理/).count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);await context.close();
}console.log('PASS 320/390 sticker library: full names, manual rename, personal folder assignment, original GIF import, cancel/confirm selected deletion, no broken-image bulk deletion and no horizontal overflow.');}finally{await browser.close();}
