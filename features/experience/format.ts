import type {VideoUnderstanding} from '../../utils/videoUnderstanding';
export interface RealMedia {understanding?:VideoUnderstanding;kind:'image'|'video';originalRef:string;frames:Array<{timeSeconds:number;image:string}>;name:string;inPerson:boolean}
export function mediaText(media:RealMedia):string{if(media.kind==='video'&&media.understanding){const u=media.understanding;return `【真实视频】${media.name}。\n完整视频理解：${u.visual}\n${u.audioStatus==='included'?'本次视频理解已包含音轨，不重复请求音频。':u.audioStatus==='separate'?'音轨理解：'+u.audio:u.audioNote||'声音未识别，不认定无声。'}`;}return media.kind==='image'?(media.inPerson?'【现场实拍】用户提供了发送时所处环境的真实照片，以可见内容为当时的现场线索，之后的变化以新信息为准；不推测画面外的事。':'【真实图片】用户发送了一张真实照片。'):`【真实视频】${media.name}。已截取 ${media.frames.length} 帧，时间点：${media.frames.map(f=>f.timeSeconds.toFixed(1)+'秒').join('、')}。仅据这些可见画面理解，不假装听到声音或看到未截取片段。`;}
export function readRealMedia(value:any):RealMedia|undefined{
 if(!value||!['image','video'].includes(value.kind)||typeof value.originalRef!=='string'||!value.originalRef.startsWith('blobref:')||typeof value.name!=='string'||value.name.length>150||typeof value.inPerson!=='boolean'||!Array.isArray(value.frames)||(!value.frames.length&&!validVideoUnderstanding(value.understanding))||value.frames.length>6)return;
 if(value.frames.some((f:any)=>typeof f.image!=='string'||!f.image.startsWith('blobref:')||!Number.isFinite(f.timeSeconds)||f.timeSeconds<0))return;
 if(value.understanding!==undefined&&(value.kind!=='video'||!validVideoUnderstanding(value.understanding)))return;
 return value;
}

export function realMediaContent(message:{content:string;metadata?:any},useDescription=false):any{
 const media=readRealMedia(message.metadata?.realMedia);if(!media)return message.content;
 if(media.understanding)return message.content.trim()||mediaText(media);
 const text=message.content.trim()||mediaText(media);const description=typeof message.metadata?.visionDescription==='string'?message.metadata.visionDescription.trim():'';
 if(description)return text+'\n画面描述：'+description;
 if(useDescription)return text+'\n画面尚未成功识别，不要编造具体内容。';
 return [{type:'text',text},...media.frames.map(f=>({type:'image_url',image_url:{url:f.image}}))];
}

export function validVideoUnderstanding(value:any):value is VideoUnderstanding{return !!value&&typeof value.visual==='string'&&!!value.visual.trim()&&['included','separate','unavailable'].includes(value.audioStatus)&&(value.audioStatus!=='separate'||typeof value.audio==='string'&&!!value.audio.trim())&&(value.audioNote===undefined||typeof value.audioNote==='string');}
