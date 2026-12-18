export const NAV_APPEARANCE_KEY = 'sully_navigation_ball_appearance_v1';
import { AppID } from '../types';

export const NAV_ENABLED_KEY = 'sully_navigation_ball_enabled_v1';
export const NAV_SLOTS_KEY = 'sully_navigation_ball_slots_v1';
export const SETTINGS_SHORTCUTS = {
  navigation: '悬浮球设置', appearance: '外观急救', backup: '备份与恢复', api: 'API 配置',
  audio: '语音与写歌', extensions: '扩展连接', amsg2: '主动消息 2.0',
  'chat-presets': '切换聊天 API 预设', vision: '独立识图',
  voice: '角色语音', stt: '语音识别', location: '真实定位',
} as const;
export type SettingsShortcutId = keyof typeof SETTINGS_SHORTCUTS;
export const settingsParent: Partial<Record<SettingsShortcutId, SettingsShortcutId>> = {
  'chat-presets': 'api', vision: 'api', voice: 'audio', stt: 'audio', location: 'extensions',
};
export const settingsShortcutSection = (id: SettingsShortcutId) => settingsParent[id] ?? id;
export function isSettingsShortcut(id?: string): id is SettingsShortcutId {
  return !!id && Object.hasOwn(SETTINGS_SHORTCUTS, id);
}

