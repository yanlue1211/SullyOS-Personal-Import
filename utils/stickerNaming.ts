import type { Emoji } from '../types';
import { prepareStickerVisionImage } from './stickerVisionImage';
import { resolveRefToDataUrl } from './blobRef';
import { safeFetchJson, extractContent } from './safeApi';

export function parseStickerNames(text: string, count: number) {
    const result = new Map<number,string>();
    const data = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
    if (!Array.isArray(data)) throw Error('未返回名称列表');
    const seen = new Set<number>();
    for (const row of data) {
        const id = row?.id;
        if (!Number.isInteger(id) || id < 1 || id > count) continue;
        if (seen.has(id)) { result.delete(id); continue; }
        seen.add(id);
        const name = typeof row.name === 'string' ? row.name.trim() : '';
        if (name && name.length <= 30 && !/[\r\n\[\]<>]/.test(name)) result.set(id,name);
    }
    if (!result.size) throw Error('没有可用的名称，请手动命名');
    return result;
}

export async function suggestStickerNames(rows: Emoji[], api: {baseUrl:string;apiKey:string;model:string}, signal:AbortSignal) {
    if (!rows.length || rows.length>10) throw Error('每次请选择 1 到 10 张表情');
    if (!api.baseUrl?.trim() || !api.model?.trim()) throw Error('请先配置识图或对话模型');
    const content: any[] = [{type:'text', text:'为下面每张聊天表情起一个方便搜索的中文短名，通常 2 到 5 个字。根据动作、神态或图中文字命名，让不同的表情容易区分。每张图片前有编号，按各自编号返回 JSON 数组，例如 [{"id":1,"name":"猫猫探头"}]。只返回编号和名称。'}];
    for (const [i,row] of rows.entries()) {
        signal.throwIfAborted();
        const source = await prepareStickerVisionImage(row.url);
        if (!source) throw Error('第 '+(i+1)+' 张图片无法读取，请取消勾选后重试');
        const url = await resolveRefToDataUrl(source);
        if (!/^(data:image\/|https?:\/\/)/i.test(url)) throw Error('图片不可用');
        content.push({type:'text',text:String(i+1)}, {type:'image_url',image_url:{url}});
    }
    signal.throwIfAborted();
    const response=await safeFetchJson(api.baseUrl.trim().replace(/\/+$/,'')+'/chat/completions',{
        method:'POST',signal,headers:{'Content-Type':'application/json',...(api.apiKey?.trim()?{Authorization:'Bearer '+api.apiKey.trim()}:{})},
        body:JSON.stringify({model:api.model.trim(),messages:[{role:'user',content}],max_tokens:800,stream:false})
    },0,60000,{appName:'表情库',purpose:'手动看图起名'});
    return parseStickerNames(extractContent(response),rows.length);
}
