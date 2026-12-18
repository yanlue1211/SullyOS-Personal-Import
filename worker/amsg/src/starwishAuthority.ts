import {readWishCipher,writeWishCipher} from './starwishChunkStorage';
import {deriveUserEncryptionKey,decryptFromStorage,encryptForStorage} from '@rei-standard/amsg-server/cloudflare';
import {applyAuthoritativeWish,type WishAuthority,type WishAuthorityReply} from '../../../features/starwish/authority';
import type {WishState,Actor,Action} from '../../../features/starwish/model';
import {constantTimeEqual,readMaybeGzippedBody} from './instantChat';
export interface WishAuthorityArgs{userId:string;charId:string;actor?:Actor;action?:Action;id?:string;at?:number;seed?:WishState}
interface WishEnv{AMSG_MASTER_KEY:string;AMSG_SERVER_TOKEN?:string;INSTANT_TICK?:any}
export async function withWishStorage(ctx:any,env:WishEnv,args:WishAuthorityArgs):Promise<WishAuthorityReply>{
 if(typeof args.userId!=='string'||!args.userId||typeof args.charId!=='string'||!args.charId||args.charId.length>200)throw Error('星愿瓶身份无效');
 const outcome=await ctx.blockConcurrencyWhile(async()=>{try{const key=await deriveUserEncryptionKey(args.userId,env.AMSG_MASTER_KEY);const read=async():Promise<WishState|null>=>{const raw=await readWishCipher(ctx.storage);return raw?JSON.parse(await decryptFromStorage(raw,key)):null;};
 if(!args.action){const current=await read();if(current)return {state:current};if(args.seed){if(args.seed.charId!==args.charId||args.seed.version!==1||!Array.isArray(args.seed.bottles)||args.seed.bottles.some(b=>b.charId!==args.charId)||!args.seed.operations)throw Error('星愿瓶初始存档无效');await writeWishCipher(ctx.storage,await encryptForStorage(JSON.stringify(args.seed),key));return {state:args.seed};}return {state:null};}
 if(!args.id||!Number.isFinite(args.at)||!['user','char'].includes(args.actor||''))throw Error('星愿瓶动作身份无效');
 return applyAuthoritativeWish({read,write:async(state)=>{await writeWishCipher(ctx.storage,await encryptForStorage(JSON.stringify(state),key));}},args.charId,args.actor!,args.action,args.id,args.at!,args.seed);
 }catch(e){return {failure:e instanceof Error?e.message:'星愿瓶操作未提交'};} });
 if('failure' in outcome)throw Error(outcome.failure);return outcome;
}
export function wishAuthority(env:WishEnv,userId:string,charId:string):WishAuthority|null{if(!env.INSTANT_TICK)return null;const stub=env.INSTANT_TICK.get(env.INSTANT_TICK.idFromName('starwish:'+JSON.stringify([userId,charId])));return {initialize:(seed)=>stub.wish({userId,charId,seed}),read:async()=>((await stub.wish({userId,charId})) as WishAuthorityReply).state,apply:(actor,action,id,at,seed)=>stub.wish({userId,charId,actor,action,id,at,seed})};}
export async function handleWishAuthority(request:Request,env:WishEnv,json:(status:number,body:unknown)=>Response){
 if(request.method!=='POST')return json(405,{success:false,error:{message:'POST required'}});
 const token=env.AMSG_SERVER_TOKEN?.trim();if(!token||!await constantTimeEqual(request.headers.get('X-Client-Token')||'',token))return json(401,{success:false,error:{message:'星愿瓶云端操作需要有效共享密钥'}});
 if(!env.INSTANT_TICK)return json(503,{success:false,error:{message:'请先配置主动消息2.0的Durable Object绑定'}});
 try{const raw=await readMaybeGzippedBody(request);if(new TextEncoder().encode(raw).length>4500000)throw Error('星愿瓶同步内容过大，原文未改动');const data=JSON.parse(raw);const userId=request.headers.get('X-User-Id')||'';const authority=wishAuthority(env,userId,data.charId);if(!authority||!userId)throw Error('云端身份缺失');const reply=data.action?await authority.apply(data.actor==='char'?'char':'user',data.action,data.id,Date.now(),data.seed):data.seed?await authority.initialize!(data.seed):{state:await authority.read()};return json(200,{success:true,data:reply});}catch(e){return json(409,{success:false,error:{message:e instanceof Error?e.message:'星愿瓶操作未提交'}});}
}
