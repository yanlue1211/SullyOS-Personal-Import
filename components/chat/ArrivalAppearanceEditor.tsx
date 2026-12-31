import { useEffect, useState } from 'react';
import ArrivalCard from './ArrivalCard';
import { ARRIVAL_THEMES, scopeArrivalCss, type ArrivalAppearance } from '../../utils/arrivalAppearance';

interface Props {
    name: string;
    resetLabel?: string;
    appearance: ArrivalAppearance;
    onSave: (appearance?: ArrivalAppearance) => void | Promise<void>;
}

export default function ArrivalAppearanceEditor({ name, appearance, onSave, resetLabel = '恢复默认设置' }: Props) {
    const [draft, setDraft] = useState(appearance);
    const [saved, setSaved] = useState('');
    useEffect(() => { setDraft(appearance); }, [appearance.theme, appearance.customCss]);
    const [error, setError] = useState('');
    const save = async (next?: ArrivalAppearance) => {
        try {
            if (next?.customCss) scopeArrivalCss(next.customCss, '.arrival-preview');
            await onSave(next);
            if (!next) setDraft(appearance);
            setSaved(next ? '已保存' : '已' + resetLabel);
            setError('');
        } catch (cause) {
            setSaved('');
            setError(cause instanceof Error ? cause.message : '保存失败');
        }
    };

    return <>
        <h3>主动来访卡片</h3>
        <div className="chat-decoration-scope-buttons" role="group" aria-label="来访卡片主题">
            {Object.entries(ARRIVAL_THEMES).map(([theme, label]) =>
                <button key={theme} type="button" aria-pressed={theme === draft.theme}
                    onClick={() => { setSaved(''); setDraft({ ...draft, theme: theme as ArrivalAppearance['theme'] }); }}>{label}</button>
            )}
        </div>
        <ArrivalCard name={name} location="你家门口" timestamp={new Date(2026, 0, 1, 20, 43).getTime()} opening={"门外响了两声轻轻的叩门声。\n“我到了，给你带了杯热茶。”"} appearance={draft}/>
        <details><summary>自定义 CSS</summary>
        <label className="chat-decoration-field">自定义 CSS
            <textarea value={draft.customCss || ''} rows={5} spellCheck={false}
                placeholder=".sully-arrival-card-body { font-size: 16px; }"
                onChange={event => { setSaved(''); setDraft({ ...draft, customCss: event.target.value }); }}/>
        </label>
        <p className="chat-decoration-note">卡片 .sully-arrival-card。标题、地点、正文、按钮和装饰分别使用 -title、-location、-body、-button、-decoration 后缀。</p>
        </details>
        {saved && <p role="status">{saved}</p>}
        {error && <p role="alert">{error}</p>}
        <button className="chat-decoration-link" type="button" onClick={() => void save(draft)}>保存卡片样式</button>
        <button className="chat-decoration-link" type="button" onClick={() => void save()}>{resetLabel}</button>
    </>;
}
