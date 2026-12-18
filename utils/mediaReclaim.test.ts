import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DB, openDB } from './db';
import { scanArchivedMedia, clearArchivedMedia } from '../features/experience/cleanup';
import { saveGalleryImageContentFavorite } from './contentFavorites';
import { transactionDone } from '../features/workroom/schema';
import { setReliableMemoryPalaceHighWaterMark } from './memoryPalace/highWaterMark';
import { tryAcquireMaintenanceLock, releaseMaintenanceLock } from './maintenanceLock';

let index = 0;
async function media(type = 'image/png', hours = 96) {
  const id = 'b_' + (Date.now() - hours * 3600000).toString(36) + '_' + (++index).toString(36) + '_123456';
  await DB.putBlobAsset(id, new Blob(['abcd'], { type }));
  return { id, url: 'blobref:' + id, exists: async () => !!(await DB.getBlobAsset(id)) };
}
const photo = (url: string, id = 'g', charId = 'A') => ({ url, id, charId, timestamp: 1 });
async function chat(url: string) {
  const charId = 'A';
  await DB.saveCharacter({ id: charId, name: 'A' } as any);
  const id = await DB.saveMessage({
    charId,
    role: 'user',
    type: 'image',
    content: url,
    metadata: { visionDescription: '原图文字' },
  });
  await setReliableMemoryPalaceHighWaterMark(charId, id);
  await DB.saveCharacter({
    id: charId,
    name: 'A',
    hideBeforeMessageId: id + 1,
    contextRangeMode: 'adaptive',
    contextFollowsMemoryPalaceHwm: true,
    contextRangePolicyVersion: 1,
  } as any);
  return id;
}
beforeEach(async () => {
  localStorage.clear();
  const db = await openDB(),
    tx = db.transaction(Array.from(db.objectStoreNames), 'readwrite');
  for (const name of Array.from(tx.objectStoreNames)) tx.objectStore(name).clear();
  await transactionDone(tx);
});
afterEach(() => {
  vi.restoreAllMocks();
  releaseMaintenanceLock();
});
it.each([true, false])('last reference wins, gallery first %s', async (first) => {
  const f = await media(),
    id = await chat(f.url);
  await DB.saveGalleryImage(photo(f.url));
  const remove = () => DB.deleteGalleryImage('g');
  const clean = async () => clearArchivedMedia(await scanArchivedMedia());
  await (first ? remove() : clean());
  expect(await f.exists()).toBe(true);
  await (first ? clean() : remove());
  expect(await f.exists()).toBe(false);
  expect((await DB.getMessageById(id))?.content).toContain('原图文字');
});
it('batch and whole album preserve other owners, favorites and unrelated orphans', async () => {
  const a = await media(),
    b = await media(),
    c = await media(),
    d = await media();
  for (const row of [photo(a.url, 'a'), photo(b.url, 'b'), photo(c.url, 'c'), photo(a.url, 'other', 'B')])
    await DB.saveGalleryImage(row);
  await saveGalleryImageContentFavorite(photo(b.url, 'b'), 'A');
  await DB.deleteGalleryImages((await DB.getGalleryImages('A')).map((p) => p.id));
  expect(await Promise.all([a.exists(), b.exists(), c.exists(), d.exists()])).toEqual([true, true, false, true]);
  await DB.deleteGalleryImage('other');
  expect(await a.exists()).toBe(false);
  await clearArchivedMedia(await scanArchivedMedia());
  expect(await b.exists()).toBe(true);
});
it('zero attachments, global preview only, new references and unconfirmed files survive', async () => {
  const old = await media('video/mp4'),
    late = await media(),
    fresh = await media('image/png', 1),
    voice = await media('audio/webm');
  await DB.putBlobAsset('img_unknown', new Blob(['x'], { type: 'image/png' }));
  expect((await scanArchivedMedia('A')).orphans).toEqual([]);
  const plan = await scanArchivedMedia();
  expect(plan.rows).toHaveLength(0);
  expect(plan.orphans).toHaveLength(2);
  const created = await media();
  await DB.saveAssetRaw('new-ref', { theme: late.url });
  const r = await clearArchivedMedia(plan);
  expect(r).toMatchObject({ recovered: 1, freedBytes: 4, retainedFiles: 1 });
  expect(
    await Promise.all([old.exists(), late.exists(), fresh.exists(), voice.exists(), created.exists()]),
  ).toEqual([false, true, true, true, true]);
  expect(await DB.getBlobAsset('img_unknown')).toBeTruthy();
  expect((await clearArchivedMedia(plan)).recovered).toBe(0);
});
it('protects personal stores, keys, partial tokens, serialized and nested references', async () => {
  const db = await openDB();
  for (const name of [
    'yiyu_records',
    'moments_records',
    'workroom_drafts',
    'story_theater_presets',
    'pixel_home_assets',
  ]) {
    const f = await media(),
      tx = db.transaction(name, 'readwrite');
    tx.objectStore(name).put({ id: name, media: new Map([['a', f.url]]) });
    await transactionDone(tx);
  }
  const f = await media(),
    g = await media(),
    h = await media();
  localStorage.setItem('test', JSON.stringify({ v: f.url + 'suffix' }));
  localStorage.setItem(g.url, 'x');
  await DB.saveAssetRaw('escaped', { src: encodeURIComponent(h.url) });
  expect((await scanArchivedMedia()).orphans).toHaveLength(0);
});
it('retains files on maintenance contention, cursor errors and failed deletions', async () => {
  const a = await media(),
    b = await media();
  await DB.saveGalleryImage(photo(a.url));
  expect(tryAcquireMaintenanceLock('test')).toBe(true);
  await DB.deleteGalleryImage('g');
  releaseMaintenanceLock();
  expect(await a.exists()).toBe(true);
  const preview = await scanArchivedMedia();
  const old = IDBObjectStore.prototype.openCursor;
  const spy = vi.spyOn(IDBObjectStore.prototype, 'openCursor').mockImplementation(function (
    this: IDBObjectStore,
    ...args: any[]
  ) {
    if (this.name === 'yiyu_records') throw Error('read failed');
    return old.apply(this, args as any);
  });
  await expect(clearArchivedMedia(preview)).rejects.toThrow('read failed');
  spy.mockRestore();
  const del = IDBObjectStore.prototype.delete;
  let i = 0;
  vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
    if (this.name === 'blob_assets' && ++i === 2) throw Error('write failed');
    return del.call(this, key);
  });
  await expect(clearArchivedMedia(preview)).rejects.toThrow('write failed');
  expect(await a.exists()).toBe(true);
  expect(await b.exists()).toBe(true);
});
it('protects a reference that exists only in a secondary snapshot database', async () => {
  const f = await media();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('SullyOS_MediaTest');
    r.onupgradeneeded = () => r.result.createObjectStore('snapshots');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const tx = db.transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put({ avatar: f.url }, 'snap');
  await transactionDone(tx);
  db.close();
  try {
    expect((await scanArchivedMedia()).orphans).toEqual([]);
  } finally {
    indexedDB.deleteDatabase(db.name);
  }
});
it('aborts the sweep if localStorage gains a reference mid-delete', async () => {
  const a = await media(),
    b = await media(),
    plan = await scanArchivedMedia();
  await expect(
    clearArchivedMedia(plan, (label) => {
      if (label.startsWith('正在回收媒体')) localStorage.setItem('wallpaper', a.url);
    }),
  ).rejects.toThrow('引用已变化');
  expect(await a.exists()).toBe(true);
  expect(await b.exists()).toBe(true);
});
it('retains a fresh gallery file and never attaches a late favorite to a removed photo', async () => {
  const f = await media('image/jpeg', 2),
    row = photo(f.url);
  await DB.saveGalleryImage(row);
  await DB.deleteGalleryImage(row.id);
  expect(await f.exists()).toBe(true);
  await expect(saveGalleryImageContentFavorite(row, 'A')).rejects.toThrow('相册照片已变化');
});
it('gallery deletion still commits if reference checks fail, and orphan scans cannot proceed blindly', async () => {
  const f = await media();
  await DB.saveGalleryImage(photo(f.url));
  vi.spyOn(indexedDB, 'databases').mockRejectedValue(Error('unreadable database'));
  await DB.deleteGalleryImage('g');
  expect(await DB.getGalleryImages('A')).toHaveLength(0);
  expect(await f.exists()).toBe(true);
  await expect(scanArchivedMedia()).rejects.toThrow('unreadable database');
});
it('new album reference committed before the sweep pins the file', async () => {
  const f = await media(),
    plan = await scanArchivedMedia();
  const db = await openDB(),
    tx = db.transaction('gallery', 'readwrite');
  tx.objectStore('gallery').put(photo(f.url));
  const [result] = await Promise.all([clearArchivedMedia(plan), transactionDone(tx)]);
  expect(result.recovered).toBe(0);
  expect(await f.exists()).toBe(true);
});

it('reads nested text and escaped JSON while reclaiming only the unused file', async () => {
  const a = await media(),
    b = await media(),
    c = await media();
  await DB.saveAssetRaw('text-asset', {
    notes: [new Blob(['hello ' + a.url], { type: 'text/plain;charset=utf-8' })],
  });
  const json = JSON.stringify({ cover: b.url }).replace('blobref:', String.raw`\u0062lobref\u003a`);
  await DB.putBlobAsset('custom-json', new Blob([json], { type: 'application/json' }));
  const plan = await scanArchivedMedia();
  expect(plan.unreadable).toBe(0);
  expect(plan.orphans?.map((f) => f.id)).toEqual([c.id]);
  expect((await clearArchivedMedia(plan)).recovered).toBe(1);
  expect(await a.exists()).toBe(true);
  expect(await b.exists()).toBe(true);
  expect(await DB.getBlobAsset('custom-json')).toBeTruthy();
});
it('unrelated text allows real detach and late text references protect original files', async () => {
  const f = await media(),
    other = await media();
  await chat(f.url);
  await DB.saveAssetRaw('other-text', new Blob(['这是一份普通文本'], { type: 'text/plain' }));
  const plan = await scanArchivedMedia();
  await DB.saveAssetRaw('css', { style: new Blob(['url(' + other.url + ')'], { type: 'text/css' }) });
  expect(await clearArchivedMedia(plan)).toMatchObject({ cleared: 1, recovered: 0, unreadable: 0 });
  expect(await f.exists()).toBe(false);
  expect(await other.exists()).toBe(true);
});
it('invalid text defers physical reclamation without blocking attachment previews', async () => {
  const f = await media(),
    other = await media();
  const id = await chat(f.url);
  await DB.saveAssetRaw('bad-text', new Blob([new Uint8Array([255, 254, 255])], { type: 'text/plain' }));
  const plan = await scanArchivedMedia();
  expect(plan.rows.map((r) => r.id)).toContain(id);
  expect(plan.unreadable).toBe(1);
  expect(plan.issue).toContain('text/plain');
  expect(plan.orphans).toEqual([]);
  expect((await clearArchivedMedia(plan)).unreadable).toBe(1);
  expect(await f.exists()).toBe(true);
  expect(await other.exists()).toBe(true);
});

it('distinguishes binary Office documents from XML and checks UTF-16 references', async () => {
  const live = await media(), svg = await media(), orphan = await media();
  await DB.saveAssetRaw('doc', new Blob([new Uint8Array([80,75,0,255])], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }));
  await DB.saveAssetRaw('txt', new Blob([new Uint16Array([65279,...Array.from(live.url, c => c.charCodeAt(0))])], {type:'text/plain'}));
  await DB.saveAssetRaw('svg', new Blob([svg.url], {type:'image/svg+xml'}));
  const plan = await scanArchivedMedia();
  expect(plan.unreadable).toBe(0);
  expect(plan.orphans?.map(f => f.id)).toEqual([orphan.id]);
  await clearArchivedMedia(plan);
  expect(await live.exists()).toBe(true);
  expect(await svg.exists()).toBe(true);
  expect(await orphan.exists()).toBe(false);
});

it('keeps raw and escaped refs in malformed JSON without blocking other reclamation', async () => {
  const a = await media(), b = await media(), free = await media();
  const raw = '{"img":"' + a.url + '", "alt":"' + b.url.replace('blobref:', String.raw`\u0062lobref\u003a`) + '"';
  await DB.saveAssetRaw('unclosed', new Blob([raw], {type:'application/json'}));
  const plan = await scanArchivedMedia();
  expect(plan.unreadable).toBe(0);
  expect(plan.orphans?.map(f => f.id)).toEqual([free.id]);
  await clearArchivedMedia(plan);
  expect(await free.exists()).toBe(false);
  expect(await a.exists()).toBe(true);
  expect(await b.exists()).toBe(true);
  expect(await (await DB.getAssetRaw('unclosed')).text()).toBe(raw);
});

async function storeMoments(...rows: any[]) {
  const tx = (await openDB()).transaction('moments_records', 'readwrite');
  for (const row of rows) tx.objectStore('moments_records').put(row);
  await transactionDone(tx);
}
function moment(id: string, ref: string, frame = ref) {
  return {id,kind:'post',owner:'user',name:'我',theme:'',visibility:{mode:'all',ids:[]},at:10,revision:1,text:'保留配文',likes:[{authorId:'A',name:'A'}],
    comments:[],media:[{kind:frame===ref?'image':'video',virtual:false,description:'海边',ref,frames:[{image:frame,timeSeconds:0}]}]};
}
it('detaches recognized moments and seen frames, keeps descriptions and album owners', async () => {
  const v = await media('video/mp4',1), frame = await media(), img = await media();
  const p = moment('post:v',v.url,frame.url), q = moment('post:i',img.url);
  await DB.saveGalleryImage(photo(img.url));
  await DB.saveAsset('moments_media:'+frame.url,'海边');
  await storeMoments(p,q,{id:'seen:A:post:v',kind:'seen',owner:'A',postId:p.id,at:12,projection:{...p,likes:[]},reaction:'开心'});
  expect((await scanArchivedMedia('A')).moments).toEqual([]);
  const plan = await scanArchivedMedia();
  expect(plan.moments).toHaveLength(2);
  expect((await clearArchivedMedia(plan)).momentCount).toBe(2);
  expect(await Promise.all([v.exists(),frame.exists(),img.exists()])).toEqual([false,false,true]);
  const {validMedia,emptyConfig}=await import('../features/moments/schema');
  const rows = (await DB.getStoreRowsPage('moments_records',null,10)).rows as any[];
  const {validateMomentsBackup}=await import('../features/moments/backup');
  expect(validateMomentsBackup([emptyConfig(),...rows])).toHaveLength(4);
  for (const row of rows) {
    const post=row.projection || row;
    expect(validMedia(post.media)).toBe(true);
    expect(post.media[0]).toMatchObject({cleared:true,description:'海边',virtual:false});
    expect(post.media[0].ref).toBeUndefined();
    expect(post.media[0].frames).toBeUndefined();
    expect(post.text).toBe('保留配文');
    expect(post.likes).toEqual(row.projection?[]:p.likes);
  }
  expect((await scanArchivedMedia()).moments).toEqual([]);
});
it('skips unrecognized, virtual, newly favorited, edited and unconfirmed posts', async () => {
  const a=await media(), b=await media(), c=await media(), d=await media();
  const blank=moment('post:c',c.url), edit=moment('post:b',b.url);
  blank.media[0].description=' ';
  await storeMoments(moment('post:a',a.url),edit,blank,{...blank,id:'post:virtual',media:[{kind:'image',virtual:true,description:'虚拟'}]});
  const plan=await scanArchivedMedia();
  expect(plan.moments).toHaveLength(2);
  await DB.saveGalleryImage(photo(a.url));
  await saveGalleryImageContentFavorite(photo(a.url),'A');
  await storeMoments({...edit,revision:2},moment('post:d',d.url));
  expect((await clearArchivedMedia(plan)).momentCount).toBe(0);
  expect(await Promise.all([a.exists(),b.exists(),c.exists(),d.exists()])).toEqual([true,true,true,true]);
  expect((await scanArchivedMedia()).moments?.map(t=>t.id)).toEqual(['post:b','post:d']);
});

it('preserves archived card content through export and deduplicates gallery and nested references', async () => {
  const a=await media(), b=await media();
  await DB.saveGalleryImage(photo(a.url));
  const post=moment('post:a',a.url);
  const id=await DB.saveMessage({charId:'A',role:'system',type:'moments_card',content:'原有见闻',
    metadata:{momentsActivityParts:[{postId:post.id,post,text:'保留配文'}]}});
  const share={version:1,postId:'s',authorId:'user',authorName:'U',sharedAt:1,text:'正文',
    comments:[],originalComments:[],imagesEnabled:true,imageCount:1,imageRefs:[b.url]};
  const shared=await DB.saveMessage({charId:'A',role:'user',type:'friend_feed_share_card',content:'分享',
    metadata:{friendFeedShare:share,visionDescription:'海边日落',visionRecognizedAt:1}});
  await chat(b.url);
  const plan=await scanArchivedMedia();
  expect(plan.bytes).toBe(4);
  expect(plan.protectedBytes).toBe(4);
  expect(plan.orphans).toEqual([]);
  expect(await clearArchivedMedia(plan)).toMatchObject({cleared:3,releasedFiles:1,freedBytes:4});
  expect(await a.exists()).toBe(true);
  expect(await b.exists()).toBe(false);
  const exported=await DB.exportFullData();
  await DB.importFullData(exported as any);
  const rows=await DB.getMessagesByCharId('A',true);
  const card=rows.find(m=>m.id===id)!;
  expect(card.content).toBe('原有见闻');
  expect(card.metadata?.momentsActivityParts[0].post.media[0]).toMatchObject({cleared:true,description:'海边'});
  const msg=rows.find(m=>m.id===shared)!;
  expect(msg.metadata?.friendFeedShare).toEqual({...share,imageRefs:[],localImagesCleared:true});
  const {formatMessageForPrompt}=await import('./messageFormat');
  expect(formatMessageForPrompt(msg,'A','U')).toContain('海边日落');
  expect((await scanArchivedMedia()).rows).toHaveLength(0);
});
it('allows archived native images and partial shares while protecting pending and newly favorited cards',async()=>{
  const a=await media();
  await DB.saveMessage({charId:'A',role:'user',type:'image',content:a.url});
  const share={version:1,imagesEnabled:true,imageCount:1,imageRefs:[a.url]};
  const save=(s:any)=>DB.saveMessage({charId:'A',role:'user',type:'friend_feed_share_card',content:'分享',
    metadata:{friendFeedShare:s,visionDescription:'晚霞',visionRecognizedAt:1}});
  await DB.saveMessage({charId:'A',role:'user',type:'image',content:a.url,metadata:{visionPending:true}});
  await DB.saveMessage({charId:'A',role:'user',type:'friend_feed_share_card',content:'分享',metadata:{friendFeedShare:{...share,warning:'缺图',imageCount:9}}});
  const id=await save(share);
  await chat(a.url);
  const plan=await scanArchivedMedia();
  expect(plan.rows).toHaveLength(4);
  expect(plan.bytes).toBe(0);
  await DB.saveAssetRaw('content_favorites_index_v1',{items:[{kind:'chat',messageId:id}]});
  expect((await clearArchivedMedia(plan)).skipped).toBe(1);
  expect(await a.exists()).toBe(true);
});

it.each(['intact','changed','collected'])('space manager only frees the checked orphan with a verified copy: %s',async mode=>{
 const {scanSpace,releaseSelected}=await import('./spaceReview');
 const first=await media(),second=await media(),only=await media('video/mp4');
 await DB.saveGalleryImage(photo(first.url));
 const id=await chat(first.url);
 const rows=await scanSpace(()=>{});
 const selected=rows.filter(r=>r.image);
 expect(selected.map(r=>r.image?.id)).toEqual([second.id]);
 if(mode==='changed')await DB.putBlobAsset(first.id,new Blob(['efgh'],{type:'image/png'}));
 if(mode==='collected')await DB.saveGalleryImage(photo(second.url,'new'));
 expect(await releaseSelected(selected,()=>{})).toBe(mode==='intact'?4:0);
 expect(await only.exists()).toBe(true);
 expect(await first.exists()).toBe(true);
 expect(await second.exists()).toBe(mode!=='intact');
 expect((await DB.getMessageById(id))?.metadata?.visionDescription).toBe('原图文字');
});
