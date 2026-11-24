export const ARRIVAL_APPOINTMENT_KIND = 'arrival-appointment';
export const ARRIVAL_RECENT_CHAT_KEY = 'arrival_recent_chat';
export const ARRIVAL_APPOINTMENT_NAMESPACE = 'amsg:arrival';
export const ARRIVAL_APPOINTMENT_HORIZON_DAYS = 30;
export const ARRIVAL_APPOINTMENT_TTL_DAYS = ARRIVAL_APPOINTMENT_HORIZON_DAYS + 5;

export function isArrivalAppointmentTime(dueAt: string, now = Date.now()): boolean {
    const time = Date.parse(dueAt);
    return /(?:Z|[+-]\d{2}:\d{2})$/.test(dueAt)
        && time > now && time <= now + ARRIVAL_APPOINTMENT_HORIZON_DAYS * 86_400_000;
}

export interface ArrivalAppointment {
    dueAt: string;
    location: string;
    plan: string;
}

export const ARRIVAL_APPOINTMENT_PROMPT = `判断当前是否已经实际抵达，能通过当面行动、敲门或喊话开始线下互动。
如果还在路上、只能打电话或发消息、无法确认抵达，或者情况已变，输出 [[NOT_ARRIVED]]。
已抵达时，第一行输出 [[INITIATE_MEETING]]，第二行输出 [[ARRIVAL_LOCATION:实际地点]]，后面直接写完整见面开场。
从已抵达的现场写起，允许扑空，不能替用户开门、行动或回应。预约时间仅供判断，不代表一定抵达。`;

export function parseArrivalAppointmentOpening(reply: string) {
    const match = reply.trim().match(/^\[\[INITIATE_MEETING\]\][ \t]*\r?\n\[\[ARRIVAL_LOCATION:([^\r\n\[\]]{1,100})\]\][ \t]*\r?\n([\s\S]+)$/);
    const location = match?.[1].trim();
    const opening = match?.[2].trim();
    return location && opening ? { location, opening } : null;
}

export function parseArrivalAppointmentRequest(text: string) {
    let appointment: ArrivalAppointment | undefined;
    let change: { uuid: string; dueAt: string } | undefined;
    const visible = text.replace(/^[ \t]*\[\[SCHEDULE_ARRIVAL ([^\r\n]*)\]\][ \t]*$/gm, (_line, json: string) => {
        try {
            const { dueAt, location, plan } = JSON.parse(json);
            if (typeof dueAt === 'string' && isArrivalAppointmentTime(dueAt)
                && typeof location === 'string' && location.trim() && location.length <= 100
                && typeof plan === 'string' && plan.length <= 500) appointment ??= { dueAt, location, plan };
        } catch { /* Invalid model output cannot create a task. */ }
        return '';
    }).replace(/^[ 	]*\[\[MOVE_ARRIVAL ([^\r\n]*)\]\][ 	]*$/gm, (_line, json: string) => {
        try {
            const { uuid, dueAt } = JSON.parse(json);
            if (typeof uuid === 'string' && typeof dueAt === 'string' && isArrivalAppointmentTime(dueAt)) {
                change ??= { uuid, dueAt };
            }
        } catch { /* Invalid model output cannot move a task. */ }
        return '';
    });
    return { text: visible.trim(), appointment, ...(change ? { change } : {}) };
}
