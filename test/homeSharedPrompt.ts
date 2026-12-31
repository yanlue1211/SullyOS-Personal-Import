import { OFFLINE_RECOLLECTION } from '../utils/offlineRecollection';
import { PERSONAL_CHAT_SUPPLEMENT } from '../utils/chatPromptPreferences';
import { buildSongSearchGuide } from '../utils/songSearch';
import { ContextBuilder } from '../utils/context';

// Compare the complete shared text while accounting for where each app puts
// its own instructions. Keep all user data, timestamps, lyrics and history.
export const sharedHomeText = (text: string) => text
 .split('### 聊天 App 行为规范')[0]
 .replace(OFFLINE_RECOLLECTION,'')
 .replace(PERSONAL_CHAT_SUPPLEMENT.trim(),'')
 .replace(ContextBuilder.buildMusicActionGuide(true).trim(),'')
 .replace(buildSongSearchGuide().trim(),'')
 .split('\n')
 .filter(line => line.trim() && !/^【(当前生活状态|历史时间锚点|闲聊回忆)】/.test(line))
 .join('\n');
