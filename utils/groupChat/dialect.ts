import type {APIConfig,CharacterProfile,GroupProfile} from '../../types';
import {availableDialects} from '../dialectVoice';
import {resolveTtsProvider} from '../ttsProvider';
import {isGroupVoiceActive} from './memberOutput';

export function groupDialects(group:GroupProfile|null,member:CharacterProfile,config:Pick<APIConfig,"ttsProvider">){
    return isGroupVoiceActive(group,member) && resolveTtsProvider(config)==='minimax' && !member.chatVoiceLang
        ? availableDialects(member.secondVoice) : [];
}
export function dialectSpeakers(group:GroupProfile,actors:CharacterProfile[],config:Pick<APIConfig,"ttsProvider">){
    return actors.map(c=>({id:c.id,name:c.name,dialects:groupDialects(group,c,config)}));
}
