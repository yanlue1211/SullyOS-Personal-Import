export const ARRIVAL_APPOINTMENT_KIND = 'arrival-appointment';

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
    const visible = text.replace(/^[ \t]*\[\[SCHEDULE_ARRIVAL ([^\r\n]*)\]\][ \t]*$/gm, (_line, json: string) => {
        try {
            const { dueAt, location, plan } = JSON.parse(json);
            if (typeof dueAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(dueAt) && Date.parse(dueAt) > Date.now()
                && typeof location === 'string' && location.trim() && location.length <= 100
                && typeof plan === 'string' && plan.length <= 500) appointment ??= { dueAt, location, plan };
        } catch { /* Invalid model output cannot create a task. */ }
        return '';
    });
    return { text: visible.trim(), appointment };
}
