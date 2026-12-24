import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { buildChatRequestPayload } from './chatRequestPayload';
import type { BuildChatPayloadInput } from './chatRequestPayload';
import { RealtimeContextManager } from './realtimeContext';
import { installSARModuleOnCharacter, installSARModuleOnUser } from './vrWorld/sarModuleRuntime';
import { SAR_MODULE_CATALOG } from './vrWorld/sarModuleShop';
import { ChatPrompts } from './chatPrompts';
import { toAnthropicRequest } from './anthropicApi';

// 即时对话（这一轮交给用户自己的 amsg worker 生成）那份 prompt 里，凡是 worker 到点
// 会自己补一遍的时效段，前端就不再烤进去：当前时间块、【真实世界感知系统】（节日 /
// 天气 / 热搜）、MCP 工具说明。两边都写的话，模型在同一份 prompt 里看到两个钟、两份
// 互不重叠的热搜（前端快照版 + worker 现拉版）、两套工具名。
//
// 本地私有的易变段（记忆宫殿召回、情绪 buff、音乐、群聊背景、日程、彼方、小程序）照常
// 保留——它们在发送那一刻是新鲜的，而 worker 拿不到。

const MCP_SERVERS_KEY = 'aetheros.mcp.servers';

const userProfile = { name: '小明' } as any;

const realtimeConfig = { weatherEnabled: true, newsEnabled: true } as any;

const baseInput = (): BuildChatPayloadInput => ({
    char: { id: 'char-timely', name: '阿一' } as any,
    userProfile,
    groups: [],
    emojis: [],
    categories: [],
    historyMsgs: [
        { id: 1, charId: 'char-timely', role: 'user', type: 'text', content: '在吗', timestamp: Date.now() },
    ] as any[],
    contextLimit: 20,
    realtimeConfig,
});

const joinMessages = (messages: Array<{ content: any }>): string =>
    messages.map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n');

it.each([false,true])('adds home phone background only to this request (worker=%s) and retains normal chat history', async timelyByWorker => {
    const input={...baseInput(),timelyByWorker};
    const background='【家园手机聊天】你们在客厅里用手机聊天。';
    const phone=await buildChatRequestPayload({...input,homePhoneContext:background});
    expect(joinMessages(phone.fullMessages)).toContain(background);
    expect(phone.systemPrompt).toContain(background);
    expect(phone.cleanedApiMessages.some(m=>m.role==='user'&&String(m.content).includes('在吗'))).toBe(true);
    const normal=await buildChatRequestPayload(input);
    expect(joinMessages(normal.fullMessages)).not.toContain(background);
    expect(input.char).not.toHaveProperty('homePhoneContext');
});

it('marks archived system records by provenance and caches all later history before changing state', async () => {
    const input=baseInput();
    input.historyMsgs=[
        {id:1,charId:input.char.id,role:'user',type:'text',content:'early',timestamp:1},
        {id:2,charId:input.char.id,role:'system',type:'moments_card',content:'archived Moments event',timestamp:2},
        {id:3,charId:input.char.id,role:'assistant',type:'text',content:'later stable answer',timestamp:3},
        {id:4,charId:input.char.id,role:'user',type:'text',content:'latest input',timestamp:4},
    ] as any;
    const payload=await buildChatRequestPayload(input);
    expect(payload.fullMessages[payload.volatileTailIndex]).toMatchObject({role:'system',name:'sully_live_context'});
    const archived=payload.fullMessages.find(m=>String(m.content).includes('archived Moments event'));
    expect(archived).toMatchObject({role:'system',name:'sully_history_context',content:'archived Moments event'});
    expect(input.historyMsgs[1]).not.toHaveProperty('name');
    const native=toAnthropicRequest({model:'c',messages:payload.fullMessages});
    const blocks=native.messages.flatMap((m:any)=>m.content);
    const cached=blocks.filter((b:any)=>b.cache_control);
    expect(cached.at(-1).text).toContain('latest input');
    expect(blocks.find((b:any)=>b.text?.includes('[System: 实时状态'))).not.toHaveProperty('cache_control');
});

it('本地仅节假日感知可独立注入一句，云端生成不烤进本地提醒', async () => {
    // Only the wall clock is frozen; IndexedDB callbacks must keep real timers.
    vi.useFakeTimers({toFake:['Date']}); vi.setSystemTime(new Date(2026, 8, 27, 12));
    const input = baseInput();
    input.realtimeConfig = { ...realtimeConfig, weatherEnabled: false, newsEnabled: false, userHolidays: { enabled: true, countryCode: 'CN' } };
    const reminder = '小明所在地中国 2026-09-27 为中秋节公共假期，实际休息与否以小明自己的日程和说明为准。';
    vi.spyOn(RealtimeContextManager, 'getUserHoliday').mockResolvedValue(reminder);
    const local = await buildChatRequestPayload(input);
    expect(joinMessages(local.fullMessages)).toContain(reminder);
    expect(RealtimeContextManager.getUserHoliday).toHaveBeenCalledWith(input.realtimeConfig, '小明');
    const disabled = await buildChatRequestPayload({ ...input, char: { ...input.char, timeAwarenessEnabled: false } });
    expect(joinMessages(disabled.fullMessages)).not.toContain(reminder);
    const cloud = await buildChatRequestPayload({ ...input, timelyByWorker: true });
    expect(joinMessages(cloud.fullMessages)).not.toContain(reminder);
    vi.useRealTimers();
});

it('keeps this request history when the archive waterline advances during async prompt construction', async () => {
    const input = baseInput();
    input.char = { ...input.char, autoArchiveEnabled: true, contextRangeMode: 'adaptive' };
    const key = `mp_lastMsgId_${input.char.id}`;
    localStorage.setItem(key, '0');
    const original = ChatPrompts.buildSystemPromptParts;
    vi.spyOn(ChatPrompts, 'buildSystemPromptParts').mockImplementation(async (...args) => {
        const result = await original(...args);
        localStorage.setItem(key, '99999');
        return result;
    });
    try {
        const payload = await buildChatRequestPayload(input);
        expect(payload.cleanedApiMessages.some(m => m.role === 'user' && String(m.content).includes('在吗'))).toBe(true);
        expect(localStorage.getItem(key)).toBe('99999');
        // 新请求仍须遵守推进后的水位，不能把快照变成永久绕过。
        const next = await buildChatRequestPayload(input);
        expect(next.cleanedApiMessages).toEqual([]);
        expect(localStorage.getItem(key)).toBe('99999');
    } finally { localStorage.removeItem(key); }
});

beforeEach(() => {
    // 天气/热搜真去联网太慢也不稳定，桩成固定内容；测的是「这一段进没进 prompt」。
    vi.spyOn(RealtimeContextManager, 'fetchWeather').mockResolvedValue({
        city: '上海', description: '晴', temp: 31, feelsLike: 35, humidity: 60,
    } as any);
    vi.spyOn(RealtimeContextManager, 'fetchNews').mockResolvedValue([
        { title: '某某官宣', source: '微博' },
    ] as any);
    // MCP 工具块要有内容才测得出来：塞一台已发现工具的服务器（isMcpChatAvailable 读它）。
    localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify([
        { id: 'mcp-1', name: '天气台', url: 'https://mcp.example.com/sse', enabled: true, tools: [{ name: 'get_weather' }] },
    ]));
});

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(MCP_SERVERS_KEY);
});

describe('timelyByWorker —— 时效段交给 worker，前端这份不重复烤', () => {
    it('ChatApp 格式以简短 TOP 1 规则置于行为规范最前', async () => {
        const payload = await buildChatRequestPayload({ ...baseInput() });
        const systemPrompt = String(payload.fullMessages[0]?.content || '');
        const topRule = '【TOP 1｜手机聊天模式（最高优先级）】';
        expect(systemPrompt).toContain(topRule);
        expect(systemPrompt.indexOf(topRule)).toBeLessThan(systemPrompt.indexOf('【IM 碎片化聊天｜仅线上打字】'));
        expect(systemPrompt).toContain('每行一个气泡');
        expect(systemPrompt).not.toContain('5—15 个汉字');
        expect(systemPrompt).toContain('不数问号、不分析标点给 ta 听');
        expect(systemPrompt).toContain('严禁输出动作描写、神态描写或旁白');
        expect(systemPrompt).toContain('人设转译锁');
        expect(systemPrompt).toContain('每行渲染为一个气泡；空格和标点不会拆泡');
    });

    it.each([
        ['闲聊', ['吃了吗', '哈哈哈']],
        ['降温', ['哈哈哈', '你怎么还是不明白', '哦']],
        ['吐槽', ['你这人怎么还挺欠揍哈哈哈哈']],
        ['纠正', ['那个日期是星期五，不是昨天']],
        ['分歧', ['我不喜欢这样，我不同意']],
        ['重大困扰', ['今天身体不舒服，我很害怕，想找人帮忙']],
    ])('普通/即时云端实际请求保留%s与角色反应自由', async (_, lines) => {
        const input = baseInput();
        input.historyMsgs=lines.map((content,index)=>({id:index+1,charId:input.char.id,role:'user',type:'text',content,timestamp:Date.now()+index})) as any;
        for (const timelyByWorker of [false,true]) {
            const payload = await buildChatRequestPayload({...input,timelyByWorker});
            const stable=String(payload.fullMessages[0].content);
            expect(stable).toContain('突然冷冷回一个「哦」，可以察觉不对');
            expect(stable).toContain('想吐槽、反问、有分歧也可以');
            expect(stable).toContain('如果被事实纠正，就更新判断');
            expect(stable).toContain('必要时建议可靠的现实帮助');
            expect(stable).not.toMatch(/情绪雷达先于表达|每条尽量 5—15 个汉字/);
            expect(payload.cleanedApiMessages.filter(m=>m.role==='user').map(m=>m.content).join('\n')).toContain(lines.at(-1)!);
        }
    });

    it('timelyByWorker: 时钟与真实世界块不进 volatileTail，MCP 块与 tail reminder 不注入', async () => {
        const withMode = await buildChatRequestPayload({ ...baseInput(), timelyByWorker: true });
        const joined = joinMessages(withMode.fullMessages);
        expect(joined).not.toContain('### 当前时间 (Now)');
        expect(joined).not.toContain('【真实世界感知系统】');
        expect(joined).not.toContain('【今日特殊】');
        expect(joined).not.toContain('[外部工具已接入');
        expect(joined).not.toContain('[MCP 工具 ON');
        // 本地私有段仍在（抽一个代表：实时状态框定行本身还在，说明 volatile 段没被整段砍掉）
        expect(joined).toContain('[System: 实时状态 (Live Context)]');
        // 只掐文字注入，不改「这一轮算不算 MCP 模式」——上层还靠它决定要不要带 tools。
        expect(withMode.flags.mcpChatActive).toBe(true);
    });

    it('默认构建（不带 timelyByWorker）行为不变：时间块照常注入', async () => {
        const normal = await buildChatRequestPayload({ ...baseInput() });
        const joined = joinMessages(normal.fullMessages);
        expect(joined).toContain('### 当前时间 (Now)');
        // 上一条的 not.toContain 要有意义，得先确认默认构建里这几段真的在
        expect(joined).toContain('【真实世界感知系统】');
        expect(joined).toContain('[外部工具已接入');
        expect(joined).toContain('[MCP 工具 ON');
        expect(normal.flags.mcpChatActive).toBe(true);
    });

    it('只裁文本不动 flag：mcpChatActive 照实反映有没有 MCP 可用', async () => {
        // 上层还要靠这个 flag 决定请求带不带 tools、出错了要不要按 MCP 那套降级重试。
        // 跟着文字注入一起掐掉的话，这些判断会全部读成「这一轮没有 MCP」。
        const withMcp = await buildChatRequestPayload({ ...baseInput(), timelyByWorker: true });
        expect(withMcp.flags.mcpChatActive).toBe(true);

        localStorage.removeItem(MCP_SERVERS_KEY);
        const withoutMcp = await buildChatRequestPayload({ ...baseInput(), timelyByWorker: true });
        expect(withoutMcp.flags.mcpChatActive).toBe(false);
    });

    it('关掉天气热搜时的「今日特殊」节日兜底同样交给 worker', async () => {
        // 天气/热搜关着时，前端只补一条节日行。worker 的 realtimeWorld 里也有节日
        // （跟着角色的时间感知开关走），两边都写就会看到两遍「今天是七夕」。
        vi.spyOn(RealtimeContextManager, 'checkSpecialDates').mockReturnValue(['七夕'] as any);
        const quietConfig = { weatherEnabled: false, newsEnabled: false } as any;

        const normal = await buildChatRequestPayload({ ...baseInput(), realtimeConfig: quietConfig });
        expect(joinMessages(normal.fullMessages)).toContain('【今日特殊】');

        const withMode = await buildChatRequestPayload({
            ...baseInput(), realtimeConfig: quietConfig, timelyByWorker: true,
        });
        expect(joinMessages(withMode.fullMessages)).not.toContain('【今日特殊】');
    });

    it('M2 只把当下交流节奏注入 ChatApp，不进入其他 App 的写作提示', async () => {
        localStorage.setItem('os_memory_palace_config', JSON.stringify({
            featureFlags: { interactionAdaptation: true },
        }));
        const energeticInput = {
            ...baseInput(),
            char: { id: 'char-timely', name: '阿一', memoryPalaceEnabled: false } as any,
            historyMsgs: [
                { id: 1, charId: 'char-timely', role: 'user', type: 'text', content: '我过啦！！！', timestamp: Date.now() },
            ] as any[],
        };

        const chatApp = await buildChatRequestPayload({
            ...energeticInput,
            recallEntryPoint: 'chat_app',
        });
        const anotherApp = await buildChatRequestPayload({
            ...energeticInput,
            recallEntryPoint: 'world_home',
        });

        expect(joinMessages(chatApp.fullMessages)).toContain('### 【此刻的交流节奏】');
        expect(joinMessages(anotherApp.fullMessages)).not.toContain('### 【此刻的交流节奏】');
        localStorage.removeItem('os_memory_palace_config');
    });

    it('M3 v2 只把谈话参与策略注入 ChatApp', async () => {
        localStorage.setItem('os_memory_palace_config', JSON.stringify({
            featureFlags: { deepEngagement: true },
        }));
        const depthInput = {
            ...baseInput(),
            char: { id: 'char-timely', name: '测试角色', memoryPalaceEnabled: false } as any,
            historyMsgs: [
                {
                    id: 1,
                    charId: 'char-timely',
                    role: 'user',
                    type: 'text',
                    content: '我想认真分析一个虚构规则：它一边要求开放，一边不断增加限制，这背后的逻辑是什么？',
                    timestamp: Date.now(),
                },
            ] as any[],
        };

        const chatApp = await buildChatRequestPayload({ ...depthInput, recallEntryPoint: 'chat_app' });
        const anotherApp = await buildChatRequestPayload({ ...depthInput, recallEntryPoint: 'world_home' });

        expect(joinMessages(chatApp.fullMessages)).toContain('### 【谈话参与底线】');
        expect(joinMessages(chatApp.fullMessages)).toContain('既关注对方此刻的感受，也关注事情本身发生了什么');
        expect(joinMessages(anotherApp.fullMessages)).not.toContain('### 【谈话参与底线】');
        expect(joinMessages(anotherApp.fullMessages)).not.toContain('### 谈话参与原则');
        localStorage.removeItem('os_memory_palace_config');
    });

    it('M3 v2 没有有效信号时不注入参与底座', async () => {
        localStorage.setItem('os_memory_palace_config', JSON.stringify({
            featureFlags: { deepEngagement: true },
        }));
        const payload = await buildChatRequestPayload({
            ...baseInput(),
            char: { id: 'char-m3-core', name: '测试角色', memoryPalaceEnabled: false } as any,
            historyMsgs: [{
                id: 102,
                charId: 'char-m3-core',
                role: 'user',
                type: 'text',
                content: '这个函数返回什么？',
                timestamp: Date.now(),
            }] as any[],
            recallEntryPoint: 'chat_app',
        });
        const joined = joinMessages(payload.fullMessages);

        expect(joined).not.toContain('### 谈话参与原则');
        expect(joined).not.toContain('既关注对方此刻的感受');
        expect(joined).not.toContain('### 【谈话参与底线】');
        localStorage.removeItem('os_memory_palace_config');
    });

    it('M3 关闭时不注入核心原则', async () => {
        localStorage.setItem('os_memory_palace_config', JSON.stringify({
            featureFlags: { deepEngagement: false },
        }));
        const payload = await buildChatRequestPayload({
            ...baseInput(),
            recallEntryPoint: 'chat_app',
        });

        expect(joinMessages(payload.fullMessages)).not.toContain('### 谈话参与原则');
        localStorage.removeItem('os_memory_palace_config');
    });

    it('M3 v2 会把“我很累，事情很多”识别为尚未讲完的 opening', async () => {
        localStorage.setItem('os_memory_palace_config', JSON.stringify({
            featureFlags: { deepEngagement: true },
        }));
        const payload = await buildChatRequestPayload({
            ...baseInput(),
            char: { id: 'char-opening', name: '测试角色', memoryPalaceEnabled: false } as any,
            historyMsgs: [{
                id: 101,
                charId: 'char-opening',
                role: 'user',
                type: 'text',
                content: '我很累，事情很多。',
                timestamp: Date.now(),
            }] as any[],
            recallEntryPoint: 'chat_app',
        });
        const joined = joinMessages(payload.fullMessages);

        expect(joined).toContain('### 【谈话参与底线】');
        expect(joined).toContain('对方正在开启一件还没讲完的事');
        expect(joined).toContain('不要用“别想了”“都会过去的”');
        expect(joined).not.toContain('### 此刻的交流深度');
    });

    it('角色和 User 都没有模块时，Chat prompt 不增加 SAR 文本或输出容器', async () => {
        const payload = await buildChatRequestPayload({
            ...baseInput(),
            char: {
                id: 'char-sar-empty',
                name: '测试角色',
                memoryPalaceEnabled: false,
                vrState: { enabled: true, intervalMinutes: 120 },
            } as any,
            userProfile: { ...userProfile, vrState: { enabled: true } } as any,
            recallEntryPoint: 'chat_app',
        });
        const joined = joinMessages(payload.fullMessages);

        expect(payload.flags.sarModuleActive).toBe(false);
        expect(joined).not.toContain('### SAR 临时模块');
        expect(joined).not.toContain('<SAR_MODULE_OUTPUT>');
        expect(joined).not.toContain('[SAR MODULE REMINDER:');
    });

    it('SAR 与内置翻译同时开启时，以 SAR 为外层、翻译标签留在两个内容字段内', async () => {
        const runtime = installSARModuleOnCharacter(SAR_MODULE_CATALOG[0], 1);
        const payload = await buildChatRequestPayload({
            ...baseInput(),
            char: {
                id: 'char-sar-bilingual',
                name: '测试角色',
                memoryPalaceEnabled: false,
                vrState: { enabled: true, intervalMinutes: 120, sarModule: runtime },
            } as any,
            userProfile: { ...userProfile, vrState: { enabled: true } } as any,
            historyMsgs: [{
                id: 201,
                charId: 'char-sar-bilingual',
                role: 'user',
                type: 'text',
                content: '你怎么说话怪怪的？',
                timestamp: Date.now(),
            }] as any[],
            recallEntryPoint: 'chat_app',
            translationConfig: { enabled: true, sourceLang: '日语', targetLang: '中文' },
        });
        const joined = joinMessages(payload.fullMessages);

        expect(payload.flags.sarModuleActive).toBe(true);
        expect(payload.flags.bilingualActive).toBe(true);
        expect(joined).toContain('最外层必须是 <SAR_MODULE_OUTPUT>');
        expect(joined).toContain('CHAR_TRUE 和 CHAR_SURFACE 内的每个气泡');
        expect(joined).toContain('原文/译文语义一致');
    });
});

describe('volatileTailIndex —— 想插在钢印之前的块按它定位', () => {
    it('指向易变尾段那条 system，「回到你自己」在它末尾', async () => {
        const payload = await buildChatRequestPayload({ ...baseInput() });
        // 排程清单这类「有用但不该抢最后一眼」的块插在这个下标前；下标要是错位了，
        // 块会落进历史消息中间（读起来像用户说的话）或者又跑到钢印后面去。
        expect(payload.volatileTailIndex).toBeGreaterThan(0);
        const tail = payload.fullMessages[payload.volatileTailIndex];
        expect(tail?.role).toBe('system');
        expect(String(tail?.content)).toContain('回到你自己');
        // 它前面一条是本轮用户消息（前缀缓存的断点在那儿，插入不影响命中）
        expect(payload.fullMessages[payload.volatileTailIndex - 1]?.role).toBe('user');
    });
});

it('ChatApp user modules explicitly identify the pending messages without changing other callers', async () => {
    const input = baseInput();
    input.userProfile = { ...input.userProfile, vrState: { enabled: true, sarModule: installSARModuleOnUser(SAR_MODULE_CATALOG[0], input.char, 1) } } as any;
    const chat = await buildChatRequestPayload({ ...input, recallEntryPoint: 'chat_app' });
    const request = chat.fullMessages.find(m => typeof m.content === 'string' && m.content.startsWith('USER_SURFACE 的聊天专用格式'));
    expect(request?.content).toContain(JSON.stringify(input.historyMsgs.map(({ id, content }) => ({ id, content }))));
    const other = await buildChatRequestPayload(input);
    expect(joinMessages(other.fullMessages)).not.toContain('USER_SURFACE 的聊天专用格式');
});

it('聊天深度世界书由消息层插入，公共上下文兜底不会再重复一份', async () => {
    const input = baseInput();
    input.char.mountedWorldbooks = [{ id: 'depth-test', title: '深度测试', content: 'UNIQUE_DEPTH_BOOK', constant: true, position: 4, depth: 0, role: 0 }];
    const payload = await buildChatRequestPayload(input);
    expect(joinMessages(payload.fullMessages).split('UNIQUE_DEPTH_BOOK')).toHaveLength(2);
    expect(payload.fullMessages[0].content).not.toContain('UNIQUE_DEPTH_BOOK');
});

it('单串提示词消费者也从同一管线拿到深度世界书', async () => {
    const input = baseInput();
    input.char.mountedWorldbooks = [{ id: 'text-depth', title: '单串深度', content: 'TEXT_ONLY_DEPTH_BOOK', constant: true, position: 4 }];
    const result = await ChatPrompts.buildSystemPrompt(input.char, input.userProfile, [], [], [], input.historyMsgs);
    expect(result.split('TEXT_ONLY_DEPTH_BOOK')).toHaveLength(2);
});

it('文本入口误传 history 时仍保留深度世界书，不丢弃移交后的消息', async () => {
    const input = baseInput();
    input.char.mountedWorldbooks = [{ id: 'text-depth', title: '单串深度', content: 'TEXT_ONLY_DEPTH_BOOK', constant: true, position: 4 }];
    const result = await ChatPrompts.buildSystemPrompt(
        input.char, input.userProfile, [], [], [], input.historyMsgs,
        undefined, undefined, undefined, undefined, undefined, { history: [] },
    );
    expect(result.split('TEXT_ONLY_DEPTH_BOOK')).toHaveLength(2);
});


describe('ChatApp 按月 RECALL 提示偏好', () => {
    const recallRule = "- 调取记忆: `[[RECALL: YYYY-MM]]`，请注意，当用户提及具体某个月份时，或者当你想仔细想某个月份的事情时，欢迎你随时使该动作";
    for (const timelyByWorker of [false, true]) {
        it.each([undefined, true])('本地/云端模式 '+timelyByWorker+'：缺省或开启 %s 时隐藏指令教学', async hideMonthlyRecallPrompt => {
            const input = baseInput();
            const payload = await buildChatRequestPayload({ ...input, timelyByWorker,
                char: { ...input.char, hideMonthlyRecallPrompt },
            });
            expect(payload.systemPrompt).not.toContain(recallRule);
        });
        it('本地/云端模式 '+timelyByWorker+'：关闭时仅恢复原来的那一行', async () => {
            const input = baseInput();
            const hidden = await buildChatRequestPayload({ ...input, timelyByWorker,
                char: { ...input.char, hideMonthlyRecallPrompt: true },
            });
            const visible = await buildChatRequestPayload({ ...input, timelyByWorker,
                char: { ...input.char, hideMonthlyRecallPrompt: false },
            });
            expect(visible.systemPrompt).toContain(recallRule);
            expect(visible.systemPrompt.replace('   '+recallRule+'\n', '')).toBe(hidden.systemPrompt);
        });
    }
    it('后台主动消息打包保留原教学，且不修改记忆或激活月份', async () => {
        const input = baseInput();
        const char = { ...input.char, hideMonthlyRecallPrompt: true,
            activeMemoryMonths: ['2026-09'],
            memories: [{ id: 'recall-pref-m1', date: '2026-09-01', mood: 'happy', summary: '已保存的经历' }],
        } as any;
        const before = JSON.stringify(char);
        const result = await ChatPrompts.buildSystemPromptParts(char, input.userProfile, [], [], [], [],
            undefined, undefined, undefined, undefined, undefined, undefined, { forFirePack: true });
        expect(result.stable).toContain(recallRule);
        expect(JSON.stringify(char)).toBe(before);
    });
});

it('real listening off keeps search tool but excludes lyrics and random library candidates', async () => {
    const input = baseInput();
    input.recallEntryPoint = 'chat_app';
    input.char = {...input.char, realSongListeningEnabled: false} as any;
    input.musicSnapshot = {current: {id: 123, name: '角色选歌', artists: '歌手'}, playing: true,
      requestedByCharId: input.char.id, lyric: [{t:0,text:'不应注入的歌词'}], activeLyricIdx:0,
      listeningTogetherWith:[],cfg:{}} as any;
    const payload = await buildChatRequestPayload(input);
    const text = joinMessages(payload.fullMessages);
    expect(text).toContain('主动搜索点歌工具');
    expect(text).toContain('当前由角色主动点播');
    expect(text).not.toContain('不应注入的歌词');
    expect(text).not.toContain('【戴上耳机】');
    expect(text).not.toContain('当前播放歌曲的客观声音信息');
    expect(text).not.toContain('用户的播放器当前正在播放');
});

it('paused player explicitly overrides old song history without injecting paused lyrics', async () => {
    const input = baseInput();
    input.recallEntryPoint = 'chat_app';
    input.musicSnapshot = {current:{id:123,name:'旧歌'},playing:false,lyric:[{t:0,text:'旧歌词'}],
      activeLyricIdx:0,listeningTogetherWith:[],cfg:{}} as any;
    const text = joinMessages((await buildChatRequestPayload(input)).fullMessages);
    expect(text).toContain('播放器当前未在播放音乐');
    expect(text).not.toContain('旧歌词');
    expect(text).not.toContain('旧歌');
});

it.each(['pause', 'switch', 'disable'])('discards sound analysis when playback changes during analysis: %s', async change => {
    const listening = await import('./songListening');
    const music = await import('../context/MusicContext');
    const {DB} = await import('./db');
    const input = baseInput();
    input.char = {...input.char, realSongListeningEnabled:true} as any;
    input.musicSnapshot = {current:{id:123,name:'分析中的歌'},playing:true,lyric:[],activeLyricIdx:-1,listeningTogetherWith:[],cfg:{}} as any;
    const current = {...input.musicSnapshot, playing:change !== 'pause',current:{...input.musicSnapshot!.current,id:change==='switch'?456:123}} as any;
    vi.spyOn(music,'loadMusicPlaybackSnapshot').mockReturnValue(current);
    vi.spyOn(listening,'isSongListeningAvailable').mockReturnValue(true);
    vi.spyOn(listening,'getOrAnalyzeSongSound').mockResolvedValue(JSON.stringify({description:'不应继续注入的音迹分析'}));
    vi.spyOn(DB,'getCharacter').mockResolvedValue({...input.char,realSongListeningEnabled:change!=='disable'} as any);
    try {
      const text=joinMessages((await buildChatRequestPayload(input)).fullMessages);
      expect(listening.getOrAnalyzeSongSound).toHaveBeenCalled();
      expect(text).not.toContain('不应继续注入的音迹分析');
    } finally {vi.restoreAllMocks();}
});

it.each([false,true])('song keyword archive stays exclusively in volatile tail before local/worker reply (worker=%s)',async timelyByWorker=>{
 const {setSongKeywordsEnabled}=await import('../features/personal/songArchive/keywords');
 await (await import('./db')).DB.saveAsset('personal_song_sound_v1_987654',JSON.stringify({songName:'缓存测试曲',artists:'测试歌手',description:'独特的已存声音细节',isTrial:false,updatedAt:1}));
 await setSongKeywordsEnabled(true);
 try{
  const input={...baseInput(),recallEntryPoint:'chat_app' as const,timelyByWorker};
  input.char={...input.char,id:'keyword-request-'+timelyByWorker};
  input.historyMsgs=input.historyMsgs.map(m=>({...m,charId:input.char.id}));
  input.historyMsgs[0].content='想聊聊缓存测试曲';
  const payload=await buildChatRequestPayload(input);
  expect(payload.fullMessages.find(m=>m.name==='sully_live_context')?.content).toContain('独特的已存声音细节');
  expect(payload.fullMessages.filter(m=>m.name!=='sully_live_context').some(m=>String(m.content).includes('独特的已存声音细节'))).toBe(false);
  const native=toAnthropicRequest({model:'c',messages:payload.fullMessages});
  const block=native.messages.flatMap((m:any)=>m.content).find((b:any)=>b.text?.includes('独特的已存声音细节'));
  expect(block).toBeDefined();expect(block).not.toHaveProperty('cache_control');
 }finally{await setSongKeywordsEnabled(false);}
});

it('song lookup guide is opt-in and local private-chat only; Claude stable prefix is unchanged',async()=>{
 const {setSongLookupEnabled,SONG_LOOKUP_GUIDE}=await import('../features/personal/songArchive/lookup');
 const {toAnthropicRequest}=await import('./anthropicApi');
 const input={...baseInput(),recallEntryPoint:'chat_app' as const};
 await setSongLookupEnabled(false);
 try{
  const off=await buildChatRequestPayload(input);
  await setSongLookupEnabled(true);
  const on=await buildChatRequestPayload(input);
  expect(on.fullMessages.find(m=>m.name==='sully_live_context')?.content).toContain(SONG_LOOKUP_GUIDE);
  expect(off.fullMessages[0]).toEqual(on.fullMessages[0]);
  const native=(p:typeof on)=>toAnthropicRequest({model:'claude-opus-4-6',messages:p.fullMessages});
  const prefix=(p:typeof on)=>{const n=native(p);const blocks=n.messages.flatMap((m:any)=>m.content);const last=blocks.findLastIndex((x:any)=>x.cache_control);return {system:n.system,history:blocks.slice(0,last+1)}};
  expect(prefix(on)).toEqual(prefix(off));
  expect(joinMessages((await buildChatRequestPayload({...input,timelyByWorker:true})).fullMessages)).not.toContain(SONG_LOOKUP_GUIDE);
  expect(joinMessages((await buildChatRequestPayload({...input,recallEntryPoint:'proactive_chat'})).fullMessages)).not.toContain(SONG_LOOKUP_GUIDE);
 }finally{await setSongLookupEnabled(false);}
});

it.each([true,false])('keeps the last pending chat bubbles behind the live suffix (instant %s)',async timelyByWorker=>{
 const input=baseInput();
 const historyMsgs=['OPREV','ODONE','ONEW','OPHOTO'].map((content,i)=>({...input.historyMsgs[0],role:i===1?'assistant' as const:'user' as const,id:i+1,content}));
 const payload=await buildChatRequestPayload({...input,historyMsgs,timelyByWorker,currentTurnCompat:true});
 const wire=payload.fullMessages;
 expect(wire.at(-2)?.content).toContain('【本轮输入】');
 expect(wire.at(-2)?.content).toContain('ONEW');
 expect(wire.at(-1)?.content).toContain('OPHOTO');
 expect(wire[payload.volatileTailIndex].name).toBe('sully_live_context');
 expect(wire.findIndex(m=>m.role==='assistant'&&m.content.includes('ODONE'))).toBeGreaterThan(0);
});
