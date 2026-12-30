import React from 'react';
import { trackEvent } from '../../utils/analytics';
import type { BubbleStyle } from '../../types';

export interface VoicePresentation {
    url: string;
    originalText: string;
    spokenText?: string;
    lang?: string;
}

export default function ChatVoiceBar({
    id, styleConfig, dialect, voiceData, voiceLoading, isVoicePlaying, onPlayVoice,
    showVoiceText, setShowVoiceText, hasVoiceTag, voiceTagText, displayContent,
    generatedVoiceText, generatedVoiceSubtitle, isForeignVoiceMsg, compact, extraSubtitle, playLabel,
}: {
    id: number;
    styleConfig: BubbleStyle;
    dialect?: string;
    voiceData?: VoicePresentation;
    voiceLoading?: boolean;
    isVoicePlaying?: boolean;
    onPlayVoice?: (id: number) => void;
    showVoiceText: boolean;
    setShowVoiceText: React.Dispatch<React.SetStateAction<boolean>>;
    hasVoiceTag: boolean;
    voiceTagText: string;
    displayContent: string;
    generatedVoiceText: string;
    generatedVoiceSubtitle: string;
    isForeignVoiceMsg?: boolean;
    compact?: boolean;
    extraSubtitle?: string;
    playLabel?: string;
}) {
    const vbBg = styleConfig.voiceBarBg;
    const vbActiveBg = styleConfig.voiceBarActiveBg;
    const vbBtn = styleConfig.voiceBarBtnColor;
    const vbWave = styleConfig.voiceBarWaveColor;
    const vbText = styleConfig.voiceBarTextColor;
    const dialectBadge = dialect ? (
        <span className="sully-voice-transcript-dialect relative inline-block whitespace-nowrap align-middle rounded-md px-1.5 text-[10px] leading-4 font-medium"
            style={{ marginInlineEnd: '0.45em', color: 'inherit' }}>
            <span aria-hidden="true" className="absolute inset-0 rounded-md bg-current" style={{ opacity: 0.09 }} />
            {dialect}
        </span>
    ) : null;
    // Voice-only mode: no visible text, voice bar is primary content.
    // 外语语音消息顶部正文已隐藏（交给语音条渲染），同样按纯语音处理，去掉多余上间距。
    const isVoiceOnly = compact || (!!voiceData?.url && (!displayContent || isForeignVoiceMsg));
    return (
    <div className={`sully-voice-bar-shell relative z-10 ${isVoiceOnly ? '' : 'mt-2.5'}`}>
        {voiceData?.url ? (
            <div className="max-w-[260px]">
                <button type="button" disabled={compact && !onPlayVoice} aria-label={playLabel}
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); onPlayVoice?.(id); if (!isVoicePlaying) trackEvent('播放语音条'); }}
                    className="sully-voice-bar group flex items-center gap-2.5 w-full px-3 py-2 rounded-2xl transition-all duration-300 active:scale-[0.97] select-none"
                    style={{
                        background: isVoicePlaying
                            ? (vbActiveBg || 'linear-gradient(135deg, rgba(16,185,129,0.12) 0%, rgba(52,211,153,0.08) 100%)')
                            : (vbBg || 'linear-gradient(135deg, rgba(0,0,0,0.03) 0%, rgba(0,0,0,0.06) 100%)'),
                        border: isVoicePlaying
                            ? `1px solid ${vbBtn ? vbBtn + '33' : 'rgba(16,185,129,0.2)'}`
                            : '1px solid rgba(0,0,0,0.05)',
                    }}
                >
                    {/* Play/Pause circle */}
                    <div className="sully-voice-bar-button shrink-0 w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300"
                        style={{
                            backgroundColor: isVoicePlaying ? (vbBtn || '#10b981') : (vbBg ? 'rgba(255,255,255,0.25)' : 'rgba(148,163,184,0.2)'),
                            boxShadow: isVoicePlaying ? `0 2px 8px ${vbBtn ? vbBtn + '4D' : 'rgba(16,185,129,0.3)'}` : 'none',
                        }}
                    >
                        {isVoicePlaying ? (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path d="M5.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75A.75.75 0 0 0 7.25 3h-1.5ZM12.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75a.75.75 0 0 0-.75-.75h-1.5Z" /></svg>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill={vbBtn || '#64748b'} className="w-3 h-3 ml-0.5"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.344-5.891a1.5 1.5 0 0 0 0-2.538L6.3 2.841Z" /></svg>
                        )}
                    </div>
                    {/* Waveform bars */}
                    <div className="sully-voice-bar-wave flex-1 flex items-center gap-[3px] h-5 overflow-hidden">
                        {[4, 10, 6, 14, 8, 12, 5, 11, 7, 13, 4, 9, 6, 11, 5, 8, 10, 7, 12, 6].map((h, i) => (
                            <div
                                key={i}
                                className={`sully-voice-bar-wave-segment w-[2.5px] rounded-full transition-all duration-150 ${isVoicePlaying ? 'animate-pulse' : ''}`}
                                style={{
                                    height: isVoicePlaying ? `${Math.max(3, h + Math.sin(i * 0.8) * 3)}px` : `${Math.max(2, h * 0.4)}px`,
                                    backgroundColor: isVoicePlaying
                                        ? (vbWave || `rgba(16, 185, 129, ${0.4 + (h / 14) * 0.5})`)
                                        : (vbWave ? vbWave + '60' : `rgba(148, 163, 184, ${0.25 + (h / 14) * 0.35})`),
                                    animationDelay: `${i * 60}ms`,
                                    animationDuration: `${600 + (i % 3) * 200}ms`,
                                }}
                            />
                        ))}
                    </div>
                    {/* Text toggle button — always available so user can read the text */}
                    <div
                        className={`sully-voice-bar-toggle shrink-0 ml-0.5 px-1.5 py-0.5 rounded-lg text-[9px] font-medium transition-all ${showVoiceText ? 'ring-1 ring-current/20' : ''}`}
                        style={{
                            color: vbText || 'rgba(100,116,139,0.7)',
                            backgroundColor: showVoiceText ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.04)',
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setShowVoiceText(v => !v);
                            if (!showVoiceText) trackEvent('把语音条转成文字');
                        }}
                    >
                        {showVoiceText ? '收起' : '转文字'}
                    </div>
                </button>
                {/* Expandable text area — shows spoken text + Chinese translation */}
                {showVoiceText && (
                    <div>
                        <div className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed space-y-1"
                            style={{
                                backgroundColor: vbBg || 'rgba(0,0,0,0.02)',
                                color: vbText || '#475569',
                                border: '1px solid rgba(0,0,0,0.04)',
                            }}
                        >
                            {/* When foreign lang voice: show spoken text first, then Chinese translation */}
                            {voiceData.lang && voiceData.spokenText ? (
                                <>
                                    <div className="whitespace-pre-wrap">{dialectBadge}{generatedVoiceText}</div>
                                    {(generatedVoiceSubtitle || displayContent) && (
                                        <div
                                            style={{ opacity: 0.65 }}
                                            className="whitespace-pre-wrap text-[10px] mt-1 pt-1 border-t border-current/10"
                                        >
                                            {generatedVoiceSubtitle || displayContent}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <>
                                    {/* Default: show original text */}
                                    {(generatedVoiceSubtitle || displayContent) && (
                                        <div className="whitespace-pre-wrap">{dialectBadge}{generatedVoiceSubtitle || displayContent}</div>
                                    )}
                                    {generatedVoiceText && (
                                        <div
                                            style={{ opacity: (generatedVoiceSubtitle || displayContent) ? 0.55 : 1 }}
                                            className={`whitespace-pre-wrap ${(generatedVoiceSubtitle || displayContent) ? 'text-[10px] mt-1 pt-1 border-t border-current/10' : ''}`}
                                        >
                                            {!(generatedVoiceSubtitle || displayContent) && dialectBadge}{generatedVoiceText}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>
        ) : voiceLoading ? (
            <div className="sully-voice-bar sully-voice-bar-loading flex items-center gap-2 px-3 py-2 max-w-[200px] rounded-2xl" style={{ background: vbBg || 'linear-gradient(135deg, rgba(0,0,0,0.02) 0%, rgba(0,0,0,0.04) 100%)', border: '1px solid rgba(0,0,0,0.04)' }}>
                <div className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center" style={{ backgroundColor: vbBg ? 'rgba(255,255,255,0.2)' : '#f1f5f9' }}>
                    <svg className="animate-spin h-3.5 w-3.5" style={{ color: vbBtn || '#94a3b8' }} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3.5"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
                </div>
                <div className="flex-1 flex items-center gap-[3px] h-5 overflow-hidden">
                    {[...Array(14)].map((_, i) => (
                        <div key={i} className="w-[2.5px] rounded-full animate-pulse" style={{ height: `${3 + (i % 3) * 2}px`, backgroundColor: vbWave ? vbWave + '40' : '#e2e8f0', animationDelay: `${i * 100}ms` }} />
                    ))}
                </div>
                <span className="text-[10px] shrink-0 animate-pulse" style={{ color: vbText || '#94a3b8' }}>合成中</span>
            </div>
        ) : hasVoiceTag ? (
            /* Voice tag exists in content but no audio yet — either TTS is still
               pending (app restart / auto-TTS) or the character has no MiniMax voice
               configured. Offer a 转文字 toggle here too so the text stays readable,
               aligning fake voice messages with real ones. */
            <div className="max-w-[260px]">
                <div
                    className="sully-voice-bar sully-voice-bar-placeholder flex items-center gap-2 px-3 py-2 rounded-2xl"
                    style={{ background: vbBg || 'linear-gradient(135deg, rgba(0,0,0,0.03) 0%, rgba(0,0,0,0.06) 100%)', border: '1px solid rgba(0,0,0,0.05)' }}
                >
                    <button type="button" disabled={compact && !onPlayVoice} aria-label={playLabel}
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); onPlayVoice?.(id); }}
                        className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center active:scale-[0.92] transition-transform"
                        style={{ backgroundColor: vbBg ? 'rgba(255,255,255,0.25)' : 'rgba(148,163,184,0.2)' }}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill={vbBtn || '#64748b'} className="w-3 h-3 ml-0.5"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.344-5.891a1.5 1.5 0 0 0 0-2.538L6.3 2.841Z" /></svg>
                    </button>
                    <div className="flex-1 flex items-center gap-[3px] h-5 overflow-hidden">
                        {[4, 10, 6, 14, 8, 12, 5, 11, 7, 13, 4, 9, 6, 11, 5, 8, 10, 7, 12, 6].map((h, i) => (
                            <div key={i} className="w-[2.5px] rounded-full" style={{ height: `${Math.max(2, h * 0.4)}px`, backgroundColor: vbWave ? vbWave + '60' : `rgba(148, 163, 184, ${0.25 + (h / 14) * 0.35})` }} />
                        ))}
                    </div>
                    {(voiceTagText || displayContent) ? (
                        <div
                            className={`sully-voice-bar-toggle shrink-0 ml-0.5 px-1.5 py-0.5 rounded-lg text-[9px] font-medium transition-all ${showVoiceText ? 'ring-1 ring-current/20' : ''}`}
                            style={{
                                color: vbText || 'rgba(100,116,139,0.7)',
                                backgroundColor: showVoiceText ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.04)',
                            }}
                            onClick={(e) => { e.stopPropagation(); e.preventDefault(); setShowVoiceText(v => !v); if (!showVoiceText) trackEvent('把语音条转成文字'); }}
                        >
                            {showVoiceText ? '收起' : '转文字'}
                        </div>
                    ) : (
                        <span className="text-[9px] shrink-0" style={{ color: vbText || 'rgba(100,116,139,0.7)' }}>语音</span>
                    )}
                </div>
                {showVoiceText && (voiceTagText || displayContent) && (
                    <div className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed whitespace-pre-wrap"
                        style={{
                            backgroundColor: vbBg || 'rgba(0,0,0,0.02)',
                            color: vbText || '#475569',
                            border: '1px solid rgba(0,0,0,0.04)',
                        }}
                    >
                        {dialectBadge}{voiceTagText || displayContent}
                        {extraSubtitle && <div className="mt-1 border-t border-current/10 pt-1 text-[10px] opacity-65">{extraSubtitle}</div>}
                    </div>
                )}
            </div>
        ) : null}
    </div>
    );
}
