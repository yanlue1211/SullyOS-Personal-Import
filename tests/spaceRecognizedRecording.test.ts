import {describe,it,expect} from 'vitest';
import {detachRecognized,recognizedRecording} from '../utils/spaceAudio';
import {readOnlyReason} from '../utils/spaceFiles';

const r={id:1,role:'user' as const,charId:'c',timestamp:1,ref:'blobref:a',duration:3,bytes:5,description:'',transcript:'早上好',analysis:'轻声'};
const m={...r,type:'audio',content:r.ref,metadata:{audioTranscript:r.transcript,audioAnalysis:r.analysis,duration:3}};
describe('空间管家录音',()=>{
 it('只移除附件，保留识别、时长和消息身份',()=>{
  expect(detachRecognized(m,r)).toEqual({...m,content:'[用户录音已清理]',metadata:{...m.metadata,audioCleared:true}});
 });
 it('保留旧版内联录音识别描述',()=>{
  const ref='data:audio/wav;base64,YQ==';
  const legacy={...r,ref,description:'旧识别',transcript:'',analysis:'旧识别'};
  expect(detachRecognized({...m,content:ref,metadata:{audioDescription:'旧识别'}},legacy)?.metadata.audioDescription).toBe('旧识别');
 });
 it('跳过尚未识别、变更、收藏和角色录音',()=>{
  expect(recognizedRecording({...r,analysis:' ',transcript:''})).toBe(false);
  for(const change of [{role:'assistant'},{content:'blobref:b'},{timestamp:2},{metadata:{...m.metadata,favorite:true}},{metadata:{...m.metadata,audioTranscript:'改过'}}]){
   expect(detachRecognized({...m,...change},r)).toBeUndefined();
  }
 });
 it('展示实际限制',()=>{
  const p:any={source:{store:'messages',storyArchived:false}};
  expect(readOnlyReason(p)).toContain('剧情未归档');
  expect(readOnlyReason({...p,protected:true})).toContain('收藏');
  expect(readOnlyReason({...p,pair:{}})).toContain('相册');
  expect(readOnlyReason({...p,entry:{group:'图片与视频'}})).toContain('无相同副本');
 });
});
