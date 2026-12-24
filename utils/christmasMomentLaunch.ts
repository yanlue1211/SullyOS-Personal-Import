import { getLocalDateKey } from './localDate';
export const CHRISTMAS_MOMENT_LAUNCH_KEY = 'sullyos_update_20261224_christmas_moment_seen';
export const isChristmasMomentLaunchWindow = (day = getLocalDateKey()) => day >= '2026-12-24' && day <= '2026-12-25';
export const isChristmasMomentPending = (day = getLocalDateKey()) => {
    if (!isChristmasMomentLaunchWindow(day)) return false;
    try {
        return !localStorage.getItem(CHRISTMAS_MOMENT_LAUNCH_KEY)
            && typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function';
    } catch { return false; }
};
