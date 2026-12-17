import {activityErrorReason} from './activityErrors';
import type { CharacterProfile } from '../../types';
import { context, consume } from './bridge';
import { recentMusicContext } from './musicCompletion';
/** Real-time story participants only. Fictional scenes and rerolls cannot make
 * irreversible real-life changes. The same gate controls prompt AND execution. */
export async function sceneContext(actors: Pick<CharacterProfile, 'id' | 'name'>[], enabled: boolean) {
  if (!enabled) return '';
  const unique = [...new Map(actors.map(actor => [actor.id, actor])).values()];
  const blocks = await Promise.all(unique.map(async actor => {
    const value = await context(actor.id);
    return value ? `当前参与者：${actor.name}（charId=${JSON.stringify(actor.id)}）\n${value}` + await recentMusicContext(actor.id) : '';
  }));
  const content = blocks.filter(Boolean).join('\n');
  return content ? content + '\n一轮至多一个一隅动作；多人场景必须在JSON中明确charId，只能操作对应角色自己的空间。各角色最近作品节选只属于对应角色本人，不视为其他在场角色已知。空间动作静默，不在剧情里提前编造读取结果。正常演完当前场景即可，不必为当前剧情做记录或总结，也不要因续写、切镜头或多人在场而重复留下同一件事。' : '';
}
export async function consumeScene(raw: string, actors: Pick<CharacterProfile, 'id' | 'name'>[], requestId: string,
  enabled: boolean, onFailure?: (message: string) => void) {
  const strip = () => raw.replace(/<一隅\s*>[\s\S]*?(?:<\/一隅\s*>|$)/g, '').trim();
  if (!raw.includes('<一隅')) return { text: raw };
  if (!enabled) return { text: strip() };
  try {
    const matches = [...raw.matchAll(/<一隅\s*>([\s\S]*?)<\/一隅\s*>/g)];
    if (matches.length !== 1) throw Error('一轮只允许一个完整的一隅动作');
    const input = JSON.parse(matches[0][1]);
    const ids = [...new Set(actors.map(actor => actor.id))];
    const charId = typeof input.charId === 'string' ? input.charId : ids.length === 1 ? ids[0] : undefined;
    if (!charId || !ids.includes(charId)) throw Error('一隅动作需要明确当前参与角色');
    return { ...await consume(raw, charId, requestId, onFailure), charId };
  } catch (e) {
    onFailure?.(activityErrorReason(e));
    return { text: strip() };
  }
}
