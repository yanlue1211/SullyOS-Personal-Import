import { useEffect, useState } from 'react';
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { ActiveMsgClient } from '../../utils/activeMsgClient';
import { ARRIVAL_APPOINTMENT_KIND } from '../../utils/arrivalAppointment';
import { scheduleArrivalAppointment } from '../../utils/arrivalAppointmentClient';
import Modal from '../os/Modal';

export default function ArrivalAppointmentModal({ char, user, api, onClose }: {
    char: CharacterProfile; user: UserProfile; api: APIConfig; onClose: () => void;
}) {
    const [editing, setEditing] = useState<string>();
    const [time, setTime] = useState('');
    const [location, setLocation] = useState('');
    const [plan, setPlan] = useState('');
    const [tasks, setTasks] = useState<{ uuid: string; status: string; nextSendAt?: string }[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const reload = async () => {
        const rows = await ActiveMsgClient.listAllTasks();
        setTasks(rows.filter(row => row.charId === char.id && row.messageSubtype === ARRIVAL_APPOINTMENT_KIND));
    };
    const run = async (action: () => Promise<unknown>) => {
        setBusy(true);
        setError('');
        try { await action(); await reload(); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setBusy(false); }
    };
    useEffect(() => { void run(async () => {}); }, [char.id]);
    return <Modal isOpen title="主动见面预约" onClose={onClose}>
        <div className="space-y-3">
            <form className="space-y-3" onSubmit={event => {
                event.preventDefault();
                void run(async () => {
                    if (editing) {
                        const nextSendAt = new Date(time).toISOString();
                        if (Date.parse(nextSendAt) <= Date.now()) throw new Error('请选择未来的见面时间。');
                        const result = await ActiveMsgClient.updatePendingTasksRemote([editing], { nextSendAt });
                        if (!result.updated) throw new Error('预约未改期，请刷新任务状态后重试。');
                        setEditing(undefined);
                        setTime('');
                        return;
                    }
                    await scheduleArrivalAppointment(char, user, api, { dueAt: new Date(time).toISOString(), location: location.trim(), plan: plan.trim() });
                    setTime(''); setLocation(''); setPlan('');
                });
            }}>
                <label className="block text-sm">预约时间<input className="block w-full rounded-xl bg-slate-100 p-2" required type="datetime-local" value={time} onChange={e => setTime(e.target.value)}/></label>
                {!editing && <><label className="block text-sm">预计地点<input className="block w-full rounded-xl bg-slate-100 p-2" required maxLength={100} value={location} onChange={e => setLocation(e.target.value)}/></label>
                <label className="block text-sm">计划<textarea className="block w-full rounded-xl bg-slate-100 p-2" maxLength={500} value={plan} onChange={e => setPlan(e.target.value)}/></label></>}
                <button type="submit" disabled={busy} className="rounded-xl bg-primary px-4 py-2 font-semibold text-white">{editing ? '保存改期' : '创建预约'}</button>
                {editing && <button type="button" onClick={() => { setEditing(undefined); setTime(''); }}>取消编辑</button>}
            </form>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            {tasks.map(task => <div key={task.uuid} className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 p-2 text-sm">
                <span>{task.nextSendAt ? new Date(task.nextSendAt).toLocaleString() : '预约记录'} · {task.status}</span>
                {task.status === 'pending' && <><button type="button" disabled={busy} onClick={() => { setEditing(task.uuid); setTime(''); }}>改期</button><button type="button" disabled={busy} onClick={() => void run(() => ActiveMsgClient.cancelTask(task.uuid))}>取消</button></>}
            </div>)}
        </div>
    </Modal>;
}
