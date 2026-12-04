import type { SpeechTone } from './doubaoProtocol';

/** Browser-only streaming recognizer for the demo. Paid file STT is not relabelled as realtime. */
export interface ListeningDiagnostics {
  device: string;
  contextState: string;
  sampleRate: number;
  rms: number;
  packets: number;
  responses: number;
  quietSeconds: number;
  muted: boolean;
}
export interface ListeningCallbacks {
  /** Estimated local capture time from a provider's audio timeline. */
  speechTime?(at: number): void;
  speech(): void; partial(text: string): void; final(text: string, tones?: SpeechTone[]): void; error(message: string, setting?: 'stt'): void;
  speechEnded?(): void;
  state?(message: string): void;
  diagnostics?(data: ListeningDiagnostics): void;
}
export const canListenContinuously = () => false;

export function startCompanionListening(_callbacks:ListeningCallbacks):never {throw Error('未启用浏览器语音识别，请选择 API 转写或文字输入');}
