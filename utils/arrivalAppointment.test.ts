import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isArrivalAppointmentTime, parseArrivalAppointmentOpening, parseArrivalAppointmentRequest } from './arrivalAppointment';

describe('arrival appointment protocol', () => {
    it('bounds appointments to the window covered by cloud input retention', () => {
        const now = Date.parse('2026-11-24T12:00:00Z');
        expect(isArrivalAppointmentTime('2026-12-24T20:00:00+08:00', now)).toBe(true);
        expect(isArrivalAppointmentTime('2026-12-24T20:00:01+08:00', now)).toBe(false);
        expect(isArrivalAppointmentTime('2026-11-24T20:00:00+08:00', now)).toBe(false);
    });

    it('requires an actual location and opening to deliver a visit', () => {
        expect(parseArrivalAppointmentOpening('[[NOT_ARRIVED]]')).toBeNull();
        expect(parseArrivalAppointmentOpening('[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]')).toBeNull();
        expect(parseArrivalAppointmentOpening('[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]\n他敲了敲门。'))
            .toEqual({ location: '门口', opening: '他敲了敲门。' });
    });
    it('strips the rescheduling directive and keeps its target independent of the visible reply', () => {
        const dueAt = new Date(Date.now() + 60_000).toISOString();
        const change = { uuid: 'arrival-123', dueAt };
        expect(parseArrivalAppointmentRequest(`可以晚点见。\n[[MOVE_ARRIVAL ${JSON.stringify(change)}]]`))
            .toEqual({ text: '可以晚点见。', appointment: undefined, change });
    });

    it('removes the directive from chat and rejects ambiguous appointment times', () => {
        const dueAt = new Date(Date.now() + 60_000).toISOString();
        const appointment = { dueAt, location: '门口', plan: '送书' };
        expect(parseArrivalAppointmentRequest(`明天见。\n[[SCHEDULE_ARRIVAL ${JSON.stringify(appointment)}]]`))
            .toEqual({ text: '明天见。', appointment });
        expect(parseArrivalAppointmentRequest('[[SCHEDULE_ARRIVAL {"dueAt":"2099-01-01T12:00","location":"门口","plan":""}]]'))
            .toEqual({ text: '', appointment: undefined });
    });
});

describe('arrival appointment entry and management wiring', () => {
    it('asks for a real reservation on a confirmed near-term visit without treating it as arrival', () => {
        const chat = readFileSync(new URL('../hooks/useChatAI.ts', import.meta.url), 'utf8');
        expect(chat).toContain('还需几分钟');
        expect(chat).toContain('应在本轮同时创建见面预约');
        expect(chat).toContain('没有明确或合理可推算的时间时不编造');
        expect(chat).toContain('不立即输出到访卡');
        expect(chat).toContain('预计时间确实改变时改期，不重复创建');
    });
    it('shows remote tasks, status, capability and errors without equating completion with arrival', () => {
        const modal = readFileSync(new URL('../components/chat/ArrivalAppointmentModal.tsx', import.meta.url), 'utf8');
        expect(modal).toContain('await listArrivalAppointments(char.id)');
        expect(modal).toContain('已创建的见面预约');
        expect(modal).toContain('当前 Worker 需要更新');
        expect(modal).toContain('任务列表尚未确认');
        expect(modal).toContain('任务已结束，不代表 TA 一定抵达');
        expect(modal).toContain('describeRemoteLastError');
        expect(modal).toContain('moveArrivalAppointment(char.id, editing, dueAt)');
        expect(modal).toContain('ActiveMsgClient.cancelTask(task.uuid)');
        expect(modal).toContain('form="arrival-appointment-form"');
    });
});

describe('transient arrival tool feedback', () => {
    it('reports real execution and acknowledged success, and expires terminal state independently of reply cleanup', () => {
        const hook = readFileSync(new URL('../hooks/useChatAI.ts', import.meta.url), 'utf8');
        expect(hook).toContain("feedback('running', change ? '正在修改见面预约…' : '正在预约见面…')");
        expect(hook).toMatch(/await scheduleArrivalAppointment\(char, userProfile, apiConfig, arrivalRequest.appointment\);\s*feedback\('success'/);
        expect(hook).toMatch(/await moveArrivalAppointment\(char.id, change.uuid, change.dueAt\);\s*feedback\('success'/);
        expect(hook).toContain("feedback('error', change ? '见面改期未确认' : '见面预约未确认')");
        expect(hook).toContain("current === arrivalToolFeedback ? null : current");
        expect(hook).toContain('clearTimeout(timer)');
        expect(hook).toContain('arrivalToolFeedback?.charId === char?.id');
        expect(hook).toContain("current.phase === 'running' ? null : current");
    });
    it('renders the status in the existing pending bubble, not as a stored message', () => {
        const chat = readFileSync(new URL('../apps/Chat.tsx', import.meta.url), 'utf8');
        expect(chat).toContain('searchStatus || arrivalToolStatus || diaryStatus');
        expect(chat).toContain('arrivalToolStatus.text');
        expect(chat).toContain("arrivalToolStatus.phase === 'running'");
        expect(chat).toContain('!selectionMode && (');
    });
});
