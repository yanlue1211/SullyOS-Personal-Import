import { parseVirtualMedia } from '../../features/personal/chatMedia/format';

export const groupVisualGuide =
  '\n群里可按情境分享自己能公开的照片或视频，不必每次发。用 [[虚拟图片:具体画面]] 或 [[虚拟视频:动作和声音]]，每条独占一个气泡，描述限一行80字以内，不加其他标签。群里收到的图和视频按发言人分享的内容自然回应，不复述格式。';

// Narrow exception to public-only lanes. Never allow a second command or nested markup.
export function isGroupVisual(value: string): boolean {
  if (!value.trimStart().startsWith('[[虚拟')) return false;
  const media = parseVirtualMedia(value);
  return !!media && media.kind !== '语音' && !/[<>【】\[\]{}\r\n]/u.test(media.description);
}
