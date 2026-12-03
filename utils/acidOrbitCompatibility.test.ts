import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolveAcidOrbitCss} from './acidOrbitCompatibility';
it('repairs bundled composer focus while keeping later custom CSS, and leaves unrelated styles intact',()=>{
 const old='.sully-chat-root :is(button,a,textarea):focus-visible { outline: 2px solid #e4d1ff !important; outline-offset: 3px; }';
 const custom='\n.sully-chat-root .sully-chat-input-wrap:focus-within { border-color: navy !important; }';
 for(const f of ['presets/chat/acid-orbit.json','presets/chat/acid-orbit-lavender.json']){
  const css=JSON.parse(readFileSync(f,'utf8')).parts.css;
  const current=css.match(/\.sully-chat-root :is\(button,a,textarea\):not\(:where\(\.sully-chat-textarea\)\):focus-visible[^}]+\}\n\.sully-chat-textarea:focus[^}]+\}\n\.sully-chat-root \.sully-chat-input-wrap:focus-within[^}]+\}/)?.[0];
  expect(current).toBeTruthy();expect(resolveAcidOrbitCss(css.replace(current!,old)+custom)).toBe(css+custom);
 }
 expect(resolveAcidOrbitCss(old)).toBe(old);
});
