// JSON itself stays strict. Only repair unescaped quotes inside known voice attributes.
export function repairVoiceJson(raw:string) {
  return raw.replace(/<[语語]音[^<>\r\n]{0,120}>/gu, tag =>
    tag.replace(/(\s(?:dialect|emotion)\s*=\s*)"([\u4e00-\u9fff]{1,7}话|happy|sad|angry|fearful|disgusted|surprised|calm|fluent)"/gi, "$1'$2'"));
}

export type GroupSpeaker = {id:string; name:string; dialects?:readonly string[]};
export function groupDialectRules(actors:GroupSpeaker[]) {
  const enabled=actors.filter(c=>c.dialects?.length);
  if(!enabled.length)return '';
  return "\n可选方言语音，仅限以下成员本人，按 ID 区分："+enabled.map(c=>
    c.name+"("+c.id+")："+c.dialects!.join("、")).join("；")+
    "。平时正常聊天，合适时才发。独立一个气泡，格式 <语音 dialect='"+enabled[0].dialects![0]+"'>方言口语台词</语音>，按本人可用方言替换，属性只用单引号。一条一种口音，只写台词，不配动作、表演标签或情绪属性。";
}

// Cloud public bubbles permit just one complete speech element, never nested markup.
export function dialectBubble(content:string) {
  const match=/^<[语語]音\s+dialect\s*=\s*(["']?)([\u4e00-\u9fff]{1,7}话)\1\s*>([^<>【】\[\]{}\r\n]+)<\/[语語]音>$/u.exec(
    content.trim().replace(/[“”]/g,'"').replace(/[‘’]/g,"'"));
  if(!match || !match[3].trim())return;
  return {language:match[2],speech:match[3].trim()};
}
