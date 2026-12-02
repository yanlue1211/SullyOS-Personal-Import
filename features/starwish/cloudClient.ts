import {ActiveMsgClient} from '../../utils/activeMsgClient';
import {ActiveMsgStore} from '../../utils/activeMsgStore';
import {perform,readState} from './storage';
import {WISH_JOURNAL,type CloudWishOp} from './cloud';
export async function applyCloudWishResult(payload:unknown):Promise<boolean>{const p=payload as {charId?:string;op?:CloudWishOp};if(typeof p?.charId!=='string'||p.op?.charId!==p.charId||!p.op?.id||!Number.isFinite(p.op.at))return true;try{await perform(p.charId,'char',p.op.action,p.op.id,p.op.at);return true;}catch{return false;}}
export async function collectCloudWish(charId:string){const config=await ActiveMsgStore.getGlobalConfig();if(!config.workerUrl||!config.workerBundleVersion||config.workerBundleVersion<'2026-12-03')return;const state=await readState(charId);if(!state.enabled)return;const raw=await ActiveMsgClient.readClientStateValue(`amsg:char:${charId}`,WISH_JOURNAL);if(!raw)return;const log=JSON.parse(raw) as CloudWishOp[];for(const op of log)if(!await applyCloudWishResult({charId,op}))throw Error('有一条后台星愿瓶操作尚未同步，原记录已保留，请稍后再试');}
