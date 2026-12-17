import {expect,it} from 'vitest';
import {missingSoundtrackEvidence} from './videoAudioEvidence';
it.each(['您未在消息中附加或提供任何视频或音频文件，因此无法听取并记录原音轨的内容。','请您上传或提供相应的音视频文件','没有收到音频文件','<音频不可用/>','I did not receive any audio attachment'])('rejects explicit missing input: %s',s=>expect(missingSoundtrackEvidence(s)).toBe(true));
it.each(['没有人声，只有钢琴和吉他。','这段没有配乐。','声音很轻，台词听不清。','开头几秒无声。'])('keeps actual quiet audio descriptions: %s',s=>expect(missingSoundtrackEvidence(s)).toBe(false));
