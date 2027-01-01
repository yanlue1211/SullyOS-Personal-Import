import {taskMaxTokens} from './taskOutputLimit';

import { CharacterProfile, NovelBook, NovelNarrativeFocus, NovelNarrativePerson, NovelProtagonist, NovelSegment, NovelWritingStyle, UserProfile } from '../types';
import { ContextBuilder } from './context';
import { buildBareTheaterActorContext } from './storyTheater';
import { safeResponseJson } from './safeApi';

// --- Visual Themes ---
export const NOVEL_THEMES = [
    { id: 'sage', name: '青笺', bg: 'bg-[#f4f5ee]', paper: 'bg-[#fcfcf6]', text: 'text-[#354139]', accent: 'text-[#637b60]', button: 'bg-[#637b60]', activeTab: 'bg-[#637b60] text-white' },
    { id: 'mist', name: '雾蓝', bg: 'bg-[#edf2f5]', paper: 'bg-[#f7fafc]', text: 'text-[#354652]', accent: 'text-[#57768b]', button: 'bg-[#57768b]', activeTab: 'bg-[#57768b] text-white' },
    { id: 'lilac', name: '暮紫', bg: 'bg-[#f0edf5]', paper: 'bg-[#faf7fc]', text: 'text-[#4c4258]', accent: 'text-[#7e6995]', button: 'bg-[#7e6995]', activeTab: 'bg-[#7e6995] text-white' },
    { id: 'sakura', name: '樱花 (Sakura)', bg: 'bg-pink-50', paper: 'bg-[#fff5f7]', text: 'text-slate-700', accent: 'text-pink-500', button: 'bg-pink-400', activeTab: 'bg-pink-500 text-white' },
    { id: 'parchment', name: '羊皮纸 (Vintage)', bg: 'bg-[#f5e6d3]', paper: 'bg-[#fdf6e3]', text: 'text-[#433422]', accent: 'text-[#8c6b48]', button: 'bg-[#b58900]', activeTab: 'bg-[#b58900] text-white' },
    { id: 'kraft', name: '牛皮纸 (Kraft)', bg: 'bg-[#d7ccc8]', paper: 'bg-[#e7e0d8]', text: 'text-[#3e2723]', accent: 'text-[#5d4037]', button: 'bg-[#5d4037]', activeTab: 'bg-[#5d4037] text-white' },
    { id: 'midnight', name: '深夜 (Midnight)', bg: 'bg-[#0f172a]', paper: 'bg-[#1e293b]', text: 'text-slate-300', accent: 'text-blue-400', button: 'bg-blue-600', activeTab: 'bg-blue-600 text-white' },
    { id: 'matcha', name: '抹茶 (Matcha)', bg: 'bg-[#ecfccb]', paper: 'bg-[#f7fee7]', text: 'text-emerald-800', accent: 'text-emerald-600', button: 'bg-emerald-500', activeTab: 'bg-emerald-500 text-white' },
    { id: 'moon-sheep', name: '月亮小羊', bg: 'bg-[#eaf4e9]', paper: 'bg-[#fcfef9]', text: 'text-[#345344]', accent: 'text-[#527961]', button: 'bg-[#527961]', activeTab: 'bg-[#527961] text-white' },
    { id: 'ocean-dog', name: '海洋小狗', bg: 'bg-[#eaf4fa]', paper: 'bg-[#fcfeff]', text: 'text-[#34556a]', accent: 'text-[#477995]', button: 'bg-[#477995]', activeTab: 'bg-[#477995] text-white' },
    { id: 'star-fox', name: '星星狐狸', bg: 'bg-[#fff3da]', paper: 'bg-[#fffdf6]', text: 'text-[#654b2a]', accent: 'text-[#936b2d]', button: 'bg-[#936b2d]', activeTab: 'bg-[#936b2d] text-white' },
];

export interface GenerationOptions {
    write: boolean;
    comment: boolean;
    analyze: boolean;
}

// --- INTELLIGENT TAGGING SYSTEM ---
export const extractWritingTags = (char: CharacterProfile): string[] => {
    if (!char) return ['风格未定'];

    const tags = new Set<string>();
    // Only the dedicated writing profile describes the author. User impressions,
    // nicknames and mixed world settings cannot be treated as character traits.
    // 从已保存的创作档案提取
    if (char.writerPersona) {
        const p = char.writerPersona;
        if (p.includes('新手')) tags.add('青涩');
        if (p.includes('大师')) tags.add('老练');
        if (p.includes('诗意')) tags.add('诗意');
        if (p.includes('大白话')) tags.add('口语化');
        if (p.includes('写实')) tags.add('写实');
        if (p.includes('动作')) tags.add('动作流');
        if (p.includes('情感')) tags.add('情感流');
        if (p.includes('对话')) tags.add('对话密集');
    }

    // 未命中标签也不凭空猜测角色风格。
    let result = Array.from(tags);
    if (result.length === 0) {
        result = [char.writerPersona?.trim() ? '自定义风格' : '待分析'];
    }
    
    // 稳定排序：基于角色名 + 标签名生成固定顺序，避免每次渲染都变化
    const hash = (str: string) => {
        let h = 0;
        for (let i = 0; i < str.length; i++) {
            h = ((h << 5) - h) + str.charCodeAt(i);
            h |= 0;
        }
        return h;
    };
    const seed = hash(char.name || 'default');
    
    return result
        .sort((a, b) => {
            const hashA = hash(a + seed.toString());
            const hashB = hash(b + seed.toString());
            return hashA - hashB;
        })
        .slice(0, 5);
};

// impression is the character's view OF THE USER, never a character personality.
const writerIdentityBoundary = (char: CharacterProfile, user: UserProfile): string => `
【人物归属边界】
- 本次作者/分析对象只有角色「${char.name}」（char）；「${user.name}」（user）是共创搭档。
- 核心设定、世界观、世界书和记忆可能同时描述多个人，必须按每句话的明确主语区分归属。挂载给角色不等于全部描述角色本人。
- 世界书里属于 user、用户或「${user.name}」的经历、职业、性格、MBTI、喜好和习惯仍属于用户，不能移植为作者特征。
- 「我眼中的${user.name} / 私密印象档案」是角色对用户的看法；其中观察到的特质和 TA 的喜好描述用户，不是角色本人的人格。这部分仅供判断共创互动方式。
- 用户备注/爱称不能当作角色的身份或物种。不要把小说中的人物设定当成作者身份。
- 归属不明或没有依据的能力、偏好、专业知识标记为未知或依据不足，不拿另一人的资料补齐；不要编造当前没有提供的剧情。
`.trim();

// --- Helper: Writer Persona Analysis (Simple) ---
export const analyzeWriterPersonaSimple = (char: CharacterProfile): string => {
    if (!char) return '未知风格';
    return `### ${char.name} 的创作人格档案 (Simple)
**核心性格**: 尚未进行写作风格分析，以角色核心设定中明确属于本人的特质为准。
**笔触**: 随角色本人设定和当前创作内容决定，不预设固定风格。
**审美**: 未分析，不使用用户的喜好代替。
**禁忌**: 仅遵循明确属于角色本人的创作偏好，不把用户印象或其他人物设定当成作者特征。`;
};

// --- Helper: Extract Writing Taboos ---
export const extractWritingTaboos = (char: CharacterProfile): string => `
## ${char.name} 的写作偏好与禁忌
以角色核心设定及创作档案中明确属于作者本人的偏好为准；没有依据时不额外强加禁忌。
用户的喜好、雷区和习惯仅用于共创互动，不自动变成作者本人的价值观或写作限制。
`;

// --- Helper: Writer Persona Analysis (Deep) ---
export const generateWriterPersonaDeep = async (
    char: CharacterProfile,
    userProfile: UserProfile,
    apiConfig: any,
    updateCharacter: (id: string, updates: Partial<CharacterProfile>) => void,
    force: boolean = false
): Promise<string> => {
    if (!char) return "Error: No Character";

    if (!force && char.writerPersona && char.writerPersonaGeneratedAt) {
        const age = Date.now() - char.writerPersonaGeneratedAt;
        if (age < 7 * 24 * 60 * 60 * 1000) {
            return char.writerPersona;
        }
    }
    
    const analysisPrompt = `本次任务是人物写作风格分析，不是继续角色扮演。请作为写作教练，根据提供的分区资料分析「${char.name}」本人写小说时的风格。

### 分析任务

请从以下**8个维度**分析这个角色的写作风格：

#### 1. 写作能力 (Skill Level)
他/她实际上擅长写作吗？还是只是想写？
- 新手：经常用错词，逻辑混乱，但有热情
- 业余：能写通顺，但技巧生硬
- 熟练：有自己的风格，技巧自然
- 大师：行云流水，深谙叙事之道

#### 2. 语言风格 (Language)
他/她说话/写作时用什么语言？
- 大白话：口语化，"就是那种感觉你懂吧"
- 书面语：规范、优雅
- 诗意：比喻、意象丰富
- 学术：专业术语，逻辑严密

#### 3. 表现手法 (Technique)
他/她倾向写实还是写意？
- 写实：精确描写，像纪录片
- 印象派：捕捉感觉，模糊但有氛围
- 象征派：用隐喻，一切都有深意

#### 4. 叙事重心 (Focus)
他/她写作时最关注什么？
- 动作：打斗、追逐、机械操作
- 情感：内心戏、人际关系
- 对话：角色互动、语言交锋
- 氛围：环境、意境、美学

#### 5. 偏好与禁忌 (Preference)
他/她喜欢写什么？讨厌写什么？
- 喜欢的题材/场景
- 避之不及的俗套

#### 6. 角色理解 (Character View)
他/她怎么看待自己笔下的【小说主角】（Fictional Protagonist）？
(注意：是指小说里的人物，不是指正在和他对话的用户)
- 是英雄？受害者？工具人？
- 会不会对主角的行为有自己的意见？

#### 7. 剧情态度 (Plot Opinion)
他/她对当前剧情有什么看法？
- 认为合理吗？
- 会不会想改变走向？
- 有没有更想写的支线？

#### 8. 互动倾向 (Collaboration Style)
他/她会怎么和共创搭档（用户）互动？
- 会吐槽搭档写得不对吗？
- 会用专业术语"互殴"吗？
- 还是默默接受搭档的设定？
- 态度是冷漠、热情、傲娇还是温柔？(参考性格特质)

---

**输出格式**（严格遵守, 不要用markdown标记）：

写作能力: (新手/业余/熟练/大师) - 一句话说明理由

语言风格: (大白话/书面语/诗意/学术) - 举例说明

表现手法: (写实/印象派/象征派) - 具体描述

叙事重心: (动作/情感/对话/氛围) - 为什么

偏好题材: (列举3个) | 禁忌俗套: (列举3个)

主角看法: (他/她怎么看待小说主角？一句话)

剧情态度: (对当前剧情的看法，30字)

互动模式: (与用户的互动风格？)

专业术语: (如果这个角色有特定领域的专业知识，列举3-5个术语；没有则写"无")

---

**字数要求**：总共400-600字。`;

    try {
        const response = await fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json', 
                'Authorization': `Bearer ${apiConfig.apiKey}` 
            },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: await ContextBuilder.buildCharacterRequest({
                    scene: 'memory.style',
                    char, user: userProfile,
                    timeOptions: { skipTimeAwareness: true },
                    instructions: `${writerIdentityBoundary(char, userProfile)}\n\n${analysisPrompt}`,
                }, [{ role: 'user', content: `请分析${char.name}本人的写作风格；${userProfile.name}是共创搭档。` }]),
                temperature: 0.7,
                max_tokens: taskMaxTokens(apiConfig, 8000)
            }),
            __sullyMeta: {
                appId: 'novel',
                appName: '一起写小说',
                charId: char.id,
                charName: char.name,
                purpose: '生成写手文风设定',
            },
        } as RequestInit);
        
        if (response.ok) {
            const data = await safeResponseJson(response);
            const content = data.choices?.[0]?.message?.content;
            if (typeof content !== 'string' || !content.trim()) throw new Error('分析未返回有效内容，请重试');
            const rawPersona = content.trim();
            
            const formattedPersona = `
### ${char.name} 的创作人格档案（AI深度分析）

${rawPersona}

---
*分析生成于: ${new Date().toLocaleDateString('zh-CN')}*
`.trim();
            
            updateCharacter(char.id, { 
                writerPersona: formattedPersona,
                writerPersonaGeneratedAt: Date.now()
            });
            
            return formattedPersona;
        } else {
            throw new Error(`API Error: ${response.status}`);
        }
    } catch (e: any) {
        console.error('Deep analysis failed:', e);
        throw e;
    }
};

export const getFewShotExamples = (_char: CharacterProfile) => `
**通用表达参考（不代表作者性格）**：
避免没有剧情依据的机械量化，例如「他的眼泪流了8滴，呼吸频率降低了15%」。
可以用具体动作承载情绪，例如「他在门口停下，握住门把，又松开」。
这只是表达方法示例；实际语气、节奏和详略仍按作者本人的设定与创作档案决定。
`;

export const NOVEL_WRITING_STYLES: Record<Exclude<NovelWritingStyle, 'custom'>, { name: string; instruction: string }> = {
    free: { name: '自由发挥', instruction: '根据人物、题材和剧情自然选择笔法。' },
    realistic: { name: '自然写实', instruction: '用可信的生活细节与具体行动推动故事，允许人物反应留有余地。' },
    humorous: { name: '轻松幽默', instruction: '从人物互动、反差和误会中找到笑点，注意铺垫和节奏。' },
    lyrical: { name: '细腻抒情', instruction: '关注人物情感和心理转折，让细节与语言共同承载感受。' },
    cinematic: { name: '电影叙事', instruction: '重视画面、场景调度和戏剧张力，以空间中的行动和变化推进。' },
    suspense: { name: '悬疑紧凑', instruction: '安排伏笔和信息差，适时揭示线索，让场景推进问题或提高利害关系。' },
    lightNovel: { name: '轻小说风格', instruction: '保持轻快节奏，以有辨识度的人物互动和自然吐槽带动阅读。' },
};

const narrativePersonLabels: Record<Exclude<NovelNarrativePerson, 'auto'>, string> = {
    first: '第一人称',
    second: '第二人称',
    third: '第三人称',
};

/** Explicit source IDs win; old unlinked characters use a unique name match. */
export function resolveNovelProtagonistSource(
    person: Pick<NovelProtagonist, 'name' | 'sourceCharacterId'>,
    characters: CharacterProfile[],
): CharacterProfile | undefined {
    if (person.sourceCharacterId !== undefined) return characters.find(character => character.id === person.sourceCharacterId);
    const matches = characters.filter(character => character.name.trim() === person.name.trim());
    return matches.length === 1 ? matches[0] : undefined;
}

/** A user's Character remark is not a novel character setting. */
export function importedNovelProtagonist(character: Pick<CharacterProfile, 'id' | 'name'>) {
    return { sourceCharacterId: character.id, name: character.name, role: '客串', description: '' };
}

export interface NovelFocusPerson { id: string; name: string; protagonistId?: string; sourceId?: string }

/** Explicit cast identities stay separate; only one exact-name linked role shares an author. */
export function getNovelFocusPeople(book: Pick<NovelBook, 'collaboratorIds' | 'protagonists'>, characters: Pick<CharacterProfile, 'id' | 'name'>[]): NovelFocusPerson[] {
    const cast = book.protagonists || [];
    const people: NovelFocusPerson[] = (book.collaboratorIds || []).flatMap(id => {
        const author = characters.find(c => c.id === id);
        if (!author) return [];
        const linked = cast.filter(p => resolveNovelProtagonistSource(p, characters as CharacterProfile[])?.id === id);
        const shared = linked.length === 1 && linked[0].name.trim() === author.name.trim() ? linked[0] : undefined;
        return [{ id, name: author.name, sourceId: id, protagonistId: shared?.id }];
    });
    for (const person of cast) {
        if (people.some(p => p.protagonistId === person.id)) continue;
        people.push({ id: `novel-cast:${person.id}`, name: person.name,
            protagonistId: person.id, sourceId: resolveNovelProtagonistSource(person, characters as CharacterProfile[])?.id });
    }
    return people;
}

export function normalizeNovelNarration(narration: NovelBook['narration'], people: NovelFocusPerson[], includeUser = true): NonNullable<NovelBook['narration']> {
    const result = { ...narration };
    const viewpoint = result.viewpoint;
    const focus = viewpoint?.kind === 'omniscient' ? viewpoint.bias : viewpoint;
    if (!includeUser && focus?.kind === 'user') {
        result.viewpoint = viewpoint?.kind === 'omniscient' ? { kind: 'omniscient' } : undefined;
    } else if (focus?.kind === 'character' && !people.some(p => p.id === focus.characterId)) {
        // Legacy source IDs resolve only if exactly one novel identity still exists.
        const matches = people.filter(p => p.sourceId === focus.characterId);
        const resolved = matches.length === 1 ? { kind: 'character' as const, characterId: matches[0].id } : undefined;
        result.viewpoint = viewpoint?.kind === 'omniscient' ? { kind: 'omniscient', bias: resolved } : resolved;
    }
    return result;
}

export function getNovelPerson(narration: NovelBook['narration'], person: NovelFocusPerson | undefined, cast: NovelProtagonist[]): NovelNarrativePerson {
    if (!person) return 'auto';
    const focus = narration?.viewpoint?.kind === 'omniscient' ? narration.viewpoint.bias : narration?.viewpoint;
    return (person.protagonistId ? cast.find(p => p.id === person.protagonistId)?.narrativePerson : narration?.people?.[person.id])
        || (focus?.kind === 'character' && focus.characterId === person.id ? narration?.characterPerson || narration?.person : undefined) || 'auto';
}

export function novelNarrationPreview(narration: NovelBook['narration'], people: NovelFocusPerson[], cast: NovelProtagonist[], userName: string, includeUser = true): string {
    narration = normalizeNovelNarration(narration, people, includeUser);
    const viewpoint = narration?.viewpoint;
    const focus = viewpoint?.kind === 'omniscient' ? viewpoint.bias : viewpoint;
    const actor = people.find(p => p.id === (focus?.kind === 'character' ? focus.characterId : undefined)) || people[0];
    const actorPerson = getNovelPerson(narration, actor, cast);
    const userPerson = narration?.userPerson || (focus?.kind === 'user' ? narration?.person : undefined) || 'auto';
    const pronoun = (name: string, person: NovelNarrativePerson, primary: boolean) => person === 'first' && primary ? '我' : person === 'second' ? '你' : name;
    const userFocus = focus?.kind === 'user';
    const subject = userFocus ? pronoun(userName, userPerson, true) : pronoun(actor?.name || '故事里的人', actorPerson, true);
    let object = !includeUser ? (people.find(p => p.id !== actor?.id)?.name || '另一人') : userFocus ? pronoun(actor?.name || '另一人', actorPerson, false) : pronoun(userName, userPerson, false);
    if (object === subject && ['我', '你'].includes(subject)) object = userFocus ? actor?.name || '另一人' : userName;
    return `${subject}推开门，看见${object}坐在窗边。`;
}

export function novelIncludesUser(book?: Pick<NovelBook, 'creativeIdentity' | 'userAsProtagonist'> | null): boolean {
    return book?.creativeIdentity !== 'ai' || book.userAsProtagonist === true;
}

/** Do not expose the profile or expand User macros to the real name in cast-free AI writing. */
export function getNovelRequestUser(book: Pick<NovelBook, 'creativeIdentity' | 'userAsProtagonist'>, user: UserProfile): UserProfile {
    return novelIncludesUser(book) ? user : { name: 'User', bio: '', avatar: '' };
}

export function buildNovelUserReference(user: UserProfile, book?: Pick<NovelBook, 'creativeIdentity' | 'userAsProtagonist'> | null): string {
    if (!novelIncludesUser(book)) return '';
    const boundary = book?.creativeIdentity === 'ai'
        ? '这些资料只属于已选剧中人 User，不得套用给其他人物；不代表 User 在参与创作交流。'
        : '仅供小说人物参考，不要求 User 出场，也不代表正在参与创作交流。';
    return `User 基础人物参考：${user.name}${user.bio?.trim() ? `\n${user.bio.trim()}` : ''}\n${boundary}小说专属设定、世界观和已确定剧情优先于冲突的基础人设；允许 AU 与不同人物关系。`;
}

/** Use the same roster for the worldbook picker and the request. */
export function getNovelWorldbookMembers(
    book: Pick<NovelBook, 'collaboratorIds' | 'protagonists' | 'narration'>,
    characters: CharacterProfile[],
): CharacterProfile[] {
    const ids = new Set(book.collaboratorIds);
    for (const person of book.protagonists || []) {
        const source = resolveNovelProtagonistSource(person, characters);
        if (source) ids.add(source.id);
    }
    return characters.filter(character => ids.has(character.id));
}

/** Reference the linked author's and cast's real character cards once per source ID. */
export function buildNovelCharacterCardContext(
    book: Pick<NovelBook, 'collaboratorIds' | 'protagonists' | 'narration'>,
    characters: CharacterProfile[],
): string {
    const cards = getNovelWorldbookMembers(book, characters).map(character => {
        const castNames = [...new Set((book.protagonists || [])
            .filter(person => resolveNovelProtagonistSource(person, characters)?.id === character.id)
            .map(person => person.name.trim()).filter(Boolean))];
        return [
            buildBareTheaterActorContext(character),
            castNames.length ? `- 本作品中对应的剧中人：${castNames.join('、')}` : '',
        ].filter(Boolean).join('\n');
    });
    return cards.length ? [
        '人物性格参考关联角色的人设卡；本作品的身份、经历与世界背景以本作品设定及剧情为准，未写明的按世界观和故事发展自然安排。',
        ...cards,
    ].join('\n\n') : '';
}

export function buildNovelNarrationRules(
    narration: NovelBook['narration'],
    userName: string,
    characters: Pick<CharacterProfile, 'id' | 'name'>[],
    protagonists: NovelBook['protagonists'] = [],
    people = getNovelFocusPeople({ collaboratorIds: characters.map(c => c.id), protagonists }, characters),
    includeUser = true,
): string {
    narration = normalizeNovelNarration(narration, people, includeUser);
    const { viewpoint, userPerson } = narration || {};
    const resolveFocus = (focus: NovelNarrativeFocus | undefined) =>
        focus?.kind === 'user' ? userName : people.find(character => character.id === focus?.characterId)?.name;
    const focus = viewpoint?.kind === 'omniscient' ? resolveFocus(viewpoint.bias) : resolveFocus(viewpoint);
    const rules: string[] = [];

    if (viewpoint?.kind === 'omniscient') {
        rules.push('故事使用上帝视角，可以交代多位人物的内心、异地场景及焦点人物未知的信息。');
        rules.push(focus ? `描述偏向「${focus}」在小说里的行动、感受和处境，同时保留全知叙事能力。`
            : '无固定描述偏向，按剧情自然分配篇幅。');
    } else if (focus) {
        rules.push(`故事主视角跟随「${focus}」在小说里的经历和感知。其他人物的内心通过可观察的言行或有依据的推测呈现。`);
    }

    const addPerson = (name: string, person?: NovelNarrativePerson) => {
        if (!person || person === 'auto') return;
        const usage = person === 'first' ? '正文使用「我」叙述此人的经历与感知'
            : person === 'second' ? '正文用「你」指代此人' : '正文用姓名、称呼或他／她指代此人';
        rules.push(`「${name}」的正文人称为${narrativePersonLabels[person]}：${usage}。`);
    };
    if (includeUser) addPerson(userName, userPerson || (viewpoint?.kind === 'user' ? narration?.person : undefined));
    for (const person of people) addPerson(person.name, getNovelPerson(narration, person, protagonists));
    const focusPerson = viewpoint?.kind === 'user' ? userPerson || narration?.person
        : viewpoint?.kind === 'character' ? getNovelPerson(narration, people.find(p => p.id === viewpoint.characterId), protagonists) : undefined;
    if (focus && focusPerson === 'first') rules.push(`本段叙述者是「${focus}」，正文必须由其以「我」叙述。`);
    if (!rules.length) return '';

    return [
        '以下设置只作用于小说正文，不限制人物对话、作者吐槽和分析。故事主视角决定可知信息，正文人称决定叙述方式；明确人称优先于历史正文风格。第一人称由当前叙述主体使用；其他设为第一人称的人在非本人叙述段落以姓名区分，切换叙述者时明确标记。同段第二人称有歧义时用姓名区分。',
        ...rules,
        '未指定的设置沿用已有正文及本次要求。第三人称可自然混用姓名、称呼和代词，保持指代清晰。',
        '用户可为本章或本段指定临时视角。切换时明确视角人物，避免同段无缘由跳转。',
    ].join('\n');
}

/** Rough local estimate for mixed Chinese prose and Latin text. */
export function estimateNovelTokens(content: string): number {
    const ascii = content.match(/[\x00-\x7f]/g)?.length || 0;
    return Math.ceil((content.length - ascii) * 1.25 + ascii / 4);
}

export function buildNovelChapterContext(segments: NovelSegment[], choices: NovelBook['chapterContext']): string {
    const chapters: string[] = [];
    const totalArchived = segments.filter(segment => segment.focus === 'chapter_summary').length;
    let chapterBody: string[] = [];
    for (const segment of segments) {
        if (segment.focus === 'chapter_summary') {
            const mode = choices?.[segment.id] || (chapters.length === totalArchived - 1 ? 'original' : 'summary');
            const content = mode === 'original' ? chapterBody.join('\n\n') : segment.content;
            chapters.push(`【第 ${chapters.length + 1} 章${mode === 'original' ? '原文' : '总结'}】\n${content}`);
            chapterBody = [];
        } else if (segment.type === 'story' || segment.role === 'writer') {
            chapterBody.push(segment.content);
        }
    }
    return [...chapters, `【当前章节原文】\n${chapterBody.join('\n\n')}`].join('\n\n');
}

/** Generate only missing book details together with the first AI-written prose. */
export function getNovelAutoBookMetaFields(
    book: Pick<NovelBook, 'title' | 'summary'> | null,
    options: Pick<GenerationOptions, 'write'>,
    segments: NovelSegment[],
): { title: boolean; summary: boolean } {
    const eligible = !!options.write && !!book && !segments.some(segment =>
        segment.type === 'story' && segment.authorId !== 'user'
    );
    return { title: eligible && !book?.title?.trim(), summary: eligible && !book?.summary?.trim() };
}

/** Never overwrite user-authored titles, or persist incomplete / invalid model fields. */
export function getNovelAutoBookMetaPatch(
    book: Pick<NovelBook, 'title' | 'summary'>,
    options: Pick<GenerationOptions, 'write'>,
    segments: NovelSegment[],
    bookMeta: unknown,
): Partial<Pick<NovelBook, 'title' | 'summary'>> {
    const fields = getNovelAutoBookMetaFields(book, options, segments);
    if (!bookMeta || typeof bookMeta !== 'object') return {};
    const meta = bookMeta as Record<string, unknown>;
    const patch: Partial<Pick<NovelBook, 'title' | 'summary'>> = {};
    const clean = (value: unknown, length: number) =>
        typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length).trim() : '';
    if (fields.title) { const title = clean(meta.title, 80); if (title) patch.title = title; }
    if (fields.summary) { const summary = clean(meta.summary, 180); if (summary) patch.summary = summary; }
    return patch;
}

// --- Prompt Builder ---
export const buildPrompt = (
    char: CharacterProfile | undefined,
    userProfile: UserProfile,
    activeBook: NovelBook | null,
    userText: string, 
    storyContext: string,
    options: GenerationOptions,
    contextSegments: NovelSegment[],
    characters: CharacterProfile[]
) => {

    const identity = char ? activeBook?.creativeIdentity || 'collaborative' : 'ai';
    const includeUser = novelIncludesUser({ creativeIdentity: identity, userAsProtagonist: activeBook?.userAsProtagonist });
    const collaborator = identity === 'collaborative' && char;
    const authorName = char?.name || '普通作者';
    const authorInstructions = collaborator ? `
你正在与 **${userProfile.name}** (用户) 合作撰写小说。
${writerIdentityBoundary(collaborator, userProfile)}
${userProfile.name}是本次共创搭档。双方可以讨论剧情。保持本人语气和关系，有意见可以提出质疑、反驳或赞同。
` : identity === 'independent' ? `
你是「${authorName}」，正在独立创作小说。创作要求是幕后编辑指令；作品内的 User 可以出场，你不认为 User 在旁观、对话或共同创作。感想和分析面向自己。写作人格属于你本人，人物设定和虚构经历属于小说。
` : '你是普通小说作者，按作品设置和创作要求写作。使用作者口吻发表感想或分析。';
    const writerPersona = char ? char.writerPersona || analyzeWriterPersonaSimple(char) : '';
    const fewShot = char ? getFewShotExamples(char) : '';
    const extractedTaboos = char ? extractWritingTaboos(char) : '';
    const protagonistContext = [
        ...(activeBook?.protagonists || []).map(p => `- ${p.name}${p.role?.trim() ? `（${p.role}）` : ''}${p.description?.trim() ? `：${p.description}` : ''}`),
        ...(identity === 'ai' && includeUser ? [`- ${userProfile.name}（User，已选剧中人）`] : []),
    ].join('\n') || '无';
    
    const recentDiscussion = contextSegments
        .filter(segment => segment.type === 'discussion' && segment.content !== userText)
        .slice(-6)
        .map(segment => `${segment.authorId === 'user' ? (includeUser ? userProfile.name : '编辑') : characters.find(character => character.id === segment.authorId)?.name || '作者'}：${segment.content}`);
    const discussionContext = recentDiscussion.length
        ? ['创作交流：以下是讨论与建议；只把已经写进正文的事件当作既成剧情，明确确认的方案可指导后续写作。', ...recentDiscussion].join('\n')
        : '';

    const settings = activeBook?.creativeSettings;
    const selectedStyle = settings?.style || 'free';
    const style = selectedStyle === 'custom' ? settings?.customStyle?.trim() : NOVEL_WRITING_STYLES[selectedStyle]?.instruction;
    const isOpening = !contextSegments.some(segment => segment.type === 'story' || segment.role === 'writer' || segment.focus === 'chapter_summary');
    const bookInfo = [
        `小说：${activeBook?.title?.trim() ? `《${activeBook.title.trim()}》` : '标题待定'}`,
        activeBook?.worldSetting?.trim() && `世界观：${activeBook.worldSetting}`,
        `主要角色：\n${protagonistContext}`,
        style && `主要文风：${style}`,
        settings?.extraStyle?.trim() && `追加文风：${settings.extraStyle}`,
        settings?.plotOutline?.trim() && `整体剧情构想（长期方向，可根据创作调整）：${settings.plotOutline}`,
        isOpening && settings?.openingScene?.trim() && `开篇情景：${settings.openingScene}`,
    ].filter(Boolean).join('\n');
    
    const systemPrompt = `


# 作者身份
${authorInstructions}
小说剧情属于虚构；执笔和讨论属于创作活动。
${!includeUser ? '本作品未选 User 为剧中人。编辑指令与讨论来自幕后，不自动创作 User，也不要把编辑者的身份或资料归给其他人物。' : ''}

# ⚠️ 反趋同协议 (Anti-Cliché Protocol)

## 你必须记住：
1. **你是${authorName}，你有你的性格，你或许很擅长写作刻画，也有可能你的文字表达能力其实很差劲，这取决于你是谁，你的经历等**
   - 不要写出"AI味"的文字
   - 不要试图"完美"或"教科书式"
   
2. **每个作者的笔触必须不同**
   ${extractedTaboos}

3. **绝对禁止的AI通病**：
   - ❌ "仿佛/似乎/好像" → 要么确定，要么别写
   - ❌ "内心五味杂陈" → 说清楚是哪五味
   - ❌ "眼神中透露出XXX" → 写动作，不要总结情绪
   - ❌ "月光洒在..." → 2024年了，别用这种意象
   - ❌ 对称的排比句 → 真人不会这么说话
   - ❌ **数字量化描写** → 禁止"心跳了83次"、"肌肉收缩了12次"这种机械化表达

4. **⚠️ 数字使用铁律**：
   - ✅ 允许：剧情必需的数字（"3个敌人"、"第5层楼"）
   - ✅ 允许：对话中的数字（"给我5分钟"）
   - ❌ 禁止：生理反应的数字（心跳、呼吸、眨眼次数）
   - ❌ 禁止：情绪量化（"焦虑指数上升37%"）
   - ❌ 禁止：无意义的精确数字（"等待了127秒"）

5. 保留所选文风的文学表现力。减少「不是A，而是B」式对比升华。普通行为无需拔高为人生哲理，段末无需反复归纳人物感情。凝视、呼吸、指尖和停顿按情节需要选用，情绪也可以通过台词、选择和行动呈现。避免无意义的感谢、感动或救赎，不用重复解释剧情来凑字数。每位角色保留自己的说话习惯，台词不强制套用文学腔。

---

${writerPersona ? `# 你的写作人格\n${writerPersona}` : ''}
${fewShot ? `# 风格参考 (Do vs Don't)\n${fewShot}` : ''}

---

# 上文回顾
${storyContext}

${bookInfo}

${discussionContext}

---

# 用户指令
${userText || '[本轮无附加指令，请根据现有内容完成所选任务]'}

---
`;

    let tasks = `### [创作任务]
请按以下结构输出一个 JSON 对象。每个字段只出现一次；将本轮全部正文写入同一个 writer.content 字符串，段落换行使用 JSON 转义，不要为每段重新开启字段或对象。
`;

    let jsonStructure: string[] = [];
    const autoMeta = getNovelAutoBookMetaFields(activeBook, options, contextSegments);
    if (autoMeta.title || autoMeta.summary) {
        const fields = [
            autoMeta.title ? '"title": "根据故事拟定的书名"' : '',
            autoMeta.summary ? '"summary": "一句话作品简介"' : '',
        ].filter(Boolean).join(', ');
        tasks += '\n首次写作正文时，结合世界观、剧情构想和开篇内容，同步填写尚未设置的书稿资料；不改已填写的字段。\n';
        jsonStructure.push(`"bookMeta": { ${fields} }`);
    }

    if (options.write) {
        const people = getNovelFocusPeople(activeBook || { collaboratorIds: [], protagonists: [] }, characters);
        const narrationRules = buildNovelNarrationRules(activeBook?.narration, includeUser ? userProfile.name : 'User', characters, activeBook?.protagonists, people, includeUser);
        const target = activeBook?.targetWords;
        const writtenWords = contextSegments.slice(contextSegments.map(segment => segment.focus).lastIndexOf('chapter_summary') + 1)
            .filter(segment => segment.type === 'story').reduce((total, segment) => total + segment.content.replace(/\s/g, '').length, 0);
        tasks += `
1. **正文续写**:
   - 场景化: 描写动作、环境、感官。
   - 节奏: 符合你的性格。
   - 创作方式：${activeBook?.writingMode === 'single' ? '单篇连续正文，按已有内容衔接，整部作品无需拆章。' : '创作当前章节，只有用户执行归档才进入下一章。'}
   - 字数：${target ? `本篇或本章目标 ${target} 字，已写约 ${writtenWords} 字，尽量完成剩余约 ${Math.max(0, target - writtenWords)} 字；达到目标后按情节自然收束或按要求续写。` : '按剧情需要自然安排本轮正文长度。'}
   - 沿用已确定的世界背景、人物关系和时间线，续写时避免重述开头及已完成段落。
${narrationRules}
`;
        jsonStructure.push(`"writer": { "content": "正文内容", "technique": "技巧", "mood": "基调" }`);
    }

    if (options.analyze) {
        tasks += `
2. **分析**: 以${authorName}的视角，简评上文。
   - 语气：保持你的人设（${authorName}）。
   - 内容：如果是你觉得不合理的地方，可以直接指出；${collaborator ? '可以直接与搭档讨论。' : '写个人复盘。'}
`;
        jsonStructure.push(`"analysis": { "reaction": "第一反应", "focus": "关注点", "critique": "评价" }`);
    }

    if (options.comment) {
        const recentOtherAuthors = contextSegments
        .slice(-5)
        .filter(s => s.authorId !== 'user' && s.authorId !== char?.id && (s.role === 'writer' || s.type === 'story'))
        .map(s => {
            const author = characters.find(c => c.id === s.authorId);
            return { name: author?.name || 'Unknown', content: s.content.substring(0, 100) };
        });

        tasks += `
3. **吐槽/感想**:
   第一人称碎碎念。${collaborator ? '可以直接对用户说。' : '写自己的感想。'}
   
   ${recentOtherAuthors.length > 0 ? `
   **特别提示**：最近有其他作者也写了内容：
   ${recentOtherAuthors.map(a => `- ${a.name}写的：${a.content}`).join('\n')}
   
   如果你（${authorName}）对他们的写法有意见，可以在吐槽里说出来！
   - 如果你觉得他们理解错了角色，可以反驳
   - 如果你就是看不惯，直说！
   ` : ''}
   
`;
        jsonStructure.push(`"comment": { "content": "即时反应" }`);
    }

    return `${systemPrompt}

${tasks}

### 最终输出格式 (Strict JSON, No Markdown)
{
  ${jsonStructure.join(',\n  ')},
  "meta": { "tone": "本段情绪基调", "suggestion": "简短的下一步建议" }
}
`;
};

// --- Helper: Parse Persona Markdown for UI ---
export const parsePersonaMarkdown = (rawPersona: string) => {
    const lines = rawPersona.split('\n');
    const iconMap: Record<string, string> = {
        '写作能力': '✍️', '语言风格': '💬', '表现手法': '🎨',
        '叙事重心': '🎯', '偏好': '❤️', '禁忌': '🚫',
        '主角': '👤', '剧情': '📖', '互动': '🤝',
        '创作人格': '🧠', '特别注意': '⚠️', '审美': '✨',
        '节奏': '🎵', '关注点': '👁️', '笔触': '🖌️',
        '核心性格': '💎', '专业术语': '📚'
    };
    
    const getIcon = (title: string) => {
        for (const [key, icon] of Object.entries(iconMap)) {
            if (title.includes(key)) return icon;
        }
        return '📌';
    };
    
    const sections: {title: string, content: string[], icon: string}[] = [];
    let currentSection: {title: string, content: string[], icon: string} | null = null;

    // 用 for...of 而不是 forEach：回调里的赋值不进 TS 的控制流分析，
    // 循环结束后 currentSection 会被当成还是初始的 null。
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const headerMatch = trimmed.match(/^###\s*(.+)/) || 
                           trimmed.match(/^\*\*([^*]+)\*\*\s*[:：]\s*(.*)/) ||
                           trimmed.match(/^([^-•\d][^:：]{1,15})[:：]\s*(.*)/);
        
        if (headerMatch) {
            if (currentSection && currentSection.content.length > 0) {
                sections.push(currentSection);
            }
            const title = (headerMatch[1] || '').replace(/\*\*/g, '').trim();
            currentSection = { 
                title: title,
                icon: getIcon(title),
                content: [] 
            };
            const afterColon = headerMatch[2]?.trim();
            if (afterColon) {
                currentSection.content.push(afterColon);
            }
        } else if (currentSection) {
            const cleanLine = trimmed.replace(/^\*\*|\*\*$/g, '').replace(/^[-•]\s*/, '');
            if (cleanLine) {
                currentSection.content.push(cleanLine);
            }
        }
    }

    if (currentSection && currentSection.content.length > 0) {
        sections.push(currentSection);
    }
    
    return sections;
};

const novelPalette: Record<string, string[]> = {
    sage: ['#f4f5ee','#fcfcf6','#354139','#637b60'], mist: ['#edf2f5','#f7fafc','#354652','#57768b'],
    lilac: ['#f0edf5','#faf7fc','#4c4258','#7e6995'], sakura: ['#fff1f4','#fff5f7','#51434b','#956678'],
    parchment: ['#f5e6d3','#fdf6e3','#433422','#856a43'], kraft: ['#d7ccc8','#e7e0d8','#3e2723','#70564c'],
    midnight: ['#0f172a','#1e293b','#d2d9e3','#7899bb'], matcha: ['#ecfccb','#f7fee7','#285844','#4b7960'],
    'moon-sheep': ['#eaf4e9','#fcfef9','#345344','#527961'],
    'ocean-dog': ['#eaf4fa','#fcfeff','#34556a','#477995'],
    'star-fox': ['#fff3da','#fffdf6','#654b2a','#936b2d'],
};
export function novelThemeStyle(id: string): Record<string, string> {
    const [bg, paper, ink, accent] = novelPalette[id] || novelPalette.sage;
    return { '--novel-bg': bg, '--novel-paper': paper, '--novel-ink': ink, '--novel-accent': accent, '--novel-on-accent': id === 'midnight' ? '#0f172a' : '#ffffff' };
}
