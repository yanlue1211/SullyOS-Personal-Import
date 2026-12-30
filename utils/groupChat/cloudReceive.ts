import {dialects} from '../dialectVoice';
import { DB } from '../db';
import { groupUsage } from '../../features/moments/usage';
import { notifyGroupMessagesSaved } from './roundRegistry';
import { parseBubbles, updateLedger, type CloudEvent } from './cloudProtocol';
import { readLedger, writeLedger } from './visits';

export function receivedEvents(id: string): string[] {
  try {
    const a = JSON.parse(
      localStorage.getItem('cloud-event-seen:' + id) || '[]',
    );
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
export async function receiveCloudGroup(e: CloudEvent) {
  if (
    !e?.id ||
    !e.groupId ||
    !e.rev ||
    !Array.isArray(e.actors) ||
    !Number.isFinite(e.at)
  )
    return true;
  const receipt = 'e:' + e.id;
  if (receivedEvents(e.groupId).includes(receipt)) return true;
  const g = (await DB.getGroups()).find((x) => x.id === e.groupId);
  if (
    !g?.social?.enabled ||
    !g.social.cloud ||
    g.social.cloudRevision !== e.rev ||
    (g.archivedThroughMessageId || 0) !== e.archived
  )
    return true;
  const allowed = g.members.filter((x) => e.actors.includes(x));
  const shared = e.kind === 'instant' || e.kind === 'proactive';
  const lines = parseBubbles(e.bubbles, e.actors, false, g.voiceEnabled ? (_,lang) => dialects.some(d=>d===lang) : undefined);
  if (shared && (!g.social.cloudAside || allowed.length !== 1)) return true;
  for (const [i, b] of lines.entries()) {
    if (!allowed.includes(b.charId)) continue;
    await DB.saveMessageOnce('group-cloud:' + g.id + ':' + e.id + ':' + i, {
      groupId: g.id,
      charId: b.charId,
      role: 'assistant',
      type: 'text',
      content: b.content,
      timestamp: e.at + i,
      metadata: { cloudGroupEvent: e.id },
    });
  }
  if (e.ledger) writeLedger(g.id, updateLedger(readLedger(g.id), e.ledger));
  if (lines.length) await notifyGroupMessagesSaved(g.id);
  const receipts = receivedEvents(g.id);
  if (receipts.includes(receipt)) return true;
  localStorage.setItem(
    'cloud-event-seen:' + g.id,
    JSON.stringify([...receipts, receipt].slice(-120)),
  );
  const roles =
    e.kind === 'director'
      ? []
      : await Promise.all(allowed.map((id) => DB.getCharacter(id)));
  const label = roles
    .map((c) => c?.name)
    .filter(Boolean)
    .join('、');
  groupUsage({
    id: 'cloud:' + e.id,
    role: e.kind === 'director' ? '群导演' : label || g.name,
    at: e.at,
    purpose:
      {
        director: '云端导演',
        random: '云端随机',
        extra: '云端个人追加',
        instant: '即时对话顺手看群',
        proactive: '主动消息顺手看群',
      }[e.kind] + (lines.length ? ' · ' + lines.length + ' 条' : ' · 未发言'),
    state: 'ok',
    shared,
    model: shared ? '共用请求' : e.model || '云端',
    host: '',
    input: e.input,
    output: e.output,
    cached: e.cached,
    total: e.input != null && e.output != null ? e.input + e.output : undefined,
  });
  return true;
}
