// Same palette and HSL conversion as character_creator.html (hexForTint).
const hues=[[18,14,30],[28,25,50],[28,36,55],[35,63,40],[42,70,65],[30,72,35],
  [35,88,15],[0,60,0],[22],[354],[338],[318],[264],[230],[200],[158],[88],[48]];
const valid=c=>typeof c==='string' && /^#[\da-f]{6}$/i.test(c);
const hair=['fronthair','earhair','back1','back2'];
function dye(c){
  if(valid(c))return c.toLowerCase();
  if(valid(c?.color))return c.color.toLowerCase();
  if(!Number.isInteger(c?.hueIdx)||!hues[c.hueIdx]||!Number.isFinite(c.sat)||!Number.isFinite(c.light))return;
  const [h,l0,s0]=hues[c.hueIdx];
  const s=Math.max(0,Math.min(100,s0==null?c.sat:s0+(c.sat-50)*.4))/100;
  const l=(l0==null?Math.max(10,Math.min(90,50+c.light)):Math.max(5,Math.min(95,l0+c.light*.8)))/100;
  const a=s*Math.min(l,1-l);
  return '#'+[0,8,4].map(n=>{
    const k=(n+h/30)%12;
    return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0');
  }).join('');
}
export function chibiFace(source,catalog,mouthStyles){
  const {selected,tintColor:t,hairLinked,flipEyes}=source;
  const parts={};
  for(const key of [...hair,'eyes','mouth']){
    const raw=selected[key];
    if(typeof raw!=='string'||!raw.startsWith(key+'_'))continue;
    const n=raw.slice(key.length+1).replace(/^0+/,'');
    if(!/^[1-9]\d?$/.test(n)||n==='99')continue;
    const id=key+'_0'+n;
    if(Object.hasOwn(key==='mouth'?mouthStyles:catalog,id))parts[key]=id;
  }
  // A custom or retired part can still carry a perfectly usable tint.
  const main=hair.find(k=>selected[k]);
  const eyes=t.eyes;
  const left=dye(eyes?.L) ?? dye(eyes?.left) ?? dye(eyes);
  const right=dye(eyes?.R) ?? dye(eyes?.right) ?? (eyes?.linked ? left : dye(eyes));
  const homeEyes=source.homeEyes;
  const iris=side=>dye(homeEyes?.tints?.[side]) ?? dye(homeEyes?.colors?.[side]) ??
    dye(homeEyes?.tint) ?? dye(homeEyes?.common);
  const base=main && hairLinked?.[main]===false ? t[main] : t.fronthair;
  const home=source.homeHair;
  // A palette swatch may differ from the actual adjusted tint.
  const root=dye(home?.hairTint) ?? dye(home?.hairColor);
  const tip=root ? home.hairTint?.gradientColor ?? home.hairTipColor : (base ?? t[main])?.gradientColor;
  return {parts,
    hair:root ?? dye(base) ?? dye(t[main]),tip:valid(tip)?tip.toLowerCase():undefined,
    left:iris('L') ?? (flipEyes?right:left),right:iris('R') ?? (flipEyes?left:right)};
}

export function applyChibiFace(project,face,options,activeArt){
  const {parts}=face;
  const next={...project,selected:{...project.selected},edits:{...project.edits}};
  const painted=[];
  function paint(id,key,color){
    const slots=next.edits[id] || {};
    next.edits[id]={...slots,[key]:{...slots[key],color}};
  }
  if(options.hair)for(const k of hair){
    if(parts[k]&&!activeArt(k))next.selected[k]=parts[k];
  }
  if(options.features){
    if(parts.eyes&&!activeArt('eyes')){
      next.selected.eyes=parts.eyes;
      // Only an explicit eye-style change may replace a mixed eye recipe.
      const slots={...next.edits[parts.eyes]};
      for(const [key,edit] of Object.entries(slots)){
        const copy={...edit};delete copy.frame;delete copy.source;slots[key]=copy;
      }
      next.edits[parts.eyes]=slots;
    }
    if(parts.mouth&&!activeArt('mouth'))next.mouthStyle=parts.mouth;
  }
  if(face.hair){
    next.hairColor=face.hair;
    if(face.tip)next.hairTipColor=face.tip;
    else delete next.hairTipColor;
    if(next.hairPieceColors)for(const k of hair){
      if(next.selected[k]&&Object.values(next.edits[next.selected[k]]||{}).some(e=>e.color))painted.push(k);
    }
  }
  const eyes=next.selected.eyes;
  if(eyes&&!activeArt('eyes'))for(const side of ['left','right']){
    if(face[side])paint(eyes,side+'-iris',face[side]);
  }
  return {next,keptHighlights:painted.length>0};
}
