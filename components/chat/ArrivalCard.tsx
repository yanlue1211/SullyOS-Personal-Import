import { useId, useMemo, useState } from 'react';
import { ARRIVAL_THEMES, DEFAULT_ARRIVAL_APPEARANCE, scopeArrivalCss, type ArrivalAppearance } from '../../utils/arrivalAppearance';
import './ArrivalCard.css';
import lamb from './arrival-lamb.svg';
import puppy from './arrival-puppy.svg';
import fox from './arrival-fox.svg';

const motifs = { lamb, puppy, fox };
interface Props {
    name: string;
    location?: string;
    timestamp?: number;
    opening: string;
    appearance?: ArrivalAppearance;
    ended?: boolean;
    onEnter?: () => void;
}

export default function ArrivalCard({ name, location, timestamp, opening, appearance = DEFAULT_ARRIVAL_APPEARANCE, ended, onEnter }: Props) {
    const id = useId();
    const [open, setOpen] = useState(false);
    const skin = Object.hasOwn(ARRIVAL_THEMES, appearance.theme) ? appearance.theme : 'lamb';
    const css = useMemo(() => {
        try {
            return scopeArrivalCss(appearance.customCss || '', `[data-arrival-scope="${id}"]`);
        } catch {
            return '';
        }
    }, [appearance.customCss, id]);
    const place = typeof location === 'string' ? location.trim() : '';
    const date = new Date(timestamp ?? NaN);
    const clock = Number.isFinite(date.getTime()) ? [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':') : '';

    return <div data-arrival-scope={id}>
        {css && <style>{css}</style>}
        <section className="sully-arrival-card" data-theme={skin}>
            <div className="sully-arrival-card-decoration" aria-hidden="true"/>
            <button type="button" className="sully-arrival-card-header" aria-expanded={open} aria-controls={id}
                onClick={event => { event.stopPropagation(); setOpen(value => !value); }}>
                <span className="sully-arrival-card-icon"><img src={motifs[skin]} alt="" loading="lazy"/></span>
                <span className="sully-arrival-card-info">
                    <span className="sully-arrival-card-title">{name}来见你了</span>
                    {(place || clock) && <span className="sully-arrival-card-location">
                        {place && <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path fillRule="evenodd" d="M12 23S3 13 3 10a9 9 0 1 1 18 0c0 3-9 13-9 13M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0"/></svg>}
                        {place}{place && clock && ' · '}{clock}
                    </span>}
                    <span className="sully-arrival-card-toggle">{open ? '收起' : '展开看看'}</span>
                </span>
            </button>
            <div id={id} hidden={!open}>
                {open && <>
                    <p className="sully-arrival-card-body">{opening}</p>
                    {ended ? <div className="sully-arrival-card-ended">这次见面已结束</div> :
                        <button type="button" className="sully-arrival-card-button" disabled={!onEnter}
                            onClick={event => { event.stopPropagation(); onEnter?.(); }}>进入见面</button>}
                </>}
            </div>
        </section>
    </div>;
}
