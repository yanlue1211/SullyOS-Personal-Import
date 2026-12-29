import React from 'react';
import {createRoot} from 'react-dom/client';
import MessageItem from '../../components/chat/MessageItem';
import {CHAT_TYPE_SAMPLES} from '../../utils/chatPreviewFixtures';
import {startsNewMessageGroup} from '../../utils/chatMessageGrouping';
import type {Message} from '../../types';
const query = new URLSearchParams(location.search);
const kind = query.get('card') || 'vr_card';
const style = query.get('style') || 'plain';
// Reproduce the three supplied themes' geometry without personal/remote image assets.
const geometry: Record<string,string> = {
 plain:'',
 dog:'.sully-bubble-user,.sully-bubble-ai{padding:6px 13px!important;margin-top:7px!important;margin-bottom:9px!important;z-index:1!important}.sully-bubble-ai::after{content:"";position:absolute;top:-41px;right:-30px;width:65px;height:65px;pointer-events:none;z-index:99}',
 yellow:'.sully-bubble-user,.sully-bubble-ai{padding:20px 32px!important;margin-top:7px!important;margin-bottom:17px!important;z-index:1!important}.sully-bubble-ai::after{content:"";position:absolute;right:-8px;bottom:-5px;width:24px;height:24px;transform:scale(.8333);pointer-events:none;z-index:99}',
 green:'.sully-bubble-user,.sully-bubble-ai{padding:5px 12px!important;margin-bottom:3px!important}.sully-bubble-ai::after{content:"";position:absolute;bottom:-7px;right:-6px;width:18px;height:18px;pointer-events:none;z-index:99}',
 large:'.inner-voice-chip{font-size:20px!important;padding:14px 12px!important}.sully-chat-message{margin-bottom:2px!important}',
};
const speech = {...CHAT_TYPE_SAMPLES.text,metadata:{innerVoice:{state:'准备休息',thoughts:'明天再聊',undercurrent:''}}, content:'晚安，明天见。'} as Message;
let card:Message;
if(kind==='recall') card={...CHAT_TYPE_SAMPLES.text,metadata:{chatRecall:{at:1,read:true,replied:false}}} as Message;
else if(kind==='phone_ai') card={...CHAT_TYPE_SAMPLES.phone_card,metadata:{phoneCard:{kind:'ai_claude',service:'claude',title:'说不出口',detail:'虚构的深度对话'}}} as Message;
else if(kind==='food') card={...CHAT_TYPE_SAMPLES.score_card,role:'system',metadata:{scoreCard:{type:'commerce_order',order:{id:'fixture',buyer:'char',recipient:'user',charName:'示例角色',userName:'示例用户',product:{kind:'meituan',title:'测试晚餐',shop:'示例餐厅',price:18,detail:'虚构订单'},quantity:1,createdAt:1,eta:2}}}} as Message;
else if(kind==='anyu_card') card={...CHAT_TYPE_SAMPLES.anyu_card,role:'system',content:'【安愈 · 居家休息】2026/12/29\n睡了一整晚。\n恢复 +3 个百分点'} as Message;
else if(kind==='moments_card') card={...CHAT_TYPE_SAMPLES.moments_card,role:'system',content:'[私人朋友圈活动记录 · 时间]\n【经历记录，示例】\n本人评论了这条朋友圈\n小雨：去看海。\n动态ID：test-post'} as Message;
else card=CHAT_TYPE_SAMPLES[kind as keyof typeof CHAT_TYPE_SAMPLES];
const messages=[speech,card,{...speech,role:'user',metadata:undefined},CHAT_TYPE_SAMPLES.emoji,card].map((m,i)=>({...m,id:100+i,timestamp:1000+i*1000})) as Message[];
const noop=()=>{};
createRoot(document.getElementById('root')!).render(<main className="sully-chat-root" style={{paddingTop:50,paddingBottom:30}}>
<style>{`.sully-bubble-user,.sully-bubble-ai{position:relative!important;overflow:visible!important;background:#fffdf0;border:1px solid #e3c778;border-radius:18px;font-size:13px;line-height:1.6}.sully-emoji-msg{width:96px!important;height:96px!important;object-fit:contain}`+geometry[style]}</style>
{messages.map((m,i)=><div key={m.id} data-test-message={i}><MessageItem msg={m} isFirstInGroup={startsNewMessageGroup(messages[i-1]??null,m)} isLastInGroup={startsNewMessageGroup(m,messages[i+1]??{role:'system',timestamp:999999})} activeTheme={{id:'fixture',name:'fixture',user:{},ai:{}} as any} charAvatar="" userAvatar="" charName="示例角色" onLongPress={noop} onReply={noop} onToggleSelect={noop} selectionMode={false} isSelected={false}/></div>)}
</main>);
