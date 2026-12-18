// Personal edition has one local database. Never persist grants in the backup.
export const SESSION_SPACE_ID='personal';
export const rawSpaceStorage=(()=>{try{return globalThis.localStorage??null}catch{return null}})();
export const createSpaceStorage=(storage:Storage,_id:string)=>storage;
