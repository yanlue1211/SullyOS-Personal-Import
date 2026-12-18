import { useEffect, useRef, useState } from 'react';
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { ActiveMsgClient } from '../../utils/activeMsgClient';
import { fromDatetimeLocalValue, toDatetimeLocalValue, describeRemoteLastError, parseRemoteTaskLastError } from '../../utils/amsg2Tasks';
import { listArrivalAppointments, moveArrivalAppointment, scheduleArrivalAppointment, isLegacyArrivalApiTask, migratePendingArrivalApi, type PendingArrivalAppointment } from '../../utils/arrivalAppointmentClient';
import Modal from '../os/Modal';

const formatTime = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString() : '时间未知';
};
const statusLabel = (status: string) => ({
    pending: '待执行', completed: '已结束', cancelled: '已取消', canceled: '已取消',
    failed: '执行失败', processing: '执行中', running: '执行中',
} as Record<string, string>)[status] ?? '状态待确认';
const fieldClass = 'w-full min-w-0 bg-white border border-slate-200 rounded-2xl px-4 py-3 text-sm';
const labelClass = 'text-[10px] font-bold text-slate-400 tracking-widest mb-2 block pl-1';

export default function ArrivalAppointmentModal({ char, user, api, onClose }: {
    char: CharacterProfile; user: UserProfile; api: APIConfig; onClose: () => void;
}) {
    const [editing, setEditing] = useState<string>();
    const [time, setTime] = useState('');
    const [location, setLocation] = useState('');
    const [plan, setPlan] = useState('');
    const [tasks, setTasks] = useState<PendingArrivalAppointment[]>([]);
    const [busy, setBusy] = useState(false);
    const [supported, setSupported] = useState<boolean>();
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const inFlight = useRef(false);
    const reload = async () => {
        setLoaded(false);
        const rows = await listArrivalAppointments(char.id);
        setTasks(rows.sort((a, b) => {
            const pending = Number(b.status === 'pending') - Number(a.status === 'pending');
            return pending || (Date.parse(a.nextSendAt ?? '') || 0) - (Date.parse(b.nextSendAt ?? '') || 0);
        }));
        setLoaded(true);
    };
    const run = async (action: () => Promise<unknown>, success?: string) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await action();
            if (success) setNotice(success);
            await reload();
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    };
    const refresh = () => run(async () => {
        setLoaded(false);
        setSupported(undefined);
        setSupported(await ActiveMsgClient.supportsArrivalAppointments());
    });
    useEffect(() => { void refresh(); }, [char.id]);
    const legacyCount = tasks.filter(task => isLegacyArrivalApiTask(char.id, task)).length;
    const migrateApi = () => void run(async () => {
        const result = await migratePendingArrivalApi(char, api);
        if (result.failed.length) throw new Error(`已切换 ${result.updated} 条，${result.failed.length} 条尚未确认，请刷新重试。`);
        setNotice(`已切换 ${result.updated} 条待执行预约的 API。`);
    });
    const resetEditing = () => { setEditing(undefined); setTime(''); };
    const submit = () => void run(async () => {
        const dueAt = fromDatetimeLocalValue(time);
        if (editing) {
            await moveArrivalAppointment(char.id, editing, dueAt);
            resetEditing();
            return;
        }
        await scheduleArrivalAppointment(char, user, api, { dueAt, location: location.trim(), plan: plan.trim() });
        setTime(''); setLocation(''); setPlan('');
    }, editing ? '见面预约已改期' : '见面预约已创建');
    return <Modal isOpen title="主动见面预约" onClose={onClose} footer={<>
        <button type="button" onClick={onClose} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform">关闭</button>
        <button type="submit" form="arrival-appointment-form" disabled={busy || supported !== true || !time || (!editing && !location.trim())} className="flex-1 py-3 bg-fuchsia-500 text-white font-bold rounded-2xl active:scale-95 transition-transform disabled:opacity-50">
            {busy ? '处理中…' : editing ? '保存修改' : '新建任务'}
        </button>
    </>}>
        <div className="space-y-4 text-sm text-slate-600">
            <p className="text-xs leading-relaxed text-slate-500">TA 自己约好的见面与手动创建的见面在这里管理。到点由 TA 判断是否真正抵达，只有抵达才会发出来访卡；与预约消息独立。</p>
            <div className="rounded-2xl border border-fuchsia-100 bg-fuchsia-50 px-4 py-3 flex items-center justify-between gap-2">
                <div>
                    <div className="font-bold text-slate-700">主动见面预约</div>
                    <div className="mt-1 text-xs text-fuchsia-700">{supported === true ? '后台支持见面预约' : supported === false ? '当前 Worker 需要更新' : '尚未确认后台支持'}</div>
                </div>
                <button type="button" onClick={() => void refresh()} disabled={busy} className="px-3 py-1.5 rounded-lg bg-white text-slate-600 font-bold text-xs shrink-0 disabled:opacity-40">刷新</button>
            </div>
            {supported === false && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700">请到主动消息 2.0 系统设置升级 Worker 后再刷新。旧版无法创建新的见面预约。</p>}
            {notice && <p role="status" className="text-xs text-emerald-700">{notice}</p>}
            {error && <p role="alert" className="rounded-2xl border border-red-100 bg-red-50 p-3 text-xs text-red-700 break-words">{error}</p>}
            <section>
                <div className={labelClass}>已创建的见面预约（{loaded ? tasks.length : '—'}）</div>
                {loaded && legacyCount > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-2">
                    <p>还有 {legacyCount} 条旧预约使用原对话 API。切换到主动消息 2.0 API 不会改变预约时间或来访计划。</p>
                    <button type="button" disabled={busy || supported !== true} onClick={migrateApi} className="px-3 py-1.5 rounded-lg bg-white font-bold disabled:opacity-40">切换旧预约 API</button>
                </div>}
                {!loaded && <p className="text-xs text-slate-400 px-1">{busy ? '正在读取云端任务…' : '任务列表尚未确认，请刷新。'}</p>}
                {loaded && tasks.length === 0 && <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">暂时没有见面预约。</div>}
                <div className="space-y-2">
                    {tasks.map(task => {
                        const lastError = parseRemoteTaskLastError(task.lastError);
                        const errorText = describeRemoteLastError(lastError, formatTime);
                        return <div key={task.uuid} className={`rounded-2xl border px-4 py-3 text-xs ${editing === task.uuid ? 'border-fuchsia-400 bg-fuchsia-50' : 'border-slate-200 bg-white'}`}>
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 font-bold text-[13px] text-slate-700">{task.nextSendAt ? formatTime(task.nextSendAt) : '预约记录'}</div>
                                {task.status === 'pending' && <div className="flex gap-2 shrink-0">
                                    <button type="button" disabled={busy || !loaded || supported !== true} onClick={() => { setEditing(task.uuid); setTime(task.nextSendAt ? toDatetimeLocalValue(task.nextSendAt) : ''); }} className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 font-bold disabled:opacity-40">改期</button>
                                    <button type="button" disabled={busy || !loaded} onClick={() => void run(async () => { await ActiveMsgClient.cancelTask(task.uuid); if (editing === task.uuid) resetEditing(); }, '预约已取消')} className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-500 font-bold disabled:opacity-40">取消</button>
                                </div>}
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
                                <span className="rounded-md bg-fuchsia-50 px-1.5 py-0.5 font-bold text-fuchsia-700">{statusLabel(task.status)}</span>
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-600">一次性</span>
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-600">到点判断是否抵达</span>
                                {isLegacyArrivalApiTask(char.id, task) && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-amber-700">旧对话 API</span>}
                            </div>
                            {errorText && <div className="mt-1 text-[11px] text-amber-600 break-words">{errorText}</div>}
                            {lastError?.reason && <details className="mt-1"><summary className="text-[10px] font-bold text-slate-400 cursor-pointer">原文</summary><pre className="mt-1 whitespace-pre-wrap break-all text-[10px] bg-slate-50 rounded-lg p-2">{lastError.reason}</pre></details>}
                            {task.status === 'completed' && <p className="mt-1 text-[11px] text-slate-400">任务已结束，不代表 TA 一定抵达；以实际来访卡为准。</p>}
                        </div>;
                    })}
                </div>
                {editing && <button type="button" onClick={resetEditing} disabled={busy} className="mt-2 pl-1 text-xs font-bold text-fuchsia-500">＋ 放弃编辑，改为新建任务</button>}
            </section>
            <form id="arrival-appointment-form" className="space-y-4" onSubmit={event => { event.preventDefault(); if (supported === true) submit(); }}>
                <div className={labelClass}>{editing ? '编辑任务' : '新建任务'}</div>
                <div className="rounded-2xl border border-fuchsia-500 bg-fuchsia-500 text-white px-4 py-3">
                    <div className="font-bold">自动判断抵达</div>
                    <div className="text-xs text-fuchsia-50 mt-1">到点结合聊天与约好的计划判断是否已经抵达，不强制发卡。</div>
                </div>
                <label className="block"><span className={labelClass}>预计抵达时间（手机本地时间）</span><input className={fieldClass} required type="datetime-local" value={time} onChange={e => setTime(e.target.value)} disabled={busy}/></label>
                {!editing && <>
                    <label className="block"><span className={labelClass}>预计地点</span><input className={fieldClass} required maxLength={100} value={location} onChange={e => setLocation(e.target.value)} placeholder="例如：家门口" disabled={busy}/></label>
                    <label className="block"><span className={labelClass}>来访计划（可选）</span><textarea className={fieldClass + ' h-24 resize-none'} maxLength={500} value={plan} onChange={e => setPlan(e.target.value)} placeholder="例如：下班后直接来家里一起吃饭" disabled={busy}/></label>
                </>}
                <p className="pt-1 border-t border-slate-100 text-xs text-slate-400">到点判断及来访开场跟随主动消息 2.0 的 API 设置；未配置独立 API 时沿用其原有回退规则。进入见面后的对话仍使用原对话 API。</p>
            </form>
        </div>
    </Modal>;
}
