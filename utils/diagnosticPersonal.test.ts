import {expect,it} from 'vitest';
import {buildHttpErrorSystemLog,buildFetchFailureSystemLog,describeConsoleErrorArgs,isSilentHttpStatusError} from './networkFailureDiagnosis';
import {buildIdentityErrorAdvice,identifyNetworkRequestSource,serializeSystemLogsExport} from './networkRequestSource';
import {selfCheck} from './errorSelfCheck';
it('retains personal purpose attribution and never exports inline credentials or base64 data',()=>{
 const log=buildHttpErrorSystemLog({url:'https://audio.test/v1/chat/completions',method:'POST',status:401,body:{model:'voice-model'},explicitMeta:{appName:'音迹',purpose:'重新分析'},responseText:'{"error":"invalid key sk-0123456789abcdef0123456789abcdef"}'});
 expect(log.context?.appName).toBe('音迹'); expect(log.context?.purpose).toBe('重新分析');
 const exported=serializeSystemLogsExport([{...log,detail:(log.detail||'')+'\nBearer abcdefghijklmnopqrstuvwxyz\ndata:audio/wav;base64,YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo='}]);
 expect(exported).not.toContain('sk-0123456789abcdef0123456789abcdef');
 expect(exported).not.toContain('abcdefghijklmnopqrstuvwxyz');
 expect(exported).not.toContain('YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=');
 expect(JSON.parse(exported).build).toBeDefined();
});
it('preserves background and streamed interruption evidence instead of blaming every failure on credentials',()=>{
 const background=buildFetchFailureSystemLog({url:'https://personal.worker.test/client-state',method:'PUT',error:new TypeError('Failed to fetch'),durationMs:100,startedAtPerf:0,backgroundedDuringRequest:true,explicitMeta:{appName:'主动消息 2.0',purpose:'云端状态同步'}}).log;
 expect(background.context?.backgroundedDuringRequest).toBe(true);
 expect(background.advice?.action).toContain('前台');
 const stream=buildFetchFailureSystemLog({url:'https://model.test/v1/chat/completions',error:new TypeError('network interrupted'),startedAtPerf:0,responseHeadersReceived:{status:200,headersMs:5,contentType:'text/event-stream'}}).log;
 expect(stream.context?.failureKind).toBe('stream-interrupted');
 expect(stream.detail).toContain('响应头');
});
it('keeps passive errors available without silencing explicit music work or instant dialogue',()=>{
 const id=identifyNetworkRequestSource({url:'https://example.test/netease/song/url',method:'POST'});
 expect(isSilentHttpStatusError({status:500,identity:{...id,category:'music'},ambientMeta:{appName:'聊天'}})).toBe(true);
 expect(isSilentHttpStatusError({status:500,identity:{...id,category:'music'},ambientMeta:{appName:'音乐'}})).toBe(false);
 expect(isSilentHttpStatusError({status:500,identity:{...id,category:'amsg2',operation:'POST /instant-chat'}})).toBe(false);
});
it('formats explicit wrapped media errors and leaves existing user-facing SYSTEM ERROR protocol untouched',()=>{
 const result=describeConsoleErrorArgs([{messageId:'private-message-id',error:new Error('音频解码失败')}]);
 expect(result.message).toContain('音频解码失败');
 expect(result.message).not.toContain('private-message-id');
 expect(describeConsoleErrorArgs([{draft:{message:'私聊正文'}}]).message).not.toContain('私聊正文');
 expect(selfCheck({id:'e',timestamp:1,type:'system',source:'海绵',message:'生成失败',advice:{title:'海绵生成失败',action:'检查音乐设置'}})).toEqual({title:'海绵生成失败',action:'检查音乐设置'});
});

it('prioritizes authentication and permission advice even for personal services without a known model route',()=>{
 const identity=identifyNetworkRequestSource({url:'https://audio.test/v1/chat/completions',explicitMeta:{appName:'音迹'}});
 expect(buildIdentityErrorAdvice({identity,status:401})?.action).toContain('认证凭据');
 expect(buildIdentityErrorAdvice({identity,status:403})?.action).toContain('访问权限');
 expect(buildIdentityErrorAdvice({identity,status:429})?.action).toContain('额度');
});
