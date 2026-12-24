/** Static, self-contained SVG artwork. This parser is deliberately a small XML
 * subset shared by browser and Worker: neither HTML parsing nor untrusted raw
 * markup is used for rendering/export. All output is rebuilt from allowed tokens. */
export const STATIC_DRAWING_LIMIT = 24000;
export interface StaticDrawing { svg: string }
const namespace = "http://www.w3.org/2000/svg";
const visual = ["g","path","rect","circle","ellipse","line","polyline","polygon","text"];
const attributes: Record<string,string[]> = {
  svg:["viewBox","xmlns","width","height"],
  defs:[], g:[],
  path:["d"], rect:["x","y","width","height","rx","ry"],
  circle:["cx","cy","r"], ellipse:["cx","cy","rx","ry"],
  line:["x1","y1","x2","y2"], polyline:["points"], polygon:["points"],
  text:["x","y","dx","dy","font-family","font-size","font-weight","font-style","letter-spacing","text-anchor","dominant-baseline"],
  tspan:["x","y","dx","dy","font-family","font-size","font-weight","font-style","letter-spacing","text-anchor","dominant-baseline"],
  linearGradient:["id","x1","y1","x2","y2","gradientUnits","gradientTransform"],
  radialGradient:["id","cx","cy","r","fx","fy","gradientUnits","gradientTransform"],
  stop:["offset","stop-color","stop-opacity"],
};
const presentation = ["fill","stroke","stroke-width","opacity","fill-opacity","stroke-opacity","fill-rule","stroke-linecap","stroke-linejoin","stroke-dasharray","transform"];
const numberSource = "[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?";
const numberPattern = new RegExp("^"+numberSource+"$");
const idPattern = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const escapes: Record<string,string> = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"};
const escape = (s:string) => s.replace(/[&<>"']/g,c=>escapes[c]);
const fail = ():never => { throw Error("静态涂鸦 SVG 格式无效或超出安全范围"); };
const num = (s:string,lo=-4096,hi=4096) => numberPattern.test(s) && Number.isFinite(Number(s)) && Number(s)>=lo && Number(s)<=hi;
function numbers(s:string,limit=2048) {
  const matches=s.match(new RegExp(numberSource,"g"))||[];
  if(!matches.length||matches.length>limit||matches.some(v=>!num(v))||
      s.replace(new RegExp(numberSource,"g"),"").replace(/[ ,\r\n\t]/g,"")!=="")fail();
  return matches.map(Number);
}
const color = (s:string) => /^(?:#[a-f\d]{3}|#[a-f\d]{6}|#[a-f\d]{8}|none|transparent|black|white)$/i.test(s);
const coordinates = new Set(["x","y","cx","cy","x1","y1","x2","y2","fx","fy"]);
const positive = new Set(["width","height","rx","ry","r","stroke-width","font-size"]);
function transform(s:string) {
  const matcher=/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)/gy;
  let pos=0,count=0;
  while(pos<s.length) {
    while(/[\s,]/.test(s[pos]||"")&&pos<s.length)pos++;
    if(pos===s.length)break;
    matcher.lastIndex=pos;
    const m=matcher.exec(s);
    if(!m||++count>6)return false;
    const values=numbers(m[2],6);
    const [a,b]=values;
    if(m[1]==="matrix"?(values.length!==6||values.slice(0,4).some(n=>Math.abs(n)>16)):
       m[1]==="translate"?values.length<1||values.length>2:
       m[1]==="scale"?values.length<1||values.length>2||Math.abs(a)>16||(b!==undefined&&Math.abs(b)>16):
       m[1]==="rotate"?values.length!==1&&values.length!==3:
       values.length!==1||Math.abs(a)>85)return false;
    pos=matcher.lastIndex;
  }
  return count>0;
}
function pathData(s:string) {
  if(s.length>16000 || !/^[Mm]/.test(s))return false;
  const tokens = s.match(new RegExp(numberSource+"|[MmZzLlHhVvCcSsQqTtAa]","g"))||[];
  if(!tokens.length||tokens.length>3600||s.replace(new RegExp(numberSource+"|[MmZzLlHhVvCcSsQqTtAa]","g"),"").replace(/[ ,\r\n\t]/g,"")!=="")return false;
  let command="",n=0,groups=0;
  const arity:Record<string,number>={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
  for(const token of tokens){
    if(/^[a-z]$/i.test(token)){
      if(command&&(n!==0||!groups))return false;
      command=token.toUpperCase();n=0;groups=command==="Z"?1:0;
      continue;
    }
    if(!command||!arity[command]||!num(token))return false;
    if(command==="A"&&((n<2&&Number(token)<0)||((n===3||n===4)&&token!=="0"&&token!=="1")))return false;
    if(++n===arity[command]){n=0;groups++;}
  }
  return n===0&&groups>0;
}
function parents(tag:string,parent:string|undefined){
  if(tag==="svg")return parent===undefined;
  if(tag==="defs")return parent==="svg";
  if(tag==="linearGradient"||tag==="radialGradient")return parent==="defs";
  if(tag==="stop")return parent==="linearGradient"||parent==="radialGradient";
  if(tag==="tspan")return parent==="text"||parent==="tspan";
  return visual.includes(tag)&&(parent==="svg"||parent==="g");
}
function decodedText(s:string){
  if(/&(?!(?:amp|lt|gt|quot|apos);)/.test(s))fail();
  return s.replace(/&(amp|lt|gt|quot|apos);/g,(_,key)=>({"amp":"&","lt":"<","gt":">","quot":'"',"apos":"'"} as Record<string,string>)[key]);
}
/** Throws on invalid input rather than dropping unsupported portions of a painting. */
export function staticDrawingSvg(source:unknown):string {
  if(typeof source!=="string"||!source.trim()||source.length>STATIC_DRAWING_LIMIT||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff]/.test(source)||Array.from(source).some(c=>c.length===1&&c.charCodeAt(0)>=0xd800&&c.charCodeAt(0)<=0xdfff))return fail();
  const raw=source.trim(), stack:string[]=[], ids=new Set<string>(), refs=new Set<string>();
  const parts:string[]=[];
  let at=0,count=0,art=0,root=false,closed=false,defs=false,textLength=0;
  while(at<raw.length){
    if(raw[at]!=="<"){
      const end=raw.indexOf("<",at),chunk=raw.slice(at,end<0?raw.length:end);
      at=end<0?raw.length:end;
      if(stack.at(-1)==="text"||stack.at(-1)==="tspan"){
        const decoded=decodedText(chunk);
        if((textLength+=decoded.length)>1000)fail();
        parts.push(escape(decoded));
      }else if(chunk.trim())fail();
      continue;
    }
    // Exact quoted attributes only. Reject declarations, CDATA, namespaces,
    // comments, entity definitions, style, scripts, links and event handlers.
    const closing=/^<\/([A-Za-z][A-Za-z0-9]*)\s*>/.exec(raw.slice(at));
    if(closing){
      if(stack.pop()!==closing[1])fail();
      parts.push("</"+closing[1]+">");at+=closing[0].length;
      if(!stack.length)closed=true;
      continue;
    }
    const opening=/^<([A-Za-z][A-Za-z0-9]*)(?=\s|\/?>)/.exec(raw.slice(at));
    if(!opening||closed||++count>240||stack.length>=9)fail();
    const tag=opening![1], parent=stack.at(-1);
    if(!Object.prototype.hasOwnProperty.call(attributes,tag)||!parents(tag,parent))fail();
    if(tag==="defs"){if(defs)fail();defs=true;}
    if(visual.includes(tag)&&tag!=="g")art++;
    at+=opening![0].length;
    const attrs = new Map<string,string>();
    let selfClosing=false;
    for(;;){
      const ws=/^\s*/.exec(raw.slice(at))![0];
      at+=ws.length;
      if(raw.startsWith("/>",at)){at+=2;selfClosing=true;break;}
      if(raw[at]===">"){at++;break;}
      if(!ws)fail();
      const a=/^([A-Za-z][A-Za-z0-9-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/.exec(raw.slice(at));
      if(!a)fail();
      at+=a![0].length;
      const name=a![1], val=(a![2]??a![3]).trim();
      if(attrs.has(name)||!val||val.includes("&")||
        !(attributes[tag].includes(name)||((visual.includes(tag)||tag==="tspan")&&presentation.includes(name))))fail();
      let ok=false;
      if(name==="xmlns")ok=val===namespace;
      else if(name==="viewBox"){const n=numbers(val,4);ok=n.length===4&&n[2]>=1&&n[2]<=1200&&n[3]>=1&&n[3]<=1200&&n[2]/n[3]>=0.25&&n[2]/n[3]<=4;}
      else if(name==="id"){ok=idPattern.test(val)&&!ids.has(val)&&ids.size<32;if(ok)ids.add(val);}
      else if(name==="fill"||name==="stroke"||name==="stop-color"){
        const ref=/^url\(#([A-Za-z_][A-Za-z0-9_-]{0,39})\)$/.exec(val);
        ok=color(val)||(name!=="stop-color"&&!!ref);
        if(ref&&ok)refs.add(ref[1]);
      }
      else if(name==="d")ok=pathData(val);
      else if(name==="points"){const n=numbers(val,1600);ok=n.length>=(tag==="polygon"?6:4)&&n.length%2===0;}
      else if(name==="transform"||name==="gradientTransform")ok=transform(val);
      else if(name==="gradientUnits")ok=["userSpaceOnUse","objectBoundingBox"].includes(val);
      else if(name==="opacity"||name.endsWith("-opacity"))ok=num(val,0,1);
      else if(name==="offset")ok=num(val,0,1)||(val.endsWith("%")&&num(val.slice(0,-1),0,100));
      else if(coordinates.has(name)||positive.has(name))ok=(num(val,positive.has(name)?0:-4096,name==="stroke-width"||name==="font-size"?120:4096)||(tag.endsWith("Gradient")&&val.endsWith("%")&&num(val.slice(0,-1),-100,200)));
      else if(name==="dx"||name==="dy"||name==="letter-spacing")ok=num(val,-100,100);
      else if(name==="stroke-dasharray"){const n=val==="none"?[]:numbers(val,24);ok=n.every(v=>v>=0&&v<=512);}
      else if(name==="fill-rule")ok=["nonzero","evenodd"].includes(val);
      else if(name==="stroke-linecap")ok=["butt","round","square"].includes(val);
      else if(name==="stroke-linejoin")ok=["miter","round","bevel"].includes(val);
      else if(name==="font-family")ok=["serif","sans-serif","monospace","cursive"].includes(val);
      else if(name==="font-weight")ok=/^(?:normal|bold|[1-9]00)$/.test(val);
      else if(name==="font-style")ok=["normal","italic"].includes(val);
      else if(name==="text-anchor")ok=["start","middle","end"].includes(val);
      else if(name==="dominant-baseline")ok=["auto","middle","central","hanging","alphabetic"].includes(val);
      if(!ok)fail();
      attrs.set(name,val);
    }
    if(tag==="svg"){
      if(root||selfClosing||!attrs.has("viewBox"))fail();
      root=true;const n=numbers(attrs.get("viewBox")!,4);
      attrs.clear();attrs.set("xmlns",namespace);attrs.set("viewBox",n.join(" "));attrs.set("width",String(n[2]));attrs.set("height",String(n[3]));
    }else if((tag==="linearGradient"||tag==="radialGradient")&&!attrs.has("id"))fail();
    else if(tag==="path"&&!attrs.has("d"))fail();
    else if((tag==="polygon"||tag==="polyline")&&!attrs.has("points"))fail();
    parts.push("<"+tag+[...attrs].map(([key,val])=>" "+key+'="'+escape(val)+'"').join("")+(selfClosing?"/>":">"));
    if(!selfClosing)stack.push(tag);
  }
  if(!root||!closed||stack.length||!art||[...refs].some(id=>!ids.has(id)))return fail();
  const rebuilt=parts.join("");
  if(rebuilt.length>STATIC_DRAWING_LIMIT)return fail();
  return rebuilt;
}
export function isStaticDrawing(value:unknown):value is StaticDrawing {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==1||!Object.prototype.hasOwnProperty.call(value,"svg"))return false;
  try{staticDrawingSvg((value as StaticDrawing).svg);return true;}catch{return false;}
}
