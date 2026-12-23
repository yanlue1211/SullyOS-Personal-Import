import {isLocalDocumentKey} from './localDocumentKeys';

const labels = ['聊天草稿与翻译','外观与素材','彼方与日程','音乐','接口与连接设置','其他已登记设置','其他本地数据'] as const;
function category(key:string){
    if(!isLocalDocumentKey(key)) return 6;
    if(/^(chat_|groupchat_)/.test(key)) return 0;
    if(/theme|wallpaper|appearance|tama_|room_custom_assets|furniture|css_|photo-|style|camera/.test(key)) return 1;
    if(/^(vr_|world_|user_holidays)/.test(key)) return 2;
    if(/music|ace-step/.test(key)) return 3;
    if(/api|models|config|key|token|worker|proxy|mcp|qqBridge/i.test(key)) return 4;
    return 5;
}

/** UTF-16 估算包含键名和原文。不解析值，不返回键名、原文或角色标识。 */
export function localDocumentUsage(store:Pick<Storage,'key'|'getItem'|'length'>){
    const rows=labels.map(label=>({label,count:0,bytes:0}));
    const count=store.length;
    let bytes=0;
    const seen=new Set<string>();
    for(let i=0;i<count;i++){
        const key=store.key(i);
        if(key===null || seen.has(key)) throw new Error('数据有变化，请重试');
        seen.add(key);
        const value=store.getItem(key);
        if(value===null) throw new Error('数据有变化，请重试');
        const row=rows[category(key)];
        const size=(key.length+value.length)*2;
        row.bytes+=size;
        row.count++;
        bytes+=size;
    }
    if(store.length!==count) throw new Error('数据有变化，请重试');
    return {count,bytes,rows:rows.filter(r=>r.count).sort((a,b)=>b.bytes-a.bytes)};
}
