import { isSseResponseText, safeResponseJson } from '../safeApi';
// Personal assembler does not expose an upstream error-only SSE frame. Preserve the structured
// error for the festival classifier, without retaining error messages, or accepting partial streams.
export async function readFestivalResponse(response: Response) {
    const text = await response.text();
    if (isSseResponseText(text,response.headers.get('content-type'))) {
        let complete=false;
        for (const line of text.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            const raw=line.slice(5).trim();
            if (raw==='[DONE]') { complete=true; continue; }
            if (!raw) continue;
            let item:any;
            try { item=JSON.parse(raw); } catch { throw new Error('流式连接提前结束'); }
            if (item?.error) return {error:item.error};
            if (item?.type==='error') return {error:item};
            if (item?.choices?.some((choice:any)=>choice?.finish_reason)) complete=true;
        }
        if (!complete) throw new Error('流式连接提前结束');
    }
    return safeResponseJson(new Response(text,{status:response.status,headers:response.headers}));
}
