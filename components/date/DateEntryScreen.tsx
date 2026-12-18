import React, { useRef, useState } from 'react';
import type { CharacterProfile } from '../../types';
import { CaretLeft, GearSix } from '@phosphor-icons/react';
import { DATE_ENTRY_CHOICES, DateFlourish, DateTicketFrame, DateTicketIcon, type DateEntryChoice } from './DateEntryArtwork';
import rainWindow from '../../assets/date/rain-window.jpg';
import './dateEntry.css';
import { useBlobRefUrl } from '../../utils/blobRef';

interface Props {
    char: CharacterProfile;
    onBack: () => void;
    onSettings: () => void;
    choice: DateEntryChoice;
    onChoice: (choice: DateEntryChoice) => void;
    onConfirm: (choice: DateEntryChoice) => void | Promise<void>;
}

export default function DateEntryScreen({ char, onBack, onConfirm, onSettings, choice, onChoice }: Props) {
    const entryBackground = useBlobRefUrl(char.dateEntryBackground);
    const [entering, setEntering] = useState(false);
    const [error, setError] = useState(false);
    const entered = useRef(false);
    const radios = useRef<(HTMLButtonElement | null)[]>([]);
    const current = DATE_ENTRY_CHOICES.find(item => item.id === choice)!;
    const confirm = async () => {
        if (entered.current) return;
        entered.current = true;
        setEntering(true);
        try { await onConfirm(choice); }
        catch {
            entered.current = false;
            setEntering(false);
            setError(true);
        }
    };
    return <div className="date-entry">
        <div className="date-entry__photo" data-custom={entryBackground ? true : undefined} aria-hidden="true">
            <img src={entryBackground || rainWindow} alt="" onError={event => { if (event.currentTarget.getAttribute('src') !== rainWindow) event.currentTarget.src = rainWindow; }} />
        </div>
        <div className="date-entry__scroll">
            <main className="date-entry__canvas">
                <header className="date-entry__header">
                    <button type="button" aria-label="返回" onClick={onBack} disabled={entering}><CaretLeft size={25} weight="thin" /></button>
                    <div className="date-entry__masthead"><span aria-hidden="true" /><h1>见面</h1><span aria-hidden="true" /></div>
                    <button type="button" aria-label="打开见面设置" onClick={onSettings} disabled={entering}><GearSix size={25} weight="thin" /></button>
                </header>
                <div className="date-entry__identity"><div className="date-entry__name"><h2 title={char.name}>{char.name}</h2></div><DateFlourish /></div>
                <div className="date-entry__question"><p>这次，怎样见面？</p><DateFlourish /></div>
                <div className="date-entry__tickets" role="radiogroup" aria-label="选择见面方式">
                    {DATE_ENTRY_CHOICES.map((item, index) => <button key={item.id} type="button" role="radio" aria-checked={choice === item.id} aria-label={item.label}
                        tabIndex={choice === item.id ? 0 : -1} ref={el => { radios.current[index] = el; }}
                        className={`date-ticket${choice === item.id ? ' is-selected' : ''}`}
                        disabled={entering} onClick={() => { onChoice(item.id); setError(false); }}
                        onKeyDown={event => {
                            const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0;
                            if (!direction && event.key !== 'Home' && event.key !== 'End') return;
                            event.preventDefault();
                            const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + direction + 3) % 3;
                            onChoice(DATE_ENTRY_CHOICES[next].id); radios.current[next]?.focus();
                        }}>
                        <DateTicketFrame /><DateTicketIcon choice={item.id} />
                        <span className="date-ticket__title">{item.label}</span>
                        <span className="date-ticket__divider" aria-hidden="true"><i /></span>
                        <span className="date-ticket__detail">{item.detail}</span>
                        <svg className="date-ticket__arrow" viewBox="0 0 18 26" fill="none" aria-hidden="true"><path d="m5 4 9 9-9 9" stroke="currentColor" strokeWidth="1.2" /></svg>
                    </button>)}
                </div>
                <div className="date-entry__confirmation">
                    <button className="date-entry__confirm" type="button" onClick={() => void confirm()} disabled={entering} aria-label="确认进入见面">
                        <span aria-hidden="true">◇</span><span>{entering ? '正在进入…' : '确认进入'}</span><span aria-hidden="true">◇</span>
                    </button>
                    <p aria-live="polite">{error ? '进入失败，请重试' : `已选择 · ${current.label}`}</p>
                </div>
            </main>
        </div>
    </div>;
}
