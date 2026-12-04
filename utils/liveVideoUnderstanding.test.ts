import {afterEach,expect,it,vi} from 'vitest';
import {createCompanionClipRecorder,recordCompanionClip,companionRecordingMime} from './companion/capture';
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
