// Same palette and HSL conversion as character_creator.html (hexForTint).
const hues=[[18,14,30],[28,25,50],[28,36,55],[35,63,40],[42,70,65],[30,72,35],
  [35,88,15],[0,60,0],[22],[354],[338],[318],[264],[230],[200],[158],[88],[48]];
const valid=c=>typeof c==='string' && /^#[\da-f]{6}$/i.test(c);
const hair=['fronthair','earhair','back1','back2'];
function dye(c){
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
  for(const key of [...hair,'eyes','mouth','skin']){
    const raw=selected[key];
    if(typeof raw!=='string'||!raw.startsWith(key+'_'))continue;
    const n=raw.slice(key.length+1);
    if(!/^[1-9]\d?$/.test(n)||n==='99')continue;
    const id=key+'_0'+n;
    if(Object.hasOwn(key==='mouth'?mouthStyles:catalog,id))parts[key]=id;
  }
  const main=hair.find(k=>parts[k]);
  const eyes=parts.eyes?t.eyes:null;
  const skin=valid(t.skin?.color)?t.skin.color:catalog[parts.skin]?.find(s=>s.key==='head')?.paint?.[0]?.fill;
  return {parts,skin:valid(skin)?skin:null,
    hair:main?dye(hairLinked?.[main]===false?t[main]:t.fronthair):undefined,
    left:dye(flipEyes?eyes?.R:eyes?.L),right:dye(flipEyes?eyes?.L:eyes?.R)};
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
    if(next.hairPieceColors)for(const k of hair){
      if(next.selected[k]&&Object.values(next.edits[next.selected[k]]||{}).some(e=>e.color))painted.push(k);
    }
  }
  const eyes=next.selected.eyes;
  if(eyes&&!activeArt('eyes'))for(const side of ['left','right']){
    if(face[side])paint(eyes,side+'-iris',face[side]);
  }
  if(options.skin&&face.skin&&!activeArt('skin')){
    if(next.figure.body==='original'){
      if(next.selected.skin)for(const k of ['head','body'])paint(next.selected.skin,k,face.skin);
    }else next.figure=options.skinTone(next.figure,face.skin);
  }
  return {next,keptHighlights:painted.length>0};
}
