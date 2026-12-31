import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message, UserProfile, VisionApiConfig } from '../types';
import { ChatPrompts } from './chatPrompts';
import { DB } from './db';
import { normalizeApiConfig } from "./apiConfigNormalize";
import { describeImageWithVisionApi, isVisionApiReady, materializeVisionDescriptions, visionApiConfigFromPreset } from './visionApi';

const config: VisionApiConfig = {
  enabled: true,
  baseUrl: 'https://vision.example.com/v1',
  apiKey: 'vision-key',
  model: 'vision-model',
};

const image = 'data:image/jpeg;base64,AAAA';

const message = (id: number): Message => ({
  id,
  charId: 'char-1',
  role: 'user',
  type: 'image',
  content: image,
  timestamp: 1_700_000_000_000 + id,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('independent vision API', () => {
  it('can load a generic model preset into vision without carrying unrelated main-model options', () => {
    expect(visionApiConfigFromPreset({
      id: 'preset-1',
      name: '视觉模型',
      config: {
        baseUrl: ' https://vision.example.com/v1/// ',
        apiKey: '\u200Bvision-key\u2060',
        model: ' vision-model ',
        stream: true,
        reasoningEffort: 'medium', temperature: 1.2,
      },
    })).toEqual({...config, stream:true, reasoningEffort:'medium'});
  });

  it('recognizes identical image data once, writes both message caches, then reuses them', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '一只黑猫坐在窗边，窗外正在下雨。' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const updateSpy = vi.spyOn(DB, 'updateMessageMetadata').mockResolvedValue(undefined);

    const prepared = await materializeVisionDescriptions([message(1), message(2)], config);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(prepared.map(item => item.metadata?.visionDescription)).toEqual([
      '一只黑猫坐在窗边，窗外正在下雨。',
      '一只黑猫坐在窗边，窗外正在下雨。',
    ]);

    await materializeVisionDescriptions(prepared, config);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('feeds the main model a text placeholder instead of image_url when enabled', () => {
    const described = {
      ...message(3),
      metadata: { visionDescription: '一张写着「周五见」的聊天截图。' },
    };
    const { apiMessages } = ChatPrompts.buildMessageHistory(
      [described],
      10,
      { id: 'char-1', name: 'Sully' } as CharacterProfile,
      { name: 'User' } as UserProfile,
      [],
      undefined,
      { useVisionDescriptions: true },
    );

    expect(typeof apiMessages[0].content).toBe('string');
    expect(apiMessages[0].content).toContain('[图片：一张写着「周五见」的聊天截图。]');
    expect(JSON.stringify(apiMessages)).not.toContain('image_url');
    expect(JSON.stringify(apiMessages)).not.toContain('data:image');
  });

  it('keeps the legacy multimodal payload when vision API is not selected', () => {
    const described = {
      ...message(4),
      metadata: { visionDescription: '旧缓存不应在关闭时改变原逻辑' },
    };
    const { apiMessages } = ChatPrompts.buildMessageHistory(
      [described],
      10,
      { id: 'char-1', name: 'Sully' } as CharacterProfile,
      { name: 'User' } as UserProfile,
      [],
    );

    expect(Array.isArray(apiMessages[0].content)).toBe(true);
    expect(JSON.stringify(apiMessages)).toContain('image_url');
    expect(JSON.stringify(apiMessages)).toContain(image);
  });
});

it('recognizes stickers through the independent vision API only when the chat switch is enabled',async()=>{
 const fetchMock=vi.fn().mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:'一只小狗举着加油牌'}}]}),{status:200}));vi.stubGlobal('fetch',fetchMock);vi.spyOn(DB,'updateMessageMetadata').mockResolvedValue(undefined);
 const sticker={...message(88),type:'emoji'} as Message;
 await materializeVisionDescriptions([sticker],config);expect(fetchMock).not.toHaveBeenCalled();
 const [prepared]=await materializeVisionDescriptions([sticker],config,{includeEmojis:true});expect(fetchMock).toHaveBeenCalledTimes(1);
 const char={id:'char-1',name:'角色',stickerVisionEnabled:true} as CharacterProfile;
 const history=ChatPrompts.buildMessageHistory([prepared],10,char,{name:'我'} as UserProfile,[],undefined,{useVisionDescriptions:true});
 expect(JSON.stringify(history.apiMessages)).toContain('一只小狗举着加油牌');expect(JSON.stringify(history.apiMessages)).not.toContain('image_url');
 const closed=ChatPrompts.buildMessageHistory([prepared],10,{...char,stickerVisionEnabled:false},{name:'我'} as UserProfile,[],undefined,{useVisionDescriptions:true});expect(JSON.stringify(closed.apiMessages)).not.toContain('一只小狗举着加油牌');
});

describe('独立识图请求', () => {
  it.each(['high', undefined, 'invalid'])('独立识图强度 %s 不继承主配置', async value => {
    const api = normalizeApiConfig({...config, reasoningEffort:'low', visionApi:{
      ...config, model:'gpt-5.4', reasoningEffort:value as VisionApiConfig['reasoningEffort'],
    }});
    const network = vi.fn().mockResolvedValue(Response.json({choices:[{message:{content:'猫'}}]}));
    vi.stubGlobal('fetch',network);
    await describeImageWithVisionApi(image, api.visionApi!, {appId:'settings'});
    const body = JSON.parse(network.mock.calls[0][1].body);
    expect(body.reasoning_effort).toBe(value === 'high' ? 'high' : undefined);
    expect(body.temperature).toBe(value === 'high' ? undefined : 0);
    expect(api.reasoningEffort).toBe('low');
  });
  it.each([true, false, undefined])('保存并传递独立流式开关 %s', async stream => {
    const api = normalizeApiConfig({...config, stream:!stream, visionApi:{...config,stream}});
    const network = vi.fn().mockResolvedValue(new Response(
      'data: {"choices":[{"delta":{"content":"猫"}}]}\n\ndata: [DONE]\n\n',
      {headers:{'content-type':'text/event-stream'}}));
    vi.stubGlobal('fetch',network);
    expect(await describeImageWithVisionApi(image,api.visionApi!,{appId:'groupchat'})).toBe('猫');
    const request = network.mock.calls[0][1];
    expect(request.__sullyMeta).toMatchObject({slotStream:stream === true,appId:'groupchat'});
    expect(JSON.parse(request.body)).toMatchObject({stream:stream === true,max_tokens:4000});
    expect(api.stream).toBe(!stream);
  });
  it.each(['localhost','127.0.0.1','[::1]','192.168.1.8','10.2.3.4','172.31.0.8','model.local'])(
    '允许本地免密 %s', host => {
      expect(isVisionApiReady({...config,baseUrl:'http://'+host+':8080/v1',apiKey:''})).toBe(true);
    });
  it.each(['https://10.fake.invalid','https://192.168.1.1.example.com','https://172.32.1.1','not a URL'])(
    '无 Key 的非本地地址不发请求 %s', async baseUrl => {
      const network = vi.fn();
      vi.stubGlobal('fetch',network);
      await expect(describeImageWithVisionApi(image,{...config,baseUrl,apiKey:''})).rejects.toThrow('Key');
      expect(network).not.toHaveBeenCalled();
    });
  it('思考占满输出时不把思考写成图片描述，不重试或切换主 API', async () => {
    const network = vi.fn().mockResolvedValue(Response.json({
      choices:[{finish_reason:'length',message:{content:'',reasoning_content:'内部思考'}}],
    }));
    vi.stubGlobal('fetch',network);
    const write = vi.spyOn(DB,'updateMessageMetadata').mockResolvedValue(undefined);
    await expect(materializeVisionDescriptions([message(5)],{...config,baseUrl:'http://localhost/v1',apiKey:''}))
      .rejects.toMatchObject({__sullyOutputLimit:true,fixedLimit:true,maxTokens:4000});
    expect(network).toHaveBeenCalledTimes(1);
    expect(network.mock.calls[0][0]).toBe('http://localhost/v1/chat/completions');
    expect(network.mock.calls[0][1].headers.Authorization).toBe('Bearer sk-none');
    expect(write).not.toHaveBeenCalled();
  });
});
