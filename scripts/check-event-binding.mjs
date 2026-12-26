import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'
const source = readFileSync(new URL('../utils/memoryPalace/eventBox.ts', import.meta.url), 'utf8')
const db = () => {
  const data = new Map()
  return { data, getById: async id => structuredClone(data.get(id)), save: async x => data.set(x.id, structuredClone(x)), delete: async id => data.delete(id) }
}
for (const mode of ['mixed','same','archived','limit','manual','sealed','full','foreign']) {
  const nodes = db(), boxes = db()
  const api = Function('MemoryNodeDB','EventBoxDB','EVENT_BOX_LIVE_HARD_CAP','EVENT_BOX_SEAL_THRESHOLD',
    stripTypeScriptTypes(source.replace(/^import .*$/gm,'').replace(/^export /gm,'')) +
    '\nreturn {newEventBox,bindMemoriesIntoEventBox,manuallyBindMemories}')(nodes,boxes,15,12)
  const tags = ['录制','返程']
  const a = api.newEventBox('c','节目收工',tags), b = api.newEventBox('c',mode==='mixed'||mode==='manual'?'周末约饭':a.name,tags)
  if(mode==='sealed') a.sealed=true
  if(mode==='archived') a.summaryNodeId='summary'
  for(const box of [a,b]){
    const count = mode==='limit'?6:mode==='full'&&box===a?15:1
    for(let i=0;i<count;i++){
      const id=box.id+i
      box.liveMemoryIds.push(id)
      await nodes.save({id,eventBoxId:box.id,charId:'c'})
    }
    await boxes.save(box)
  }
  await nodes.save({id:'n',charId:mode==='foreign'?'d':'c'})
  if(mode==='manual') await api.manuallyBindMemories('c',a.liveMemoryIds[0],b.liveMemoryIds[0])
  else await api.bindMemoriesIntoEventBox('c',[a,b].map(box=>({newMemoryId:'n',existingMemoryId:box.liveMemoryIds[0]})),[{newMemoryId:'n',eventName:a.name,eventTags:tags}])
  const target=nodes.data.get('n').eventBoxId
  if(mode==='manual'||mode==='same') assert.equal(boxes.data.size,1)
  else if(mode==='sealed'||mode==='full') assert.equal(boxes.data.get(target).predecessorBoxId,a.id)
  else if(mode==='foreign') assert.equal(target,undefined)
  else { assert.equal(boxes.data.size,2); assert.equal(target,a.id) }
  for(const box of boxes.data.values()) for(const id of box.liveMemoryIds) assert.equal(nodes.data.get(id).eventBoxId,box.id)
}
console.log('event box binding checks passed')
