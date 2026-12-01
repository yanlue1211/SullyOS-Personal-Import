import React from 'react';
import { createRoot } from 'react-dom/client';
import VoiceReferenceSettings from '../../components/settings/VoiceReferenceSettings';
import { DB } from '../../utils/db';
import { audioBlobToPayload, buildTestToneWav, describeAudioWithAudioApi, recognizeUserRecording } from '../../utils/audioApi';
import { getVoiceReference } from '../../features/personal/chatMedia/voiceReference';
const config = {enabled:true,baseUrl:location.origin + '/voice-reference-test/v1',apiKey:'mock',model:'mock'};
(window as any).voiceReferenceTest = {
  getVoiceReference, DB,
  recognize: async () => recognizeUserRecording(await audioBlobToPayload(buildTestToneWav()),config),
  music: async () => describeAudioWithAudioApi(await audioBlobToPayload(buildTestToneWav()),config),
};
createRoot(document.getElementById('root')!).render(<main className="p-4 max-w-xl mx-auto"><VoiceReferenceSettings/></main>);
