import {ActiveMsgStore} from '../../utils/activeMsgStore';
import {ActiveMsgClient} from '../../utils/activeMsgClient';
import {compareBundleVersions} from '../../utils/amsgBundleVersion';
import {DB} from '../../utils/db';
import type {Action,Actor,WishState} from './model';
const scope=(config:{workerUrl:string;userId:string})=>JSON.stringify([config.workerUrl.replace(/\/+$/,''),config.userId]);
export async function usesWishAuthority(state:WishState,action?:Action){const config=await ActiveMsgStore.getGlobalConfig();if(state.cloudLinked){if(state.cloudScope&&state.cloudScope!==scope(config))throw Error('星愿瓶仍连接着原Worker，已保留本机记录；不能自动将私密瓶转移到另一台Worker');return true;}if(config.enabled===false||!config.workerUrl||!config.workerBundleVersion||config.workerBundleVersion<'2026-12-03.1')return false;const char=await DB.getCharacter(state.charId);return (char?.activeMsg2Config?.enabled===true)&&(state.enabled||action?.action==='settings'&&action.enabled===true);}
export async function ensureWishActionSupported(state:WishState,action:Action){
 if(!(['rename','annotate'].includes(action.action)||action.action==='beautify'&&action.albumName!==undefined)||!await usesWishAuthority(state,action))return;
 const config=await ActiveMsgStore.getGlobalConfig(),version=compareBundleVersions(config.workerBundleVersion||'','2026-12-04.1');
 if(version===null||version<0)throw Error('请先在主动消息设置更新Worker，再保存改名或星旁小笺；原文和输入已保留');
}
export async function authoritativeMutation(state:WishState,actor:Actor,action:Action,id:string){if(!await usesWishAuthority(state,action))return null;await ensureWishActionSupported(state,action);const config=await ActiveMsgStore.getGlobalConfig();const reply=await ActiveMsgClient.starwishAuthority({charId:state.charId,actor,action,id,...(!state.cloudLinked?{seed:state}:{})});if(!reply.state||reply.state.charId!==state.charId)throw Error('云端星愿瓶角色归属不符，未覆盖本机存档');return {...reply,state:{...reply.state,cloudScope:scope(config)}};}

export async function readAuthoritativeWish(charId:string){const config=await ActiveMsgStore.getGlobalConfig();const reply=await ActiveMsgClient.starwishAuthority({charId});if(reply.state&&reply.state.charId!==charId)throw Error('云端星愿瓶角色归属不符，未覆盖本机存档');return {...reply,state:reply.state?{...reply.state,cloudScope:scope(config)}:null};}

export async function initializeAuthoritativeWish(state:WishState){const config=await ActiveMsgStore.getGlobalConfig();const reply=await ActiveMsgClient.starwishAuthority({charId:state.charId,seed:state});if(reply.state&&reply.state.charId!==state.charId)throw Error('云端星愿瓶角色归属不符，未覆盖本机存档');return {...reply,state:reply.state?{...reply.state,cloudScope:scope(config)}:null};}
