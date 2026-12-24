// Optional SELF-OWNED Cloudflare Worker. Set encrypted secret PROXY_KEY on your worker.
// No stored API key, no logs or storage, fixed official target and endpoint paths.
// Copy into an existing or new worker, deploy manually, then enter its HTTPS URL
// and PROXY_KEY in the Seed settings/test page. Never share a configured relay key.
const origin='https://voice.cn-beijing.volces.com';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type, X-Proxy-Key, X-Api-Key, X-Api-Request-Id, X-Request-Id, X-MCP-Forward-Headers','Cache-Control':'no-store'};
function json(status,error){return new Response(JSON.stringify({error}),{status,headers:{...cors,'Content-Type':'application/json'}})}
export default {async fetch(request,env){
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(request.method!=='POST')return json(405,'仅支持 POST');
  if(!env.PROXY_KEY||request.headers.get('X-Proxy-Key')!==env.PROXY_KEY)return json(403,'代理密钥不正确');
  const key=request.headers.get('X-Api-Key');if(!key)return json(400,'缺少 API Key');
  let target;
  try{target=new URL(new URL(request.url).searchParams.get('target'));}catch{return json(400,'无效目标')}
  if(target.origin!==origin||target.username||target.password||target.search||target.hash||
     !(/^\/api\/v3\/tts\/(voice_clone|get_voice)$/.test(target.pathname)||/^\/api\/v3\/text-to-speech\/[A-Za-z][A-Za-z0-9_-]{0,255}\/streaming$/.test(target.pathname)))return json(400,'目标不在 Seed TTS 3.0 白名单');
  const size=Number(request.headers.get('Content-Length')||0);
  if(size>14_000_000)return json(413,'请求超出大小限制');
  let body;
  try{body=await request.arrayBuffer();if(body.byteLength>14_000_000)return json(413,'请求超出大小限制')}catch{return json(400,'请求正文不可读')}
  const idHeader=target.pathname.startsWith('/api/v3/tts/')?'X-Api-Request-Id':'X-Request-Id';
  try{
    const upstream=await fetch(target.toString(),{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Api-Key':key,[idHeader]:request.headers.get(idHeader)||crypto.randomUUID()},body});
    return new Response(upstream.body,{status:upstream.status,headers:{...cors,'Content-Type':upstream.headers.get('Content-Type')||'application/octet-stream'}});
  }catch{return json(502,'火山接口连接失败')}
}};
