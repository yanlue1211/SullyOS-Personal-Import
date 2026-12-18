export const WISH_OPEN='starwish-open';
let pending:{charId:string;bottleId:string}|null=null;
export function requestWishOpen(charId:string,bottleId:string){pending={charId,bottleId};window.dispatchEvent(new CustomEvent(WISH_OPEN,{detail:{charId,bottleId}}));}
export function peekWishOpen(){return pending;}
export function consumeWishOpen(charId:string){if(pending?.charId!==charId)return null;const value=pending;pending=null;return value;}
