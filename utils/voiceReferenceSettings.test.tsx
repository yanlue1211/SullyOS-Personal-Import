// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../features/personal/chatMedia/voiceReference', () => ({
  VOICE_REFERENCE_CHANGED:'personal-voice-reference-changed', getVoiceReference:vi.fn(async()=>null),
  saveVoiceReference:vi.fn(), setVoiceReferenceEnabled:vi.fn(), deleteVoiceReference:vi.fn(),
}));
import VoiceReferenceSettings from '../components/settings/VoiceReferenceSettings';
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async()=>root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function clickRecord() {
  await act(async()=>root.render(<VoiceReferenceSettings/>));
  const button=[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('录制平常语气'))!;
  await act(async()=>button.click());
}
it('releases a late microphone permission after settings unmount without starting a recorder', async () => {
  let resolve!: (stream: MediaStream) => void;
  const stop=vi.fn(), construct=vi.fn();
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:()=>new Promise<MediaStream>(r=>resolve=r)}});
  vi.stubGlobal('MediaRecorder', construct);
  await clickRecord();
  await act(async()=>root.unmount());
  await act(async()=>resolve({getTracks:()=>[{stop}]} as unknown as MediaStream));
  expect(stop).toHaveBeenCalledOnce(); expect(construct).not.toHaveBeenCalled();
  // Keep teardown's root valid after the explicit early unmount.
  root=createRoot(host);
});
it('stops live recording and all microphone tracks when leaving the settings', async () => {
  const trackStop=vi.fn(), recorderStop=vi.fn();
  class Recorder {
    static isTypeSupported=()=>true;
    state='inactive'; mimeType='audio/webm';
    start(){this.state='recording';}
    stop(){this.state='inactive';recorderStop();}
  }
  vi.stubGlobal('MediaRecorder',Recorder);
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop:trackStop}]})}});
  await clickRecord();
  expect(host.textContent).toContain('停止录制');
  await act(async()=>root.unmount());
  expect(recorderStop).toHaveBeenCalledOnce(); expect(trackStop).toHaveBeenCalledOnce();
  root=createRoot(host);
});
