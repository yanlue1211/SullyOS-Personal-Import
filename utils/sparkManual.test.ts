import {it,expect} from 'vitest';
import {DB} from './db';
import {sparkCandidates,deleteReviewedSparkPosts} from './sparkManual';
it('手动预览保留本人、旧数据和收藏；提交复查并保留并发变化及新帖',async()=>{
 const item=(id:string,patch={})=>({id,timestamp:100,authorType:'stranger',title:id,...patch} as any);
 const rows=[item('user-post-old'),item('owner',{authorType:'user'}),item('legacy',{authorType:undefined}),item('star',{isCollected:true}),item('old'),item('changed'),item('new',{timestamp:Date.now()})];
 expect(sparkCandidates(rows,0,0)).toEqual([]);
 const preview=sparkCandidates(rows,30,0);
 expect(preview.map(p=>p.id)).toEqual(['old','changed']);
 expect(sparkCandidates(rows,0,1)).toEqual(preview);
 for(const p of rows) await DB.saveSocialPost(p);
 await DB.saveSocialPost(item('changed',{isCollected:true}));
 await DB.saveSocialPost(item('extra'));
 expect(await deleteReviewedSparkPosts(preview)).toEqual(['old']);
 expect((await DB.getSocialPosts()).map(p=>p.id)).toEqual(expect.arrayContaining(['changed','extra','owner','new','legacy','star']));
});
