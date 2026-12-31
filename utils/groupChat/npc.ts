// 群友（GroupNpc）：只活在某个群里的氛围成员，不是角色。纯函数，设计见 docs/group-chat.md「群友 NPC」。
import type { CharacterProfile, GroupNpc, GroupProfile } from '../../types';
import { createLocalId } from '../localId';

/** 每群最多几位在场群友。导演模式要把全部人设放进稳定段，太多会挤掉成员的戏份。 */
export const GROUP_NPC_MAX_ACTIVE = 12;
export const GROUP_NPC_NAME_MAX = 12;
export const GROUP_NPC_PERSONA_MAX = 80;

export const isGroupNpcId = (id: unknown): id is string => typeof id === 'string' && id.startsWith('npc_');

export function createGroupNpc(name = '', persona = '', now = Date.now()): GroupNpc {
    return { id: `npc_${createLocalId()}`, name, persona, createdAt: now };
}

/** 还在群里的群友（删除的只留墓碑，用来认旧消息的名字）。 */
export function activeGroupNpcs(group: Pick<GroupProfile, 'npcs'> | null | undefined): GroupNpc[] {
    return (group?.npcs || []).filter(npc => !npc.removedAt && npc.name.trim());
}

/** 群消息发言人的名字：角色名 → 群友名（含已删除的）→ fallback。 */
export function groupSenderName(
    group: Pick<GroupProfile, 'npcs'> | null | undefined,
    characters: ReadonlyArray<Pick<CharacterProfile, 'id' | 'name'>>,
    id: string,
    fallback = '成员',
): string {
    return characters.find(c => c.id === id)?.name || group?.npcs?.find(npc => npc.id === id)?.name || fallback;
}

const NPC_AVATAR_COLORS = ['#f59e0b', '#10b981', '#3b82f6', '#ec4899', '#8b5cf6', '#14b8a6', '#f97316', '#64748b'];

/** 首字头像：名字第一个字 + 按 id 固定的底色（改名不换颜色）。 */
export function groupNpcAvatar(npc: Pick<GroupNpc, 'id' | 'name'>): { letter: string; color: string } {
    let hash = 0;
    for (const ch of npc.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return { letter: Array.from(npc.name.trim())[0] || '群', color: NPC_AVATAR_COLORS[hash % NPC_AVATAR_COLORS.length] };
}

/** 消息列表、预览用的头像：上传过的图（令牌由 TokenImg 解析），否则首字头像。 */
export function groupNpcAvatarValue(npc: Pick<GroupNpc, 'id' | 'name' | 'avatar'>): string {
    return npc.avatar || groupNpcAvatarSrc(npc);
}

/** 首字头像画成 SVG data URL，直接交给气泡组件的头像位，不存盘。 */
export function groupNpcAvatarSrc(npc: Pick<GroupNpc, 'id' | 'name'>): string {
    const { letter, color } = groupNpcAvatar(npc);
    const safe = letter.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${color}"/><text x="32" y="34" dominant-baseline="middle" text-anchor="middle" font-family="system-ui,sans-serif" font-size="30" font-weight="600" fill="#fff">${safe}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const clip = (text: unknown, max: number) => Array.from(String(text ?? '').trim()).slice(0, max).join('');

const rosterLine = (npc: GroupNpc, withId: boolean) =>
    `- ${npc.name}${withId ? `（ID: ${npc.id}）` : ''}：${npc.persona.trim() || '普通群友'}`;

/** 角色看到的群友名单（两种模式的稳定段都带）。没有群友时返回空串。 */
export function buildGroupNpcRosterBlock(npcs: readonly GroupNpc[]): string {
    if (!npcs.length) return '';
    return `
### 【群友】
群里除了成员，还有几位普通群友，就是一起水群的网友，按下面的印象对待即可：
${npcs.map(npc => rosterLine(npc, false)).join('\n')}
`;
}

const NPC_STYLE_RULES = `- 说话像 QQ 群里的普通网友：短、随意、口语化，可以接梗、起哄、吐槽，只发文字或独立的虚拟图片、虚拟视频，也可以整轮不说话。
- 群友是配角，不抢成员的戏，也不替用户或成员说话；大多数轮次只有零到两位群友开口。
- 群友不发私聊（PRIVATE），不发、不抢、不退红包。`;

/** 导演模式稳定段里的群友块：带 ID，群友和成员在同一次请求里一起安排，不额外发请求。 */
export function buildDirectorNpcBlock(npcs: readonly GroupNpc[]): string {
    if (!npcs.length) return '';
    return `
### 【群友：由你顺手安排的配角】
群里还有几位普通群友，不是主角：
${npcs.map(npc => rosterLine(npc, true)).join('\n')}
- 群友发言时 charId 写上面的 ID。
${NPC_STYLE_RULES}
`;
}

export function reservedGroupNpcNames(
    members: ReadonlyArray<Pick<CharacterProfile, 'name'> & { displayName?: string }>,
    userName: string,
): string[] {
    return [...members.flatMap(m => [m.name, m.displayName || '']), userName].map(name => name.trim()).filter(Boolean);
}

/**
 * 保存前整理编辑结果：
 * - 名字、人设去空白并截断；名字清空的当删除；
 * - 删除的：存过的留墓碑（旧消息要认名字），没存过的直接丢；
 * - 在场的超过上限时多出的当删除；
 * - 和保留名或前面的群友重名时在名字后面补数字。
 */
export function finalizeGroupNpcs(
    next: readonly GroupNpc[],
    saved: readonly GroupNpc[] | undefined,
    reservedNames: readonly string[],
    now = Date.now(),
): { npcs: GroupNpc[]; renamed: number } {
    const savedById = new Map((saved || []).map(npc => [npc.id, npc]));
    const taken = new Set(reservedNames);
    const npcs: GroupNpc[] = [];
    let active = 0;
    let renamed = 0;
    for (const npc of next) {
        let name = clip(npc.name, GROUP_NPC_NAME_MAX);
        const removed = npc.removedAt || !name || active >= GROUP_NPC_MAX_ACTIVE;
        if (removed) {
            // 墓碑用存过的那份：名字被清空后删的，旧消息照样认得出是谁
            const savedNpc = savedById.get(npc.id);
            if (savedNpc) npcs.push({ ...savedNpc, removedAt: savedNpc.removedAt || npc.removedAt || now });
            continue;
        }
        if (taken.has(name)) {
            const base = name;
            for (let k = 2; taken.has(name); k++) name = clip(base, GROUP_NPC_NAME_MAX - String(k).length) + k;
            renamed++;
        }
        taken.add(name);
        active++;
        npcs.push({ ...npc, name, persona: clip(npc.persona, GROUP_NPC_PERSONA_MAX) });
    }
    return { npcs, renamed };
}
