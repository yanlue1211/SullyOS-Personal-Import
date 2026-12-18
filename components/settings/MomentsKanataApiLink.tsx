import React, { useEffect, useState } from 'react';
import type { DialogueApiConfig } from '../../types';
import { getIndependentVRApi } from '../../utils/vrWorld/vrApi';
import {
    MOMENTS_KANATA_API_CHANGED, readSharedMomentsKanataApi, writeSharedMomentsKanataApi,
    type SharedMomentsKanataApi,
} from '../../utils/momentsKanataApi';

export function useMomentsKanataApiLink(enabled = true) {
    const [shared, setShared] = useState<SharedMomentsKanataApi | null>(null);
    const [error, setError] = useState('');
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        if (!enabled) return;
        let active = true;
        let revision = 0;
        const refresh = async () => {
            const latest = ++revision;
            try {
                const value = await readSharedMomentsKanataApi();
                if (active && latest === revision) {
                    setShared(value);
                    setError('');
                    setLoaded(true);
                }
            } catch {
                if (active && latest === revision) {
                    setError('无法读取共用 API，请重试');
                    setLoaded(false);
                }
            }
        };
        void refresh();
        window.addEventListener(MOMENTS_KANATA_API_CHANGED, refresh);
        return () => {
            active = false;
            window.removeEventListener(MOMENTS_KANATA_API_CHANGED, refresh);
        };
    }, [enabled]);
    return { shared, loaded, error };
}

export default function MomentsKanataApiLink({ linked, moments, loaded = true, dark = false, loadError = '' }: { linked: boolean; moments?: DialogueApiConfig; loaded?: boolean; dark?: boolean; loadError?: string }) {
    const [choosing, setChoosing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [kanata, setKanata] = useState<DialogueApiConfig | null>(null);
    const [error, setError] = useState('');
    const toggle = async () => {
        if (!loaded) return;
        setError('');
        setSaving(true);
        try {
            if (linked) await writeSharedMomentsKanataApi(null);
            else {
                const existing = await getIndependentVRApi();
                setKanata(existing?.baseUrl && existing?.model ? existing : null);
                setChoosing(true);
            }
        } catch {
            setError('共用 API 设置读取或保存失败，请重试');
        } finally {
            setSaving(false);
        }
    };
    const link = async (config: DialogueApiConfig | null) => {
        setSaving(true);
        try {
            await writeSharedMomentsKanataApi({ config });
            setChoosing(false);
        } catch {
            setError('共用 API 保存失败，请重试');
        } finally {
            setSaving(false);
        }
    };
    const description = linked ? '在任一处修改共用配置，另一处一起生效。关闭后恢复原来的独立配置。' : '开启后，两处使用同一套配置；关闭后各自独立。';
    return <section className={dark ? 'space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3.5 text-xs' : 'space-y-2'}>
        {dark ? <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1"><div className="text-[12px] font-semibold text-white/90">朋友圈与彼方共用 API</div><p className="mt-1 text-[10px] text-white/50">{description}</p></div>
            <button type="button" role="switch" aria-label="朋友圈与彼方共用 API" aria-checked={linked} disabled={saving || !loaded} onClick={() => void toggle()}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40 ${linked ? 'bg-emerald-400/75' : 'bg-white/15'}`}>
                <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${linked ? 'translate-x-5' : ''}`} />
            </button>
        </div> : <label className="mm-setting-row"><span><b>朋友圈与彼方共用 API</b><small>{description}</small></span>
            <input type="checkbox" role="switch" aria-label="朋友圈与彼方共用 API" checked={linked} disabled={saving || !loaded} onChange={() => void toggle()} />
        </label>}
        {!loaded && <p role="status">{loadError || '正在读取共用 API 设置…'}{loadError && <button type="button" className="ml-2 underline" onClick={() => window.dispatchEvent(new Event(MOMENTS_KANATA_API_CHANGED))}>重试</button>}</p>}
        {!linked && choosing && <div className="flex flex-wrap gap-3">
            <button type="button" disabled={saving} onClick={() => void link(moments?.baseUrl ? moments : null)}>沿用朋友圈 · {moments?.model || '跟随默认'}</button>
            <button type="button" disabled={saving} onClick={() => void link(kanata)}>沿用彼方 · {kanata?.model || '跟随默认'}</button>
            <button type="button" disabled={saving} onClick={() => setChoosing(false)}>取消</button>
        </div>}
        {error && <p role="alert">{error}</p>}
    </section>;
}
