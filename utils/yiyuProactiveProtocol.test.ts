import {describe,it,expect} from 'vitest';
import {extractProactiveYiyuIntent,proactiveYiyuGuide} from '../features/yiyu/proactiveProtocol';
const gen='gen-1',cmd='<一隅创作>{"generation":"gen-1","idea":"画一幅初雪"}</一隅创作>';
describe('proactive private intent contract (no execution)',()=>{
 it('recognizes creation alone or alongside normal chat',()=>{
   expect(extractProactiveYiyuIntent(cmd,gen)).toEqual({text:'',intent:{generation:gen,idea:'画一幅初雪'}});
   expect(extractProactiveYiyuIntent('晚安\n'+cmd,gen)).toEqual({text:'晚安',intent:{generation:gen,idea:'画一幅初雪'}});
   expect(extractProactiveYiyuIntent('晚安',gen)).toEqual({text:'晚安'});
 });
 it('cannot grant authorization or execute repeated and truncated commands',()=>{
   expect(extractProactiveYiyuIntent(cmd)).toEqual({text:''});
   expect(extractProactiveYiyuIntent(cmd,'other')).toEqual({text:''});
   expect(extractProactiveYiyuIntent(cmd+'\n'+cmd,gen)).toEqual({text:''});
   expect(extractProactiveYiyuIntent('前\n<一隅创作>{"generation":',gen)).toEqual({text:'前'});
 });
 it('does not confuse visual chat cards or raw markup with creative intent',()=>{
   const html='[html]<svg><circle r="2"/></svg>[/html]';
   expect(extractProactiveYiyuIntent(html,gen)).toEqual({text:html});
   expect(extractProactiveYiyuIntent(cmd.replace('画一幅初雪','<svg>'),gen)).toEqual({text:''});
   expect(proactiveYiyuGuide('我的空间','日常',gen)).toContain('可以只创作不说话');
 });
});
