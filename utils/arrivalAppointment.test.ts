import { describe, expect, it } from 'vitest';
import { parseArrivalAppointmentOpening, parseArrivalAppointmentRequest } from './arrivalAppointment';

describe('arrival appointment protocol', () => {
    it('requires an actual location and opening to deliver a visit', () => {
        expect(parseArrivalAppointmentOpening('[[NOT_ARRIVED]]')).toBeNull();
        expect(parseArrivalAppointmentOpening('[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]')).toBeNull();
        expect(parseArrivalAppointmentOpening('[[INITIATE_MEETING]]\n[[ARRIVAL_LOCATION:门口]]\n他敲了敲门。'))
            .toEqual({ location: '门口', opening: '他敲了敲门。' });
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
