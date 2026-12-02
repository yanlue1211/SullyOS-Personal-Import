import {ContinuousCallGate} from '../features/personal/calls/callActivity';
import {waveformRms,SpeechAnalysisClock} from '../features/personal/audio/speechTurn';
import {describe,it,expect,vi,afterEach} from 'vitest';
import {SpeechTurnGate,captureSpeechTurn,captureSystemSpeech} from '../features/personal/calls/handsFree';
vi.mock('./speechToText',()=>({startStt:vi.fn()}));
import {startStt} from './speechToText';
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals();});
describe('hands-free voice turns',()=>{
 const calibrate=(gate:SpeechTurnGate,noise=.001)=>{for(let t=0;t<=500;t+=100)gate.update(noise,t);};
 it('does not send silence or a short spike',()=>{
  const gate=new SpeechTurnGate();calibrate(gate);
  gate.update(.1,600);for(let t=700;t<=4000;t+=100)expect(gate.update(.001,t)).toBe('waiting');expect(gate.hasSpeech).toBe(false);
 });
 it('waits through a mid-sentence pause and restarts countdown when quiet speech resumes',()=>{
  const gate=new SpeechTurnGate();calibrate(gate);
  for(let t=600;t<=1300;t+=100)gate.update(.3,t);
  for(let t=1400;t<=3200;t+=100)expect(gate.update(.001,t)).not.toBe('complete');
  for(let t=3300;t<=4000;t+=100)gate.update(.008,t);
  expect(gate.update(.001,5000)).toBe('pausing');expect(gate.remainingMs).toBe(3000);
  expect(gate.update(.001,7900)).toBe('pausing');expect(gate.update(.001,8000)).toBe('complete');
 });
 it('learns steady microphone noise above the old hard threshold and still ends after speech',()=>{
  const gate=new SpeechTurnGate();calibrate(gate,.025);
  for(let t=600;t<=2000;t+=100)expect(gate.update(.025,t)).toBe('waiting');
  for(let t=2100;t<=3000;t+=100)gate.update(.12,t);
  expect(gate.hasSpeech).toBe(true);for(let t=3100;t<7000;t+=100)expect(gate.update(.025,t)).not.toBe('complete');
  expect(gate.update(.025,7000)).toBe('complete');
 });
 it('detects soft speech below the old fixed threshold',()=>{
  const gate=new SpeechTurnGate();calibrate(gate,.0005);
  for(let t=600;t<=1500;t+=100)gate.update(.008,t);
  expect(gate.hasSpeech).toBe(true);expect(gate.update(.0005,5500)).toBe('complete');
 });
 it('keeps a brief acknowledgement while ignoring a single noise spike',()=>{
  const gate=new SpeechTurnGate();calibrate(gate);gate.update(.03,600);gate.update(.03,700);expect(gate.hasSpeech).toBe(true);expect(gate.update(.001,4700)).toBe('complete');
 });
 it('stops late-acquired microphone tracks after cancellation without recording or sending',async()=>{
  vi.stubGlobal('MediaRecorder',class{});
  const stopped=vi.fn(),controller=new AbortController();let deliver:(s:any)=>void=()=>{};
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:vi.fn(()=>new Promise(resolve=>deliver=resolve))}});
  const result=captureSpeechTurn({} as AudioContext,controller.signal);controller.abort();deliver({getTracks:()=>[{stop:stopped}]});
  await expect(result).rejects.toHaveProperty('name','AbortError');expect(stopped).toHaveBeenCalledOnce();vi.unstubAllGlobals();
 });
 it('automatically ends browser speech after a pause and ignores late results after mute',async()=>{
  vi.useFakeTimers();vi.spyOn(performance,'now').mockImplementation(()=>Date.now());let callbacks:any;const stop=vi.fn(()=>callbacks.onEnd());
  vi.mocked(startStt).mockImplementation(async(_lang,cb)=>{callbacks=cb;return {stop};});
  const controller=new AbortController(),result=captureSystemSpeech({},'zh-CN',controller.signal);await Promise.resolve();callbacks.onPartial('我下班啦');
  await vi.advanceTimersByTimeAsync(4100);await expect(result).resolves.toBe('我下班啦');expect(stop).toHaveBeenCalledOnce();
  const second=new AbortController(),ignored=captureSystemSpeech({},'zh-CN',second.signal);await Promise.resolve();second.abort();callbacks.onFinal('不要发出去');await expect(ignored).rejects.toHaveProperty('name','AbortError');
 });
});

it('browser duplicate partials do not postpone forever and a missing end event has a bounded fallback',async()=>{
 vi.useFakeTimers();vi.spyOn(performance,'now').mockImplementation(()=>Date.now());let callbacks:any;
 const stop=vi.fn();vi.mocked(startStt).mockImplementation(async(_lang,cb)=>{callbacks=cb;return {stop};});
 const result=captureSystemSpeech({},'zh-CN',new AbortController().signal);await Promise.resolve();callbacks.onPartial('说完了');
 await vi.advanceTimersByTimeAsync(1600);callbacks.onPartial('说完了。');await vi.advanceTimersByTimeAsync(2500);expect(stop).toHaveBeenCalledOnce();
 await vi.advanceTimersByTimeAsync(1500);await expect(result).resolves.toBe('说完了。');
});

it('a browser-owned early end keeps the turn open and joins speech resumed within the pause window',async()=>{
 vi.useFakeTimers();vi.spyOn(performance,'now').mockImplementation(()=>Date.now());const sessions:any[]=[];
 vi.mocked(startStt).mockImplementation(async(_lang,cb)=>{sessions.push(cb);return {stop:()=>cb.onEnd?.()};});
 const result=captureSystemSpeech({},'zh-CN',new AbortController().signal);await Promise.resolve();sessions[0].onPartial('我今天');
 await vi.advanceTimersByTimeAsync(1000);sessions[0].onFinal('我今天');sessions[0].onEnd();await vi.advanceTimersByTimeAsync(150);expect(sessions).toHaveLength(2);
 sessions[1].onPartial('还没有说完');await vi.advanceTimersByTimeAsync(4100);await expect(result).resolves.toBe('我今天 还没有说完');
});

it('DC offset in a quiet microphone is not measured as continuous speech',()=>{
 expect(waveformRms(new Float32Array(2048).fill(.04))).toBeLessThan(.00001);
 const samples=Float32Array.from({length:2048},(_,i)=>.04+(i%2?.001:-.001));
 expect(waveformRms(samples)).toBeCloseTo(.001,5);
});
it('recognizes an audio clock that froze even while the recorder is running',()=>{
 const clock=new SpeechAnalysisClock();expect(clock.healthy(0,'running',0)).toBe(true);
 expect(clock.healthy(0,'running',800)).toBe(false);expect(clock.healthy(.1,'running',900)).toBe(true);
 expect(clock.healthy(.1,'suspended',1000)).toBe(false);
});
it('adapts to a stationary AGC noise floor that rose after speech instead of recording indefinitely',()=>{
 const gate=new SpeechTurnGate();for(let t=0;t<=500;t+=100)gate.update(.001,t);
 for(let t=600;t<=1600;t+=100)gate.update(.12,t);
 let completed=0;for(let t=1700;t<=9000;t+=100){if(gate.update(.012,t)==='complete'){completed=t;break;}}
 expect(completed).toBeGreaterThan(5000);expect(completed).toBeLessThan(9000);
});
it('does not absorb modulated quiet speech into the newly learned noise floor',()=>{
 const gate=new SpeechTurnGate();for(let t=0;t<=500;t+=100)gate.update(.001,t);
 for(let t=600;t<=1600;t+=100)gate.update(.3,t);
 for(let t=1700;t<=9700;t+=100)expect(gate.update(t%300===0?.018:.008,t)).not.toBe('complete');
});
it('an analysis interruption does not count as a long silence',()=>{
 const gate=new SpeechTurnGate();for(let t=0;t<=500;t+=100)gate.update(.001,t);
 for(let t=600;t<=1300;t+=100)gate.update(.06,t);
 for(let t=1400;t<=6400;t+=100)gate.hold(t);
 expect(gate.update(.001,6500)).not.toBe('complete');expect(gate.update(.001,10400)).toBe('complete');
});
it('allows a resuming voice at the countdown boundary to confirm before sending',()=>{
 const gate=new SpeechTurnGate();for(let t=0;t<=500;t+=100)gate.update(.001,t);
 for(let t=600;t<=1300;t+=100)gate.update(.06,t);
 for(let t=1400;t<=5200;t+=100)gate.update(.001,t);
 expect(gate.update(.02,5300)).not.toBe('complete');expect(gate.update(.02,5400)).toBe('speaking');
});

it('does not calibrate an opening speaking voice as permanent noise',()=>{
 const gate=new SpeechTurnGate(),levels=[.02,.065,.03,.08,.025];
 levels.forEach((value,index)=>gate.update(value,index*100));
 for(let t=500;t<=1500;t+=100)gate.update(t%300?.025:.07,t);
 expect(gate.hasSpeech).toBe(true);expect(gate.update(.001,5500)).toBe('complete');
});
it('detects a low-level voice that was below the old absolute floor',()=>{
 const gate=new SpeechTurnGate();for(let t=0;t<=500;t+=100)gate.update(.0001,t);
 for(let t=600;t<=1300;t+=100)gate.update(.0025,t);
 expect(gate.hasSpeech).toBe(true);expect(gate.update(.0001,5300)).toBe('complete');
});
it('recovers if a stationary startup sample was too high but subsequent speech is modulated',()=>{
 const gate=new SpeechTurnGate();for(let t=0;t<=500;t+=100)gate.update(.025,t);
 for(let t=600;t<=2600;t+=100)gate.update(t%300?.01:.055,t);
 expect(gate.hasSpeech).toBe(true);
});

describe('continuous phone-only voice activity',()=>{
 it('detects immediate quiet speech without a calibration blind window',()=>{
  const gate=new ContinuousCallGate();
  expect(gate.update(.0015,40)).toBe('waiting');
  expect(gate.update(.0015,40)).toBe('waiting');
  expect(gate.hasSpeech).toBe(false);
  for(let i=0;i<5;i++)expect(gate.update(.008,40)).toBe('waiting');
  expect(gate.update(.008,40)).toBe('speaking');
  expect(gate.hasSpeech).toBe(true);
 });
 it('ignores a single spike and waits without producing a silent turn',()=>{
  const gate=new ContinuousCallGate();
  gate.update(.2,40);
  for(let i=0;i<250;i++)expect(gate.update(.0001,40)).toBe('waiting');
  expect(gate.hasSpeech).toBe(false);
 });
 it('counts actual silent samples and immediately resets on a quiet resumed syllable',()=>{
  const gate=new ContinuousCallGate();
  for(let i=0;i<6;i++)gate.update(.03,40);
  for(let i=0;i<99;i++)expect(gate.update(.0001,40)).not.toBe('complete');
  expect(gate.remainingMs).toBe(40);
  expect(gate.update(.004,40)).toBe('speaking');
  expect(gate.remainingMs).toBe(4000);
  for(let i=0;i<99;i++)expect(gate.update(.0001,40)).not.toBe('complete');
  expect(gate.update(.0001,40)).toBe('complete');
 });
 it('does not count a missing audio interval as silence',()=>{
  const gate=new ContinuousCallGate();
  for(let i=0;i<6;i++)gate.update(.02,40);
  for(let i=0;i<90;i++)gate.update(.0001,40);
  gate.interrupt();expect(gate.remainingMs).toBe(4000);
  expect(gate.update(.0001,5000)).toBe('interrupted');
  expect(gate.update(.0001,40)).not.toBe('complete');
 });
});

it('browser speech events prevent slow transcript delivery from ending a speaking turn',async()=>{
 vi.useFakeTimers();vi.spyOn(performance,'now').mockImplementation(()=>Date.now());let callbacks:any;
 const stop=vi.fn(()=>callbacks.onEnd());vi.mocked(startStt).mockImplementation(async(_lang,cb)=>{callbacks=cb;return {stop};});
 const result=captureSystemSpeech({},'zh-CN',new AbortController().signal);await Promise.resolve();
 callbacks.onSpeechActivity(true);callbacks.onPartial('第一句');
 await vi.advanceTimersByTimeAsync(6500);expect(stop).not.toHaveBeenCalled();
 callbacks.onSpeechActivity(false);await vi.advanceTimersByTimeAsync(4100);
 expect(await result).toBe('第一句');expect(stop).toHaveBeenCalledOnce();
});

it('does not open a call turn on prolonged soft breath or restart the pause from it',()=>{
 const gate=new ContinuousCallGate();
 for(let i=0;i<200;i++)expect(gate.update(.0025+(i%4)*.0004,40)).toBe('waiting');
 expect(gate.hasSpeech).toBe(false);
 for(let i=0;i<6;i++)gate.update(.008,40);expect(gate.hasSpeech).toBe(true);
 const spoken=new ContinuousCallGate();for(let i=0;i<6;i++)spoken.update(.02,40);
 for(let i=0;i<99;i++)expect(spoken.update(.002,40)).not.toBe('complete');
 expect(spoken.update(.002,40)).toBe('complete');
});

it('accepts modulated soft syllables separated by short gaps without accepting low breath',()=>{
 const gate=new ContinuousCallGate();let speaking=false;
 for(let cycle=0;cycle<4;cycle++)for(const level of [.004,.012,.005,.01,.006])for(let frame=0;frame<5;frame++){
  if(gate.update(level/Math.sqrt(2),20)==='speaking')speaking=true;
 }
 expect(speaking).toBe(true);expect(gate.hasSpeech).toBe(true);
});
