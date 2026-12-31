import { beforeEach, expect, it, vi } from 'vitest';
import { prepareMomentsMedia } from '../features/moments/media';
import { momentsFetchJson } from '../features/moments/apiMonitor';
import { DB } from './db';

vi.mock('../features/experience/media', () => ({
  prepareRealMedia: async () => ({metadata:{realMedia:{kind:'image', frames:[{image:'data:image/png;base64,AAAA'}]}}}),
}));
vi.mock('../features/moments/apiMonitor', () => ({momentsFetchJson:vi.fn()}));
vi.mock('./db', () => ({DB:{getAsset:vi.fn(),saveAsset:vi.fn()}}));

const main = {baseUrl:'https://main.invalid/v1',model:'main',apiKey:'main-key',stream:true};
const visionApi = {enabled:true,baseUrl:'http://localhost/v1',model:'vision',apiKey:''};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(momentsFetchJson).mockResolvedValue({choices:[{message:{content:'一张图片'}}]});
});
it.each([true,false])('朋友圈手动发图使用独立识图流式配置 %s', async stream => {
  await prepareMomentsMedia({} as File,{...main,visionApi:{...visionApi,stream,reasoningEffort:'medium'}});
  const [url,init,,,meta] = vi.mocked(momentsFetchJson).mock.calls[0];
  expect(url).toBe('http://localhost/v1/chat/completions');
  expect(JSON.parse(String(init.body))).toMatchObject({model:'vision',stream,reasoning_effort:'medium'});
  expect(meta?.slotStream).toBe(stream);
  expect(DB.saveAsset).toHaveBeenCalledOnce();
});
it('独立识图未填完整不发送图片给主接口', async () => {
  await expect(prepareMomentsMedia({} as File,{...main,visionApi:{...visionApi,baseUrl:'https://vision.invalid'}}))
    .rejects.toThrow('独立识图');
  expect(momentsFetchJson).not.toHaveBeenCalled();
  expect(DB.saveAsset).not.toHaveBeenCalled();
});
