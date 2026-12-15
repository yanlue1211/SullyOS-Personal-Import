import React from 'react';
import type { NovelNarration, NovelNarrativePerson, NovelProtagonist } from '../../types';
import { getNovelPerson, novelNarrationPreview, type NovelFocusPerson } from '../../utils/novelUtils';

interface Props {
    value: NovelNarration;
    onChange: (value: NovelNarration) => void;
    characters: NovelFocusPerson[];
    protagonists?: NovelProtagonist[];
    onPersonChange?: (person: NovelFocusPerson, value: NovelNarrativePerson) => void;
    userName?: string;
    includeUser?: boolean;
}
const selectClass = 'block mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700';
export default function NovelNarrationSettings({ value, onChange, characters, protagonists = [], onPersonChange, userName = 'User', includeUser = true }: Props) {
    const viewpoint = value.viewpoint;
    const bias = viewpoint?.kind === 'omniscient' ? viewpoint.bias : undefined;
    const characterId = viewpoint?.kind === 'character' ? viewpoint.characterId : bias?.kind === 'character' ? bias.characterId : undefined;
    const person = characters.find(p => p.id === characterId);
    const firstCount = (includeUser && value.userPerson === 'first' ? 1 : 0) + characters.filter(p => getNovelPerson(value, p, protagonists) === 'first').length;
    return <div className="space-y-4 text-xs">
        <fieldset><legend className="mb-2">故事主视角</legend><div className="novel-segmented">
            {([['', '自动'], ['user', 'User'], ['character', '角色'], ['omniscient', '全知']] as const).filter(([kind]) => includeUser || kind !== 'user').map(([kind, label]) =>
                <button key={kind} type="button" disabled={kind === 'character' && !characters.length} aria-pressed={(viewpoint?.kind || '') === kind}
                    onClick={() => onChange({ ...value, viewpoint: kind === 'user' ? { kind } : kind === 'character' ? { kind, characterId: characters[0].id } : kind === 'omniscient' ? { kind } : undefined })}>{label}</button>)}
        </div></fieldset>
        {viewpoint?.kind === 'omniscient' && <label className="block">描述偏向<select className={selectClass} value={bias?.kind || ''} onChange={e => onChange({ ...value, viewpoint: { kind: 'omniscient', bias: e.target.value === 'user' ? { kind: 'user' } : e.target.value === 'character' ? { kind: 'character', characterId: characters[0].id } : undefined } })}>
            <option value="">无偏向</option>{includeUser && <option value="user">User</option>}<option value="character" disabled={!characters.length}>角色</option>
        </select></label>}
        {characterId !== undefined && <>
            <label className="block">{viewpoint?.kind === 'character' ? '视角角色' : '偏向角色'}<select className={selectClass} value={characterId} onChange={e => {
                const focus = { kind: 'character' as const, characterId: e.target.value };
                onChange({ ...value, viewpoint: viewpoint?.kind === 'character' ? focus : { kind: 'omniscient', bias: focus } });
            }}>{!person && <option value={characterId} disabled>人物已移除，请重新选择</option>}{characters.map(p => <option key={p.id} value={p.id}>{p.name}{p.protagonistId ? ' · 剧中人' : ' · 执笔者'}</option>)}</select></label>
            {person && <label className="block">视角角色在正文中的人称<NarrativePersonSelect value={getNovelPerson(value, person, protagonists)} onChange={next => onPersonChange ? onPersonChange(person, next) : onChange({ ...value, people: { ...value.people, [person.id]: next } })} /></label>}
        </>}
        {includeUser && <label className="block">User 在正文中的人称<NarrativePersonSelect value={value.userPerson || (viewpoint?.kind === 'user' ? value.person : undefined)} onChange={userPerson => onChange({ ...value, userPerson })} /></label>}
        <div className="novel-preview" aria-label="叙述预览"><small className="block mb-2 opacity-60">叙述预览 · 自动人称暂以姓名示意</small><p>{novelNarrationPreview(value, characters, protagonists, userName, includeUser)}</p></div>
        {firstCount > 1 && <p role="status">多位第一人称：当前主视角使用“我”，其他人物以姓名区分；临时切换时明确叙述者。</p>}
        <p className="opacity-60">其他剧中人的人称可在人物卡片中设置。</p>
    </div>;
}
export function NarrativePersonSelect({ value, onChange }: { value?: NovelNarrativePerson; onChange: (value: NovelNarrativePerson) => void }) {
    return <select className={selectClass} value={value || 'auto'} onChange={e => onChange(e.target.value as NovelNarrativePerson)}>
        <option value="auto">自动</option><option value="first">第一人称 · 我</option><option value="second">第二人称 · 你</option><option value="third">第三人称 · 姓名／他／她</option>
    </select>;
}
