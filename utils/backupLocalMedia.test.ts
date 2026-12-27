import {it,expect} from 'vitest';
import {DB,openDB} from './db';
import {textRestoreScope} from './backupLocalMedia';

const image='data:image/png;base64,YQ==';
const photo={id:1,charId:'a',role:'user',timestamp:100,type:'image',content:image};
it('文字恢复替换指定范围，保留同一条消息图片、本机头像、模型及额外素材',async()=>{
 const db=await openDB();
 const tx=db.transaction(['characters','messages','assets'],'readwrite');
 tx.objectStore('characters').put({id:'a',name:'旧名',avatar:image,videoAvatar:{assetId:'local',format:'vrm'}});
 tx.objectStore('characters').put({id:'b',name:'移除'});
 for(const id of [1,2,3])tx.objectStore('messages').put({...photo,id});
 tx.objectStore('assets').put({id:'keep',data:image});
 await new Promise<void>((ok,fail)=>{tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error)});
 await DB.importFullData({collaborationBackupMode:'text_only',characters:[{id:'a',name:'新名',avatar:'',videoAvatar:{assetId:'old',format:'live2d'}}],assets:[],messages:[{...photo,content:''},{...photo,id:2,charId:'other',content:''}]} as any);
 expect(await DB.getRawStoreData('characters')).toEqual([expect.objectContaining({name:'新名',avatar:image,videoAvatar:{assetId:'local',format:'vrm'}})]);
 expect(await DB.getRawStoreData('messages')).toEqual([photo,{...photo,id:2,charId:'other',content:''}]);
 expect(await DB.getAsset('keep')).toBe(image);
});
it('媒体补包只填空位，排除夹带的角色正文、记录及不匹配的媒体',async()=>{
 const skipped:string[]=[];
 await DB.saveCharacter({id:'q',avatar:'',name:'本机',chatBackground:image} as any);
 await DB.importFullData({collaborationBackupMode:'media_only',characters:[],memoryNodes:[],mediaAssets:[{charId:'q',avatar:image,backgrounds:{chat:'blobref:old'}},{charId:'orphan',avatar:image}],messages:[{...photo,id:55}]} as any,{onUnmatchedMedia:(_,id)=>skipped.push(id)});
 expect((await DB.getRawStoreData('characters')).find((c:any)=>c.id==='q')).toMatchObject({name:'本机',avatar:image,chatBackground:image});
 expect(skipped).toEqual(['orphan','55']);
});
it('分别列出替换、移除以及聊天数量',()=>{
 expect(textRestoreScope([{id:'a',name:'甲'},{id:'b',name:'乙'}],[{id:'a',name:'甲'}],9,3)).toMatch(/替换角色：甲\n将移除角色：乙\n.*9.*3/);
});
