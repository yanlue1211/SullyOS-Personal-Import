import { DATE_TONE_PRESETS } from '../../utils/dateTone';
import { ActiveMsgClient } from '../../utils/activeMsgClient';
import {meetingAppearance} from '../../utils/meetingAppearance';
import MeetingAppearanceControl from './MeetingAppearanceControl';
import { getDateSuspendBannerVisible, setDateSuspendBannerVisible, subscribeDateSuspendBannerVisibility } from '../../utils/dateSuspendBannerPreference';

import React, { useState, useRef, useEffect } from 'react';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useOS } from '../../context/OSContext';
import { CharacterProfile, SpriteConfig, SkinSet, DateStyleConfig } from '../../types';
import { processImageToBlob } from '../../utils/file';
import { putImageBlob, useBlobRefUrl } from '../../utils/blobRef';
import { dateSpritesForSkin, pickDateFallbackSprite } from '../../utils/dateSprites';
import TokenImg from '../os/TokenImg';
import DateStylePicker from './DateStylePicker';
import { DateFeatureHeader, DateSettingSwitch } from './DateSettingsControls';
import ObserveSettings from './ObserveSettings';
import DateSupplementField from './DateSupplementField';
import {
    isDateLeaveCloudRoute, DATE_LEAVE_MAX_MINUTES, DATE_LEAVE_MIN_MINUTES, disarmDateLeaveReminder, resolveDateLeaveDelayMinutes,
} from '../../utils/dateLeaveReminder';

// 标准情绪列表
const REQUIRED_EMOTIONS = ['normal', 'happy', 'angry', 'sad', 'shy'];
const DEFAULT_SPRITE_CONFIG: SpriteConfig = { scale: 1, x: 0, y: 0 };

interface DateSettingsProps {
    onSessionChange?: (patch: Partial<CharacterProfile>) => void;
    onSaveDefault?: () => void;
    onResetDefault?: () => void;
    char: CharacterProfile;
    onBack: () => void;
}

/** 可折叠分区卡片：标题常驻，内容默认收起，点标题展开。用原生 <details> 省状态。 */
const Section: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, defaultOpen, children }) => (
    <details open={defaultOpen} className="group bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <summary className="list-none cursor-pointer select-none flex items-center justify-between gap-2 px-4 py-3.5 active:bg-slate-50 [&::-webkit-details-marker]:hidden">
            <h3 className="text-xs font-bold text-slate-400 uppercase">{title}</h3>
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5 text-slate-300 transition-transform group-open:rotate-180 shrink-0"><path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" /></svg>
        </summary>
        <div className="px-4 pb-4 pt-1">{children}</div>
    </details>
);

/** 全局、本机的显示偏好：只隐藏顶层横条，不修改任何见面状态。 */
const SuspendedDateBannerSetting: React.FC = () => {
    const visible = React.useSyncExternalStore(
        subscribeDateSuspendBannerVisibility,
        getDateSuspendBannerVisible,
        () => false,
    );
    return (
        <section className="bg-white px-5 py-4 border-b border-slate-100">
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-700">显示见面返回横条</div>
                    <div className="text-[11px] text-slate-400 mt-1">顶部粉色「见面中 · 点击返回」横条</div>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-label="显示见面返回横条"
                    aria-checked={visible}
                    onClick={() => setDateSuspendBannerVisible(!visible)}
                    className={`relative w-12 h-7 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500 ${visible ? 'bg-emerald-500' : 'bg-slate-300'}`}
                >
                    <span aria-hidden="true" className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${visible ? 'translate-x-5' : ''}`} />
                </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed mt-2">
                默认关闭，避免遮挡其他页面。关掉只隐藏横条，见面不会结束，见面锁、暂离和预约照常运行。打开「见面」App仍可返回原见面（刷新页面后的恢复限制不变）。
            </p>
        </section>
    );
};

/** 见面离开提醒：见面对话中途走开多久，角色在私聊里找对方（见 docs/date-leave-reminder.md）。 */
const LeaveReminderSection: React.FC<{ char: CharacterProfile }> = ({ char }) => {
    const { updateCharacter } = useOS();
    const [open, setOpen] = useState(false);
    const enabled = !!char.dateLeaveReminder?.enabled;
    const savedDelay = resolveDateLeaveDelayMinutes(char);
    const [delay, setDelay] = useState(savedDelay);
    useEffect(() => setDelay(savedDelay), [savedDelay]);
    const [cloud, setCloud] = useState<boolean | null>(null);
    useEffect(() => {
        let cancelled = false;
        void isDateLeaveCloudRoute(char).then(v => { if (!cancelled) setCloud(v); });
        return () => { cancelled = true; };
    }, [char]);

    // 关掉或改了时长都撤掉已经备好的那条（它带着旧时长），见面对话里会按新设置重新备好。
    const save = (next: { enabled: boolean; delayMinutes: number }) => {
        void disarmDateLeaveReminder({ char, updateCharacter });
        updateCharacter(char.id, { dateLeaveReminder: next });
        if (char.activeMsg2Config?.enabled) void ActiveMsgClient.putCharLimits({...char, dateLeaveReminder:next}).catch(() => {});
    };
    // 拖动时只改显示，松手才保存：每一格都保存会反复撤掉、新建云端任务。
    const commitDelay = () => { if (delay !== savedDelay) save({ enabled, delayMinutes: delay }); };

    return (
        <section className="date-feature">
            <DateFeatureHeader title="离开提醒" description={`走开后没有继续找 ${char.name}，过一会儿 TA 会来私聊。`}
                open={open} onExpand={() => setOpen(value => !value)} checked={enabled} onChange={enabled => save({ enabled, delayMinutes: delay })} switchLabel="切换离开提醒" />
            {open && <div className="date-feature__body space-y-4">
                <p>见面聊到一半走开，过一会儿 {char.name} 会在私聊里找你。点结束离开的不算。</p>
                {enabled && (
                    <>
                        <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-2"><span>走开多久后</span><span>{delay} 分钟</span></div>
                            <input
                                type="range" min={DATE_LEAVE_MIN_MINUTES} max={DATE_LEAVE_MAX_MINUTES} step={1} value={delay}
                                aria-label="走开多久后提醒"
                                onChange={e => setDelay(parseInt(e.target.value, 10))}
                                onPointerUp={commitDelay} onKeyUp={commitDelay} onBlur={commitDelay}
                                className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-primary"
                            />
                        </div>
                        {cloud !== null && (
                            <p className="text-[11px] text-slate-400 leading-relaxed">
                                {cloud
                                    ? `${char.name} 开着主动消息 2.0：更新 Worker 后，切出 SullyOS 也会推送给你，不受主动频率里的上限拦。`
                                    : `只在 SullyOS 开着时提醒，切出 SullyOS 或锁屏就不发了。开启主动消息 2.0 并更新 Worker 后切出去也能收到。`}
                            </p>
                        )}
                    </>
                )}
            </div>}
        </section>
    );
};

const DateSettings: React.FC<DateSettingsProps> = ({ char, onBack, onSessionChange, onSaveDefault, onResetDefault }) => {
    const { updateCharacter: saveCharacter, addToast, userProfile } = useOS();
    const updateCharacter = saveCharacter;
    const {requestConfirm, confirmDialog} = useConfirmDialog();
    const [actionSettingsOpen, setActionSettingsOpen] = useState(false);
    const [confirmDefault, setConfirmDefault] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const pageRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const [previewOpen, setPreviewOpen] = useState(true);
    useEffect(() => {
        const viewport = window.visualViewport;
        let frame = 0;
        const sync = () => {
            if (viewport && viewport.scale !== 1) return;
            const page = pageRef.current;
            if (!page) return;
            const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
            page.style.maxHeight = `${Math.max(0, bottom - page.getBoundingClientRect().top)}px`;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const focused = document.activeElement;
                const scroll = scrollRef.current;
                if (!(focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement || focused instanceof HTMLSelectElement) || !scroll?.contains(focused)) return;
                const field = focused.getBoundingClientRect(), area = scroll.getBoundingClientRect();
                if (field.top < area.top || field.height > area.height) scroll.scrollTop += field.top - area.top - 8;
                else if (field.bottom > area.bottom) scroll.scrollTop += field.bottom - area.bottom + 8;
            });
        };
        sync();
        viewport?.addEventListener('resize', sync);
        viewport?.addEventListener('scroll', sync);
        window.addEventListener('resize', sync);
        pageRef.current?.addEventListener('focusin', sync);
        const page = pageRef.current;
        return () => {
            cancelAnimationFrame(frame);
            viewport?.removeEventListener('resize', sync);
            viewport?.removeEventListener('scroll', sync);
            window.removeEventListener('resize', sync);
            page?.removeEventListener('focusin', sync);
        };
    }, []);
    // 背景字段存的是 blobref 令牌（二进制在 IndexedDB），CSS url() 喂不了令牌，
    // 先在这里解析成能直接用的地址。非令牌值（旧 data: / 外链）原样透传。
    const dateBackgroundUrl = useBlobRefUrl(char.dateBackground);

    // 文风与叙事（即时生效：system prompt 每次请求重建，存上就影响下一条回复）
    const styleConfig = char.dateStyleConfig || {};
    const patchStyleConfig = (patch: Partial<DateStyleConfig>) => {
        setConfirmDefault(false);
        const session: Partial<DateStyleConfig> = {};
        const permanent: Partial<DateStyleConfig> = {};
        for (const key of Object.keys(patch) as (keyof DateStyleConfig)[]) {
            if (onSessionChange && ['sceneSeed', 'tone', 'style', 'digDeeper'].includes(key)) Object.assign(session, { [key]: patch[key] });
            else Object.assign(permanent, { [key]: patch[key] });
        }
        if (Object.keys(session).length) onSessionChange?.({ dateStyleConfig: session });
        if (Object.keys(permanent).length) saveCharacter(char.id, previous => ({ dateStyleConfig: { ...previous.dateStyleConfig, ...permanent } }));
    };
    const readingAppearance = meetingAppearance(char.dateAppearance);
    const userName = userProfile?.name || '用户';
    const POV_OPTIONS: { id: DateStyleConfig['pov']; label: string; example: string }[] = [
        { id: undefined, label: '默认', example: '不额外指定，随模型发挥' },
        { id: 'third-name', label: '第三人称 · 称名字', example: `${char.name}看着${userName}` },
        { id: 'third-you', label: '第三人称 · 称"你"', example: `${char.name}看着你` },
        { id: 'first-you', label: '第一人称', example: '我看着你' },
    ];

    const [uploadTarget, setUploadTarget] = useState<'bg' | 'entry-bg' | 'sprite' | 'skin-sprite'>('bg');
    const [targetEmotionKey, setTargetEmotionKey] = useState<string>('');
    const [tempSpriteConfig, setTempSpriteConfig] = useState<SpriteConfig>(DEFAULT_SPRITE_CONFIG);
    const [newEmotionName, setNewEmotionName] = useState<string>('');

    // Skin system state
    const [newSkinName, setNewSkinName] = useState('');
    const [editingSkinId, setEditingSkinId] = useState<string | null>(null);
    const [skinUrlInput, setSkinUrlInput] = useState('');
    const [skinUrlEmotionKey, setSkinUrlEmotionKey] = useState('');
    const [showUrlModal, setShowUrlModal] = useState(false);
    const [urlTargetSkinId, setUrlTargetSkinId] = useState<string | null>(null); // null = default sprites
    const skinSets = char.dateSkinSets || [];
    const activeSkinId = char.activeSkinSetId || null;

    // Sync config on mount
    useEffect(() => {
        if (char.spriteConfig) {
            setTempSpriteConfig(char.spriteConfig);
        }
    }, [char.id]);

    const sprites = char.sprites || {};
    const currentSpriteImg = pickDateFallbackSprite(dateSpritesForSkin(char), [...REQUIRED_EMOTIONS, ...(char.customDateSprites || [])]);
    const previewAvatar = char.dateAvatarOnly === true || (!currentSpriteImg && !char.dateBackground);
    const previewImage = previewAvatar ? char.avatar : currentSpriteImg;

    const clearButton = (key:string, expected:string, skinId?:string) => expected && key!=='chibi' && (
        <button type="button" aria-label={`清空${key}立绘`} className="absolute right-1 top-1 rounded-full bg-black/60 text-white text-xs px-2 py-2"
            onClick={async e=>{
                e.stopPropagation();
                if(!await requestConfirm({title:'清空这张立绘？',message:'只移除这一格的图片，保留表情和其他套装。',confirmText:'清空立绘'}))return;
                updateCharacter(char.id,prev=>{
                    const current=skinId?prev.dateSkinSets?.find(s=>s.id===skinId)?.sprites:prev.sprites;
                    if(!current || current[key]!==expected)return {};
                    const next={...current};delete next[key];
                    return skinId ? {dateSkinSets:prev.dateSkinSets?.map(s=>s.id===skinId?{...s,sprites:next}:s)} : {sprites:next};
                });
            }}>清空</button>
    );

    const triggerUpload = (target: 'bg' | 'entry-bg' | 'sprite', emotionKey?: string) => {
        setUploadTarget(target);
        if (emotionKey) setTargetEmotionKey(emotionKey);
        fileInputRef.current?.click();
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            if (uploadTarget === 'bg' || uploadTarget === 'entry-bg') {
                // 背景改存 Blob：原画质不重绘，二进制进 blob_assets，字段只存 blobref 令牌
                // （省 ~33% 空间、不占 JS 堆）。参考 apps/Appearance.tsx 的壁纸上传。
                const blob = await processImageToBlob(file, { skipCompression: true });
                const ref = await putImageBlob(blob);
                updateCharacter(char.id, uploadTarget === 'entry-bg' ? { dateEntryBackground: ref } : { dateBackground: ref });
                addToast('背景已更新', 'success');
                return;
            }

            // 立绘也改存 Blob，字段里只留 blobref 令牌。压缩口径和以前一模一样：
            // 不传参 = 长边 1200 / 质量 0.85 / PNG·WebP 保留透明通道，只是产物从
            // base64 换成二进制。别跟着背景抄 skipCompression，那是背景要原画质。
            const blob = await processImageToBlob(file);
            const ref = await putImageBlob(blob);
            if (uploadTarget === 'skin-sprite') {
                // Upload to a specific skin set
                const key = targetEmotionKey.trim().toLowerCase();
                const skinId = editingSkinId;
                if (!key || !skinId) { addToast('未选中要替换的皮肤或情绪', 'error'); return; }
                const updatedSets = (char.dateSkinSets || []).map(s =>
                    s.id === skinId ? { ...s, sprites: { ...s.sprites, [key]: ref } } : s
                );
                updateCharacter(char.id, { dateSkinSets: updatedSets });
                addToast(`皮肤立绘 [${key}] 已保存`, 'success');
                setTargetEmotionKey('');
            } else {
                const key = targetEmotionKey.trim().toLowerCase();
                if (!key) { addToast('未指定要替换的情绪名称', 'error'); return; }
                const newSprites = { ...(char.sprites || {}), [key]: ref };
                updateCharacter(char.id, { sprites: newSprites });
                addToast(`立绘 [${key}] 已保存`, 'success');
                setTargetEmotionKey('');
            }
        } catch (e: any) {
            addToast(e.message, 'error');
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    // --- Skin Set Management ---
    const handleCreateSkinSet = () => {
        const name = newSkinName.trim();
        if (!name) { addToast('请输入皮肤名称', 'error'); return; }
        if (skinSets.some(s => s.name === name)) { addToast('该名称已存在', 'error'); return; }
        const newSkin: SkinSet = { id: `skin_${Date.now()}`, name, sprites: {} };
        updateCharacter(char.id, { dateSkinSets: [...skinSets, newSkin] });
        setNewSkinName('');
        addToast(`皮肤 [${name}] 已创建`, 'success');
    };

    const handleDeleteSkinSet = (skinId: string) => {
        const updated = skinSets.filter(s => s.id !== skinId);
        const patch: Partial<CharacterProfile> = { dateSkinSets: updated };
        if (activeSkinId === skinId) patch.activeSkinSetId = undefined;
        updateCharacter(char.id, patch);
        if (editingSkinId === skinId) setEditingSkinId(null);
        addToast('已删除皮肤', 'success');
    };

    const handleActivateSkin = (skinId: string | null) => {
        updateCharacter(char.id, { activeSkinSetId: skinId || undefined });
        addToast(skinId ? '已切换皮肤' : '已切换为默认立绘', 'success');
    };

    const triggerSkinSpriteUpload = (skinId: string, emotionKey: string) => {
        setUploadTarget('skin-sprite');
        setEditingSkinId(skinId);
        setTargetEmotionKey(emotionKey);
        fileInputRef.current?.click();
    };

    const handleUrlSubmit = () => {
        const url = skinUrlInput.trim();
        const key = skinUrlEmotionKey.trim().toLowerCase();
        if (!url || !key) { addToast('请填写完整', 'error'); return; }
        // Basic URL validation
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            addToast('请输入有效的 URL (http/https)', 'error'); return;
        }

        if (urlTargetSkinId) {
            // Save to skin set
            const updatedSets = (char.dateSkinSets || []).map(s =>
                s.id === urlTargetSkinId ? { ...s, sprites: { ...s.sprites, [key]: url } } : s
            );
            updateCharacter(char.id, { dateSkinSets: updatedSets });
        } else {
            // Save to default sprites
            const newSprites = { ...(char.sprites || {}), [key]: url };
            updateCharacter(char.id, { sprites: newSprites });
        }
        addToast(`立绘 [${key}] URL 已保存`, 'success');
        setSkinUrlInput('');
        setSkinUrlEmotionKey('');
        setShowUrlModal(false);
    };

    const handleSaveSettings = () => {
        updateCharacter(char.id, { spriteConfig: tempSpriteConfig });
        addToast('配置已保存', 'success');
        onBack();
    };

    const customEmotions = char.customDateSprites || [];

    const handleAddCustomEmotion = () => {
        const key = newEmotionName.trim().toLowerCase().replace(/\s+/g, '_');
        if (!key) { addToast('请输入情绪名称', 'error'); return; }
        if (REQUIRED_EMOTIONS.includes(key)) { addToast('该名称与默认情绪重复', 'error'); return; }
        if (customEmotions.includes(key)) { addToast('该自定义情绪已存在', 'error'); return; }
        if (key === 'chibi') { addToast('不能使用 chibi 作为情绪名', 'error'); return; }
        const updated = [...customEmotions, key];
        updateCharacter(char.id, { customDateSprites: updated });
        setNewEmotionName('');
        addToast(`已添加自定义情绪 [${key}]`, 'success');
    };

    const handleDeleteCustomEmotion = (key: string) => {
        const updated = customEmotions.filter(e => e !== key);
        updateCharacter(char.id, { customDateSprites: updated });
        // Also remove the sprite image for this emotion
        const newSprites = { ...(char.sprites || {}) };
        delete newSprites[key];
        updateCharacter(char.id, { sprites: newSprites, customDateSprites: updated });
        addToast(`已删除自定义情绪 [${key}]`, 'success');
    };

    return (
        <div ref={pageRef} className="h-full min-h-0 w-full bg-slate-50 text-slate-800 flex flex-col overflow-hidden">
            {confirmDialog}
            <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 bg-white shrink-0 z-20">
                <button onClick={onBack} className="p-2 -ml-2 text-slate-600 active:scale-95 transition-transform">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                </button>
                <span className="font-bold text-slate-700">{onSessionChange ? '本场设置' : '场景布置'}</span>
                <div className="w-8"></div>
            </div>
            
            <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain" data-testid="date-settings-scroll">
            <MeetingAppearanceControl surface="date" characterId={char.id} />
            <SuspendedDateBannerSetting />
            <button type="button" onClick={() => setPreviewOpen(open => !open)} aria-expanded={previewOpen}
                className="w-full px-5 py-3 text-left text-xs font-bold text-slate-500 bg-white border-b border-slate-100">
                {previewOpen ? '收起场景预览' : '展开场景预览'}
            </button>
            {/* Live Preview Area */}
            {previewOpen && <div className="h-64 bg-black relative overflow-hidden shrink-0 border-b border-slate-200">
                {readingAppearance.id!=='none'&&!char.dateAvatarOnly&&<div className="absolute inset-0 z-10 px-8 py-6 font-serif leading-8" style={{background:readingAppearance.background,color:readingAppearance.ink}}><small className="text-xs opacity-50">{readingAppearance.name} · 阅读预览</small><p className="mt-4">窗边的灯亮了，书页上留下了一小片暖色。</p><p>“今天读到哪里了？”</p><p>他把书签夹好，慢慢合上书。</p></div>}
                    <div className="absolute inset-0 bg-cover bg-center opacity-60" style={{ backgroundImage: dateBackgroundUrl ? `url("${dateBackgroundUrl}")` : 'none' }}></div>
                    <div className="absolute inset-0 flex items-end justify-center pointer-events-none">
                        {previewImage && <TokenImg
                        value={previewImage}
                        className={previewAvatar ? 'mb-16 h-16 w-16 rounded-full object-cover ring-2 ring-white/20' : 'max-h-[90%] object-contain transition-transform'}
                        style={{ 
                            transform: `translate(${tempSpriteConfig.x}%, ${tempSpriteConfig.y}%) scale(${tempSpriteConfig.scale})`
                        }}
                        />}
                    </div>
                    <div className="absolute top-2 left-2 bg-black/50 text-white text-[10px] px-2 py-1 rounded backdrop-blur-sm">预览 (Preview)</div>
            </div>}

            <div className="p-5 space-y-4">
                <section className="flex items-center justify-between gap-4 p-4 bg-white rounded-2xl border border-slate-100">
                    <div><h3 className="text-sm font-bold">只显示头像</h3>
                    <p className="text-[11px] text-slate-400 mt-1">陪伴立绘模式使用圆形头像，保留场景背景。关闭后恢复当前套装。</p></div>
                    <DateSettingSwitch label="只显示头像" checked={char.dateAvatarOnly === true} onChange={dateAvatarOnly => updateCharacter(char.id, {dateAvatarOnly})} />
                </section>
                <Section title="立绘位置调整">
                    <div className="space-y-6">
                        <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-2"><span>大小缩放 (Scale)</span><span>{tempSpriteConfig.scale.toFixed(1)}x</span></div>
                            <input type="range" min="0.5" max="2.0" step="0.1" value={tempSpriteConfig.scale} onChange={e => setTempSpriteConfig({...tempSpriteConfig, scale: parseFloat(e.target.value)})} className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-primary" />
                        </div>
                        <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-2"><span>左右偏移 (X)</span><span>{tempSpriteConfig.x}%</span></div>
                            <input type="range" min="-100" max="100" step="5" value={tempSpriteConfig.x} onChange={e => setTempSpriteConfig({...tempSpriteConfig, x: parseInt(e.target.value)})} className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-primary" />
                        </div>
                            <div>
                            <div className="flex justify-between text-[10px] text-slate-500 mb-2"><span>上下偏移 (Y)</span><span>{tempSpriteConfig.y}%</span></div>
                            <input type="range" min="-50" max="50" step="5" value={tempSpriteConfig.y} onChange={e => setTempSpriteConfig({...tempSpriteConfig, y: parseInt(e.target.value)})} className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-primary" />
                        </div>
                    </div>
                </Section>

                {readingAppearance.id=== 'none' && <section className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100">
                    <div className="flex items-center justify-between gap-4 p-4">
                        <div className="min-w-0">
                            <h3 className="text-xs font-bold text-slate-400 uppercase">浅色阅读模式</h3>
                            <p className="text-[11px] text-slate-400 mt-1">小说视图使用浅色背景，减少眼睛疲劳</p>
                        </div>
                        <DateSettingSwitch label="切换浅色阅读模式" checked={!!char.dateLightReading} onChange={dateLightReading => updateCharacter(char.id, { dateLightReading })} />
                    </div>
                    <div className="flex items-center justify-between gap-4 p-4">
                        <div className="min-w-0">
                            <h3 className="text-xs font-bold text-slate-400 uppercase">阅读模式显示头像</h3>
                            <p className="text-[11px] text-slate-400 mt-1">在双方的见面记录旁显示对应头像</p>
                        </div>
                        <DateSettingSwitch label="切换阅读模式头像" checked={!!char.dateReadingShowAvatars} onChange={dateReadingShowAvatars => updateCharacter(char.id, { dateReadingShowAvatars })} />
                    </div>
                </section>}

                <section className="date-settings-features" aria-label="见面互动设置">
                    <ObserveSettings char={char} />
                    <LeaveReminderSection char={char} />
                    <section className="date-feature">
                        <DateFeatureHeader title="行动选择" description="提供四种行动建议，选中后可补充再发送。"
                            open={actionSettingsOpen} onExpand={() => setActionSettingsOpen(value => !value)} checked={styleConfig.actionChoicesEnabled === true}
                            onChange={actionChoicesEnabled => patchStyleConfig({ actionChoicesEnabled })} switchLabel="开启行动选择" />
                        {actionSettingsOpen && <div className="date-feature__body">从下一次回复起，提供日常推进、申请变数、插科打诨、排斥反对四种建议。点选填入输入框，可修改、补充后再发送；不会自动代你行动。</div>}
                    </section>
                </section>
                <Section title="场景与写法" defaultOpen>
                    <p className="text-[11px] text-slate-400 mt-1 mb-4">从下一条回复开始生效。</p>
                    <div className="date-writing">
                    <section className="date-writing__group">
                        <label className="date-writing__heading" htmlFor="date-scene-seed">场景 · 在哪里，做什么</label>
                        <textarea id="date-scene-seed" aria-label="本场情境" value={styleConfig.sceneSeed || ''} onChange={e => patchStyleConfig({ sceneSeed: e.target.value })} placeholder="例如：雨夜，在书房一起挑一部电影。" rows={3} className="w-full min-w-0 rounded-xl px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-violet-400 bg-slate-100 text-slate-800 resize-y" />
                        <p className="date-writing__hint">留空沿用当前场景，不替你预设行动。</p>
                    </section>
                    <section className="date-writing__group" aria-label="陪伴互动基调">
                        <h4 className="date-writing__heading">相处氛围 · 怎样相处</h4>
                        <div className="date-writing__choices">{DATE_TONE_PRESETS.map(tone => <button type="button" key={tone.id} className="date-writing__choice" aria-pressed={(styleConfig.tone || 'character') === tone.id} onClick={() => patchStyleConfig({tone:tone.id})}>{tone.label}</button>)}</div>
                        <p className="date-writing__hint">{(DATE_TONE_PRESETS.find(tone => tone.id === styleConfig.tone) || DATE_TONE_PRESETS[0]).hint}</p>
                    </section>
                    <section className="date-writing__group"><h4 className="date-writing__heading">文风 · 怎样写</h4><DateStylePicker value={styleConfig.style} onChange={style => patchStyleConfig({style})} /></section>
                    <label className="mb-5 block text-[11px] font-bold text-slate-500">
                        每轮回复最少字数
                        <input
                            key={`${char.id}:${styleConfig.minReplyChars ?? ''}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            defaultValue={styleConfig.minReplyChars ?? ''}
                            placeholder="留空不限制"
                            className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                            onBlur={event => {
                                const field = event.currentTarget;
                                const value = field.value === '' ? undefined : field.valueAsNumber;
                                if (!field.validity.valid || (value !== undefined && !Number.isSafeInteger(value))) {
                                    field.value = String(styleConfig.minReplyChars ?? '');
                                    addToast('请输入正整数，或留空取消限制', 'error');
                                    return;
                                }
                                if (value !== styleConfig.minReplyChars) patchStyleConfig({ minReplyChars: value });
                            }}
                        />
                        <span className="mt-1 block font-normal text-slate-400">计入台词和叙述，见面开场单独控制篇幅。</span>
                    </label>

                    {/* 叙事人称 */}
                    <div className="mb-5">
                        <label className="text-[11px] text-slate-500 font-bold mb-2 block">叙事人称</label>
                        <div className="space-y-2">
                            {POV_OPTIONS.map(opt => {
                                const active = styleConfig.pov === opt.id;
                                return (
                                    <button
                                        key={opt.id || 'default'}
                                        onClick={() => patchStyleConfig({ pov: opt.id })}
                                        className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-all active:scale-[0.98] ${active ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-slate-100 bg-slate-50 hover:bg-slate-100'}`}
                                    >
                                        <span className={`text-xs font-bold ${active ? 'text-primary' : 'text-slate-600'}`}>{opt.label}</span>
                                        <span className="text-[11px] text-slate-400 italic">{opt.example}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* 细节深挖引导 */}
                    <div className="mb-5 flex items-center justify-between">
                        <div className="pr-4">
                            <label className="text-[11px] text-slate-500 font-bold block">细节深挖引导</label>
                            <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">从已有对话和现场细节中寻找可选线索，减少空话；不相关时可以跳过，也允许简短回应。</p>
                        </div>
                        <DateSettingSwitch label="细节深挖引导" checked={styleConfig.digDeeper !== false} onChange={enabled => patchStyleConfig({ digDeeper: enabled ? undefined : false })} />
                    </div>

                    {/* 自定义补充 */}
                    <div>
                        <label className="text-[11px] text-slate-500 font-bold mb-2 block">自定义补充（可选）</label>
                        <DateSupplementField key={char.id} char={char} />
                    </div>
                    {onSaveDefault && <div className="space-y-2 border-t border-current/10 pt-3 mt-4">
                        <p className="text-[11px] opacity-60 leading-relaxed">场景、氛围、文风和细节深挖只用于这一场，也可存为角色默认。其他设置直接保存到角色。</p>
                        <div className="flex flex-wrap gap-3 text-xs">
                            {onResetDefault && <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => {setConfirmDefault(false);onResetDefault();}}>恢复角色默认</button>}
                            <button type="button" className="min-h-10 underline underline-offset-4" onClick={() => {if (!confirmDefault) {setConfirmDefault(true);return;} onSaveDefault();setConfirmDefault(false);}}>{confirmDefault ? '确认覆盖角色默认体验' : '设为角色默认'}</button>
                        </div>
                    </div>}
                    </div>
                </Section>

                <Section title="背景 (Background)">
                    <div 
                        onClick={() => triggerUpload('bg')}
                        className="aspect-video bg-slate-200 rounded-xl overflow-hidden relative border-2 border-dashed border-slate-300 flex items-center justify-center cursor-pointer hover:border-primary group"
                    >
                        {char.dateBackground ? (
                            <>
                                <TokenImg value={char.dateBackground} className="w-full h-full object-cover" />
                                <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"><span className="text-white text-xs font-bold">更换背景</span></div>
                            </>
                        ) : <span className="text-slate-400 text-xs">+ 上传背景图</span>}
                    </div>
                    {char.dateBackground && <button type="button" onClick={async () => {
                        if (await requestConfirm({title:'恢复默认背景？',message:'将移除当前角色的见面场景背景。',confirmText:'恢复默认'})) updateCharacter(char.id, {dateBackground:''});
                    }} className="mt-2 text-xs text-primary">恢复默认背景</button>}
                </Section>
                
                <Section title="入口背景">
                    <button type="button" onClick={() => triggerUpload('entry-bg')} className="w-full aspect-video bg-slate-200 rounded-xl overflow-hidden relative border-2 border-dashed border-slate-300 flex items-center justify-center cursor-pointer hover:border-primary group">
                        {char.dateEntryBackground ? <TokenImg value={char.dateEntryBackground} className="w-full h-full object-cover" /> : <span className="text-slate-400 text-xs">+ 上传入口背景图</span>}
                    </button>
                    <p className="text-xs text-slate-500 mt-2">仅用于进入见面前的选择页面，不影响见面场景。</p>
                    {char.dateEntryBackground && <button type="button" onClick={() => updateCharacter(char.id, { dateEntryBackground: '' })} className="mt-2 text-xs text-primary">恢复默认背景</button>}
                </Section>
                <Section title="基础情绪立绘">
                    <div className="grid grid-cols-3 gap-3">
                        {REQUIRED_EMOTIONS.map(key => (
                            <div key={key} onClick={() => triggerUpload('sprite', key)} className="flex flex-col gap-2 group cursor-pointer">
                                <div className={`aspect-[3/4] rounded-xl overflow-hidden relative border ${sprites[key] ? 'border-slate-200 bg-white' : 'border-dashed border-slate-300 bg-slate-100'} shadow-sm flex items-center justify-center transition-all group-hover:border-primary`}>
                                    {sprites[key] ? (
                                        <>
                                            <TokenImg value={sprites[key]} className="w-full h-full object-cover" />
                                            <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"><span className="text-white text-[10px]">更换</span></div>
                                            {clearButton(key,sprites[key])}
                                        </>
                                    ) : <span className="text-slate-300 text-2xl">+</span>}
                                </div>
                                <div className="text-center">
                                    <div className="text-xs font-bold text-slate-600 capitalize">{key}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                </Section>

                <Section title="自定义情绪 (Custom Emotions)">
                    <p className="text-[11px] text-slate-400 mb-4">为该角色添加专属情绪，AI 会在见面时使用。每个角色的自定义情绪互相独立。</p>

                    {/* Existing custom emotions grid */}
                    {customEmotions.length > 0 && (
                        <div className="grid grid-cols-3 gap-3 mb-4">
                            {customEmotions.map(key => (
                                <div key={key} className="flex flex-col gap-2 group relative">
                                    <div
                                        onClick={() => triggerUpload('sprite', key)}
                                        className={`aspect-[3/4] rounded-xl overflow-hidden relative border ${sprites[key] ? 'border-slate-200 bg-white' : 'border-dashed border-slate-300 bg-slate-100'} shadow-sm flex items-center justify-center transition-all group-hover:border-primary cursor-pointer`}
                                    >
                                        {sprites[key] ? (
                                            <>
                                                <TokenImg value={sprites[key]} className="w-full h-full object-cover" />
                                                <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"><span className="text-white text-[10px]">更换</span></div>
                                                {clearButton(key,sprites[key])}
                                            </>
                                        ) : <span className="text-slate-300 text-2xl">+</span>}
                                    </div>
                                    <div className="text-center flex items-center justify-center gap-1">
                                        <div className="text-xs font-bold text-slate-600 capitalize truncate">{key}</div>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleDeleteCustomEmotion(key); }}
                                            className="text-slate-300 hover:text-red-400 transition-colors shrink-0"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Add new custom emotion */}
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={newEmotionName}
                            onChange={e => setNewEmotionName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handleAddCustomEmotion(); }}
                            placeholder="输入情绪名 (如 scared, excited...)"
                            className="flex-1 px-4 py-3 bg-slate-100 text-slate-800 placeholder:text-slate-400 rounded-xl text-sm focus:ring-1 focus:ring-primary/30 outline-none transition-all"
                        />
                        <button
                            onClick={handleAddCustomEmotion}
                            disabled={!newEmotionName.trim()}
                            className="px-5 py-3 bg-primary text-white text-sm font-bold rounded-xl disabled:opacity-40 active:scale-95 transition-all"
                        >
                            添加
                        </button>
                    </div>
                </Section>

                {/* URL Upload for Default Sprites */}
                <Section title="图床 URL 上传">
                    <p className="text-[11px] text-slate-400 mb-3">直接粘贴图片 URL 作为默认立绘</p>
                    <button
                        onClick={() => { setUrlTargetSkinId(null); setShowUrlModal(true); }}
                        className="w-full py-2.5 bg-slate-100 text-slate-600 text-sm font-medium rounded-xl hover:bg-slate-200 transition-colors active:scale-95"
                    >
                        + 通过 URL 添加立绘
                    </button>
                </Section>

                {/* Skin Sets System */}
                <Section title="皮肤系统 (Skin Sets)">
                    <p className="text-[11px] text-slate-400 mb-4">为角色创建多套立绘皮肤。切换皮肤后，AI 将使用对应皮肤的表情立绘。</p>

                    {/* Active skin indicator */}
                    <div className="mb-4 flex items-center gap-2 text-xs">
                        <span className="text-slate-400">当前激活:</span>
                        <span className="font-bold text-slate-700">{activeSkinId ? (skinSets.find(s => s.id === activeSkinId)?.name || '未知') : '默认立绘'}</span>
                        {activeSkinId && (
                            <button onClick={() => handleActivateSkin(null)} className="text-[10px] text-primary underline">切回默认</button>
                        )}
                    </div>

                    {/* Existing skin sets */}
                    <div className="space-y-3 mb-4">
                        {skinSets.map(skin => (
                            <div key={skin.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${activeSkinId === skin.id ? 'border-primary ring-1 ring-primary/20' : 'border-slate-100'}`}>
                                <div className="p-3 flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="font-bold text-sm text-slate-700">{skin.name}</span>
                                        <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">{Object.keys(skin.sprites).length} 个表情</span>
                                        {activeSkinId === skin.id && <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-bold">使用中</span>}
                                    </div>
                                    <div className="flex items-center gap-1">
                                        {activeSkinId !== skin.id && (
                                            <button onClick={() => handleActivateSkin(skin.id)} className="text-[10px] text-primary font-bold px-2 py-1 rounded-lg hover:bg-primary/5 transition-colors">激活</button>
                                        )}
                                        <button onClick={() => setEditingSkinId(editingSkinId === skin.id ? null : skin.id)} className="text-[10px] text-slate-500 px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors">
                                            {editingSkinId === skin.id ? '收起' : '编辑'}
                                        </button>
                                        <button onClick={() => handleDeleteSkinSet(skin.id)} className="text-slate-300 hover:text-red-400 transition-colors p-1">
                                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                                        </button>
                                    </div>
                                </div>

                                {/* Expanded edit view */}
                                {editingSkinId === skin.id && (
                                    <div className="border-t border-slate-100 p-3">
                                        <div className="grid grid-cols-3 gap-2 mb-3">
                                            {[...REQUIRED_EMOTIONS, ...(char.customDateSprites || [])].map(emoKey => (
                                                <div key={emoKey} onClick={() => triggerSkinSpriteUpload(skin.id, emoKey)} className="flex flex-col gap-1 group cursor-pointer">
                                                    <div className={`aspect-[3/4] rounded-lg overflow-hidden relative border ${skin.sprites[emoKey] ? 'border-slate-200 bg-white' : 'border-dashed border-slate-300 bg-slate-50'} flex items-center justify-center transition-all group-hover:border-primary`}>
                                                        {skin.sprites[emoKey] ? (
                                                            <>
                                                                <TokenImg value={skin.sprites[emoKey]} className="w-full h-full object-cover" />
                                                                <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"><span className="text-white text-[9px]">更换</span></div>
                                                                {clearButton(emoKey,skin.sprites[emoKey],skin.id)}
                                                            </>
                                                        ) : <span className="text-slate-300 text-lg">+</span>}
                                                    </div>
                                                    <div className="text-[10px] font-bold text-slate-500 capitalize text-center truncate">{emoKey}</div>
                                                </div>
                                            ))}
                                        </div>
                                        <button
                                            onClick={() => { setUrlTargetSkinId(skin.id); setShowUrlModal(true); }}
                                            className="w-full py-2 bg-slate-50 text-slate-500 text-[11px] font-medium rounded-lg hover:bg-slate-100 transition-colors"
                                        >
                                            + 通过 URL 添加立绘到此皮肤
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Create new skin set */}
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={newSkinName}
                            onChange={e => setNewSkinName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handleCreateSkinSet(); }}
                            placeholder="皮肤名称 (如 冬装、泳装...)"
                            className="flex-1 px-4 py-3 bg-slate-100 text-slate-800 placeholder:text-slate-400 rounded-xl text-sm focus:ring-1 focus:ring-primary/30 outline-none transition-all"
                        />
                        <button
                            onClick={handleCreateSkinSet}
                            disabled={!newSkinName.trim()}
                            className="px-5 py-3 bg-primary text-white text-sm font-bold rounded-xl disabled:opacity-40 active:scale-95 transition-all"
                        >
                            创建
                        </button>
                    </div>
                </Section>

                <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleFileUpload} />
            </div>

            {/* URL Input Modal */}
            {showUrlModal && (
                <div className="fixed inset-0 z-[300] bg-black/40 backdrop-blur-sm flex items-center justify-center p-6" onClick={() => setShowUrlModal(false)}>
                    <div className="bg-white text-slate-800 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="p-4 border-b border-slate-100">
                            <h3 className="font-bold text-slate-700 text-sm">通过 URL 添加立绘</h3>
                            <p className="text-[11px] text-slate-400 mt-1">{urlTargetSkinId ? `目标: ${skinSets.find(s => s.id === urlTargetSkinId)?.name}` : '目标: 默认立绘'}</p>
                        </div>
                        <div className="p-4 space-y-3">
                            <div>
                                <label className="text-[11px] text-slate-500 font-bold mb-1 block">情绪</label>
                                <select
                                    value={skinUrlEmotionKey}
                                    onChange={e => setSkinUrlEmotionKey(e.target.value)}
                                    className="w-full px-3 py-2.5 bg-slate-100 text-slate-800 rounded-xl text-sm outline-none"
                                >
                                    <option value="">选择情绪...</option>
                                    {[...REQUIRED_EMOTIONS, ...(char.customDateSprites || [])].map(k => (
                                        <option key={k} value={k}>{k}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="text-[11px] text-slate-500 font-bold mb-1 block">图片 URL</label>
                                <input
                                    type="text"
                                    value={skinUrlInput}
                                    onChange={e => setSkinUrlInput(e.target.value)}
                                    placeholder="https://example.com/sprite.png"
                                    className="w-full px-3 py-2.5 bg-slate-100 text-slate-800 placeholder:text-slate-400 rounded-xl text-sm outline-none focus:ring-1 focus:ring-primary/30"
                                />
                            </div>
                            {skinUrlInput && skinUrlInput.startsWith('http') && (
                                <div className="bg-slate-50 rounded-xl p-2 flex items-center justify-center h-24">
                                    <img src={skinUrlInput} className="max-h-full max-w-full object-contain rounded" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                                </div>
                            )}
                        </div>
                        <div className="p-4 border-t border-slate-100 flex gap-2">
                            <button onClick={() => setShowUrlModal(false)} className="flex-1 py-2.5 bg-slate-100 text-slate-600 font-bold text-sm rounded-xl">取消</button>
                            <button onClick={handleUrlSubmit} disabled={!skinUrlInput.trim() || !skinUrlEmotionKey} className="flex-1 py-2.5 bg-primary text-white font-bold text-sm rounded-xl disabled:opacity-40 active:scale-95 transition-all">确认添加</button>
                        </div>
                    </div>
                </div>
            )}

            <div className="p-4 pb-safe border-t border-slate-200 bg-white/90">
                <button onClick={handleSaveSettings} className="w-full py-3 bg-primary text-white font-bold rounded-2xl shadow-lg active:scale-95 transition-transform">
                    保存当前布置
                </button>
            </div>
            </div>
        </div>
    );
};

export default DateSettings;
