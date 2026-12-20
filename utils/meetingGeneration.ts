import { throwIfAborted } from './abortSignal';

/** 与请求超时等传输层 AbortError 区分，避免把真实错误当成用户主动停止。 */
export class MeetingStoppedError extends Error {}

/** 普通见面和剧场的单轮请求。用户输入先落库，收到有效正文后才开始不可打断的回复写入。 */
export class MeetingGeneration {
    private readonly controller = new AbortController();
    readonly signal = this.controller.signal;
    private settled = false;

    constructor(readonly purpose: string) {}

    stop = (reason: '停止' | '退出'): boolean => {
        if (this.settled) return false;
        this.settled = true;
        this.controller.abort();
        return true;
    };

    finish(): void {
        throwIfAborted(this.signal);
        if (this.settled) return;
        this.settled = true;
    }

    /** 只用于读取和请求。部分中转和原生传输不能立即结束，停止后不再等它们返回。 */
    async wait<T>(task: Promise<T>): Promise<T> {
        let abort!: () => void;
        const cancelled = new Promise<never>((_, reject) => {
            abort = () => reject(new DOMException('已停止生成', 'AbortError'));
            this.signal.addEventListener('abort', abort, { once: true });
            if (this.signal.aborted) abort();
        });
        try {
            const result = await Promise.race([task, cancelled]);
            throwIfAborted(this.signal);
            return result;
        } finally {
            this.signal.removeEventListener('abort', abort);
        }
    }
}

/** Only race reads/network. Once the answer is accepted, writes must finish together. */
export async function acceptMeetingReply<T>(generation:MeetingGeneration,request:()=>Promise<T>):Promise<T> {
    try {
        throwIfAborted(generation.signal);
        const value=await generation.wait(request());
        generation.finish();
        return value;
    } catch(error) {
        if(generation.signal.aborted) throw new MeetingStoppedError('已停止生成');
        generation.finish();
        throw error;
    }
}

/** Opening previews have no database row. Only an interrupted preview can be
 * picked up again, by the same character and opening mode in this tab. */
type Opening = 'approach' | 'invite';
type Preview = { mode: Opening; generation: MeetingGeneration; result: Promise<string> };
const previews = new Map<string, Preview>();

export function discardPreview(charId: string) {
    previews.get(charId)?.generation.stop('退出');
    previews.delete(charId);
}

export function consumePreview(charId: string, preview: Preview) {
    if (previews.get(charId) === preview) previews.delete(charId);
}

export function openPreview(charId: string, mode: Opening, request: (g: MeetingGeneration) => Promise<string>) {
    const previous = previews.get(charId);
    if (previous?.mode === mode && !previous.generation.signal.aborted) return previous;
    discardPreview(charId);
    const generation = new MeetingGeneration('开场');
    const result = request(generation);
    const preview = { mode, generation, result };
    previews.set(charId, preview);
    result.then(() => {
        // Give a detached screen time to return without replaying an old preview indefinitely.
        if (previews.get(charId) === preview) setTimeout(() => consumePreview(charId, preview), 300_000);
    }, () => consumePreview(charId, preview));
    return preview;
}
