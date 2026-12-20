import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadStudioAssets,loadPetAssets} from '../public/like520/vector-studio/vectorAssets.js';
import {fitsBody,readFigure,garmentShelf,figurePath} from '../public/like520/vector-studio/figure.js';
import {moonBow} from '../public/like520/vector-studio/moonBow.js';
globalThis.fetch=async url=>({ok:true,json:async()=>JSON.parse(readFileSync(url,'utf8'))});
const [,,figures,,,looks]=await loadStudioAssets();
assert.equal(figures.clothes.filter(g=>g.id===moonBow.id).length,1);
assert.equal(garmentShelf(moonBow),'bow');
assert.ok(!looks.find(l=>l.name==='月光圆舞').clothes.bow.includes(moonBow.id));
assert.ok(!figurePath(moonBow.parts[0]).includes('NaN'));
for(const body of ['01','02']){
  assert.ok(fitsBody(moonBow,body));
  for(const bow of [moonBow.id,moonBow.id+'-copy-2']){
    const figure=readFigure({body,clothes:{bow}});
    assert.equal(figure.clothes.bow,bow);
    const live=await loadPetAssets({figure});
    assert.ok(live.figures.clothes.some(g=>g.id===moonBow.id && g.parts[0].regions.some(r=>r.key==='moon')));
  }
}
assert.ok(!(await loadPetAssets({figure:{clothes:{bow:'cloth-12'}}})).figures.clothes.some(g=>g.id===moonBow.id));
console.log('Moon bow catalog, original outfit, copies and pet loading passed');

// A browser can paint SVG arcs which the studio's portable style exporter
// cannot sample. Exercise every contour before it reaches recursive sampling.
const {rings,sampleRings}=await import('../public/like520/vector-studio/curves.js');
for(const region of moonBow.parts[0].regions){
  const paths=rings(region.curveD);
  assert.ok(paths.length && paths.every(ring=>ring.length && ring.flat(2).every(Number.isFinite)),region.key);
  for(const ring of sampleRings(region.curveD)){
    assert.ok(ring.length>=4 && ring.flat().every(Number.isFinite),region.key);
    assert.deepEqual(ring[0],ring.at(-1));
  }
}
console.log('Moon bow portable contours passed');
