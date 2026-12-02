/** November author #925 slot validation, without preset bindings or automatic saves. */
import type {APIConfig, DialogueApiConfig} from '../types';
import {normalizeApiBaseUrl, normalizeApiCredential, normalizeApiModel} from './apiConfigNormalize';
import {pickDialogueApi, resolveDialogueApi} from './characterApi';
export function isBlankAuxiliaryApi(slot?:Partial<DialogueApiConfig>|null):boolean {
 return !normalizeApiBaseUrl(slot?.baseUrl)&&!normalizeApiCredential(slot?.apiKey)&&!normalizeApiModel(slot?.model);
}
export function isValidHttpApiUrl(raw:string):boolean {
 try {const u=new URL(raw);return (u.protocol==='http:'||u.protocol==='https:')&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}
}
export type AuxiliaryApiValidation={kind:'blank'}|{kind:'valid';normalized:DialogueApiConfig}|{kind:'incomplete';message:string};
export function validateAuxiliaryApiDraft(slot?:Partial<DialogueApiConfig>|null):AuxiliaryApiValidation {
 if(isBlankAuxiliaryApi(slot))return{kind:'blank'};
 const baseUrl=normalizeApiBaseUrl(slot?.baseUrl),model=normalizeApiModel(slot?.model);
 if(!baseUrl)return{kind:'incomplete',message:'还缺：API 地址'};
 if(!isValidHttpApiUrl(baseUrl))return{kind:'incomplete',message:'API 地址需为有效的 HTTP / HTTPS 地址'};
 if(!model)return{kind:'incomplete',message:'还缺：模型名称'};
 return{kind:'valid',normalized:pickDialogueApi({...slot,baseUrl,apiKey:normalizeApiCredential(slot?.apiKey),model})};
}
/** Only an intentionally empty ordinary slot follows main; partial old slots stay isolated. */
export function resolveAuxiliaryApi(slot:Partial<DialogueApiConfig>|null|undefined,main:APIConfig):APIConfig {
 if(isBlankAuxiliaryApi(slot))return main;
 return resolveDialogueApi(main,undefined,{...slot,baseUrl:slot?.baseUrl||'',apiKey:slot?.apiKey||'',model:slot?.model||''});
}
export function isRunnableAuxiliaryApi(api?:Partial<DialogueApiConfig>|null):boolean {
 return !!api&&isValidHttpApiUrl(normalizeApiBaseUrl(api.baseUrl))&&!!normalizeApiModel(api.model);
}
export function auxiliaryApiHeaders(api:Partial<DialogueApiConfig>):Record<string,string>{
 const key=normalizeApiCredential(api.apiKey);
 return{'Content-Type':'application/json',...(key?{Authorization:`Bearer ${key}`}:{})};
}
