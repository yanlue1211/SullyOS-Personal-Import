// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {emptyState,newNetwork} from '../features/interweave/model';
const mock=vi.hoisted(()=>({read:vi.fn(),save:vi.fn()}));
vi.mock('../features/interweave/storage',()=>({readState:mock.read,saveState:mock.save,CHANGED:'interweave-updated'}));
import {useRelationshipDraft} from '../features/interweave/useDraft';
let api:ReturnType<typeof useRelationshipDraft>,root:Root,host:HTMLDivElement;
function Fixture(){api=useRelationshipDraft();return <p>{api.dirty?'pending':'saved'}{api.error}</p>;}
const deferred=<T,>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};};
async function mount(){host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<Fixture/>));}
beforeEach(()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;mock.read.mockReset();mock.save.mockReset();mock.read.mockResolvedValue(emptyState());mock.save.mockImplementation(async s=>({...s,revision:s.revision+1}));vi.useFakeTimers();});
afterEach(async()=>{await act(async()=>root?.unmount());host?.remove();vi.useRealTimers();});
describe('relationship auto-save',()=>{
 it('batches typing and ignores no-op display changes',async()=>{await mount();await act(async()=>api.edit(()=>{}));await act(async()=>vi.advanceTimersByTimeAsync(800));expect(mock.save).not.toHaveBeenCalled();await act(async()=>{api.edit(s=>s.networks.push(newNetwork('one')));api.edit(s=>{s.networks[0].description='second';});});await act(async()=>vi.advanceTimersByTimeAsync(650));expect(mock.save).toHaveBeenCalledTimes(1);expect(api.state.networks[0].description).toBe('second');expect(api.dirty).toBe(false);});
 it('serializes pending edits without losing text or rolling back revision',async()=>{await mount();const first=deferred<any>();mock.save.mockImplementationOnce(()=>first.promise);await act(async()=>api.edit(s=>s.networks.push(newNetwork('one'))));let saving!:Promise<boolean>;await act(async()=>{saving=api.save();});await act(async()=>api.edit(s=>{s.networks[0].name='typed during write';}));expect(mock.save).toHaveBeenCalledTimes(1);await act(async()=>{first.resolve({...mock.save.mock.calls[0][0],revision:1});await saving;});expect(mock.save).toHaveBeenCalledTimes(2);expect(mock.save.mock.calls[1][0].revision).toBe(1);expect(api.state.revision).toBe(2);expect(api.state.networks[0].name).toBe('typed during write');expect(api.dirty).toBe(false);});
 it('retains failed drafts and requires explicit retry, never rebases external deletions',async()=>{await mount();mock.save.mockRejectedValueOnce(Error('revision conflict'));await act(async()=>api.edit(s=>s.networks.push(newNetwork('keep draft'))));await act(async()=>vi.advanceTimersByTimeAsync(650));expect(api.error).toContain('revision conflict');expect(api.dirty).toBe(true);window.dispatchEvent(new Event('interweave-updated'));expect(api.state.networks[0].name).toBe('keep draft');await act(async()=>api.edit(s=>{s.networks[0].description='still typing';}));await act(async()=>vi.advanceTimersByTimeAsync(1000));expect(mock.save).toHaveBeenCalledTimes(1);await act(async()=>{await api.save();});expect(api.dirty).toBe(false);expect(api.state.networks[0].description).toBe('still typing');});
 it('flushes on unmount and refuses to replace an edited draft with an old read',async()=>{const reading=deferred<any>();mock.read.mockReturnValue(reading.promise);await mount();await act(async()=>api.edit(s=>s.networks.push(newNetwork('newer'))));await act(async()=>reading.resolve(emptyState()));expect(api.state.networks[0].name).toBe('newer');await act(async()=>root.unmount());expect(mock.save).toHaveBeenCalledTimes(1);});
});
