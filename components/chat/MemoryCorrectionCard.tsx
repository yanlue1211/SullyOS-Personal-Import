import { useEffect, useState } from 'react';
import Modal from '../os/Modal';
import {
    buildCorrectionPlan, CORRECTION_REQUEST_EVENT, getCorrectionRequests, loadCorrectionContext,
    rejectMemoryCorrection, resolveCorrectionSearch, saveApprovedCorrection, suggestCorrectionPlateEdits,
    type CorrectionContext, type CorrectionPlan, type CorrectionRequest,
} from '../../utils/memoryPalace/characterCorrection';
import type { EmbeddingConfig, RemoteVectorConfig } from '../../utils/memoryPalace/types';

interface Props {
    charId: string;
    name: string;
    embedding?: EmbeddingConfig;
    remote?: RemoteVectorConfig;
}

const date = (time: number) => new Date(time).toLocaleDateString('zh-CN');
const button = 'rounded-xl px-3 py-2 text-sm font-medium';
const secondary = `${button} bg-slate-100 text-slate-800`;
const primary = `${button} bg-emerald-700 text-white`;

export function MemoryCorrectionCard({ charId, name, embedding, remote }: Props) {
    const [requests, setRequests] = useState<CorrectionRequest[]>([]);
    useEffect(() => {
        let active = true;
        const refresh = () => void getCorrectionRequests(charId).then(rows => {
            if (active) setRequests(rows);
        }).catch(error => console.warn('[MemoryPalace] 读取待审核申请失败', error));
        refresh();
        window.addEventListener(CORRECTION_REQUEST_EVENT, refresh);
        return () => {
            active = false;
            window.removeEventListener(CORRECTION_REQUEST_EVENT, refresh);
        };
    }, [charId]);
    const request = requests[0];
    if (!request) return null;
    return <CorrectionReview key={request.id} request={request} charId={charId} name={name} embedding={embedding} remote={remote}
        onDone={() => setRequests(rows => rows.filter(row => row.id !== request.id))} />;
}

function CorrectionReview({ request, name, embedding, remote, onDone }: Props & {
    request: CorrectionRequest;
    onDone: () => void;
}) {
    const [context, setContext] = useState<CorrectionContext>();
    const [body, setBody] = useState(request.content);
    const [editing, setEditing] = useState(false);
    const [plateTexts, setPlateTexts] = useState<Record<string, string>>({});
    const [preview, setPreview] = useState<CorrectionPlan>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        let active = true;
        void loadCorrectionContext(request).then(value => {
            if (active) {
                setContext(value);
                setPlateTexts(suggestCorrectionPlateEdits(request, value));
            }
        }).catch(reason => { if (active) setError(String(reason.message || reason)); });
        return () => { active = false; };
    }, [request]);

    const prepare = async () => {
        setBusy(true);
        setError('');
        try {
            const next = await loadCorrectionContext(request);
            setContext(next);
            setPreview(buildCorrectionPlan(request, next, body, plateTexts));
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
        } finally { setBusy(false); }
    };
    const submit = async (accept: boolean) => {
        setBusy(true);
        setError('');
        try {
            if (accept && context && preview) await saveApprovedCorrection(request, context, preview, embedding, remote);
            else if (!accept) await rejectMemoryCorrection(request);
            await resolveCorrectionSearch(request, accept ? 'confirmed' : 'rejected')
                .catch(error => console.warn('[MemoryPalace] 保存核对审核状态失败', error));
            onDone();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
        } finally { setBusy(false); }
    };
    return (
        <section className="mx-auto my-3 max-w-[90%] space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-800">
            <h3 className="font-semibold">🧠 {name}想更新一条记忆</h3>
            <div>
                <span className="font-medium">原记忆 · {context ? date(context.target.createdAt) : ''}</span>
                <p className="whitespace-pre-wrap break-words">{request.originalContent}</p>
            </div>
            {request.oldFact && <p>原来的事实 · {request.oldFact}</p>}
            {request.currentFact && <p>新确认的事实 · {request.currentFact}</p>}
            <div>
                <label className="font-medium" htmlFor="character-correction-body">准备新增 · {date(request.learnedAt)}</label>
                {editing ? <textarea id="character-correction-body" rows={4} maxLength={3000} value={body}
                    className="mt-1 w-full rounded-xl border bg-white p-2"
                    onChange={event => setBody(event.target.value)} />
                    : <p className="whitespace-pre-wrap break-words">{body}</p>}
            </div>
            <p>关联事件盒 · {context?.box?.name || '认知更新'}</p>
            {!!context?.plates.some(plate => plate.entries.length) && (
                <details className="rounded-xl bg-white/70 p-2">
                    <summary>检查长期门牌</summary>
                    {context.plates.flatMap(plate => plate.entries.map(entry => (
                        <label key={entry.id} className="mt-2 block">
                            <span>{plate.room === 'user_room' ? 'TA的事' : '门牌'} · {entry.tag || '条目'}</span>
                            <textarea rows={2} className="mt-1 w-full rounded-lg border p-2"
                                value={plateTexts[entry.id] ?? entry.text} maxLength={1000}
                                onChange={event => setPlateTexts(previous => ({ ...previous, [entry.id]: event.target.value }))} />
                        </label>
                    )))}
                </details>
            )}
            {error && !preview && <p role="alert" className="text-rose-700">{error}</p>}
            <div className="flex flex-wrap gap-2">
                <button className={secondary} disabled={busy} onClick={() => void submit(false)}>拒绝</button>
                <button className={secondary} disabled={busy} onClick={() => setEditing(value => !value)}>{editing ? '收起编辑' : '编辑内容'}</button>
                <button className={primary} disabled={busy || !context || !body.trim()} onClick={() => void prepare()}>同意申请</button>
            </div>
            <Modal portal isOpen={!!preview} title="确认记忆更新" onClose={() => { if (!busy) setPreview(undefined); }}
                footer={<>
                    <button className={`flex-1 ${secondary}`} disabled={busy} onClick={() => { setPreview(undefined); setEditing(true); }}>返回修改</button>
                    <button className={`flex-1 ${primary}`} disabled={busy} onClick={() => void submit(true)}>{busy ? '正在保存…' : '确认保存'}</button>
                </>}>
                {preview && context && <div className="space-y-3 whitespace-pre-wrap break-words text-sm">
                    <p><strong>保留原记忆 · {date(context.target.createdAt)}</strong>{'\n'}{request.originalContent}</p>
                    <p><strong>新增记忆 · {date(request.learnedAt)}</strong>{'\n'}{preview.correction.content}</p>
                    <p><strong>关联事件盒</strong>{'\n'}{preview.updatedBox.name}{preview.inherited ? '（继承原事件盒）' : ''}</p>
                    {preview.updatedSummary ? <p><strong>更新后的事件盒总结</strong>{'\n'}{preview.updatedSummary.content}</p>
                        : context.summary && <p>相关历史总结将连同新增的认知更新一起呈现。</p>}
                    {preview.plates.flatMap(plate => plate.entries.flatMap(entry => {
                        const before = context.plates.find(original => original.id === plate.id)?.entries.find(original => original.id === entry.id);
                        return before && before.text !== entry.text ? [<p key={entry.id}><strong>长期门牌修改</strong>{'\n'}{before.text}{'\n→ '}{entry.text}</p>] : [];
                    }))}
                    {error && <p role="alert" className="text-rose-700">{error}</p>}
                </div>}
            </Modal>
        </section>
    );
}
