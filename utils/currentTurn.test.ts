import {it,expect} from 'vitest';
import {anchorCurrentTurn,pendingInputs,wireTurnSummary,TURN_BOUNDARY} from './currentTurn';
import {fetchLlm} from './anthropicApi';
import {configFromPreset} from './apiPresetSwitch';
import {resolveDialogueApi} from './characterApi';
import {appendStoryUserTurn} from './storyTheater';

const msg=(role:string,content:any)=>({role,content});
const input=msg('user','B-NEW');
const history=[msg('system','rules'),msg('user','A-OLD'),msg('assistant','A-DONE')];
for(const native of [true,false])for(const enabled of [true,false]){
 it('captures actual transport '+native+' compat '+enabled,async()=>{
  for(const model of ['claude-opus-4-6','other-model']){
   const image=msg('user',[{type:'image_url',image_url:{url:'data:image/png;base64,YQ=='}}]);
   const source=[...history,input,image];
   const raw=[...source,msg('system','live-ctx'),msg('system','depth-book')];
   const messages=enabled?anchorCurrentTurn(raw,pendingInputs(source)):raw;
   let wire:any;
   await fetchLlm('https://example.invalid/v1/'+(native?'messages/':'')+'chat/completions',
     {method:'POST',body:JSON.stringify({model,messages})},async(_,init)=>{
       wire=JSON.parse(String(init!.body));
       return new Response('{}',{status:400});
     });
   const body=JSON.stringify(wire);
   for(const key of ['A-OLD','A-DONE','B-NEW','live-ctx','depth-book','YQ=='])expect(body.split(key)).toHaveLength(2);
   expect(body.indexOf('A-DONE')).toBeLessThan(body.indexOf('B-NEW'));
   expect(body.indexOf('A-OLD')).toBeLessThan(body.indexOf('A-DONE'));
   expect(wire.messages.some((m:any)=>m.role==='assistant'&&JSON.stringify(m).includes('A-DONE'))).toBe(true);
   expect(body.includes(TURN_BOUNDARY)).toBe(enabled);
   if(enabled)expect(body.indexOf('depth-book')).toBeLessThan(body.indexOf('B-NEW'));
   expect(wireTurnSummary(body)).not.toMatch(/A-OLD|A-DONE|B-NEW|YQ==|live-ctx/);
   expect(wireTurnSummary(body)).toContain(native?'Anthropic':'OpenAI');
   expect(raw.at(-1)?.role).toBe('system');
  }
 });
}
it('uses the exact pending object, retaining examples, 400 instructions and multiple inputs',()=>{
 const assembled=appendStoryUserTurn(history as any,'B-NEW',{role:'assistant',content:'prefill'},true);
 const p=assembled.at(-1)!;
 const messages=anchorCurrentTurn([...assembled,{role:'user',content:'example'}],[p]);
 expect(messages.at(-1)?.content).toContain('B-NEW');
 expect(JSON.stringify(messages)).toContain('prefill');
 expect(JSON.stringify(messages)).toContain('example');
 expect(pendingInputs(history)).toEqual([]);
 expect(anchorCurrentTurn(history,[input])).toBe(history);
});
it('switching to an old preset and independent credentials disables inherited compatibility',()=>{
 const base={model:'c',apiKey:'k',baseUrl:'https://example.invalid'};
 const global={...base,currentTurnCompat:true} as any;
 expect(resolveDialogueApi(global,{dialogueApi:base}).currentTurnCompat).toBe(false);
 expect(configFromPreset({config:base} as any).currentTurnCompat).toBe(false);
 expect(configFromPreset({config:global} as any).currentTurnCompat).toBe(true);
});

it('three rounds keep every intervening reply, a stable prefix and no stale current marker',async()=>{
 const source=[...history];
 const prefix=JSON.stringify(history);
 for(const text of ['question-2','question-3','question-4']){
    source.push(msg('user',text));
    const raw=[...source,msg('system','depth zero'),msg('system','live')];
    const next=anchorCurrentTurn(raw,pendingInputs(source));
    expect(JSON.stringify(next.slice(0,3))).toBe(prefix);
    expect(next.at(-1)?.content).toBe(TURN_BOUNDARY+'\n'+text);
    expect(JSON.stringify(next).split(TURN_BOUNDARY)).toHaveLength(2);
    expect(next.filter(m=>m.role==='assistant')).toEqual(source.filter(m=>m.role==='assistant'));
    expect(JSON.stringify(source)).not.toContain(TURN_BOUNDARY);
    source.push(msg('assistant','answered-'+text));
 }
});
