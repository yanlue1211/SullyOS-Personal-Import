import type { CharacterProfile } from '../../types';
import {localQuiet,minutes} from '../../utils/restProfile';
import type {Habits,Participant} from './schema';
import {inQuietHours} from './sleep';

type Card=Pick<CharacterProfile,'id'|'restRevision'|'restProfile'>;
// Moments stores whole local hours. Precise sleep evidence is checked separately.
export function socialHours(c?:Card):Pick<Habits,'quietStart'|'quietEnd'|'hours'>|undefined{
  const quiet=localQuiet(c?.restProfile);
  if(!quiet)return;
  const quietStart=Math.ceil(minutes(quiet.start)/60)%24;
  const quietEnd=Math.ceil(minutes(quiet.end)/60)%24;
  const times={quietStart,quietEnd};
  // Spread browsing windows across the waking day, including a late slot for night owls.
  const length=(quietStart-quietEnd+24)%24||24;
  const hours=[...new Set([0,.25,.55,.8,1].map(part=>
    (quietEnd+Math.round(part*(length-1)))%24
  ))].filter(h=>!inQuietHours(times,h)).sort((a,b)=>a-b);
  return {...times,hours};
}

export function withSocialHours(p:Participant,c?:Card):Participant{
  if(!c?.restRevision || (p.restRevision??0)>=c.restRevision)return p;
  const hours=socialHours(c);
  return hours?{...p,restRevision:c.restRevision,habits:{...p.habits,...hours}}:p;
}
