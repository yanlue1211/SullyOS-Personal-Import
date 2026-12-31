// A background refresh may wait for the composer. User-requested replies never
// use this gate. No draft text, actor identifiers or subscriptions per key.
let lastEdit = -Infinity;
const quietMs = 3500;
export function noteComposerInput() { lastEdit = performance.now(); }

// One bounded wait budget per member, shared by all the preparation stages.
// Always give pending keyboard events a task boundary before rechecking.
export function snapshotInputGate() {
    let remaining = 12000;
    return function checkpoint(): Promise<void> | undefined {
        if (typeof document === 'undefined' || document.hidden || document.visibilityState === 'hidden') return;
        if (performance.now() - lastEdit > quietMs && !document.querySelector?.('textarea.sully-chat-textarea:focus')) return;
        const started = performance.now();
        return new Promise<void>(resolve => {
            let timer: ReturnType<typeof setTimeout>;
            const finish = () => {
                clearTimeout(timer);
                document.removeEventListener('visibilitychange', check);
                remaining = Math.max(0, remaining - (performance.now() - started));
                resolve();
            };
            function check() {
                clearTimeout(timer);
                const now = performance.now();
                const delay = Math.min(quietMs - (now - lastEdit), remaining - (now - started));
                if (document.hidden || document.visibilityState === 'hidden' || delay <= 0) return finish();
                timer = setTimeout(check, Math.ceil(delay));
            }
            timer = setTimeout(check, 20);
            document.addEventListener('visibilitychange', check);
        });
    };
}
