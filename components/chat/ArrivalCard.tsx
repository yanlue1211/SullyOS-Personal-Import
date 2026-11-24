import { useId, useMemo } from 'react';
import { ARRIVAL_THEMES, DEFAULT_ARRIVAL_APPEARANCE, scopeArrivalCss, type ArrivalAppearance } from '../../utils/arrivalAppearance';
import './ArrivalCard.css';
import ChatAnimalIcon from './ChatAnimalIcon';

interface Props {
    name: string;
    location?: string;
    opening: string;
    appearance?: ArrivalAppearance;
    onEnter?: () => void;
}

export default function ArrivalCard({ name, location, opening, appearance = DEFAULT_ARRIVAL_APPEARANCE, onEnter }: Props) {
    const id = useId();
    const skin = Object.hasOwn(ARRIVAL_THEMES, appearance.theme) ? appearance.theme : 'lamb';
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
                    <ChatAnimalIcon animal={skin}/>
                </span>
                <h3 className="sully-arrival-card-title">{name} 来见你了</h3>
                {typeof location === 'string' && location.trim() && <span className="sully-arrival-card-location">{location}</span>}
            </header>
            <p className="sully-arrival-card-body">{opening}</p>
            <button type="button" className="sully-arrival-card-button" disabled={!onEnter} onClick={onEnter}>进入见面</button>
        </section>
    </div>;
}
