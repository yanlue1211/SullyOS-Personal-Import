// This personal release intentionally has no added audio. Keep the interaction API inert.
export interface ChristmasSoundscapeController {
    muted: boolean; toggleMute: () => void; musicPlaying: boolean; toggleMusic: () => void;
    unlock: () => void; triggerFrostBrush: (intensity?:number) => void; triggerKeepsakeGlow: (index?:number) => void;
    triggerCandleTurbulence: () => void; triggerCandleHarmony: () => void; triggerPrayerEcho: () => void;
}
const noop = () => {};
const silent: ChristmasSoundscapeController = { muted:true, toggleMute:noop, musicPlaying:false, toggleMusic:noop,
    unlock:noop, triggerFrostBrush:noop, triggerKeepsakeGlow:noop, triggerCandleTurbulence:noop, triggerCandleHarmony:noop, triggerPrayerEcho:noop };
export const useChristmasSoundscape = (_active:boolean) => silent;
export function ChristmasSoundToggle(_props:{muted:boolean;onToggle:()=>void}) { return null; }
