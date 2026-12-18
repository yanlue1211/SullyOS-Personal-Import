import {RELATION_FIELDS,fieldCategory,type Field,type Person,type Pair,type TextFields} from './model';
export type DisplayChar={id:string;name:string;avatar?:string};
export const modeCategory=(mode:number)=>mode===2?1:mode===3?2:0;
export const relationLabel=(field:Field,a:string,b:string)=>RELATION_FIELDS[field].replace(/\bA\b/g,a).replace(/\bB\b/g,b);
export function personAvatar(person:Person|undefined,characters:DisplayChar[]){return person?.avatar||person?.charIds.map(id=>characters.find(c=>c.id===id)?.avatar).find(Boolean)||'';}
export const inCategory=(pair:Pair,category:number)=>Object.entries(pair.fields).some(([f,v])=>fieldCategory(f as Field)===category&&v?.trim());

/** Compact read-only preview; legacy categories remain separately stored. */
export function fanSummary(values:TextFields):string {const parts=[values.fanRelation,values.fanInteraction,values.fanBackground,values.fanNotes].map(v=>v?.trim()).filter((v):v is string=>!!v);return [...new Set(parts)].join('\n')||values.fanGroups?.trim()||'';}
