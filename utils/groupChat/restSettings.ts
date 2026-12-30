import type { CharacterProfile } from '../../types';
import { localQuiet } from '../restProfile';
import type { SocialSettings } from './social';

type Member = Pick<CharacterProfile,'id'|'restRevision'|'restProfile'|'legacyGroupQuiet'>;

// A later manual choice only overrides the profile version visible when it was made.
export function withMemberRest(s:SocialSettings, members:Member[]):SocialSettings {
  let result=s;
  for(const c of members){
    if(!c.restRevision || s.manualRestRevision?.[c.id]!==undefined) continue;
    const quiet=c.legacyGroupQuiet===undefined?localQuiet(c.restProfile):c.legacyGroupQuiet;
    if(!quiet)continue;
    if(result===s)result={...s,memberQuiet:{...s.memberQuiet}};
    result.memberQuiet![c.id]=quiet;
  }
  return result;
}
