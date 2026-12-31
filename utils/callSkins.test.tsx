import {it,expect} from 'vitest';
import {resolveCallSkin,callPalettes,callVars} from '../features/personal/calls/skins';
it('跟随七种内置白框，角色独立覆盖、恢复原版和未知配置均安全',()=>{
 const theme={chatSkins:{a:'blue',b:'red'},callSkins:{a:'ocean'}};
 expect(resolveCallSkin(theme,'a')).toBe('ocean');
 expect(resolveCallSkin(theme,'b')).toBe('bear');
 for(const [frame,id] of Object.entries({green:'sheep',gold:'fox',pink:'bunny',red:'bear',blue:'snow',silver:'wolf',purple:'lilac'})){
  expect(resolveCallSkin({chatSkins:{a:frame},callSkins:{a:'follow'}},'a')).toBe(id);
 }
 for(const id of ['original','nonexistent','__proto__']){
  expect(resolveCallSkin({...theme,callSkins:{a:id}},'a')).toBeUndefined();
 }
 for(const id of Object.keys(callPalettes)){
  expect(callVars(resolveCallSkin({callSkins:{a:id}},'a'))).toHaveProperty('--tel-tone');
 }
 expect(resolveCallSkin(undefined,'a')).toBeUndefined();
});
