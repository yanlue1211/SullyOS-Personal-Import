import { useId, useMemo } from 'react';
import { DEFAULT_ARRIVAL_APPEARANCE, scopeArrivalCss, type ArrivalAppearance } from '../../utils/arrivalAppearance';
import './ArrivalCard.css';

const icons = {
    lamb: 'M6 14c-4 1-5-4-1-5-1-4 4-6 6-3 2-3 7-1 7 3 4 0 4 5 0 5m-12-2v2a6 6 0 0 0 12 0v-2m-8 2h.01m4 0h.01m-3 3h2',
    puppy: 'M7 7C4 4 2 8 3 13c1 3 4 1 5-2m8-4c3-3 6 1 5 6-1 3-4 1-5-2M7 7a8 8 0 0 1 10 0l1 8c0 6-12 6-12 0l1-8Zm2 6h.01m6 0h.01m-4 3h2',
    fox: 'M3 3l6 5a11 11 0 0 1 6 0l6-5-1 11c-1 3-5 5-8 7-3-2-7-4-8-7L3 3Zm1 11c4 0 6 1 8 5 2-4 4-5 8-5m-12-2h.01m8 0h.01',
};

interface Props {
    name: string;
    location?: string;
    opening: string;
    appearance?: ArrivalAppearance;
    onEnter?: () => void;
}

export default function ArrivalCard({ name, location, opening, appearance = DEFAULT_ARRIVAL_APPEARANCE, onEnter }: Props) {
    const id = useId();
    const skin = Object.hasOwn(icons, appearance.theme) ? appearance.theme : 'lamb';
    const css = useMemo(() => {
        try {
            return scopeArrivalCss(appearance.customCss || '', `[data-arrival-scope="${id}"]`);
        } catch {
            return '';
        }
    }, [appearance.customCss, id]);

    return <div data-arrival-scope={id}>
        {css && <style>{css}</style>}
        <section className="sully-arrival-card" data-theme={skin}>
            <div className="sully-arrival-card-decoration" aria-hidden="true">✧</div>
            <header className="sully-arrival-card-header">
                <span className="sully-arrival-card-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={icons[skin]}/></svg>
                </span>
                <h3 className="sully-arrival-card-title">{name} 来见你了</h3>
                {typeof location === 'string' && location.trim() && <span className="sully-arrival-card-location">{location}</span>}
            </header>
            <p className="sully-arrival-card-body">{opening}</p>
            <button type="button" className="sully-arrival-card-button" disabled={!onEnter} onClick={onEnter}>进入见面</button>
        </section>
    </div>;
}
