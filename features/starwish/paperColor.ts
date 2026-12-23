import type { Outcome, Star } from './model';

/** Describe the saved paper, never the bottle's current palette. Custom shades use an approximate hue name. */
const paletteNames: Record<string,string> = {
 '#fff4ed':'暖白色','#f8bdd2':'浅粉色','#df7caa':'玫粉色',
 '#a7d6f1':'浅蓝色','#b4e7df':'浅青绿色','#fafcff':'近白色',
 '#ffe5a3':'浅黄色','#f8bd94':'浅橙色','#fff7df':'奶白色',
 '#cbb3ee':'淡紫色','#e8bcd8':'粉紫色','#fff5ec':'暖白色',
 '#d4e9b7':'浅绿色','#9fbb8c':'抹茶绿色','#fff6e1':'奶白色',
 '#f1b8c7':'浅粉色','#f8c59d':'浅橙色','#cbb9e7':'淡紫色',
 '#f4b9cc':'浅粉色','#ead99f':'淡黄色','#b5dcb8':'浅绿色','#a6cde4':'浅蓝色','#c9b2e3':'淡紫色',
 '#647aa7':'灰蓝色','#e8eaf4':'浅灰蓝色','#c7b7e4':'淡紫色',
};
export function paperColorName(color: unknown): string | undefined {
 if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))return;
 const hex=color.toLowerCase();
 if(paletteNames[hex])return paletteNames[hex];
 const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
 const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
 if(l<=.07)return '近黑色';
 if(l>=.96)return '近白色';
 const s=d===0?0:d/(1-Math.abs(2*l-1));
 if(s<.12)return l>.75?'浅灰色':l<.3?'深灰色':'灰色';
 const h=((max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)*60+360)%360;
 const hue=h<15||h>=345?'红':h<45?'橙':h<70?'黄':h<165?'绿':h<195?'青':h<255?'蓝':h<295?'紫':'粉';
 if(hue==='橙'&&l<.45)return '棕色';
 if(hue==='红'&&l>.68)return '浅粉色';
 return (l>.72?'浅':l<.30?'深':'')+hue+'色';
}
export function paperColorLine(color: unknown): string {
 const name=paperColorName(color);
 return name?'折纸颜色：'+name:'';
}
/** Only enrich a transient model-facing copy; persisted receipts, original text and colors stay untouched. */
export function starForModel(star: Star): Star & {colorName?:string} {
 const colorName=paperColorName(star.color);
 return colorName?{...star,colorName}:{...star};
}
export function wishResultForModel(result: Outcome): string {
 if(result.action==='review'&&result.stars)return JSON.stringify({...result,reviewIds:undefined,stars:result.stars.map(s=>({...starForModel(s),notes:s.notes||[],collected:!!s.charCollectedAt}))});
 return JSON.stringify(result.stars?{...result,stars:result.stars.map(starForModel)}:result);
}
/** Legacy card text is immutable. Associate each color with the actual paper order in its verified receipt. */
export function appendPaperColors(content: string, stars?: Star[]): string {
 if(!Array.isArray(stars))return content;
 const lines=stars.flatMap((star,i)=>{
  const name=paperColorName(star?.color);
  return name?['第'+(i+1)+'颗：'+name]:[];
 });
 return lines.length?content+'\n折纸颜色（按纸条顺序）：'+lines.join('；'):content;
}
