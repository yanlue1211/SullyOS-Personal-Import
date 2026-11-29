import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const {default:katex}=await import('katex');
assert.match(katex.renderToString('\\frac{1}{2}',{throwOnError:true}),/katex/);
const expected=await readFile(require.resolve('html2canvas/dist/html2canvas.min.js'));
assert.deepEqual(await readFile('public/vendor/html2canvas-1.4.1.min.js'),expected);
assert.deepEqual(await readFile('dist/vendor/html2canvas-1.4.1.min.js'),expected);
const files=await readdir('dist/assets/build');
assert(files.some(file=>/^study-katex-.*\.js$/.test(file)),'Missing lazy math renderer chunk');
const cssFile=files.find(file=>/^study-katex-.*\.css$/.test(file));
assert(cssFile,'Missing local math styles');
const css=await readFile('dist/assets/build/'+cssFile,'utf8');
let fonts=0;
for(const match of css.matchAll(/url\(([^)]+)\)/g)){
 const url=match[1].replace(/['"]/g,'');
 if(url.startsWith('data:'))continue;
 assert(!/^https?:/i.test(url),'External math font');
 const pathname=new URL(url,'https://build.test/assets/build/'+cssFile).pathname;
 const start=pathname.indexOf('/assets/build/');
 assert(start>=0,'Unexpected local font path');
 await readFile(resolve('dist',pathname.slice(start+1)));fonts++;
}
assert(fonts>0,'Missing math font references');
const html=await readFile('dist/index.html','utf8');
assert(!/type=["']importmap|study-katex-|unpkg\.com\/katex/.test(html),'Math must not block the boot shell');
const creator=await readFile('dist/like520/character_creator.html','utf8');
assert(creator.includes('../vendor/html2canvas-1.4.1.min.js'));
for(const file of files.filter(file=>file.endsWith('.js'))){
 const js=await readFile('dist/assets/build/'+file,'utf8');
 assert(!/https:\/\/(?:esm\.sh\/html2canvas|cdn\.jsdelivr\.net\/npm\/katex|cdnjs\.cloudflare\.com\/ajax\/libs\/html2canvas)/.test(js),'Renderer CDN remains in '+file);
}
console.log(`Local renderers verified: math rendering, ${fonts} font refs, exact screenshot library, lazy boot and creator URL`);
