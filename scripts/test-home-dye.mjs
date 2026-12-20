import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chibiFace,applyChibiFace} from '../public/like520/vector-studio/chibiFace.js';
import {readProject,newProject,hairFill,hairPieceColor,hairGroupDye,isHair,categories} from '../public/like520/vector-studio/geometry.js';
import {listQuickVectorLooks,seedQuickVectorProject} from '../public/like520/vector-studio/petRuntime.js';
const json=url=>JSON.parse(readFileSync(url,'utf8'));
globalThis.fetch=async url=>({ok:true,json:async()=>json(url)});
const catalog=json(new URL('../public/like520/vector-studio/shapes.json',import.meta.url));
const source={selected:{fronthair:'unknown'},tintColor:{fronthair:{color:'#333333',gradientColor:'#444444'},eyes:{L:{color:'#aaccdd'},R:{color:'#00ff00'}}}};
const home=homeHair=>chibiFace({...source,homeHair},catalog,{});
const face=home({hairColor:'#ff0000',hairTint:{color:'#123456',gradientColor:'#abcdef'}});
assert.equal(face.hair,'#123456');
assert.equal(face.tip,'#abcdef');
assert.equal(home({hairColor:'#123456',hairTipColor:'#00ffff'}).tip,'#00ffff');
assert.equal(home({}).tip,'#444444');
assert.equal(home({hairColor:'#224466'}).tip,undefined);
const p=newProject();
p.hairPieceColors=true;
const id=p.selected.fronthair;
p.edits[id]={lock:{color:'#abffaa'}};
const apply=(project,f)=>applyChibiFace(project,f,{},()=>false).next;
const next=apply(p,face);
const importEyes=homeEyes=>chibiFace({...source,flipEyes:true,homeEyes},catalog,{});
const pair=f=>[f.left,f.right];
assert.deepEqual(pair(importEyes({common:'#012345'})),['#012345','#012345']);
assert.deepEqual(pair(importEyes({colors:{L:'#123abc',R:'bad'}})),['#123abc','#aaccdd']);
assert.deepEqual(pair(importEyes({tint:{color:'#234567'},colors:{R:'#876543'}})),['#234567','#876543']);
const odd=importEyes({tints:{L:{hueIdx:14,sat:100,light:0}},colors:{R:'#654321',L:'#111111'}});
assert.deepEqual(pair(odd),['#00aaff','#654321']);
const dyed=readProject(JSON.parse(JSON.stringify(apply(next,odd))),catalog);
assert.deepEqual(['left-iris','right-iris'].map(k=>dyed.edits[dyed.selected.eyes][k].color),pair(odd));
assert.deepEqual(dyed.selected,next.selected);
assert.deepEqual(next.selected,p.selected);
assert.deepEqual(next.figure,p.figure);
assert.equal(hairPieceColor(next,id,'lock'),'#abffaa');
assert.equal(next.edits[next.selected.eyes]['left-iris'].color,'#aaccdd');
assert.equal(next.edits[next.selected.eyes]['right-iris'].color,'#00ff00');
assert.equal(readProject(JSON.parse(JSON.stringify(next)),catalog).hairTipColor,'#abcdef');
assert.equal(readProject({...next,hairTipColor:'url(bad)'},catalog).hairTipColor,undefined);
assert.equal(apply(next,home({hairColor:'#112233'})).hairTipColor,undefined);
assert.equal(p.hairTipColor,undefined);
globalThis.document={createElementNS:()=>({children:[],setAttribute(k,v){this[k]=v},append(...nodes){this.children.push(...nodes)}})};
const group=document.createElementNS();
hairFill(group,'check',{key:'lock',bounds:[0,20,80,200],shade:0},next.hairColor,'flat',{hairTipColor:next.hairTipColor},'fronthair');
assert.deepEqual(group.children[0].children.map(s=>s['stop-color']).filter((_,i)=>i%4===0),['#123456','#abcdef']);
delete globalThis.document;
for(const body of ['01','02']){
  const looks=await listQuickVectorLooks(true,body);
  assert.ok(looks.some(l=>l.name==='暮藤羽织'));
  const dress=(name,base)=>seedQuickVectorProject(name,base,{body},looks);
  const sailor=await dress('晴港水手服');
  for(const {name} of looks){
    const direct=await dress(name),switched=await dress(name,sailor);
    for(const slot of ['collar','bow','sleeve','sock'])assert.deepEqual(switched.figure.clothes[slot],direct.figure.clothes[slot],name+' '+slot);
  }
  console.log(body,looks.length,'looks passed');
}

const {loadPetAssets}=await import('../public/like520/vector-studio/vectorAssets.js');
const clothes=Array.from({length:25},(_,i)=>'cloth-'+(275+i));
const assets=await loadPetAssets({selected:{fronthair:'fronthair_18',back1:'back1_cap9'},figure:{clothes:{coat:clothes}}});
for(const id of ['fronthair_18','back1_cap9'])assert.ok(assets.catalog[id]?.length);
for(const id of clothes)assert.ok(assets.figures.clothes.some(g=>g.id===id),id);
console.log('2 hair assets and 25 garments loaded');

const {readFigure}=await import('../public/like520/vector-studio/figure.js');
const {visibleClothes}=await import('../public/like520/vector-studio/specialBody.js');
for(const specialBody of ['deer','snake']){
  const figure=readFigure({body:'01',specialBody,clothes:{shoe:'cloth-93'}});
  assert.equal(figure.specialBody,specialBody);
  assert.equal(visibleClothes(figure).shoe,undefined);
  assert.equal(figure.clothes.shoe,'cloth-93');
}
const code=readFileSync(new URL('../public/like520/vector-studio/studio.js',import.meta.url),'utf8');
const controls=code.slice(code.indexOf('function syncDyeBar('),code.indexOf('function renderHairGradients()'));
const nodes={},get=id=>nodes[id]??={style:{},firstElementChild:{},previousElementSibling:{style:{setProperty(){}}}};
const draft={hairColor:'#334455'};
let changes=0;
let paints=0;
const useControls=Function('$','project','remember','refreshEditor','renderStage','category','isHair','selection','activeArt','categories','hairGroupDye',controls);
const mount=category=>useControls(get,draft,()=>changes++,()=>paints++,()=>{},category,isHair,()=>p.selected.fronthair,()=>false,categories,hairGroupDye);
mount('fronthair');
get('dualDye').checked=true;
get('dualDye').onchange();
get('tipDye').value='#007788';
get('tipDye').onchange();
assert.equal(draft.hairTipColor,'#007788');
get('dualDye').checked=false;
get('dualDye').onchange();
assert.equal(draft.hairTipColor,undefined);
assert.equal(changes,3);

assert.equal(get('followWholeDye').checked,true);
assert.equal(get('groupDyeColors').hidden,true);
const follow=value=>{get('followWholeDye').checked=value;get('followWholeDye').onchange();};
const dye=(id,value)=>{get(id).value=value;get(id).onchange();};
follow(false);
dye('groupRootDye','#23a067');
dye('groupTipDye','#fc86b2');
const fringe={follows:false,root:'#23a067',tip:'#fc86b2'};
assert.deepEqual(hairGroupDye(draft,'fronthair'),fringe);
mount('back2');follow(false);
dye('groupRootDye','#fc86b2');
dye('groupTipDye','#4778dc');
const tail={follows:false,root:'#fc86b2',tip:'#4778dc'};
assert.deepEqual(hairGroupDye(draft,'back2'),tail);
follow(true);
assert.equal(hairGroupDye(draft,'back2'),null);
assert.equal(draft.hairGroupDyes.back2.tip,'#4778dc');
follow(false);
assert.deepEqual(hairGroupDye(draft,'back2'),tail);
assert.deepEqual(hairGroupDye(draft,'fronthair'),fringe);
assert.equal(hairGroupDye(draft,'earhair'),null);
assert.equal(draft.hairColor,'#334455');
assert.equal(paints,11);
const customized=readProject(JSON.parse(JSON.stringify({...next,hairGroupDyes:draft.hairGroupDyes})),catalog);
const imported=apply(customized,home({hairColor:'#112233',hairTipColor:'#ddeeff'}));
assert.equal(imported.hairColor,'#112233');
assert.equal(imported.hairTipColor,'#ddeeff');
assert.deepEqual(hairGroupDye(imported,'fronthair'),fringe);
assert.deepEqual(hairGroupDye(imported,'back2'),tail);
const malformed=readProject({...next,hairGroupDyes:{fronthair:{...fringe,tip:'url(bad)'},skin:tail,back2:{...tail,follows:true}}},catalog);
assert.deepEqual(malformed.hairGroupDyes,{back2:{...tail,follows:true}});
globalThis.document={createElementNS:()=>({children:[],setAttribute(k,v){this[k]=v},append(...nodes){this.children.push(...nodes)}})};
const independent=document.createElementNS();
const bounds=[0,90,80,147];
hairFill(independent,'piece-check',{key:'lock',bounds,shade:0},fringe.root,'flat',{hairTipColor:fringe.tip,groupDye:true},'fronthair');
const ramp=independent.children[0];
assert.equal(ramp.y1,bounds[1]);
assert.equal(ramp.y2,bounds[3]);
assert.deepEqual([ramp.children[0]['stop-color'],ramp.children.at(-1)['stop-color']],[fringe.root,fringe.tip]);
console.log('Hair group colors persist, keep both independent pairs and leave imported colors unchanged.');

const tailStops=(bounds,edit,category='back2')=>{
  const node=document.createElementNS();
  hairFill(node,'tail-ramp',{key:'lock',bounds,shade:0},tail.root,'flat',{hairTipColor:tail.tip,...edit},category);
  return node.children[0];
};
for(const bounds of [[0,30,100,230],[40,100,95,150]]){
  const [,top,,bottom]=bounds;
  const dye=tailStops(bounds,{groupDye:true});
  assert.ok(dye.y1>top+(bottom-top)/2,'upper tail keeps the base color');
  assert.ok(dye.y2<bottom && dye.y2>top+.95*(bottom-top),'only a small solid patch remains at the tip');
  assert.deepEqual([dye.children[0]['stop-color'],dye.children.at(-1)['stop-color']],[tail.root,tail.tip]);
  const follow=tailStops(bounds,{});
  assert.deepEqual([follow.y1,follow.y2],[(472-1)*.1,(472-1)*.7]);
  for(const group of ['fronthair','back1','earhair','tuft']){
    const other=tailStops(bounds,{groupDye:true},group);
    assert.deepEqual([other.y1,other.y2],[top,bottom]);
  }
}
console.log('Only an independently dyed tail shifts the gradient toward the visible tips.');

const {previewHairFill}=await import('../public/like520/vector-studio/hairPresetCard.js');
for(const cat of ['fronthair','back2','earhair']){
  const node=document.createElementNS();
  const shape={key:'lock',bounds,shade:0};
  previewHairFill(imported,node,'thumb',shape,'var(--hair-preview)','flat',{},cat);
  const {root,tip}=hairGroupDye(imported,cat) || {root:imported.hairColor,tip:imported.hairTipColor};
  const g=node.children[0];
  assert.deepEqual([g.children[0]['stop-color'],g.children.at(-1)['stop-color']],[root,tip]);
  if(cat==='back2')assert.ok(g.y1>118 && g.y2<147);
}

mount('fronthair');
follow(true);
get('dualDye').checked=true;
get('dualDye').onchange();
function slide(id,value){
  const slider=get(id).firstElementChild,before=changes;
  for(const v of [40,value]){slider.valueAsNumber=v;slider.oninput();}
  slider.onchange();
  assert.equal(changes,before+1);
}
slide('dyeSample',20);
follow(false);
slide('groupDyeSample',80);
dye('groupTipDye','#112233');
assert.equal(draft.hairGroupDyes.fronthair.tip,'#112233');
assert.equal(draft.hairBalance,20);
assert.equal(draft.hairGroupDyes.fronthair.balance,80);
for(const mid of [1,20,50,80,99]){
  const stops=tailStops(bounds,{hairBalance:mid}).children;
  assert.equal(stops[2].offset,mid/100);
  assert.ok(Math.abs(stops[0].offset-Math.max(0,mid/50-1))<1e-9);
  assert.ok(Math.abs(stops.at(-1).offset-Math.min(1,mid/50))<1e-9);
}
const restored=readProject(JSON.parse(JSON.stringify({...next,...draft})),catalog);
assert.equal(restored.hairBalance,20);
assert.equal(restored.hairGroupDyes.fronthair.balance,80);
for(const [cat,mid] of [['fronthair',.8],['earhair',.2]]){
  const node=document.createElementNS();
  previewHairFill(restored,node,'thumb',{key:'lock',bounds,shade:0},'#111111','flat',{},cat);
  assert.equal(node.children[0].children[2].offset,mid);
}
for(const balance of [0,100]){
  slide('dyeSample',balance);
  slide('groupDyeSample',balance);
  const look=readProject(JSON.parse(JSON.stringify({...next,...draft})),catalog);
  for(const cat of ['fronthair','earhair']){
    const node=document.createElementNS();
    previewHairFill(look,node,'thumb',{key:'lock',bounds,shade:0},'#111111','flat',{},cat);
    const group=hairGroupDye(look,cat);
    const expected=balance===0?(group?.tip || look.hairTipColor):(group?.root || look.hairColor);
    assert.deepEqual(node.children[0].children.map(s=>s['stop-color']),Array(5).fill(expected));
  }
}
