// Audio observation only. MediaRecorder still owns the actual recording.
class SullyCallMeter extends AudioWorkletProcessor {
    constructor() {
        super();
        this.count = 0;
        this.sum = 0;
        this.squares = 0;
        this.frameLength = Math.max(128, Math.round(sampleRate * .04));
    }
    process(inputs) {
        const input = inputs[0]?.[0];
        if (!input) return true;
        for (const x of input) {
            this.sum += x; this.squares += x * x; this.count++;
            if (this.count >= this.frameLength) {
                const mean = this.sum / this.count;
                const rms = Math.sqrt(Math.max(0, this.squares / this.count - mean * mean));
                this.port.postMessage({ rms, frameMs: this.count / sampleRate * 1000 });
                this.count = 0; this.sum = 0; this.squares = 0;
            }
        }
        return true;
    }
}
registerProcessor('sully-call-meter', SullyCallMeter);
