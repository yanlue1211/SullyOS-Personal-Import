import {buildThinkingChainPrompt} from './thinkingChainPrompt';
import {MINIMAL_THINKING_PROMPT} from './chatPromptPreferences';

export function isReasoningDecline(text:unknown) {
  return typeof text==='string' && /^\s*\[Request declined\]/i.test(text) && /REASONING_EXTRACTION/i.test(text);
}

// Preserve the native signed tool exchange. A compatibility field containing
// plain reasoning isn't a signature or part of the conversation.
export function scheduleContinuation(messages:any[],model:string,charName:string,userName?:string) {
  if(!/opus[\s._:/-]*(?:5[\s._-]?5|五点五)|5[._-]5[\s._:/-]*opus/i.test(model))return messages;
  const prompt=buildThinkingChainPrompt(charName,userName?.trim()||'用户');
  return messages.map(message=>{
    if(message.role==='assistant' && message.tool_calls?.length){
      const {reasoning_content,reasoning,...turn}=message;
      return turn;
    }
    if(message.role!=='system'||typeof message.content!=='string')return message;
    const content=message.content.replace(prompt,'').replace(MINIMAL_THINKING_PROMPT,'');
    return content===message.content?message:{...message,content};
  });
}
