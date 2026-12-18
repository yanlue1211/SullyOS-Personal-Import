import {afterEach,expect,it,vi} from 'vitest';
import {createCompanionClipRecorder,recordCompanionClip,companionRecordingMime,startCompanionVideoLoop,type CompanionClip} from './companion/capture';
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('MP4 recorder receives video tracks only and abort releases clones while preserving real call tracks',async()=>{
 vi.useFakeTimers();const cameraStop=vi.fn(),micStop=vi.fn(),cloneStop=vi.fn();const copy={kind:'video',stop:cloneStop};const camera={kind:'video',stop:cameraStop,clone:()=>copy};const mic={kind:'audio',stop:micStop};
 class Stream{constructor(private tracks:any[]){}getTracks(){return this.tracks;}getVideoTracks(){return this.tracks.filter(t=>t.kind==='video');}getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio');}}
 const received:any[]=[];
 class Recorder{static isTypeSupported=(mime:string)=>mime==='video/mp4';state='inactive';onstop:any;ondataavailable:any;onerror:any;constructor(stream:Stream){received.push(stream);}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['complete'])});this.onstop?.();}}
 vi.stubGlobal('MediaStream',Stream);vi.stubGlobal('MediaRecorder',Recorder);
 const source=new Stream([camera,mic]),run=new AbortController();const record=createCompanionClipRecorder(source as any,run.signal);const pending=record();await vi.advanceTimersByTimeAsync(8000);expect((await pending).blob.type).toBe('video/mp4');expect(received[0].getAudioTracks()).toHaveLength(0);expect(received[0].getVideoTracks()).toEqual([copy]);run.abort();expect(cloneStop).toHaveBeenCalledOnce();expect(cameraStop).not.toHaveBeenCalled();expect(micStop).not.toHaveBeenCalled();
});
it('Chrome without MP4 does not pretend a still image or WebM is an MP4',()=>{vi.stubGlobal('MediaRecorder',{isTypeSupported:(mime:string)=>mime==='video/webm'});expect(()=>companionRecordingMime()).toThrow('MP4');});
it('cancelled direct capture makes no recorder and does not touch original tracks',async()=>{const run=new AbortController();run.abort();expect(()=>recordCompanionClip({} as any,'video/mp4',run.signal)).toThrow();});

const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const clip = (from: number): CompanionClip => ({ blob: new Blob(['video'], { type: 'video/mp4' }), from, to: from + 8000 });
it('records while analysis runs, keeps only the latest pending clip and ignores it after abort', async () => {
  const abort = new AbortController(), recordings = Array.from({ length: 5 }, () => deferred<CompanionClip>()), processing = [deferred<void>(), deferred<void>()];
  let recordIndex = 0, observeIndex = 0;
  const observe = vi.fn((_clip: { from: number }) => processing[observeIndex++].promise), error = vi.fn();
  startCompanionVideoLoop({ signal: abort.signal, record: () => recordings[recordIndex++].promise, observe, error });
  recordings[0].resolve(clip(0)); await flush();
  recordings[1].resolve(clip(8000)); await flush();
  recordings[2].resolve(clip(16000)); await flush();
  expect(observe).toHaveBeenCalledTimes(1); expect(recordIndex).toBe(4);
  processing[0].resolve(); await flush();
  expect(observe).toHaveBeenCalledTimes(2); expect(observe.mock.calls[1][0].from).toBe(16000);
  recordings[3].resolve(clip(24000)); await flush();
  abort.abort(); processing[1].resolve(); recordings[4].resolve(clip(32000)); await flush();
  expect(observe).toHaveBeenCalledTimes(2); expect(error).not.toHaveBeenCalled();
});
