import { TURN_PAUSE_MS, type CaptureProgress } from '../audio/speechTurn';

/** Phone-only meter: one frame represents actual captured samples, not elapsed wall time. */
export interface CallMeter { rms: number; elapsedMs: number; }
export class ContinuousCallGate {
    private noise = .00025;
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
        const threshold = this.spoken ? Math.max(.00065, this.noise * 1.35 + .0001)
            : Math.max(.001, this.noise * 2 + .00015);
        if (!this.spoken) {
            if (rms >= threshold) {
                this.candidateMs += frameMs;
                if (this.candidateMs >= 80) {
                    this.spoken = true;
                    this.quietMs = 0;
                    return 'speaking';
                }
            } else {
                this.candidateMs = 0;
                // Learn only below the opening threshold; no mandatory half-second blind window.
                this.noise = this.noise * .97 + rms * .03;
            }
            return 'waiting';
        }
        // Freeze the floor for this turn. Any audible resumption immediately resets silence.
        if (rms >= threshold) this.quietMs = 0;
        else this.quietMs += frameMs;
        if (this.quietMs >= TURN_PAUSE_MS) return 'complete';
        return this.quietMs >= 300 ? 'pausing' : 'speaking';
    }
}
