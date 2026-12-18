import{createRequire}from'node:module';import assert from'node:assert/strict';
const require=createRequire(import.meta.url);const{chromium}=require('playwright');const browser=await chromium.launch({headless:true});
try{for(const width of[320,390]){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5185/test/fixtures/upstream-batch3.html');
 await page.getByRole('dialog',{name:'装扮库上线啦',exact:true}).getByRole('button').click();
 await page.getByRole('button',{name:'跳过引导',exact:true}).click();
 const action=page.getByRole('button',{name:'摘下头像框',exact:true});await action.click();
 const group=page.getByRole('group',{name:'确认摘下',exact:true});await group.getByRole('button',{name:'取消',exact:true}).click();
 assert((await page.evaluate(async()=>{const{DB}=await import('/utils/db.ts');return(await DB.getCharacter('batch3-char')).chromeCustomCss;})).includes('green'));
 await action.click();await group.getByRole('button',{name:'确认摘下',exact:true}).click();await group.waitFor({state:'detached'});
 assert.equal(await page.evaluate(async()=>{const{DB}=await import('/utils/db.ts');return(await DB.getCharacter('batch3-char')).chromeCustomCss;}),'');
 const remove=page.getByLabel('收藏a的操作',{exact:true}).getByRole('button',{name:'删除',exact:true});await remove.click();
 const dialog=page.getByRole('dialog',{name:'删除这份装扮？',exact:true});await dialog.getByRole('button',{name:'取消',exact:true}).click();
 assert.deepEqual(await page.evaluate(async()=>{const{readLibraryDecorations}=await import('/utils/decorationLibrary.ts');return(await readLibraryDecorations()).map(x=>x._libraryId);}),['restored-a','restored-b']);
 await remove.click();await dialog.getByRole('button',{name:'删除',exact:true}).click();await dialog.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(async()=>{const{readLibraryDecorations}=await import('/utils/decorationLibrary.ts');return(await readLibraryDecorations()).map(x=>x._libraryId);}),['restored-b']);
 assert.equal(await page.getByLabel('收藏b的操作',{exact:true}).count(),1);assert.deepEqual(errors,[]);await context.close();
}console.log('PASS 320/390: remove-frame cancellation/confirmation and stable-ID collection deletion, other collection retained.');}finally{await browser.close();}
