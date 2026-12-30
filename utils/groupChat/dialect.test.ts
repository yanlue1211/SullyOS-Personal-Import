import {it,expect,afterEach} from 'vitest';
import {configure,forgetCredentials} from '../dialectVoice';
import {parseDirectorActions} from './parse';
import {splitGroupTextChunks} from './dispatch';
import {resolveGroupVoiceText} from './voice';
import {dialectSpeakers} from './dialect';
import {groupDialectRules} from './dialectWire';
import {parseBubbles,extractGroup} from './cloudProtocol';
import {takeAside,publicBubbles} from './aside';
import type {APIConfig,CharacterProfile,GroupProfile} from '../../types';

const api={ttsProvider:'minimax'} as APIConfig;
const c={id:'a',name:'甲',chatVoiceEnabled:true,secondVoice:{enabled:true,language:'重庆话',voiceId:'mock'}} as CharacterProfile;
const group={voiceEnabled:true} as GroupProfile;
const raw='<语音 dialect="重庆话">啷个嘛</语音>';
afterEach(forgetCredentials);
it('repairs unescaped JSON attributes without losing siblings or speaker attribution',()=>{
 configure('test','mock');
 const actions=parseDirectorActions('[{"charId":"a","content":"'+raw+'"},{"charId":"b","content":"收到"}]');
 expect(actions.map(a=>a.charId)).toEqual(['a','b']);
 for(const line of [actions[0].content,parseDirectorActions(JSON.stringify([{charId:'a',content:raw}]))[0].content]){
   const parts=splitGroupTextChunks(line);
   expect(parts).toHaveLength(1);
   expect(resolveGroupVoiceText(parts[0],api,c)).toMatchObject({dialect:'重庆话',spokenText:'啷个嘛',raw:'啷个嘛'});
 }
 expect(resolveGroupVoiceText(raw.replace('啷个嘛','嗯'),api,c)?.dialect).toBe('重庆话');
 expect(resolveGroupVoiceText(raw,api,{...c,chatVoiceLang:'en'})?.dialect).toBeUndefined();
 expect(resolveGroupVoiceText(raw,api,{...c,secondVoice:undefined})?.dialect).toBeUndefined();
});
it('offers configured languages only to the correct speaker',()=>{
 configure('test','mock');
 const peers=[c,{...c,id:'b',name:'乙',chatVoiceEnabled:false}];
 const rules=groupDialectRules(dialectSpeakers(group,peers,api));
 expect(rules).toContain("dialect='重庆话'");
 expect(rules).not.toContain('乙');
 expect(groupDialectRules(dialectSpeakers({...group,voiceEnabled:false},peers,api))).toBe('');
 expect(groupDialectRules(dialectSpeakers(group,peers,{ttsProvider:'elevenlabs'}))).toBe('');
});
it('shared replies retain only an authorized standalone voice and never nested blocks',()=>{
 const msg='私聊<群聊发言>["'+raw+'"]</群聊发言>';
 const reply=takeAside(msg);
 expect(reply.text).toBe('私聊');
 expect(extractGroup(msg).value).toEqual(reply.reply);
 expect(publicBubbles(reply.reply)).toEqual([]);
 expect(publicBubbles([raw.replace('啷个嘛','  ')],['重庆话'])).toEqual([]);
 expect(publicBubbles([raw.replace('话"','话')],['重庆话'])).toEqual([]);
 expect(publicBubbles(reply.reply,['重庆话'])).toHaveLength(1);
 expect(parseBubbles(reply.reply,['a'],true,(_,lang)=>lang==='重庆话')).toHaveLength(1);
 for(const bad of ['<script>','[[PRIVATE: 私聊]]','<语音>套娃</语音>','多行\n消息']){
   const line=raw.replace('啷个嘛',bad);
   expect(publicBubbles([line],['重庆话'])).toEqual([]);
   expect(parseBubbles([line],['a'],true,()=>true)).toEqual([]);
 }
});
