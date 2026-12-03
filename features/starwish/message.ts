import type {Message} from '../../types';
import type {Outcome} from './model';
/** Model projection: user-private reading stays explicitly unknown to the character, including memory extraction. */
export function wishMessageText(msg:Message):string {
 const event=msg.metadata?.wishEvent as Outcome|undefined;
 if(event?.privateRead)return `【角色知情边界】以下是User的私下拆阅记录，不代表你已经得知User拆开了星星。除非User主动提及、分享，或你实际查看瓶子发现拆阅状态，不要表现为已知；记忆提取不可将私下拆阅写为你的已知经历。你可以回忆自己写过的原文。\n${msg.content}`;
 return msg.content;
}
