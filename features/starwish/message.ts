import type {Message} from '../../types';
import type {Outcome, Actor} from './model';
import {appendPaperColors,paperColorLine} from './paperColor';
/** Project verified reading receipts into the character's perspective without rewriting stored cards or paper text. */
export function wishMessageText(msg:Message):string {
 const event=msg.metadata?.wishEvent as (Outcome & {actor?:Actor})|undefined;
 const content=event?.actor==='char'||event?.actor==='user'?appendPaperColors(msg.content,event.stars):msg.content;
 if(event?.privateRead)return `【角色知情边界】以下是User的私下拆阅记录，不代表你已经得知User拆开了星星。除非User主动提及、分享，或你实际查看瓶子发现拆阅状态，不要表现为已知；记忆提取不可将私下拆阅写为你的已知经历。你可以回忆自己写过的原文。\n${content}`;
 // Only an actual Char-open receipt may assert that you have read the paper. Never infer it from dialogue or an ambiguous old card.
 if(event?.action==='open'&&event.actor==='char'&&event.privateRead!==true&&event.stars?.length&&event.stars.every(s=>s.author==='user')){
  const papers=event.stars.map(s=>[ `「${s.text}」`, paperColorLine(s.color), `写于${new Date(s.writtenAt).toLocaleString('zh-CN')}` ].filter(Boolean).join('\n')).join('\n\n');
  const counts=event.stats?`\n瓶内共${event.stats.total}颗，已拆${event.stats.opened}颗，未拆${event.stats.unopened}颗。`:'';
  return `【星愿瓶·拆阅记录】「${event.title}」\n你拆开并读完了User写下的${event.stars.length}颗纸星星。\n\n纸条原文：\n${papers}${counts}`;
 }
 return content;
}
