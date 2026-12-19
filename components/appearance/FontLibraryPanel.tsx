import React, { useEffect, useState } from 'react';
import { Check } from '@phosphor-icons/react';
import type { AppearancePreset } from '../../types';
import { collectFontUsage, isSavedFontId, listSavedFonts, type FontUsage, type SavedFont } from '../../utils/fontLibrary';
import { exportSubtitleSettings } from '../../utils/chatTranslationStyle';
const FontLibraryPanel: React.FC<{
    currentFont?: string;
    presets: AppearancePreset[];
    /** 外观页上传成功后加一，触发重新读取列表。 */
    refreshKey: number;
    onUse: (fontId: string) => Promise<void>;
    addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ currentFont, presets, refreshKey, onUse, addToast }) => {
    const [fonts, setFonts] = useState<SavedFont[] | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    useEffect(() => {
        let active = true;
        listSavedFonts().then(list => { if (active) setFonts(list); })
            .catch(() => { if (active) setFonts(null); });
        return () => { active = false; };
    }, [refreshKey]);
    const subtitles = exportSubtitleSettings();
    const usageOf = (id: string): FontUsage => collectFontUsage(id, { themeFont: currentFont, presets, subtitles });
    const handleUse = async (font: SavedFont) => {
        setBusyId(font.id);
        try {
            await onUse(font.id);
            addToast(`已换成「${font.name}」`, 'success');
        } catch (error) {
            addToast('字体切换失败，请重试', 'error');
        }
        finally { setBusyId(null); }
    };
    if (!fonts) return null;
    const currentMissing = isSavedFontId(currentFont) && !fonts.some(font => font.id === currentFont);
    return (
        <div className="mt-3">
            {currentMissing && (
                <p className="text-xs text-amber-600">本机缺少当前字体文件，请重新上传或从备份恢复。</p>
            )}
            {fonts.length > 0 && (
                <>
                    <div className="flex items-baseline justify-between text-xs text-slate-500 mb-1.5 px-1">
                        <span>已导入的字体</span>
                        <span className="tabular-nums text-slate-400">{fonts.length} 个</span>
                    </div>
                    <ul className="divide-y divide-slate-100 rounded-xl bg-slate-50 border border-slate-100">
                        {fonts.map(font => {
                            const usage = usageOf(font.id);
                            const tags = [
                                usage.appearance ? '外观在用' : '',
                                usage.subtitleCharIds.length ? `${usage.subtitleCharIds.length} 个角色的字幕` : '',
                                usage.presetNames.length ? `${usage.presetNames.length} 套预设` : '',
                            ].filter(Boolean);
                            return (
                                <li key={font.id} className="flex items-center gap-2 px-3 py-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="text-xs font-medium text-slate-700 truncate">{font.name}</div>
                                        <div className="text-[10px] text-slate-400 truncate">{tags.join(' · ')}</div>
                                    </div>
                                    {usage.appearance ? (
                                        <span className="flex items-center gap-1 text-[11px] text-primary font-bold px-2"><Check size={12} weight="bold" />使用中</span>
                                    ) : (
                                        <button type="button" disabled={busyId !== null} onClick={() => void handleUse(font)}
                                            className="text-[11px] font-bold text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1 disabled:opacity-50">使用</button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </div>
    );
};

export default FontLibraryPanel;
