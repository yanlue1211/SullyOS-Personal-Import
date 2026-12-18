import type {CharacterProfile} from '../types';

export type EmotionSettings = NonNullable<CharacterProfile['emotionConfig']>;
export function emotionPatch(c:CharacterProfile,owner:string,settings:EmotionSettings){
    return {
        ...(c.id===owner ? {emotionIndependent:true} : {}),
        emotionConfig:{
            enabled:c.id===owner ? settings.enabled : !!c.emotionConfig?.enabled,
            ...(settings.api?.baseUrl ? {api:settings.api} : {}),
        },
    };
}

// Start from the current database row. A deleted owner invalidates the entire operation.
export function persistEmotionSettings(db:IDBDatabase,owner:string,settings:EmotionSettings){
    return new Promise<Set<string>>((resolve,reject)=>{
        const tx=db.transaction('characters','readwrite');
        const store=tx.objectStore('characters');
        const ids=new Set<string>();
        tx.oncomplete=()=>resolve(ids);
        tx.onabort=()=>reject(tx.error);
        const exists=store.getKey(owner);
        exists.onsuccess=()=>{
            if(exists.result===undefined)return;
            const rows=store.openCursor();
            rows.onsuccess=()=>{
                const cursor=rows.result;
                if(!cursor)return;
                const char=cursor.value;
                ids.add(char.id);
                cursor.update({...char,...emotionPatch(char,owner,settings)});
                cursor.continue();
            };
        };
    });
}
