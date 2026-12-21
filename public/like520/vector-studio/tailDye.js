// Keep the wardrobe tab and the dye controls on the same list, including copies.
export const tailIds=[79,90,91,189,273,274,307];
export function tailNumber(id){
  const match=/^cloth-(\d+)(?:-copy-\d+)?(?::whole)?$/.exec(id);
  return match && tailIds.includes(+match[1])?+match[1]:null;
}
export function readTailDye(raw){
  if(typeof raw?.tip!=='string' || !/^#[a-f\d]{6}$/i.test(raw.tip))return;
  return {enabled:raw.enabled===true,tip:raw.tip.toLowerCase(),
    balance:Number.isFinite(raw.balance)?Math.max(0,Math.min(100,Math.round(raw.balance))):50};
}

// Local axes follow the piece through flips, scaling and rotation. The fish
// fin extends to the left, the cat curls upward and the dog sweeps down.
const axes={79:[.16,.95,.84,.08],90:[0,.58,1,.42],91:[.1,.14,.86,.9],
  189:[0,.5,1,.5],273:[0,.5,1,.5],274:[.06,.65,.91,.22],307:[.74,.5,.03,.5],
  deer:[0,.8,.95,.24],snake:[.1,.65,.94,.24]};
export function tailPaint(svg,node,id,kind,root,dye){
  if(!dye?.enabled || !axes[kind])return root;
  const mid=dye.balance/100,radius=Math.min(mid,1-mid);
  if(!radius)return mid===0?dye.tip:root;
  const [x1,y1,x2,y2]=axes[kind];
  const ramp=svg('linearGradient',{id,x1,y1,x2,y2});
  ramp.append(svg('stop',{offset:mid-radius,'stop-color':root}),
    svg('stop',{offset:mid+radius,'stop-color':dye.tip}));
  node.append(ramp);
  return 'url(#'+id+')';
}
