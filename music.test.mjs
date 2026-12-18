import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDraft, musicOperation, handleMusic } from './music.mjs';
const cookie = 'session=fake-test-only';
const env = { AUTH_TOKEN: 'x'.repeat(32) };
test('draft adds isolated nodes with exact lyric binding, no deletes or layout', () => {
  const d = buildDraft('123', '4', '测试歌词', '456', ['11','12','13','14']);
  assert.equal(d.upsert_nodes[1].generation_config.params.voice_id, '456');
  assert.equal(d.upsert_connections[0].mappings[0].target_key, 'prompt');
  assert.equal(d.upsert_contents[0].text, '测试歌词');
  assert.equal(d.layout, undefined);
  assert.deepEqual(d.delete_node_ids, []);
  assert.throws(() => buildDraft('https://evil', '4', 'x', '456', ['11','12','13','14']));
});
test('prepare reads revision and adds draft, never generates; generate is one explicit request', async () => {
  const calls = [];
  const mock = async (url, opts) => {
    const u = new URL(url); calls.push({u,opts});
    assert.equal(u.origin, 'https://www.haimian.com');
    assert.equal(u.searchParams.get('app_id'), '588628');
    assert.equal(opts.headers.Cookie, cookie);
    assert.equal(opts.redirect, 'manual');
    const data = u.pathname.endsWith('/get') ? { revision:'4' } : {revision:'5'};
    return Response.json({ status_code:0, data });
  };
  const d = await musicOperation('prepare', {canvasId:'123',voiceId:'456',lyrics:'测试'},cookie,mock);
  assert.equal(d.prepared.revision,'5'); assert.equal(calls.length,2);
  assert.ok(calls.every(c=>!c.u.pathname.includes('generation_tasks')));
  let attempts=0;
  await assert.rejects(musicOperation('generate',{...d.prepared,confirmSpend:true},cookie,async()=>{attempts++;throw Error('timeout')}));
  assert.equal(attempts,1);
  await assert.rejects(musicOperation('generate',{...d.prepared},cookie,mock),/invalid_input/);
});
test('status follows canvas output reference, not canvas status alone; download allows fixed media hosts', async () => {
  const paths=[];
  const mock=async(url)=>{const p=new URL(url).pathname;paths.push(p);return Response.json({status_code:0,data:p.includes('generation_tasks')?{task:{status:0,output_contents:[{ref:{ref_type:'song',song_task_id:'testTask'}}],deducted_credit:5}}:{status:2,payload:JSON.stringify({title:'测试',progress:100}),deducted_credit:5}})};
  const d=await musicOperation('status',{generationTaskId:'123'},cookie,mock);
  assert.equal(d.state,'complete');assert.equal(d.songTaskId,'testTask');assert.equal(paths.length,2);
  for(const url of ['https://evil.example/audio.mp3','https://haimianyinyue.com.evil.example/x','http://v3-swing.haimianyinyue.com/x'])
    await assert.rejects(musicOperation('download',{songTaskId:'testTask'},cookie,async()=>Response.json({status_code:0,data:{video_info:{origin_video_url:url}}})),/unsupported_media_url/);
  const media=await musicOperation('download',{songTaskId:'testTask'},cookie,async()=>Response.json({status_code:0,data:{video_info:{origin_video_url:'https://v3-swing.haimianyinyue.com/audio.mp3'}}}));
  assert.ok(media.mediaUrl.endsWith('audio.mp3'));
});
test('auth, origin, invalid input and business errors fail without leaking credentials', async()=>{
  let calls=0;const never=async()=>{calls++;throw Error(cookie)};
  const req=(body,headers={})=>new Request('https://probe.example/music/generate',{method:'POST',headers:{Authorization:'Bearer '+env.AUTH_TOKEN,'X-Haimian-Cookie':cookie,...headers},body:JSON.stringify(body)});
  assert.equal((await handleMusic(req({},{Authorization:'wrong'}),env,never)).status,401);
  assert.equal((await handleMusic(req({},{Origin:'https://evil.example'}),env,never)).status,403);
  assert.equal((await handleMusic(req({}),env,never)).status,400);assert.equal(calls,0);
  const r=await handleMusic(req({canvasId:'123',revision:'4',nodeId:'12',confirmSpend:true}),env,never);
  assert.equal(calls,1);assert.ok(!(await r.text()).includes(cookie));
  await assert.rejects(musicOperation('generate',{canvasId:'123',revision:'4',nodeId:'12',confirmSpend:true},cookie,async()=>Response.json({status_code:10,status_info:{status_msg:cookie}})),/upstream_business_error/);
});
test('original submits exactly one song without reference or canvas, with numeric voice ID', async()=>{
 let calls=0;
 const input={confirmSpend:true,voiceId:'456',lyrics:'[Verse]\n晚风轻轻吹过\n小狗跑向山坡',prompt:'轻快民谣',title:'测试',genre:'Folk'};
 const d=await musicOperation('original',input,cookie,async(url,opts)=>{
  calls++;assert.equal(new URL(url).pathname,'/jd/api/v1/generate/music');
  const body=JSON.parse(opts.body);assert.equal(body.voice_id,456);assert.equal(body.batch_size,1);
  assert.equal(body.source_item,undefined);assert.equal(body.canvas_id,undefined);
  assert.equal(body.genre,undefined);assert.equal(body.biz_type,0);assert.equal(body.is_original_prompt,true);assert.ok(body.prompt.includes('民谣'));return Response.json({status_code:0,data:{tasks:[{task_id:'originalTest'}],deducted_credit:5,total_balance:100}});
 });
 assert.equal(calls,1);assert.equal(d.songTaskId,'originalTest');
 await assert.rejects(musicOperation('original',{...input,confirmSpend:false},cookie,async()=>{throw Error('must not call')}),/invalid_input/);
 calls=0;await assert.rejects(musicOperation('original',input,cookie,async()=>{calls++;throw Error('timeout')}));assert.equal(calls,1);
});
test('original completion requires progress and vid; download uses generated vid array and never reference transcoding',async()=>{
 for(const status of [2,3]){
  const r=await musicOperation('original-status',{songTaskId:'originalTest'},cookie,async()=>Response.json({status_code:0,data:{status,payload:JSON.stringify({progress:100,vid:'vTest'})}}));
  assert.equal(r.state,'complete');
 }
 const incomplete=await musicOperation('original-status',{songTaskId:'originalTest'},cookie,async()=>Response.json({status_code:0,data:{status:2,payload:JSON.stringify({progress:90})}}));assert.equal(incomplete.state,'processing');
 const r=await musicOperation('original-download',{songTaskId:'originalTest'},cookie,async(url,opts)=>{
  if(new URL(url).pathname.includes('/generate/task/'))return Response.json({status_code:0,data:{status:2,payload:JSON.stringify({progress:100,vid:'vTest'})}});
  assert.equal(new URL(url).pathname,'/jd/api/v1/misc/download');assert.deepEqual(JSON.parse(opts.body),{task_id:'originalTest'});
  return Response.json({status_code:0,data:{video_info:{origin_video_url:'https://v3-swing.haimianyinyue.com/final.wav',transcoding_video_url:'https://v3-swing.haimianyinyue.com/original.mp3'}}});
 });assert.ok(r.mediaUrl.endsWith('final.wav'));
});

test('personal app preflight succeeds; foreign origins still denied',async()=>{
 const req=origin=>new Request('https://probe.example/music/original',{method:'OPTIONS',headers:{Origin:origin}});
 const r=await handleMusic(req('https://yanlue1211.github.io'),env);assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://yanlue1211.github.io');assert.ok(r.headers.get('Access-Control-Allow-Headers').includes('Content-Type'));
 assert.equal((await handleMusic(req('https://evil.example'),env)).status,403);
});
test('custom production prompt is sent unchanged without appended preset',async()=>{
 await musicOperation('original',{confirmSpend:true,voiceId:'123',lyrics:'测试歌词',prompt:'爵士与民谣融合',title:'测试',genre:'Custom'},cookie,async(url,opts)=>{assert.equal(JSON.parse(opts.body).prompt,'爵士与民谣融合');return Response.json({status_code:0,data:{tasks:[{task_id:'fakeTask'}]}})});
});

test('original file refreshes URL and streams audio without CDN credentials',async()=>{
 const {musicOperation}=await import('./music.mjs');const calls=[];
 const r=await musicOperation('original-file',{songTaskId:'test-task'},'private-cookie',async(url,opts)=>{
  calls.push([url,opts]);
  if(url.includes('/generate/task/')) return Response.json({status_code:0,data:{status:2,payload:JSON.stringify({vid:'v',progress:100})}});
  if(url.includes('/misc/download'))return Response.json({status_code:0,data:{video_info:{origin_video_url:'https://audio.haimianyinyue.com/song?signature=test'}}});
  assert.equal(opts.headers.Cookie,undefined);assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.headers.Referer,'https://www.haimian.com/');return new Response('ID3audio',{headers:{'Content-Type':'audio/mpeg'}});
 });
 assert.equal(await r.text(),'ID3audio');assert.equal(calls.length,2);
});
test('one clipped reference uses import ID, existing voice, and exactly one spend',async()=>{
 const b=Buffer.alloc(96044);b.write('RIFF');b.write('WAVEfmt ',8);b.write('data',36);
 for(const [i,v] of [[4,b.length-8],[16,16],[24,48000],[40,b.length-44]])b.writeUInt32LE(v,i);
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt16LE(16,34);
 const input={audioBase64:b.toString('base64'),confirmSpend:true,confirmUpload:true,lyrics:'测试',voiceId:'42',title:'测试',genre:'Custom',prompt:'无伴奏清唱'};
 let calls=0,generated=0,ready=false;
 const io=async(url,o)=>{
  calls++;
  const u=new URL(url),ok=data=>Response.json({status_code:0,data});
  if(u.hostname!=='www.haimian.com')assert.equal(o.headers.Cookie,undefined);
  if(u.pathname.endsWith('get_auth_token'))return ok({access_key:'fake',secret_key:'fake',auth_token:'fake'});
  if(u.searchParams.get('Action')==='ApplyUploadInner')return Response.json({Result:{InnerUploadAddress:{UploadNodes:[{SessionKey:'session',UploadHost:'tos-test.snssdk.com',StoreInfos:[{StoreUri:'test/audio',Auth:'fake'}]}]}}});
  if(u.hostname==='tos-test.snssdk.com')return Response.json({code:2000});
  if(u.searchParams.get('Action')==='CommitUploadInner')return Response.json({Result:{Results:[{Vid:'video'}]}});
  const body=JSON.parse(o.body);
  if(u.pathname.endsWith('/by_vid')){
   assert.equal(body.source_type,6);assert.equal(body.vid,'video');return ok({item:{import_task_status:ready?2:1,import_id:'import1',duration:1}});
  }
  assert.ok(u.pathname.endsWith('/generate/music'));
  assert.deepEqual(body.source_item,[{item:{item_id:'import1',item_type:4}}]);assert.equal(body.voice_id,42);assert.equal(body.biz_type,7);
  generated++;return ok({tasks:[{task_id:'one'}]});
 };
 const run=(patch={})=>musicOperation('reference-sing',{...input,...patch},cookie,io);
 await assert.rejects(run({confirmSpend:false}));await assert.rejects(run({confirmUpload:false}));await assert.rejects(run({audioBase64:Buffer.alloc(1000).toString('base64')}));assert.equal(calls,0);
 await assert.rejects(run(),/upstream_invalid_response/);assert.equal(generated,0);
 ready=true;assert.equal((await run()).songTaskId,'one');assert.equal(generated,1);
});
test('binary five minute WAV reaches upload, overflow and missing confirmation do not',async()=>{
 let calls=0;
 async function send(seconds,confirmSpend=true){
  const wav=Buffer.alloc(44+96000*seconds);wav.write('RIFF');wav.write('WAVEfmt ',8);wav.write('data',36);
  for(const [i,v] of [[4,wav.length-8],[16,16],[24,48000],[40,wav.length-44]])wav.writeUInt32LE(v,i);
  wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt16LE(16,34);
  const meta=Buffer.from(JSON.stringify({lyrics:'歌',voiceId:'42',prompt:'翻唱',genre:'Custom',title:'歌',confirmSpend,confirmUpload:true}));
  const len=Buffer.alloc(4);len.writeUInt32BE(meta.length);
  const body=Buffer.concat([len,meta,wav]);
  return handleMusic(new Request('https://example.org/music/reference-sing',{method:'POST',headers:{Authorization:'Bearer '+env.AUTH_TOKEN,'X-Haimian-Cookie':cookie,'Content-Type':'application/octet-stream','Content-Length':String(body.length)},body}),env,async()=>{calls++;return Response.json({status_code:0,data:{}})});
 }
 await send(301);await send(31,false);assert.equal(calls,0);
 await send(300);assert.equal(calls,1);
});

test('original file assembles contiguous CDN ranges instead of playing half a song',async()=>{
 const ranges=[];
 const response=await musicOperation('original-file',{songTaskId:'test-task'},cookie,async(url,o)=>{
  if(url.includes('/generate/task/'))return Response.json({status_code:0,data:{status:2,payload:JSON.stringify({vid:'v',progress:100})}});
  if(url.includes('/misc/download'))return Response.json({status_code:0,data:{video_info:{origin_video_url:'https://audio.haimianyinyue.com/song'}}});
  ranges.push(o.headers.Range);
  const second=!!o.headers.Range;
  return new Response(second?'tail':'ID3a',{status:206,headers:{'Content-Type':'audio/mpeg','Content-Range':second?'bytes 4-7/8':'bytes 0-3/8','Content-Length':'4'}});
 });
 assert.equal(response.headers.get('X-Music-File-Bytes'),'8');
 assert.equal(await response.text(),'ID3atail');assert.deepEqual(ranges,[undefined,'bytes=4-']);
});
test('original file rejects premature EOF and discontinuous CDN ranges',async()=>{
 for(const badRange of [false,true]){
  const response=await musicOperation('original-file',{songTaskId:'test-task'},cookie,async(url,o)=>{
   if(url.includes('/generate/task/'))return Response.json({status_code:0,data:{status:2,payload:JSON.stringify({vid:'v',progress:100})}});
   if(url.includes('/misc/download'))return Response.json({status_code:0,data:{video_info:{origin_video_url:'https://audio.haimianyinyue.com/song'}}});
   if(!badRange)return new Response('ID3a',{headers:{'Content-Type':'audio/mpeg','Content-Length':'8'}});
   return new Response('ID3a',{status:206,headers:{'Content-Type':'audio/mpeg','Content-Range':o.headers.Range?'bytes 5-8/9':'bytes 0-3/8'}});
  });
  await assert.rejects(response.arrayBuffer());
 }
});

test('old tasks recover the exact original even when progress disappeared, never submit',async()=>{
 for(const lost of [true,false]){
  const calls=[];
  const mock=async(url,opts)=>{
   const p=new URL(url).pathname;calls.push(p);
   if(p.endsWith('/generate/task/old'))return lost?new Response('',{status:404}):Response.json({status_code:0,data:{status:2,payload:'{}'}});
   assert.equal(p,'/jd/api/v1/misc/download');
   assert.deepEqual(JSON.parse(opts.body),{task_id:'old'});
   return Response.json({status_code:0,data:{video_info:{origin_video_url:'https://audio.haimianyinyue.com/song'}}});
  };
  assert.equal((await musicOperation('original-status',{songTaskId:'old',recover:true},cookie,mock)).state,'complete');
  calls.length=0;
  assert.match((await musicOperation('original-download',{songTaskId:'old'},cookie,mock)).mediaUrl,/song$/);
  assert.deepEqual(calls,['/jd/api/v1/misc/download']);
 }
});
test('recovery refuses reference audio, missing originals and foreign URLs',async()=>{
 for(const origin_video_url of [undefined,'https://example.org/song']){
  await assert.rejects(musicOperation('original-download',{songTaskId:'old'},cookie,async()=>Response.json({status_code:0,data:{video_info:{origin_video_url,transcoding_video_url:'https://audio.haimianyinyue.com/ref'}}})),/unsupported_media_url/);
 }
});
