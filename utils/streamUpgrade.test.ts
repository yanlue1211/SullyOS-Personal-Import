import { describe, it, expect, vi, afterEach } from 'vitest';
import { readChatLogBody, shouldUpgradeChatRequestToStream, upgradeChatBodyToStream, assembleUpgradedResponse } from './streamUpgrade';

// 透明流式升级：请求体改写 + SSE 响应拼回 JSON。
// 关键不变量：调用方拿到的最终 JSON 与不升级时结构等价（choices/usage/model）。

describe('upgradeChatBodyToStream', () => {
    it('stream:false → 升级为 stream:true + include_usage，其余字段不动', () => {
        const out = upgradeChatBodyToStream(JSON.stringify({ model: 'm', messages: [], stream: false, max_tokens: 8000 }));
        const parsed = JSON.parse(out!);
        expect(parsed.stream).toBe(true);
        expect(parsed.stream_options).toEqual({ include_usage: true });
        expect(parsed.max_tokens).toBe(8000);
    });

    it('缺省 stream → 同样升级', () => {
        const out = upgradeChatBodyToStream(JSON.stringify({ model: 'm', messages: [] }));
        expect(JSON.parse(out!).stream).toBe(true);
    });

    it('已是 stream:true（聊天主路径等自行开流的调用）→ 不碰，返回 null', () => {
        expect(upgradeChatBodyToStream(JSON.stringify({ model: 'm', stream: true }))).toBeNull();
    });

    it('非 JSON / 非对象 body → 返回 null 原样放行', () => {
        expect(upgradeChatBodyToStream('not-json')).toBeNull();
        expect(upgradeChatBodyToStream('[1,2]')).toBeNull();
    });
});

describe('assembleUpgradedResponse', () => {
    it('SSE 响应 → 拼回标准 chat.completion JSON', async () => {
        const sse = [
            'data: {"id":"c1","model":"real-backend","choices":[{"delta":{"role":"assistant","content":"你好"}}]}',
            'data: {"choices":[{"delta":{"content":"呀"}}]}',
            'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":2,"total_tokens":12}}',
            'data: [DONE]',
            '',
        ].join('\n');
        const upstream = new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        const out = await assembleUpgradedResponse(upstream);
        expect(out.headers.get('content-type')).toContain('application/json');
        const data = await out.json();
        expect(data.choices[0].message.content).toBe('你好呀');
        expect(data.model).toBe('real-backend');
        expect(data.usage.total_tokens).toBe(12);
    });

    it('OpenRouter 心跳先于 data 时仍拼回标准 JSON', async () => {
        const sse = [
            ': OPENROUTER PROCESSING',
            '',
            'data: {"id":"c2","choices":[{"delta":{"content":"心跳后"}}]}',
            'data: {"choices":[{"delta":{"content":"正常"}}]}',
            'data: [DONE]',
            '',
        ].join('\n');
        const upstream = new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        const out = await assembleUpgradedResponse(upstream);
        const data = await out.json();
        expect(data.choices[0].message.content).toBe('心跳后正常');
    });

    it('代理无视 stream 返回整包 JSON → 原文透传（重新包装）', async () => {
        const json = JSON.stringify({ choices: [{ message: { content: '整包' } }] });
        const upstream = new Response(json, { status: 200, headers: { 'Content-Type': 'application/json' } });
        const out = await assembleUpgradedResponse(upstream);
        expect((await out.json()).choices[0].message.content).toBe('整包');
    });

    it('上游用 200 SSE 返回内嵌 error 事件时，还原为非 2xx JSON 响应供诊断与调用方识别', async () => {
        const sse = [
            'data: {"error":{"message":"Model overloaded","type":"server_error","code":503}}',
            'data: [DONE]',
            '',
        ].join('\n');
        const upstream = new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        const out = await assembleUpgradedResponse(upstream);
        expect(out.ok).toBe(false);
        expect(out.status).toBe(503);
        const body = await out.json();
        expect(body.error.message).toContain('Model overloaded');
    });

    it('网关在正常流式 chunk 上附带空占位 error 对象（message 为空、code 为 null/0）时不误判为报错', async () => {
        const sse = [
            'data: {"id":"c3","error":{"message":"","type":"","param":null,"code":null},"choices":[{"delta":{"content":"正常正文"}}]}',
            'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
            'data: [DONE]',
            '',
        ].join('\n');
        const upstream = new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        const out = await assembleUpgradedResponse(upstream);
        expect(out.ok).toBe(true);
        const body = await out.json();
        expect(body.choices[0].message.content).toBe('正常正文');
    });

    it('底层流式读取抛出 __sullyUpstreamStreamError 时还原为非 2xx JSON 响应而非流中断异常', async () => {
        const errStream = new ReadableStream({
            start(controller) {
                controller.error(Object.assign(new Error('API Error: Overloaded [overloaded_error]'), {
                    __sullyUpstreamStreamError: true,
                    httpStatus: 529,
                }));
            },
        });
        const upstream = new Response(errStream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        const out = await assembleUpgradedResponse(upstream);
        expect(out.ok).toBe(false);
        expect(out.status).toBe(529);
        const body = await out.json();
        expect(body.error.message).toContain('Overloaded');
    });
});

describe('透明升级限定在选定的渠道', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    it('同源继承，跨站、端口变化和相似域名不继承，显式设置优先', () => {
        vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ baseUrl: 'https://a.test/v1', stream: true }) });
        expect(shouldUpgradeChatRequestToStream('https://a.test:443/chat/completions')).toBe(true);
        expect(shouldUpgradeChatRequestToStream('https://a.test/v1/chat/completions', false)).toBe(false);
        for (const host of ['a.test:8090', 'a.test.example', 'b.test']) {
            const url = 'https://' + host + '/chat/completions';
            expect(shouldUpgradeChatRequestToStream(url)).toBe(false);
            expect(shouldUpgradeChatRequestToStream(url, true)).toBe(true);
        }
    });
    it('损坏的设置不改写请求', () => {
        vi.stubGlobal('localStorage', { getItem: () => '{' });
        expect(shouldUpgradeChatRequestToStream('https://a.test/chat/completions')).toBe(false);
    });
    it.each(['event: error\ndata: busy', 'data: {"choices":[{"error":{"message":"busy"}}]}'])('半截正文不能掩盖 %s', async frame => {
        const out = await assembleUpgradedResponse(new Response('data: {"choices":[{"delta":{"content":"半"}}]}\n\n' + frame + '\n\ndata: [DONE]'));
        expect(out.status).toBe(502);
        expect((await out.json()).error.message).toContain('busy');
    });
    it('普通中断保持原异常', async () => {
        const err = new Error('offline');
        const body = new ReadableStream({ start(controller) { controller.error(err); } });
        await expect(assembleUpgradedResponse(new Response(body))).rejects.toBe(err);
    });
});

describe('调用记录的流式响应副本', () => {
    it('部分回复后有上游错误时不能按成功记账，原响应仍可独立读取', async () => {
        const text = 'data: {"choices":[{"delta":{"content":"开头"}}]}\n\ndata: {"error":{"status":429,"message":"busy"}}\n\n';
        const response = new Response(text);
        await expect(readChatLogBody(response.clone())).rejects.toMatchObject({httpStatus:429,__sullyUpstreamStreamError:true});
        expect(await response.text()).toBe(text);
    });
    it('报错事件没有 JSON 也按上游错误处理', async () => {
        await expect(readChatLogBody(new Response('event: error\ndata: overloaded\n\n'))).rejects.toMatchObject({httpStatus:502});
    });
    it.each(['data: {"error":null,"choices":[{"delta":{"content":"error"}}]}\ndata: [DONE]\n',
        '{"choices":[{"message":{"content":"error"}}]}',
        'data: {"choices":[],"usage":{"total_tokens":7}}\ndata: [DONE]\n'])('保留正常内容和用量 %s', async text => {
        expect(await readChatLogBody(new Response(text))).toBe(text);
    });
    it('正文真正断开时传递原错误', async () => {
        const error = new TypeError('Failed to fetch');
        const stream = new ReadableStream({start(c){ c.error(error); }});
        await expect(readChatLogBody(new Response(stream))).rejects.toBe(error);
    });
});
