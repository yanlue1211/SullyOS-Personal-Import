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

export default function MomentsKanataApiLink({ linked, moments }: { linked: boolean; moments?: DialogueApiConfig }) {
    const [choosing, setChoosing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [kanata, setKanata] = useState<DialogueApiConfig | null>(null);
    const [error, setError] = useState('');
    const toggle = async () => {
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
    return <section className="space-y-2 rounded-xl border border-current/20 p-3 text-xs">
        <button type="button" disabled={saving} onClick={() => void toggle()}>
            {linked ? '关闭朋友圈与彼方 API 联动' : '朋友圈与彼方共用 API'}
        </button>
        {linked && <p>在任一处修改共用配置，另一处一起生效。关闭后恢复原来的独立配置。</p>}
        {!linked && choosing && <div className="flex flex-wrap gap-3">
            <button type="button" disabled={saving} onClick={() => void link(moments?.baseUrl ? moments : null)}>沿用朋友圈 · {moments?.model || '跟随默认'}</button>
            <button type="button" disabled={saving} onClick={() => void link(kanata)}>沿用彼方 · {kanata?.model || '跟随默认'}</button>
            <button type="button" disabled={saving} onClick={() => setChoosing(false)}>取消</button>
        </div>}
        {error && <p role="alert">{error}</p>}
    </section>;
}
