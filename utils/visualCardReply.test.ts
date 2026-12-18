import {describe,it,expect} from 'vitest';
import {normalizeVisualCardReply} from './visualCardReply';
import {extractHtmlBlocks} from './htmlPrompt';

describe('visual card reply recovery',()=>{
  it('case 1',()=>expect(normalizeVisualCardReply("前\n[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>")).toBe("前\n[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>[/html]"));
  it('case 2',()=>expect(normalizeVisualCardReply("[html]<svg>\n<path d=\"M0 0\"")).toBe(""));
  it('case 3',()=>expect(normalizeVisualCardReply("前\n[html]<div>\n未完")).toBe("前\n"));
  it('case 4',()=>expect(normalizeVisualCardReply("[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>[/html]\n后")).toBe("[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>[/html]\n后"));
  it('case 5',()=>expect(normalizeVisualCardReply("前\n<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>")).toBe("前\n[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>[/html]"));
  it('case 6',()=>expect(normalizeVisualCardReply("前\n```svg\n<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>\n```")).toBe("前\n[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>[/html]"));
  it('case 7',()=>expect(normalizeVisualCardReply("前\n[html]<svg>\n[html]<div>好</div>[/html]\n后")).toBe("前\n[html]<div>好</div>[/html]\n后"));
  it('case 8',()=>expect(normalizeVisualCardReply("普通聊天\n下一句")).toBe("普通聊天\n下一句"));
  it('case 9',()=>expect(normalizeVisualCardReply("[html]<svg><g></svg>")).toBe(""));
  it('case 10',()=>expect(normalizeVisualCardReply("[html]<div><br><img src='x'><span>x</span></div>")).toBe("[html]<div><br><img src='x'><span>x</span></div>[/html]"));
  it('front-end extracts recovered SVG and no partial source',()=>{
    expect(extractHtmlBlocks('[html]<svg><circle r="2"/></svg>').blocks[0]?.html).toBe('<svg><circle r="2"/></svg>');
    expect(extractHtmlBlocks('前\n[html]<svg><g>').cleanedContent).toBe('前');
  });
});

describe('safe suffix boundary',()=>{
  it('boundary 1',()=>expect(normalizeVisualCardReply("前\n[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>\n你喜欢吗？")).toBe("前\n[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>[/html]\n你喜欢吗？"));
  it('boundary 2',()=>expect(normalizeVisualCardReply("```svg\n<svg><g>\n```\n我先睡啦")).toBe("\n我先睡啦"));
  it('boundary 3',()=>expect(normalizeVisualCardReply("[html]<div>[html] 只是字</div>[/html]")).toBe("[html]<div>[html] 只是字</div>[/html]"));
  it('boundary 4',()=>expect(normalizeVisualCardReply("[html]<svg viewBox=\"0 0 20 20\">\n<g><circle cx=\"2\" cy=\"3\" r=\"1\"/>\n<path d=\"M0 0L2 2\"/></g>\n</svg>\n</div>")).toBe(""));
});

it('filters bare HTML before segmentation and preserves unrelated whitespace', () => {
  expect(extractHtmlBlocks('前\n<div>\n<span>未完').cleanedContent).toBe('前');
  expect(extractHtmlBlocks('前\n<div>好</div>\n后').blocks).toHaveLength(1);
  expect(extractHtmlBlocks('普通文字\n').cleanedContent).toBe('普通文字\n');
});
