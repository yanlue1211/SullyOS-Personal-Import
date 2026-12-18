import {ActiveMsgClient} from '../../utils/activeMsgClient';
import {ActiveMsgStore} from '../../utils/activeMsgStore';
import {commitAuthorityState,readState} from './storage';
import {readAuthoritativeWish,usesWishAuthority,initializeAuthoritativeWish} from './cloudTransport';
import {type CloudWishOp} from './cloud';
export async function applyCloudWishResult(payload:unknown):Promise<boolean>{const p=payload as {charId?:string;op?:CloudWishOp};if(typeof p?.charId!=='string'||p.op?.charId!==p.charId)return true;try{await usesWishAuthority(await readState(p.charId));const current=await readAuthoritativeWish(p.charId);if(!current.state)return false;await commitAuthorityState(current.state);return true;}catch{return false;}}
export async function collectCloudWish(charId:string){const config=await ActiveMsgStore.getGlobalConfig();const state=await readState(charId);if(!state.cloudLinked)return;if(config.enabled===false)return;await usesWishAuthority(state);const current=await readAuthoritativeWish(charId);if(current.state)await commitAuthorityState(current.state);}

export async function prepareCloudWish(charId:string){const config=await ActiveMsgStore.getGlobalConfig();if(config.enabled===false||!config.workerBundleVersion||config.workerBundleVersion<'2026-12-03.1')return;const state=await readState(charId);if(!state.enabled||state.cloudLinked||!await usesWishAuthority(state))return;const central=await initializeAuthoritativeWish(state);if(central.state)await commitAuthorityState(central.state);}
