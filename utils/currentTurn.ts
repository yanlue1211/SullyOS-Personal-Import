type TurnMessage = {role:string;content:any;name?:string};
export const TURN_BOUNDARY = '【本轮输入】';
const boundary = '以上是背景资料、生成要求与已发生的对话。历史中角色的回复已经发出，不要重演或再次回答已回应的问题。以下才是本轮待处理的输入。';

// Select by source object identity before depth injection. Examples and depth
// entries can themselves have user/assistant roles and identical text.
export function pendingInputs<T extends TurnMessage>(history:T[]):T[]{
    const inputs:T[]=[];
    for(let i=history.length-1;i>=0;i--){
        const m=history[i];
        if(m.role==='assistant'||m.role==='tool') break;
        if(m.role==='user' && m.name!=='sully_history_context') inputs.unshift(m);
    }
    return inputs;
}

export function anchorCurrentTurn<T extends TurnMessage>(messages:T[],inputs:T[]):T[]{
    const selected=new Set(inputs);
    if(!selected.size || inputs.some(m=>m.role!=='user'||!messages.includes(m)) ||
       messages.some(m=>(m as any).tool_calls||m.role==='tool'))return messages;
    const rest=messages.filter(m=>!selected.has(m));
    const first=inputs[0];
    const content=Array.isArray(first.content)
        ? [{type:'text',text:TURN_BOUNDARY},...first.content]
        : TURN_BOUNDARY+'\n'+first.content;
    return [...rest,{role:'system',content:boundary} as T,{...first,content},...inputs.slice(1)];
}

// Only structural labels, never arbitrary provider fields, text, names or URLs.
export function wireTurnSummary(raw:unknown):string|undefined{
    if(typeof raw!=='string')return;
    try {
        const body=JSON.parse(raw);
        if(!Array.isArray(body.messages))return;
        const roles:Record<string,string>={system:'系统',developer:'说明',assistant:'角色',user:'用户',tool:'工具'};
        const rows=body.messages.slice(-10).map((m:any)=>{
            const role=Object.hasOwn(roles,m.role)?roles[m.role]:'其他';
            const parts=Array.isArray(m.content)?m.content:[{text:m.content}];
            const tags=parts.map((p:any)=>{
                const t=typeof p?.text==='string'?p.text:'';
                if(t.startsWith(TURN_BOUNDARY))return '本轮';
                if(t.startsWith('<system-reminder>'))return '系统注释';
                if(['image','image_url'].includes(p?.type))return '图';
                if(['tool_use','tool_result'].includes(p?.type))return '工具';
                if(m.name==='sully_live_context')return '实时';
                if(m.name==='sully_history_context')return '历史';
                return '文';
            });
            const tail=tags.slice(-6);
            return role+'['+(tags.length>6?'…'+(tags.includes('本轮')&&!tail.includes('本轮')?'含本轮·':''):'')+tail.join('·')+']';
        });
        return (Array.isArray(body.system)?'Anthropic 原生':'OpenAI 兼容')+' · 共 '+body.messages.length+' 条 · 尾部 '+rows.join(' → ');
    }catch{return;}
}
