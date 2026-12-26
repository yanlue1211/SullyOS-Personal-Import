import { encodeMonoWav } from '../features/personal/chatMedia/recording';
import { ChatPrompts } from './chatPrompts';
import type { Message } from '../types';
import { describe, it, expect } from 'vitest';
import { virtualMedia, parseVirtualMedia } from '../features/personal/chatMedia/format';
import { ChatParser } from './chatParser';
describe('personal chat media', () => {
  it('preserves descriptions through the assistant sanitizer', () => {
    const content = virtualMedia('图片', '窗边的一只白色小狗');
    expect(parseVirtualMedia(ChatParser.sanitize(content))).toEqual({ kind: '图片', description: '窗边的一只白色小狗' });
  });
  it('treats standalone assistant media as visible content', () => {
    expect(ChatParser.hasDisplayContent('[[虚拟图片:窗边的白色小狗]]')).toBe(true);
    expect(ChatParser.hasDisplayContent('[[虚拟视频:小狗跑过草地]]')).toBe(true);
    expect(ChatParser.hasDisplayContent('[[MUSIC_ACTION:add]]')).toBe(false);
  });
  it('does not turn ordinary text into media', () => {
    expect(parseVirtualMedia('我想发张图片')).toBeNull();
    expect(parseVirtualMedia('[[虚拟图片: ]]')).toBeNull();
  });
  it('keeps multiline virtual media in a single bubble', () => {
    const content = virtualMedia('视频', '走到窗边\n抬头看月亮');
    expect(ChatParser.chunkText(`给你看看\n${content}\n好看吗`)).toEqual(['给你看看', content, '好看吗']);
  });
});

it('encodes valid mono PCM WAV with bounded samples', async () => {
  const blob = encodeMonoWav(new Float32Array([-2, 0, 2]), 16000);
  const bytes = new DataView(await blob.arrayBuffer());
  expect(blob.type).toBe('audio/wav');
  expect(blob.size).toBe(50);
  expect(bytes.getUint32(24, true)).toBe(16000);
  expect(bytes.getInt16(44, true)).toBe(-32768);
  expect(bytes.getInt16(48, true)).toBe(32767);
});
it('never sends a recording storage reference as text to the dialogue model', () => {
  const message: Message = { id: 1, charId: 'a', role: 'user', type: 'audio', content: 'blobref:b_private', timestamp: Date.now(), metadata: { audioDescription: '你好，语气轻快' } };
  const { apiMessages } = ChatPrompts.buildMessageHistory([message], 100, { id: 'a' } as any, {} as any, []);
  expect(JSON.stringify(apiMessages)).toContain('你好，语气轻快');
  expect(JSON.stringify(apiMessages)).not.toContain('blobref:');
});

it('space manager cleans a recognized current video and a selected Moments photo without changing their text',async()=>{
  const {DB,openDB}=await import('./db');
  const {putImageBlob,getBlobForRef}=await import('./blobRef');
  const {inventory,selectable}=await import('./spaceFiles');
  const {releaseSelected}=await import('./spaceReview');
  const {MOMENTS_STORE}=await import('../features/moments/schema');
  const {idbResult,transactionDone}=await import('../features/workroom/schema');
  const char={id:'cleanup-a',name:'A',contextRangeMode:'manual',contextLimit:50} as any;
  await DB.saveCharacter(char);
  const originalRef=await putImageBlob(new Blob(['movie'],{type:'video/webm'}));
  const video={kind:'video',name:'1.webm',inPerson:false,originalRef,frames:[],
    understanding:{visual:'猫在窗台',audioStatus:'separate',audio:'风声'}};
  const solo=await putImageBlob(new Blob(['solo'],{type:'video/webm'}));
  const frame=await putImageBlob(new Blob(['frame'],{type:'image/png'}));
  const second=await DB.saveMessage({charId:char.id,role:'user',type:'text',content:'抽帧',
    metadata:{realMedia:{...video,understanding:undefined,originalRef:solo,frames:[{image:frame,timeSeconds:0}]},visionDescription:'窗外下雪'}});
  const id=await DB.saveMessage({charId:char.id,role:'user',type:'text',content:'片段',metadata:{realMedia:video}});
  const pending=await DB.saveMessage({charId:char.id,role:'user',type:'text',content:'等待',
    metadata:{realMedia:{...video,understanding:undefined,originalRef:await putImageBlob(new Blob(['pending'],{type:'video/webm'})),frames:[{timeSeconds:1,image:originalRef}]},visionPending:true}});
  const ref=await putImageBlob(new Blob(['picture'],{type:'image/png'}));
  const post={id:'p-clean',kind:'post',owner:'user',revision:1,at:Date.now(),text:'周末',comments:[{text:'好看'}],
    media:[{kind:'image',virtual:false,ref,description:'夕阳',frames:[{image:ref,timeSeconds:0}]}]};
  const db=await openDB(),tx=db.transaction(MOMENTS_STORE,'readwrite');
  const done=transactionDone(tx);tx.objectStore(MOMENTS_STORE).put(post);await done;
  const {scanArchivedMedia}=await import('../features/experience/cleanup');
  expect((await scanArchivedMedia(char.id)).rows).toHaveLength(0);
  expect((await scanArchivedMedia(char.id,undefined,true)).rows.map(r=>r.id)).toEqual([second,id]);
  const items=await inventory('图片与视频',[char],new AbortController().signal,()=>{});
  const chosen=items.filter(selectable).map(p=>p.entry!);
  expect(chosen.some(e=>e.archive?.id===pending)).toBe(false);
  const picked=chosen.filter(e=>e.archive?.id===second||e.archive?.id===id||e.moment?.id===post.id);
  expect(picked).toHaveLength(3);
  await releaseSelected(picked,()=>{});
  expect(await getBlobForRef(solo)).toBeNull();
  expect(await getBlobForRef(frame)).toBeNull();
  expect((await DB.getMessageById(second))?.content).toContain('窗外下雪');
  const message=await DB.getMessageById(id);
  expect(message?.metadata?.realMedia).toBeUndefined();
  expect(message?.content).toContain('猫在窗台');
  expect(message?.content).toContain('风声');
  expect(message?.content).toContain('片段');
  expect(await getBlobForRef(originalRef)).not.toBeNull(); // still referenced by pending message
  const restored=await idbResult<any>(db.transaction(MOMENTS_STORE).objectStore(MOMENTS_STORE).get(post.id));
  expect(restored).toMatchObject({text:'周末',comments:post.comments,media:[{cleared:true,description:'夕阳'}]});
  expect(restored.media[0].ref).toBeUndefined();
  expect(await getBlobForRef(ref)).toBeNull();
});
