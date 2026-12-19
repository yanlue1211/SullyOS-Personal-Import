import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chibiFace,applyChibiFace} from '../public/like520/vector-studio/chibiFace.js';
import {readProject,newProject,hairFill,hairPieceColor} from '../public/like520/vector-studio/geometry.js';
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
const controls=code.slice(code.indexOf('function syncDyeControls()'),code.indexOf('function renderHairGradients()'));
const nodes={},get=id=>nodes[id]??={style:{}};
const draft={hairColor:'#334455'};
let changes=0;
Function('$','project','remember','refreshEditor',controls)(get,draft,()=>changes++,()=>{});
get('dualDye').checked=true;
get('dualDye').onchange();
get('tipDye').value='#007788';
get('tipDye').onchange();
assert.equal(draft.hairTipColor,'#007788');
get('dualDye').checked=false;
get('dualDye').onchange();
assert.equal(draft.hairTipColor,undefined);
assert.equal(changes,3);
