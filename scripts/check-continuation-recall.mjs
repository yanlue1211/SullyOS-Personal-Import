import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
const src = readFileSync(new URL('../utils/memoryPalace/formatter.ts', import.meta.url),'utf8')
const code = src.slice(src.indexOf('async function supplementContinuations'),src.indexOf('async function buildBoxItem'))
const fill = Function('withBoxRender',stripTypeScriptTypes(code)+'; return supplementContinuations')((i,box)=>({...i,box}))
const box = (id,predecessorBoxId,charId='x')=>({id,name:id,predecessorBoxId,charId})
const boxes = [box('a'),box('b','a'),box('c','b'),box('d','a','y'),box('e','e')]
const item = id=>({box:{id,heading:id}})
const run = async (initial,cap=20,db=boxes,recent=[],render=b=>item(b.id))=>
    (await fill(initial,cap,db,'x',new Map(recent.map(id=>[id,true])),render)).map(i=>i.box?.id || i.id)
const a=item('a'),b=item('b'),c=item('c')
const rest=Array.from({length:19},(_,i)=>({id:i+1}))
assert.deepEqual(await run([a,...rest]),['a',...rest.slice(0,18).map(i=>i.id),'b'])
assert.deepEqual(await run([b],2),['b','c'])
assert.deepEqual(await run([c]),['c','b'])
assert.deepEqual(await run([a,b],2),['a','b'])
assert.deepEqual(await run([a],20,boxes,['b']),['a'])
assert.deepEqual(await run([a],20,boxes,[],()=>null),['a'])
assert.deepEqual(await run([a,{id:2,guaranteed:true}],2),['a',2])
assert.deepEqual(await run([rest[0],a],2),[1,'a'])
assert.deepEqual(await run([a]),['a','b'])
assert.deepEqual(await run([a],20,[box('a'),...rest.map(i=>box(String(i.id),'a'))]),['a','1','2','3'])
assert.deepEqual(await run([item('e')]),['e'])
assert.deepEqual(await run([a],20,[box('a','b'),box('b','a')]),['a'])
console.log('continuation recall checks passed')
