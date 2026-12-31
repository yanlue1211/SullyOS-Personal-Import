/**
 * 透明流式升级（Transparent Stream Upgrade）
 *
 * 背景：仓库里有 40+ 处 LLM 调用点硬编码 `stream:false`（查手机 / 记忆宫殿 / 日程 /
 * 剧场 / 群聊 / 日记…）。非流式的长生成最容易撞网关/中转的空闲超时——连接上几十秒
 * 一个字节都不回，网关掐掉连接，表现为「回复被截断 / 半截 JSON」。
 *
 * 做法：在 OSContext 的全局 fetch 拦截器（所有 /chat/completions 的统一出口，与
 * 采样参数兼容层同一位置）做双向改写：
 *   - 请求侧：本次槽位开启流式，或未指定且同源主 API 开启时，把 `stream:false/缺省` 的请求体升级为
 *     `stream:true (+ stream_options.include_usage)`
 *   - 响应侧：把 SSE 攒齐拼回标准 chat.completion JSON，再交还调用方
 *
 * 调用方拿到的响应与升级前**字节级等价**（同样的 choices/usage 结构），但传输过程
 * 一直有字节在流，网关不会误判死连接。已经自己设了 `stream:true` 的调用（聊天主路径、
 * 见面、情绪评估）不碰——它们各自的解析链路（增量预览 / safeResponseJson）原样工作。
 *
 * 个别中转若拒绝 stream/stream_options，错误会原样交给调用方。不能在拦截器里自动
 * 重发付费生成请求：中转可能已经把第一份交给上游，静默重发会造成重复扣费。
 */

import { formatApiErrorPayload, isSseResponseText, parseSseToCompletion } from './safeApi';

const API_CONFIG_KEY = 'os_api_config';

// 个人版切换预设时已经把实际配置写入 os_api_config。地址无效时不猜测渠道。
export function shouldUpgradeChatRequestToStream(requestUrl: string, explicitSlotStream?: boolean): boolean {
    if (typeof explicitSlotStream === 'boolean') return explicitSlotStream;
    try {
        const main = JSON.parse(localStorage.getItem(API_CONFIG_KEY) || 'null');
        if (main?.stream !== true || !main.baseUrl || !requestUrl) return false;
        const base = globalThis.location?.href;
        const origin = new URL(main.baseUrl, base).origin;
        return origin !== 'null' && origin === new URL(requestUrl, base).origin;
    } catch {
        return false;
    }
}

/**
 * 把一个 chat/completions 请求体升级为流式。
 * 返回升级后的 body 字符串；不需要升级（已是流式 / 非 JSON / 非对象）返回 null。
 * 注意：调用方负责先判断本次开关（shouldUpgradeChatRequestToStream），本函数保持纯粹。
 */
export function upgradeChatBodyToStream(bodyStr: string): string | null {
    let parsed: any;
    try { parsed = JSON.parse(bodyStr); } catch { return null; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (parsed.stream === true) return null;  // 调用方自己开了流式：不碰
    parsed.stream = true;
    // include_usage：让末尾 chunk 带 usage，token 计费徽标 / API 调用记录不缺数
    parsed.stream_options = { include_usage: true };
    return JSON.stringify(parsed);
}

function hasMeaningfulSseError(val: unknown, depth = 0): boolean {
    if (val == null || val === false || val === '' || val === 0) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (typeof val === 'object') {
        if (depth > 3) return false;
        if (Array.isArray(val)) return val.some((item) => hasMeaningfulSseError(item, depth + 1));
        const rec = val as Record<string, unknown>;
        const entries = Object.entries(rec);
        if (entries.length === 0) return false;
        if ((rec.code === 0 || rec.code === '0') && !hasMeaningfulSseError(rec.message, depth + 1) && !hasMeaningfulSseError(rec.msg, depth + 1) && !hasMeaningfulSseError(rec.detail, depth + 1) && !hasMeaningfulSseError(rec.error, depth + 1)) {
            return false;
        }
        return entries.some(([k, v]) => {
            if ((k === 'code' || k === 'status') && (v === 0 || v === '0' || v === 200 || v === '200')) return false;
            return hasMeaningfulSseError(v, depth + 1);
        });
    }
    return true;
}

function streamFailure(message: string, code: unknown): Response {
    const status = Number(code);
    return new Response(JSON.stringify({ error: { message } }), {
        status: Number.isInteger(status) && status >= 400 && status <= 599 ? status : 502,
        headers: { 'Content-Type': 'application/json' },
    });
}

// 只检查由网页拦截器升级的流，保留个人版共用解析器、原生流式和 Worker 的处理方式。
function readStreamFailure(text: string): Response | undefined {
    let errorEvent = false;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) errorEvent = false;
        if (line.startsWith('event:')) errorEvent = line.slice(6).trim().toLowerCase() === 'error';
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') break;
        if (!payload || (!errorEvent && !payload.includes('"error"'))) continue;
        let chunk;
        try { chunk = JSON.parse(payload); } catch {
            if (errorEvent) return streamFailure(payload.slice(0, 240), 502);
            continue;
        }
        const choice = chunk?.choices?.[0];
        const error = [chunk?.error, choice?.error].find(value => hasMeaningfulSseError(value));
        if (!errorEvent && chunk?.type !== 'error' && error === undefined) continue;
        const detail = error ?? chunk;
        const code = detail?.status ?? detail?.http_status ?? detail?.code ?? chunk?.status;
        return streamFailure(formatApiErrorPayload(error === undefined ? chunk : { error }, 502), code);
    }
}

/**
 * 把（升级后拿到的）响应归一化回调用方期待的形态：
 *   - SSE 流 → 攒齐拼装成标准 chat.completion JSON（Content-Type: application/json）
 *   - 已是 JSON（代理无视 stream）/ 其他文本 → 原文重新包装（body 已被消费，必须重包）
 * 只在响应 ok 时调用；错误响应由调用方原样透传给业务层的错误处理。
 */
export async function assembleUpgradedResponse(response: Response): Promise<Response> {
    let text: string;
    try {
        text = await response.text();
    } catch (error: any) {
        if (!error?.__sullyUpstreamStreamError) throw error;
        return streamFailure(error.message || 'Upstream stream error', error.httpStatus);
    }
    if (isSseResponseText(text, response.headers.get('content-type'))) {
        const failure = readStreamFailure(text);
        if (failure) return failure;
        const assembled = parseSseToCompletion(text);
        if (assembled) {
            return new Response(JSON.stringify(assembled), {
                status: response.status,
                statusText: response.statusText,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        // 拼不出任何 chunk：按原文透传，让调用方的解析器报出带 preview 的错误
    }
    return new Response(text, {
        status: response.status,
        statusText: response.statusText,
        headers: { 'Content-Type': response.headers.get('content-type') || 'application/json' },
    });
}
