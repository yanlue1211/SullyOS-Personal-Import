import {encodeMonoWav} from '../features/personal/chatMedia/recording';
/** Offline decode only. Never play the original, open a microphone, or edit its bytes. */
export async function extractVideoAudio(blob:Blob,signal:AbortSignal):Promise<Blob>{
 signal.throwIfAborted();
 if(typeof OfflineAudioContext==='undefined')throw Error('浏览器不支持离线音轨解码');
 await checkDuration(blob,signal);
 const decoder=new OfflineAudioContext(1,1,16000);
 const decoded=await decoder.decodeAudioData(await blob.arrayBuffer());signal.throwIfAborted();
 if(!Number.isFinite(decoded.duration)||decoded.duration<=0||decoded.duration>90)throw Error('音轨超过本机90 秒解码预算');
 const renderer=new OfflineAudioContext(1,Math.ceil(decoded.duration*16000),16000);
 const source=renderer.createBufferSource();source.buffer=decoded;source.connect(renderer.destination);source.start();
 try{const rendered=await renderer.startRendering();signal.throwIfAborted();return encodeMonoWav(rendered.getChannelData(0),16000);}
 finally{source.disconnect();source.buffer=null;}
}

async function checkDuration(blob:Blob,signal:AbortSignal){
 if(typeof document==='undefined')throw Error('浏览器无法预检音轨时长');
 const url=URL.createObjectURL(blob),video=document.createElement('video');video.preload='metadata';
 try{await new Promise<void>((resolve,reject)=>{const finish=(error?:Error)=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);video.onloadedmetadata=video.onerror=null;error?reject(error):resolve();};const cancel=()=>finish(new DOMException('已取消','AbortError'));const timer=setTimeout(()=>finish(Error('音轨时长预检超时')),10000);signal.addEventListener('abort',cancel,{once:true});video.onloadedmetadata=()=>finish(!Number.isFinite(video.duration)||video.duration<=0||video.duration>90?Error('音轨超出本机 90 秒解码预算'):undefined);video.onerror=()=>finish(Error('无法预检音轨'));video.src=url;});}
 finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
}
