// Temporary upload credentials stay inside this request. No captured identifiers.
const enc = new TextEncoder();
const hex = bytes => [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
const hash = async value => hex(await crypto.subtle.digest('SHA-256', enc.encode(value)));
const hmac = async (key, value) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', typeof key === 'string' ? enc.encode(key) : key, {name:'HMAC',hash:'SHA-256'}, false, ['sign']), enc.encode(value));
const escape = s => encodeURIComponent(s).replace(/[!'()*]/g, c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export async function signedVod(method, params, body, token, now = new Date()) {
 const query=Object.keys(params).sort().map(k=>escape(k)+'='+escape(String(params[k]))).join('&');
 const date=now.toISOString().replace(/[:-]|\.\d{3}/g,''); const day=date.slice(0,8);
 const digest=await hash(body); const scope=day+'/cn-north-1/vod/aws4_request';
 const headers={'x-amz-date':date,'x-amz-security-token':token.auth_token};
 if(method==='POST')headers['x-amz-content-sha256']=digest;
 const keys=Object.keys(headers).sort(); const signed=keys.join(';');
 const canonical=[method,'/',query,keys.map(k=>k+':'+headers[k].trim()+'\n').join(''),signed,digest].join('\n');
 let key=await hmac('AWS4'+token.secret_key,day);
 for(const value of ['cn-north-1','vod','aws4_request'])key=await hmac(key,value);
 const signature=hex(await hmac(key,'AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+await hash(canonical)));
 headers.Authorization='AWS4-HMAC-SHA256 Credential='+token.access_key+'/'+scope+', SignedHeaders='+signed+', Signature='+signature;
 if(method==='POST')headers['Content-Type']='text/plain;charset=UTF-8';
 return {url:'https://vod.bytedanceapi.com/?'+query,options:{method,headers,redirect:'manual',signal:AbortSignal.timeout(30000),...(method==='POST'?{body}:{})}};
}
export function crc32(bytes) { let c=0xffffffff; const table=new Uint32Array(256);
 for(let n=0;n<256;n++){let v=n;for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0xedb88320:0);table[n]=v;}
 for(let i=0;i<bytes.length;i++)c=table[(c^bytes[i])&255]^(c>>>8);return ((c^0xffffffff)>>>0).toString(16).padStart(8,'0'); }
async function jsonResponse(response) {
 if(!response.ok)throw Error('upstream_http_error');
 // Upload responses must stay bounded too.
 const reader=response.body.getReader();let text='',size=0;const decoder=new TextDecoder();
 try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>1048576){await reader.cancel();throw Error('payload_too_large')}text+=decoder.decode(r.value,{stream:true});}}finally{reader.releaseLock()}
 try{return JSON.parse(text+decoder.decode())}catch{throw Error('upstream_invalid_response')}
}
export function voiceUploadUrl(hostValue, uriValue) {
 let target;
 try { target = new URL(hostValue.includes('://') ? hostValue : 'https://' + hostValue); } catch {}
 const host = target?.hostname || '';
 const validHost = target?.protocol === 'https:' && !target.username && !target.password && !target.port && target.pathname === '/' && !target.search && !target.hash && (/^tos-[a-z0-9.-]+\.snssdk\.com$/.test(host) || /^tos-[a-z0-9-]+\.vodupload\.com$/.test(host));
 const uri = uriValue.replace(/^\/+/, '');
 const validPath = /^[A-Za-z0-9_/-]+$/.test(uri) && !uri.includes('..') && !uri.includes('//');
 if (!validHost || !validPath) {
  const error = new Error('unsupported_media_url');
  error.safeToRetry = true;
  error.uploadHint = !validHost ? '上传前停止：海绵返回的存储域名暂未适配（' + (/^[a-z0-9.-]{1,200}$/.test(host) ? host : '地址格式异常') + '）。未上传音频，未注册音色。' : '上传前停止：存储路径格式暂未适配。未上传音频，未注册音色。';
  throw error;
 }
 return target.origin + '/upload/v1/' + uri;
}
export async function uploadAudio(input, api, upstreamFetch, reference=false) {
 if(input.confirmUpload!==true||typeof input.lyrics!=='string'||!input.lyrics.trim()||input.lyrics.length>(reference?5000:3000))throw Error('invalid_input');
 let bytes;
 if(reference && input.wav instanceof Uint8Array)bytes=input.wav;
 else{
  if(typeof input.audioBase64!=='string'||input.audioBase64.length>11200000||!/^[A-Za-z0-9+/]+={0,2}$/.test(input.audioBase64))throw Error('invalid_input');
  try{bytes=Uint8Array.from(atob(input.audioBase64),c=>c.charCodeAt(0))}catch{throw Error('invalid_input')}
 }
 if(bytes.length<1000||(!reference&&bytes.length>8*1024*1024))throw Error('invalid_input');
 if(reference){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),tag=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  if(bytes.length>44+48000*2*300||bytes.length%2||tag(0)!=='RIFF'||tag(8)!=='WAVE'||tag(12)!=='fmt '||
    view.getUint32(4,true)!==bytes.length-8||view.getUint32(16,true)!==16||view.getUint16(20,true)!==1||
    view.getUint16(22,true)!==1||view.getUint32(24,true)!==48000||view.getUint16(34,true)!==16||
    tag(36)!=='data'||view.getUint32(40,true)!==bytes.length-44)throw Error('invalid_input');
 }
 const token=await api('/jd/api/v1/video/get_auth_token',{},{});
 if(!token.access_key||!token.secret_key||!token.auth_token)throw Error('upstream_invalid_response');
 async function vod(method,params,body='') {const r=await signedVod(method,params,body,token);const d=await jsonResponse(await upstreamFetch(r.url,r.options));if(d.ResponseMetadata?.Error)throw Error('upstream_http_error');return d.Result;}
 const apply=await vod('GET',{Action:'ApplyUploadInner',Version:'2020-11-19',SpaceName:'jd_video_play',FileType:'video',IsInner:'1',FileSize:bytes.length,s:crypto.randomUUID().replaceAll('-','').slice(0,11)});
 const node=apply?.InnerUploadAddress?.UploadNodes?.[0];const store=node?.StoreInfos?.[0];
 if(!node||!store||typeof node.UploadHost!=='string'||typeof store.StoreUri!=='string'||!store.Auth||!node.SessionKey)throw Error('upstream_invalid_response');
 const uploadUrl=voiceUploadUrl(node.UploadHost,store.StoreUri);
 const uploaded=await jsonResponse(await upstreamFetch(uploadUrl,{method:'POST',headers:{Authorization:store.Auth,'Content-Type':'application/octet-stream','Content-CRC32':crc32(bytes)},body:bytes,redirect:'manual',signal:AbortSignal.timeout(60000)}));
 if(uploaded.code!==2000)throw Error('upstream_http_error');
 const committed=await vod('POST',{Action:'CommitUploadInner',Version:'2020-11-19',SpaceName:'jd_video_play'},JSON.stringify({SessionKey:node.SessionKey,Functions:[{name:'GetMeta'}]}));
 const vid=committed?.Results?.[0]?.Vid;
 if(typeof vid!=='string'||!vid)throw Error('upstream_invalid_response');
 return vid;
}
export async function uploadVoice(input,api,upstreamFetch){
 const vid=await uploadAudio(input,api,upstreamFetch);
 // Match successful browser recording source=0, not the tutorial's adaptation source=2.
 const d=await api('/jd/api/v1/generate/voice/register',{}, {lyrics:input.lyrics,vid,source:0});
 if(!Number.isSafeInteger(d.voice_id))throw Error('upstream_invalid_response');
 return {voiceId:String(d.voice_id),state:'processing',note:'音色已提交，保存音色 ID 后查询处理状态；请勿重复上传。'};
}
