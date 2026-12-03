import {expect,it,vi} from 'vitest';
vi.mock('./chatRequestPayload',()=>({buildChatRequestPayload:vi.fn(async()=>({fullMessages:[]}))}));
import {buildChatRequestPayload} from './chatRequestPayload';
import * as safe from './safeApi';
import {askCharacter} from '../features/starwish/runtime';
import {DB} from './db';
import {perform} from '../features/starwish/storage';
it('the explicit fold invitation includes the same starwish knowledge and live bottle context',async()=>{
 const id='runtime-kept';await DB.saveCharacter({id,name:'丁程鑫'} as any);await perform(id,'user',{action:'settings',enabled:true});const made=await perform(id,'user',{action:'create',name:'实物小瓶',kind:'shared',shape:'star',palette:'grape',capacity:52});
 const fetch=vi.spyOn(safe,'safeFetchJson').mockResolvedValue({choices:[{message:{content:'<星愿瓶>'+JSON.stringify({action:'write',bottleId:made.bottleId,texts:['今天的晚霞']})+'</星愿瓶>'},finish_reason:'stop'}]});
 try{await askCharacter({charId:id,bottleId:made.bottleId!,kind:'write',count:1,api:{baseUrl:'https://example.invalid/v1',apiKey:'test',model:'test'} as any,user:{name:'User'} as any,signal:new AbortController().signal});const rules=vi.mocked(buildChatRequestPayload).mock.calls[0][0].appPrompt!.rules;expect(rules).toContain('实物瓶子');expect(rules).toContain('实物小瓶');expect(rules).toContain('collect(bottleId');expect(fetch).toHaveBeenCalledTimes(1);}finally{fetch.mockRestore();}
});
