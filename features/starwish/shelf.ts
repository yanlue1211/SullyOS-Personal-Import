import {canWrite,visible,type Bottle} from './model';
export type BottleArea='shared'|'private'|'pending'|'finished';
/** Presentation only: never change the lifecycle or grant new permissions. */
export function bottleArea(b:Bottle):BottleArea|null{
 if(!visible(b,'user'))return null;
 if(canWrite(b,'user'))return b.kind==='shared'?'shared':'private';
 // A full, unsent gift still needs its existing send action.
 if(b.kind==='gift'&&!b.giftedAt)return b.archivedAt?'finished':'pending';
 return b.stars.some(s=>!s.openedAt)?'pending':'finished';
}
export function bottleOrigin(b:Bottle):'shared'|'sent'|'received'{
 return b.kind==='shared'?'shared':b.owner==='user'?'sent':'received';
}
