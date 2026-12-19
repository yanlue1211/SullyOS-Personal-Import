import React, { useEffect, useRef, useState } from 'react';
import type { BankTransaction, LifeRecord } from '../../types';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { parseLedgerAmount, transactionType } from '../../utils/bankLedger';
import { countsAsWorkout, LIFE_MODULE_LABELS } from '../../utils/lifeRecords';
import './LifeRecordEditor.css';
import { isRecordableLifeDate, parseLocalDateKey } from '../../utils/localDate';
type EditTarget = LifeRecord | BankTransaction;
interface Props {
    item: EditTarget;
    onClose: () => void;
    onSave: (item: EditTarget) => Promise<void>;
}

export default function LifeRecordEditor({ item, onClose, onSave }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const today = useLocalDateKey();
    const [dateKey, setDateKey] = useState('module' in item ? item.date : item.dateStr);
    const day = parseLocalDateKey(dateKey);
    const dateLabel = day
        ? day.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) + ' · 周' + '日一二三四五六'[day.getDay()]
        : '选择日期';
    const record = 'module' in item ? item : undefined;
    const module = record?.module || 'expense';
    const data = record?.payload || {};
    useEffect(() => {
        const el = dialog.current!;
        el.querySelector('h3')?.setAttribute('autofocus', '');
        el.showModal();
        // Only respond to viewport/layout changes. Typing does not update React state.
        const scroll = el.querySelector<HTMLElement>('.lf-edit-scroll')!;
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
            const focus = document.activeElement;
            if (focus instanceof HTMLElement && scroll.contains(focus) && focus.matches('input, textarea, select')) {
                focus.scrollIntoView({ block: 'nearest' });
            }
        });
        observer?.observe(scroll);
        return () => { observer?.disconnect(); el.close(); };
    }, []);
    useLocalBackHandler(() => { if (!saving) onClose(); return true; }, 115);

    const submit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving) return;
        const form = new FormData(event.currentTarget);
        const value = (key: string) => String(form.get(key) || '').trim();
        const date = value('date');
        const fail = (msg: string) => setError(msg);
        if (!isRecordableLifeDate(date)) return fail('请选择今天或更早的日期');
        const payload = { ...data };
        switch (module) {
            case 'exercise':
                if (!value('activity')) return fail('请填写运动项目');
                payload.activity = value('activity');
                payload.duration = value('duration') || undefined;
                payload.activeKcal = Number(value('activeKcal')) || undefined;
                payload.steps = Number(value('steps')) || undefined;
                payload.countsAsWorkout = form.has('count');
                break;
            case 'med':
                if (!value('name')) return fail('请填写药名');
                payload.name = value('name');
                payload.time = value('time') || undefined;
                payload.dosage = value('dosage') || undefined;
                if (payload.name !== data.name) delete payload.planId;
                break;
        }
        let next: EditTarget;
        if ('module' in item) next = { ...item, date, payload };
        else {
            const amount = parseLedgerAmount(value('amount'));
            if (amount === null || !value('note')) return fail('请填写正数金额（最多两位小数）和备注');
            next = { ...item, amount, dateStr: date, type: value('type') === 'income' ? 'income' : 'expense', note: value('note') };
        }
        setSaving(true);
        try { await onSave(next); }
        catch { setSaving(false); fail('未能保存，请重试。若记录已在别处更改，请重新打开核对。'); }
    };

    const field = (label: string, name: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
        <label className="flex flex-col min-w-0 gap-1">{label}
            <input name={name} defaultValue={data[name] ?? ''} className="lf-edit-input w-full min-w-0" {...props} />
        </label>;
    return <dialog ref={dialog} aria-label="编辑生活记录" onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
        className="lf-edit" onClick={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
        <form onSubmit={submit}>
            <div className="lf-edit-scroll">
                <header>
                    <h3 tabIndex={-1}>编辑{LIFE_MODULE_LABELS[module]}记录</h3>
                    <label className="lf-edit-date">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                            <rect x="3" y="5" width="18" height="16" rx="4"/><path d="M7.5 3v4m9-4v4M3 10h18m-13 5h2" />
                        </svg>
                        {dateLabel}
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="m2 4 4 4 4-4"/></svg>
                        <input type="date" aria-label="记录日期" name="date" required max={today} value={dateKey}
                            onChange={e => setDateKey(e.target.value)} onClick={e => {
                                try { e.currentTarget.showPicker?.(); } catch { /* Native picker remains available. */ }
                            }}/>
                    </label>
                </header>
                <div className="lf-edit-fields">
                    {module === 'exercise' && record && <>
                        {field('运动项目', 'activity', { required: true })}
                        {field('时长', 'duration')}
                        <div className="grid grid-cols-2 gap-3">
                            {field('步数', 'steps', { type: 'number', min: 0 })}
                            {field('活动消耗 (kcal)', 'activeKcal', { type: 'number', min: 0, step: 'any' })}
                        </div>
                        <label className="lf-edit-toggle">计入周目标 1 次<input type="checkbox" name="count" defaultChecked={countsAsWorkout(record)} /></label>
                    </>}
                    {module === 'med' && <>
                        {field('药名', 'name', { required: true })}
                        {field('时间', 'time', { type: 'time' })}
                        {field('剂量', 'dosage')}
                        <p>只改这次记录。更改药名后会重新匹配计划。</p>
                    </>}
                    {'dateStr' in item && <>
                        <select name="type" aria-label="收支类型" defaultValue={transactionType(item)} className="lf-edit-input w-full">
                            <option value="expense">支出</option><option value="income">收入</option>
                        </select>
                        {field('金额', 'amount', { inputMode: 'decimal', defaultValue: item.amount, required: true })}
                        {field('备注', 'note', { defaultValue: item.note, required: true })}
                    </>}
                </div>
            </div>
            {error && <p className="lf-edit-error" role="alert">{error}</p>}
            <footer>
                <button type="button" disabled={saving} onClick={onClose}>取消</button>
                <button type="submit" disabled={saving}>
                    <svg aria-hidden width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 10 4 4 8-9"/></svg>
                    {saving ? '保存中…' : '保存修改'}
                </button>
            </footer>
        </form>
    </dialog>;
}
