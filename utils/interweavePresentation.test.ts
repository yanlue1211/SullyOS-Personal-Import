import {describe,it,expect} from 'vitest';
import {modeCategory,relationLabel,personAvatar,inCategory} from '../features/interweave/presentation';
import {newPerson,newPair} from '../features/interweave/model';
describe('relationship display boundaries',()=>{
 it('routes each graph to its own category with real directional names',()=>{expect([0,1,2,3].map(modeCategory)).toEqual([0,0,1,2]);expect(relationLabel('aToB','甲','乙')).toBe('甲 对 乙 的态度');expect(relationLabel('bCallsA','甲','乙')).toBe('乙 对 甲 的称呼');});
 it('resolves custom then selected binding avatar live, without modifying person data',()=>{const p=newPerson('甲');p.charIds=['first','second'];const chars=[{id:'first',name:'一',avatar:'blobref:one'},{id:'second',name:'二',avatar:'data:two'}];expect(personAvatar(p,chars)).toBe('blobref:one');p.charIds.reverse();expect(personAvatar(p,chars)).toBe('data:two');p.avatar='custom';expect(personAvatar(p,chars)).toBe('custom');p.avatar='';expect(personAvatar(p,[])).toBe('');});
 it('does not infer empty fan information from CP or basic relations',()=>{const p=newPair('a','b');p.fields={relation:'好友',cpNames:'名称',fanRelation:'  '};expect(inCategory(p,0)).toBe(true);expect(inCategory(p,1)).toBe(true);expect(inCategory(p,2)).toBe(false);});
});
