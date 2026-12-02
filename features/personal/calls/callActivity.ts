import { TURN_PAUSE_MS, type CaptureProgress } from '../audio/speechTurn';

/** Phone-only meter: one frame represents actual captured samples, not elapsed wall time. */
export interface CallMeter { rms: number; elapsedMs: number; }
export class ContinuousCallGate {
    private noise = .001;
    private candidateMs = 0;
    private spoken = false;
    private quietMs = 0;
    private totalMs = 0;
    get hasSpeech() { return this.spoken; }
    get elapsedMs() { return this.totalMs; }
    get remainingMs() { return Math.max(0, TURN_PAUSE_MS - this.quietMs); }
    interrupt() { this.candidateMs = 0; this.quietMs = 0; }
    update(rms: number, frameMs: number): CaptureProgress['state'] {
        if (!Number.isFinite(rms) || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) {
            this.interrupt(); return 'interrupted';
        }
        this.totalMs += frameMs;
        const threshold = this.spoken ? Math.max(.003, this.noise * 1.6 + .0002)
            : Math.max(.006, this.noise * 2.5 + .0005);
        if (!this.spoken) {
            if (rms >= threshold) {
                this.candidateMs += frameMs;
                if (this.candidateMs >= 240) {
                    this.spoken = true;
                    this.quietMs = 0;
                    return 'speaking';
                }
            } else {
                this.candidateMs = Math.max(0, this.candidateMs - frameMs * .2);
                // Let brief syllable gaps decay evidence; one spike still fades before it can open a turn.
                // Learn only below the opening threshold; no mandatory half-second blind window.
                this.noise = Math.min(.0025, this.noise * .97 + rms * .03);
            }
            return 'waiting';
        }
        // Freeze the floor for this turn. Speech-level resumption resets silence; low breath does not.
        if (rms >= threshold) this.quietMs = 0;
        else this.quietMs += frameMs;
        if (this.quietMs >= TURN_PAUSE_MS) return 'complete';
        return this.quietMs >= 300 ? 'pausing' : 'speaking';
    }
}
