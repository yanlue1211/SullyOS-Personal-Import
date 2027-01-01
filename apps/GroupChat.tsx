import {taskMaxTokens} from '../utils/taskOutputLimit';
import GroupTiming from '../components/chat/GroupTiming';
import { groupFrame, groupInputTiming, lazyLibrary, recordGroupTime, startGroupTiming, timedGroup } from '../utils/groupChat/performance';
import { groupBubblePace, remainingPreview } from '../utils/groupChat/bubblePace';
import {groupDialectRules} from '../utils/groupChat/dialectWire';
import {markedDialect} from '../utils/dialectVoice';
import { appendSavedGroupText, reconcileGroupWindow } from '../utils/groupChat/renderWindow';
import {GroupRestSettings} from '../components/chat/GroupRestSettings';
import {useImagePicker} from '../hooks/useImagePicker';
import {processImageToBlob} from '../utils/file';
import {GroupMentionPicker,GroupVoiceBar,useAvatarHold} from '../components/chat/GroupMessageTools';
import PersonalMediaComposer from '../features/personal/chatMedia/Composer';
import {recordingToWav} from '../features/personal/chatMedia/recording';
import {putImageBlob} from '../utils/blobRef';
import {audioBlobToPayload,recognizeUserRecording,recordingMetadata,isAudioApiReady} from '../utils/audioApi';
import {parseVirtualMedia} from '../features/personal/chatMedia/format';
import {mentionFor} from '../utils/inboxHints';
import UsagePanel from './momentsApiMonitor';
import GroupSocialSettings from '../components/chat/GroupSocialSettings';
import {groupLabel,groupAlias,groupApi,groupInteraction,groupRoster,mentions,type SocialSettings} from '../utils/groupChat/social';
import {noteView} from '../utils/groupChat/visits';
import {setVisibleGroup} from '../utils/groupChat/presence';
import {useChatDraftText} from '../hooks/useChatDraft';
import Popcorn from '../features/personal/Popcorn';
import './groupFriends.css';
import '../components/chat/FrameBubbles.css';
import { useCropPicker } from '../components/os/ImageCropDialog';
import { blobToDataUrl } from '../utils/blobRef';
import { groupSearchWindow } from '../utils/groupSearchWindow';
import { useChatHistoryWindow } from '../hooks/useChatHistoryWindow';
import ChatHistorySearch from '../components/chat/ChatHistorySearch';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import { useGroupVoice } from '../hooks/useGroupVoice';
import { groupTranslationConfig, isGroupVoiceActive } from '../utils/groupChat/memberOutput';
import { buildDirectorOutputFormatPrompt } from '../utils/groupChat/prompts';
import { voiceActingGuide, buildChatVoicePrompt } from '../utils/chatPrompts';
import { buildChatOutputStylePrompt } from '../utils/chatOutputStylePrompt';
import { ChatSubtitleLayer, ChatTranslationText } from '../components/chat/ChatSubtitleLayer';
import { readChatTranslationExpanded,readChatTranslationStyle,readSubtitleSettings,type ChatSubtitleSettings } from '../utils/chatTranslationStyle';
import {dialectSpeakers,groupDialects} from '../utils/groupChat/dialect';
import { hasVoiceMarkup } from '../utils/groupChat/voice';
import PersonalMediaMessage from '../features/personal/chatMedia/MediaMessage';
import type { GroupVoiceData } from '../hooks/useGroupVoice';
import { canSynthesizeSpeech } from '../utils/ttsRouter';
import { claimLargeImageRoundNotice, LARGE_IMAGE_ROUND_NOTICE } from '../utils/chatImageBudget';
import AlbumPhotoPicker from '../components/chat/AlbumPhotoPicker';
import {loadGroupRelationshipContext} from '../features/interweave/request';
import RealMediaView from '../features/experience/RealMediaView';
import {readRealMedia} from '../features/experience/format';
import {VideoCamera} from '@phosphor-icons/react';
import { prepareChatPhoto } from '../utils/chatPhotoUpload';
import ChatRecordManager from '../components/chat/ChatRecordManager';
import GroupTopicDate from '../components/chat/GroupTopicDate';
import ChatAvatarTimestamp, { AVATAR_TIMESTAMP_HEIGHT, ChatDayDivider } from '../components/chat/ChatAvatarTimestamp';
import { getLocalDateKey } from '../utils/localDate';
import { recordPrivateReadFromActivity } from '../utils/chatSocialReply';
import { useChatNotificationSound } from '../hooks/useChatNotificationSound';
import ChatRuntimeStyle from '../components/chat/ChatRuntimeStyle';
import { isRunnableAuxiliaryApi } from '../utils/auxiliaryApi';
import { isTruncatedCompletionAtOutputLimit, outputLimitTruncatedHint, isOutputLimitReason, readFinishReason, MIN_FIXED_OUTPUT_TOKENS, outputLimitIncompleteMessage, outputLimitTruncatedNote } from '../utils/outputLimit';
import { dialogueMaxTokens, resolveDialogueApi } from '../utils/characterApi';
import {ChatCardSurface} from '../components/chat/ChatCardSurface';
import { avatarDecorationImageStyle, isAnniversaryFrame } from '../utils/anniversaryGifts';
import { canReadPrivate, localMember } from '../utils/groupChat/memberRecall';

import BlobRefStyle from '../components/chat/BlobRefStyle';
import React, { useState, useEffect, useRef, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../context/OSContext';
import { DB, openDB } from '../utils/db';
import { activeGroupNpcs, createGroupNpc, finalizeGroupNpcs, reservedGroupNpcNames, groupNpcAvatarValue, buildDirectorNpcBlock, buildGroupNpcRosterBlock, GROUP_NPC_MAX_ACTIVE } from '../utils/groupChat/npc';
import { arrangeRound } from '../utils/groupChat/arrangeRound';
import { draftLetter, parseMemberDraft, type MemberDraft } from '../utils/groupChat/orchestrate';
import { safeFetchJson, extractContent } from '../utils/safeApi';
import { Message, GroupNpc, GroupProfile, CharacterProfile, MessageType, ChatTheme, BubbleStyle, EmojiCategory } from '../types';
import { directorPreviewBubbles, type GroupPreviewBubble } from '../utils/groupChat/streamPreview';
import { STREAM_PREVIEW_INTERVAL_MS, createCoalescedRunner } from '../utils/chatPerfHelpers';
import { safeResponseJson } from '../utils/safeApi';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import ChatHistoryCleanupModal from '../components/chat/ChatHistoryCleanupModal';
import type { ChatCleanupPlan } from '../utils/chatHistoryCleanup';
import Modal from '../components/os/Modal';
import DialogueVoicePanel from '../components/voice/DialogueVoicePanel';
import type { DialogueLine } from '../utils/elevenLabsStream';
import { ContextBuilder } from '../utils/context';

import { deleteGroupMemoriesByGroupId } from '../utils/memoryPalace/groupPipeline';
import { stickerNameFromUrl } from '../utils/messageFormat';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import { resolveChatTheme, resolveGroupAvatarMode, scopeBubbleThemeCss } from '../utils/groupChat/theme';
import { resolveBubbleCornerRadii, shouldHideBubbleTail } from '../utils/bubbleAppearance';
import { computeTimeSegmentStarts, formatChatTimeDivider, formatChatTimestamp } from '../utils/chatMessageGrouping';
import { buildChatFineTuneCss } from '../utils/chatFineTuneCss';
import { isReducedBlurActive, useReducedBlur } from '../utils/blurPolicy';
import { parseDirectorActions, stripSkipMarker, parseGroupTopicBox } from '../utils/groupChat/parse';
import { GroupPacketMeta, PacketReceiptMeta, ClaimResult, claimPacket, effectivePacketStatus, makePacketMeta } from '../utils/groupChat/redpacket';
import { messageLogText } from '../utils/groupChat/format';
import { trackEvent } from '../utils/analytics';
import { noteGroupEditing, markAmsgStateDirty, type AmsgDirtyReason } from '../utils/amsgStateSync';
import { buildMemberTimeline, DEFAULT_MEMBER_TIMELINE_CAP } from '../utils/groupChat/timeline';
import { buildEmojiContextStr, buildGroupHistoryBlock, buildDirectorInstruction, buildRoundRobinInstruction, usesGroupHumanStyle, GroupHistoryBlock } from '../utils/groupChat/prompts';
import { dispatchMemberActions } from '../utils/groupChat/dispatch';
import { completeGroupChatWithMcp } from '../utils/groupChat/mcp';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
// 群聊输入区/表情面板已改用共享 ChatInputArea（其表情网格自带 useIncrementalReveal 增量渲染），
// master 上给旧内联表情抽屉加的增量渲染随旧抽屉一并退役。
import { UsersThree, Money, GearSix, Image as ImageIcon, ArrowsClockwise, PaintBrush, BellSimpleRinging, Code, Question } from '@phosphor-icons/react';
import ChatHeaderShell from '../components/chat/ChatHeaderShell';
import { subscribeChatReplies } from '../utils/chatReplyLock';
import { isGroupReplyActive, notifyGroupMessagesSaved, runGroupRound, subscribeGroupMessages } from '../utils/groupChat/roundRegistry';
import { groupDraft } from '../hooks/useChatDraft';
import { useChatDecorationViewport, useChatViewportAnchor } from '../utils/useChatViewportAnchor';
import { hasDecorationMotion } from '../utils/chatDecorationViewport';
import ChatInputArea from '../components/chat/ChatInputArea';
import { loadChatInputPreferences, saveChatInputPreferences } from '../utils/chatInputPreferences';
import ChatInputSettings from '../components/chat/ChatInputSettings';
import { useChatAutoReply } from '../hooks/useChatAutoReply';
import TokenImg from '../components/os/TokenImg';
import ImageViewer, { type ViewerImage } from '../components/os/ImageViewer';
import EmojiImage from '../components/chat/EmojiImage';
import { ChatTokenImg, MessageImage, useChatMediaUrl } from '../components/chat/chatMedia';
import { migrateDataUrlToRef } from '../utils/blobRef';
import { buildReplySnapshotContent } from '../utils/applyAssistantPostProcessing';
import ChromeCssEditor from '../components/chat/ChromeCssEditor';
import WhiteboxSoundEditor from '../components/chat/WhiteboxSoundEditor';
import HtmlCard from '../components/chat/HtmlCard';
import { WhiteboxSound, parseWhiteboxSound, upsertWhiteboxSound, stripWhiteboxSoundDirective, unlockWhiteboxAudio } from '../utils/whiteboxSound';
import { buildHtmlPrompt } from '../utils/htmlPrompt';
import { materializeVisionDescriptions } from '../utils/visionApi';
import {
    buildGroupTopicContext,
    buildGroupTopicPrompt,
    GROUP_TOPIC_BUFFER_THRESHOLD,
    GROUP_TOPIC_HOT_ZONE,
    normalizeGroupTopicThreshold,
    groupTopicSummaryText,
    makeGroupTopicBox,
    readGroupTopicWindow,
} from '../utils/groupChat/topicBoxes';

const TWEMOJI_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72';
const twemojiUrl = (codepoint: string) => `${TWEMOJI_BASE}/${codepoint}.png`;

// 复用 Chat.tsx 的高颜值样式逻辑，但针对群聊微调
const PRESET_THEME_GROUP: ChatTheme = {
    id: 'group_default', name: 'Group', type: 'preset',
    user: { textColor: '#ffffff', backgroundColor: '#8b5cf6', borderRadius: 18, opacity: 1 }, // Violet for User
    ai: { textColor: '#1e293b', backgroundColor: '#ffffff', borderRadius: 18, opacity: 1 }  // White for Others
};

// --- Sub-Component: 红包卡片（2.0：拼手气/专属 + 状态角标 + 回执结算条；旧数据 legacy 简卡） ---
const GroupPacketCard = ({ msg, nameOf, onOpen }: {
    msg: Message;
    nameOf: (id: string) => string;
    onOpen?: (msg: Message) => void;
}) => {
    const meta = msg.metadata as (Partial<GroupPacketMeta> & Partial<PacketReceiptMeta>) | undefined;

    // 回执：mini 结算条（对齐私聊 TransferCard 的回执视觉）
    if (meta?.packetReceipt) {
        const claimed = meta.packetReceipt === 'claimed';
        return (
            <div className={`px-3 py-2 rounded-xl border text-[11px] flex items-center gap-2 ${claimed ? 'bg-emerald-50 border-emerald-100 text-emerald-600' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                <span>🧧</span>
                <span>{meta.claimantName} {claimed ? '领取了' : '退回了'} {meta.senderName} 的红包{claimed && meta.amount != null ? ` ¥${meta.amount}` : ''}</span>
            </div>
        );
    }

    // 旧数据（无 packet 判别字段）：legacy 简卡，渲染不变语义
    if (!meta?.packet) {
        return (
            <div className="w-60 bg-[#fb923c] text-white p-3 rounded-xl flex items-center gap-3 shadow-md relative overflow-hidden">
                <div className="text-2xl">🧧</div>
                <div className="z-10">
                    <div className="font-bold text-sm tracking-wide">红包 / 转账</div>
                    <div className="text-[10px] opacity-90">Sully Pay</div>
                </div>
            </div>
        );
    }

    const m = meta as GroupPacketMeta;
    const status = effectivePacketStatus(m, Date.now());
    const opened = status !== 'pending';
    const statusText = m.packetType === 'lucky'
        ? (status === 'pending' ? `剩 ${m.shares - m.claims.length} 份可抢` : status === 'done' ? '已领完' : '已过期')
        : (status === 'pending' ? `待 ${nameOf(m.targetId || '')} 领取` : status === 'done' ? '已收下' : status === 'returned' ? '已退回' : '已过期');

    return (
        <div
            onClick={() => onOpen?.(msg)}
            className={`w-60 p-3 rounded-xl flex items-center gap-3 shadow-md relative overflow-hidden active:scale-95 transition-transform cursor-pointer text-white ${opened ? 'bg-[#f0b48c]' : 'bg-gradient-to-br from-[#fb923c] to-[#f43f5e]'}`}
        >
            <div className="text-3xl drop-shadow-sm">🧧</div>
            <div className="z-10 min-w-0 flex-1 pb-3">
                <div className="font-bold text-sm tracking-wide truncate">{m.note}</div>
                <div className="text-[10px] opacity-90">{m.packetType === 'lucky' ? `拼手气红包 · ${m.shares} 份` : `专属红包 · 给 ${nameOf(m.targetId || '')}`}</div>
            </div>
            <div className="absolute right-2 bottom-1.5 text-[9px] bg-black/20 px-1.5 py-0.5 rounded-full whitespace-nowrap">{statusText}</div>
        </div>
    );
};

// --- Sub-Component: Group Message Bubble ---
const GroupMessageItem = React.memo(({
    msg, translation, voiceAction, voiceState,voiceData,allowedDialect,qqFrame,onMention,
    isUser,
    char,
    userAvatar,
    onImageClick,
    selectionMode,
    isSelected,
    onToggleSelect,
    onLongPress,
    onReply,
    nameOf,
    onPacketClick,
    styleConfig,
    themeScopeClass,
    isFirstInGroup,
    isLastInGroup,
    isLatestMessage,
    avatarShape = 'circle',
    avatarSize = 'medium',
    avatarMode = 'grouped',
    bubbleVariant = 'modern',
    messageSpacing = 'default',
    showTimestamp = 'always',
    avatarPlacement = 'beside',
    timestampPosition = 'below',
    startsTimeSegment = false,
    startsDay = false,
}: {
    msg: Message,
    translation?: boolean,
    voiceData?:GroupVoiceData, allowedDialect?:string, qqFrame?:boolean, onMention?:()=>void,
    voiceAction?: (id:number)=>void,
    voiceState?: string,
    isUser: boolean,
    char?: Pick<CharacterProfile,'name'|'avatar'>,
    userAvatar: string,
    onImageClick: (message: Message) => void,
    selectionMode: boolean,
    isSelected: boolean,
    onToggleSelect: (id: number) => void,
    onLongPress: (id: number) => void,
    onReply: (msg: Message) => void,
    nameOf: (id: string) => string,
    onPacketClick: (msg: Message) => void,
    /** 气泡样式（用户=群设置选的主题 user 侧；成员=统一或各自私聊主题 ai 侧）。引用需稳定（memo） */
    styleConfig: BubbleStyle,
    /** 将当前成员的气泡工坊 CSS 限定在自己的消息上，防止群成员主题互串。 */
    themeScopeClass: string,
    isFirstInGroup: boolean,
    isLastInGroup: boolean,
    isLatestMessage: boolean,
    avatarShape?: 'circle' | 'rounded' | 'square',
    avatarSize?: 'small' | 'medium' | 'large',
    avatarMode?: 'grouped' | 'every_message',
    bubbleVariant?: 'modern' | 'flat' | 'outline' | 'shadow' | 'wechat' | 'ios',
    messageSpacing?: 'compact' | 'default' | 'spacious',
    showTimestamp?: 'always' | 'hover' | 'never',
    avatarPlacement?: 'beside' | 'above_group',
    timestampPosition?: 'below' | 'top_center' | 'below_avatar',
    startsTimeSegment?: boolean,
    startsDay?: boolean,
}) => {
    const hold=useAvatarHold(!selectionMode?onMention:undefined);
    const avatar = isUser ? userAvatar : char?.avatar;
    const name = isUser ? '我' : (char&&'description' in char?groupLabel(char as CharacterProfile):char?.name) || '未知成员';

    const groupBottomGap = timestampPosition === 'top_center'
        ? (messageSpacing === 'compact' ? 'mb-2.5' : messageSpacing === 'spacious' ? 'mb-6' : 'mb-3.5')
        : (messageSpacing === 'compact' ? 'mb-3' : messageSpacing === 'spacious' ? 'mb-8' : 'mb-6');
    const spacingClass = isLastInGroup
        ? groupBottomGap
        : (messageSpacing === 'compact' ? 'mb-0.5' : messageSpacing === 'spacious' ? 'mb-2.5' : 'mb-1.5');
    const avatarSizeClass = avatarSize === 'small' ? 'w-7 h-7' : avatarSize === 'large' ? 'w-12 h-12' : 'w-9 h-9';
    const avatarSizePx = avatarSize === 'small' ? 28 : avatarSize === 'large' ? 48 : 36;
    const avatarRadiusClass = avatarShape === 'square' ? 'rounded-sm' : avatarShape === 'rounded' ? 'rounded-xl' : 'rounded-full';
    const shouldShowAvatar = avatarMode === 'every_message' || isLastInGroup;
    const cornerRadii = resolveBubbleCornerRadii(styleConfig);
    const hideBubbleTail = shouldHideBubbleTail(styleConfig.tailMode, isLastInGroup);
    const bubbleGroupClasses = [
        isFirstInGroup ? 'sully-bubble-group-first' : '',
        isLastInGroup ? 'sully-bubble-group-last' : '',
        hideBubbleTail ? 'sully-bubble-tail-hidden' : 'sully-bubble-tail-visible',
    ].filter(Boolean).join(' ');
    const bubbleStyle: React.CSSProperties = {
        backgroundColor: bubbleVariant === 'outline' ? 'transparent' : styleConfig.backgroundColor,
        opacity: styleConfig.opacity ?? 1,
        borderTopLeftRadius: cornerRadii.topLeft,
        borderTopRightRadius: cornerRadii.topRight,
        borderBottomRightRadius: cornerRadii.bottomRight,
        borderBottomLeftRadius: cornerRadii.bottomLeft,
        ...(bubbleVariant === 'outline' ? { border: `2px solid ${styleConfig.backgroundColor}`, boxShadow: 'none' } : {}),
        ...(bubbleVariant === 'shadow' ? { boxShadow: '0 4px 12px rgba(0,0,0,0.12)' } : {}),
        ...(bubbleVariant === 'flat' ? { boxShadow: 'none' } : {}),
        ...(bubbleVariant === 'wechat' ? { boxShadow: 'none', border: '1px solid rgba(15,23,42,0.05)' } : {}),
        ...(bubbleVariant === 'ios'
            ? {
                  boxShadow: '0 10px 24px rgba(148,163,184,0.16)',
                  border: '1px solid rgba(255,255,255,0.75)',
                  ...(isReducedBlurActive() ? {} : { backdropFilter: 'blur(12px)' }),
              }
            : {}),
    };
    // 气泡底纹画在 CSS background-image 上，拿不到 <img> 那层的自动解析，只能在顶层
    // 无条件解析一次（hook 不能进条件分支）。挂件/头像挂件走 TokenImg，各自组件内解析。
    const bubbleBgUrl = useChatMediaUrl(msg.type === 'image' || msg.type === 'emoji' ? undefined : styleConfig.backgroundImage);

    // pointer-event 手势（对齐私聊 MessageItem 的方案）：600ms 长按 → 操作菜单；
    // 触屏左滑 ≤-52px → 引用回复（带位移动画）；鼠标右键 → 操作菜单
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startPos = useRef({ x: 0, y: 0 });
    const activePointerId = useRef<number | null>(null);
    const activePointerType = useRef<string>('');
    const replyGestureActiveRef = useRef(false);
    const replyReadyRef = useRef(false);
    const [replyOffset, setReplyOffset] = useState(0);
    const [isReplyGestureActive, setIsReplyGestureActive] = useState(false);

    // Time formatting
    const timeStr = formatChatTimestamp(msg.timestamp);
    const showTopTimeDivider = timestampPosition === 'top_center' && startsTimeSegment && showTimestamp !== 'never';
    const showAvatarTime = timestampPosition === 'below_avatar' && showTimestamp !== 'never';
    const showBelowTimestamp = timestampPosition === 'below' && isLastInGroup && showTimestamp !== 'never';
    const isWechatTopCapsule = bubbleVariant === 'wechat';

    const clearLongPressTimer = () => {
        if (!longPressTimer.current) return;
        clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
    };

    const resetReplyGesture = () => {
        replyGestureActiveRef.current = false;
        replyReadyRef.current = false;
        setIsReplyGestureActive(false);
        setReplyOffset(0);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (selectionMode || e.button !== 0) return;
        activePointerId.current = e.pointerId;
        activePointerType.current = e.pointerType;
        startPos.current = { x: e.clientX, y: e.clientY };
        document.getSelection()?.removeAllRanges();

        clearLongPressTimer();
        longPressTimer.current = setTimeout(() => {
            longPressTimer.current = null;
            activePointerId.current = null;
            activePointerType.current = '';
            resetReplyGesture();
            onLongPress(msg.id);
        }, 600);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (activePointerId.current !== e.pointerId) return;
        const diffX = e.clientX - startPos.current.x;
        const diffY = e.clientY - startPos.current.y;
        const isTouchPointer = activePointerType.current !== 'mouse';

        if (!replyGestureActiveRef.current) {
            const startsReplySwipe = isTouchPointer
                && diffX < -8
                && Math.abs(diffX) > Math.abs(diffY);
            if (!startsReplySwipe) {
                if (Math.abs(diffX) > 10 || Math.abs(diffY) > 10) clearLongPressTimer();
                return;
            }
            clearLongPressTimer();
            replyGestureActiveRef.current = true;
            setIsReplyGestureActive(true);
        }

        if (Math.abs(diffY) > 24 && Math.abs(diffY) > Math.abs(diffX)) {
            resetReplyGesture();
            return;
        }

        e.preventDefault();
        document.getSelection()?.removeAllRanges();
        const nextOffset = Math.max(-72, Math.min(0, diffX));
        replyReadyRef.current = nextOffset <= -52;
        setReplyOffset(nextOffset);
    };

    const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
        if (activePointerId.current !== e.pointerId) return;
        clearLongPressTimer();
        activePointerId.current = null;
        activePointerType.current = '';

        const shouldReply = replyGestureActiveRef.current && replyReadyRef.current;
        resetReplyGesture();

        if (shouldReply) onReply(msg);
    };

    const handlePointerCancel = () => {
        clearLongPressTimer();
        activePointerId.current = null;
        activePointerType.current = '';
        resetReplyGesture();
    };

    const handleClick = (e: React.MouseEvent) => {
        if (selectionMode) {
            e.stopPropagation();
            onToggleSelect(msg.id);
        }
    };

    const renderAvatar = (forceVisible = false) => (<>
        <div {...hold} className={`relative ${avatarSizeClass} z-0 sully-chat-message-avatar`}>
            {(forceVisible || shouldShowAvatar) && (
                <>
                    <ChatTokenImg
                        value={avatar}
                        style={isAnniversaryFrame(styleConfig.avatarDecoration) ? { borderRadius: "50%" } : undefined}
                        className={`sully-chat-message-avatar-img w-full h-full ${avatarRadiusClass} object-cover shadow-sm ring-1 ring-black/5 relative z-0`}
                        alt="avatar"
                        loading="lazy"
                        decoding="async"
                    />
                    {styleConfig.avatarDecoration && (
                        <ChatTokenImg
                            value={styleConfig.avatarDecoration}
                            className="absolute pointer-events-none z-10 max-w-none"
                            style={avatarDecorationImageStyle(styleConfig, avatarSizePx)}
                            alt=""
                        />
                    )}
                </>
            )}
        </div>
        {showAvatarTime && (forceVisible || shouldShowAvatar) && forceVisible === (avatarPlacement === 'above_group') &&
            <ChatAvatarTimestamp timestamp={msg.timestamp} hover={showTimestamp === 'hover'} />}
    </>);

    // Special Content Renderers
    const [expanded, setExpanded] = useState(()=>readChatTranslationExpanded(msg.charId));
    const textBody = () => {
        if (isUser || msg.type !== 'text') return msg.content;
        if (hasVoiceMarkup(msg.content)) {
            return <GroupVoiceBar message={msg} theme={styleConfig} data={voiceData}
                state={voiceState} play={voiceAction} allowedDialect={allowedDialect}/>;
        }
        const [original, translated] = msg.content.split(/\s*%%BILINGUAL%%\s*/i);
        if (!translated || !translation) return original;
        if (expanded && readChatTranslationStyle(msg.charId)==='subtitle') {
            return <ChatTranslationText subtitle={translated} subtitleScope={msg.charId}>{original}
                <button type="button" className="block text-xs mt-1 py-1 opacity-80" aria-expanded onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();setExpanded(false);}}>收起译文</button>
            </ChatTranslationText>;
        }
        return <>{original}<button type="button" aria-expanded={expanded} className="block text-xs mt-1 py-1 opacity-80"
            onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();setExpanded(!expanded);}}>{expanded?'收起译文':'查看译文'}</button>
            {expanded && <div className="border-t pt-1">{translated}</div>}</>;
    };
    const renderContent = () => {
        if(readRealMedia(msg.metadata?.realMedia))return <RealMediaView text={msg.content} value={msg.metadata?.realMedia}/>;
        if (msg.type === 'text') {
            const media = parseVirtualMedia(msg.content);
            if (media && (isUser || media.kind !== '语音')) {
                return <div className={selectionMode ? 'pointer-events-none' : undefined}>
                    <PersonalMediaMessage message={msg} voiceStyle={styleConfig}/>
                </div>;
            }
        }
        switch (msg.type) {
            case 'audio':return <PersonalMediaMessage message={msg} voiceStyle={styleConfig}/>;
            case 'image':
                return (
                    <div className="relative group cursor-pointer" onClick={(e) => {
                        if (selectionMode) handleClick(e);
                        else { e.stopPropagation(); onImageClick(msg); }
                    }}>
                        <MessageImage value={msg.content} eager={isLatestMessage} decoding="async" className="max-w-[200px] max-h-[200px] rounded-xl shadow-sm border border-black/5" loading={isLatestMessage ? 'eager' : 'lazy'} />
                    </div>
                );
            case 'emoji':
                // 尺寸跟随外观 → 表情包大小（--sully-emoji-size 三挡，默认 96px = 原 w-24）
                return <EmojiImage value={msg.content} inMessage eager={isLatestMessage} decoding="async" className="sully-emoji-msg max-w-[var(--sully-emoji-size,96px)] max-h-[var(--sully-emoji-size,96px)] object-contain drop-shadow-sm hover:scale-110 transition-transform" />;
            case 'transfer':
                return (
                    <div onClick={(e) => { if (selectionMode) handleClick(e); }}>
                        <GroupPacketCard msg={msg} nameOf={nameOf} onOpen={selectionMode ? undefined : onPacketClick} />
                    </div>
                );
            case 'html_card': {
                const html = typeof msg.metadata?.htmlSource === 'string' ? msg.metadata.htmlSource : '';
                if (!html) {
                    return (
                        <div className="px-4 py-3 rounded-2xl bg-fuchsia-50 text-fuchsia-500 text-xs italic border border-fuchsia-100">
                            [HTML 卡片数据缺失]
                        </div>
                    );
                }
                return <HtmlCard html={html} />;
            }
            default:
                return (
                    <div
                        className={`relative px-5 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-normal [overflow-wrap:anywhere] overflow-visible active:scale-[0.98] transition-transform ${bubbleVariant === 'flat' || bubbleVariant === 'outline' || bubbleVariant === 'wechat' ? '' : 'shadow-sm'} ${bubbleVariant === 'outline' ? '' : 'border border-black/5'} ${isUser ? 'sully-bubble-user' : 'sully-bubble-ai'} ${bubbleGroupClasses}`}
                        style={bubbleStyle}
                    >
                        {bubbleBgUrl && (
                            <div
                                className="absolute inset-0 bg-cover bg-center pointer-events-none z-0"
                                style={{
                                    backgroundImage: `url(${bubbleBgUrl})`,
                                    opacity: styleConfig.backgroundImageOpacity ?? 0.5,
                                    borderRadius: 'inherit',
                                }}
                            />
                        )}
                        {styleConfig.decoration && (
                            <ChatTokenImg
                                value={styleConfig.decoration}
                                className="absolute z-10 w-8 h-8 object-contain drop-shadow-sm pointer-events-none"
                                style={{
                                    left: `${styleConfig.decorationX ?? (isUser ? 90 : 10)}%`,
                                    top: `${styleConfig.decorationY ?? -10}%`,
                                    transform: `translate(-50%, -50%) scale(${styleConfig.decorationScale ?? 1}) rotate(${styleConfig.decorationRotate ?? 0}deg)`,
                                }}
                                alt=""
                            />
                        )}
                        {msg.replyTo && (
                            <div className="sully-chat-reply relative z-10 mb-1 text-[10px] bg-black/5 p-1.5 rounded-md border-l-2 border-current opacity-60 flex flex-col gap-0.5 max-w-full overflow-hidden">
                                <span className="font-bold opacity-90 truncate">{msg.replyTo.name}</span>
                                {/* 历史快照里可能原样存着令牌 / data: / 图床 URL，直接截 10 个字
                                    就成了气泡里一串 `blobref:b_`；交给写入端同一个快照函数换占位符 */}
                                <span className="truncate italic">"{buildReplySnapshotContent({ content: msg.replyTo.content })}"</span>
                            </div>
                        )}
                        <div className="relative z-10 select-text" style={{ color: styleConfig.textColor }}>{selectionMode ? msg.content : textBody()}</div>
                    </div>
                );
        }
    };

    return (
        <>
            {startsDay && timestampPosition !== 'top_center' && showTimestamp !== 'never' && <ChatDayDivider timestamp={msg.timestamp} visibleByDefault hover={showTimestamp === 'hover'} />}
            {showTopTimeDivider && (
                <div className={`sully-chat-time-divider ${startsDay?"sully-chat-day-divider":""} flex justify-center w-full px-3 mt-1.5 mb-3 select-none ${showTimestamp === 'hover' ? 'opacity-0 hover:opacity-100 transition-opacity' : ''}`}>
                    <span className={`sully-chat-timestamp text-[11px] leading-tight font-normal whitespace-nowrap ${isWechatTopCapsule ? 'bg-black/[0.05] text-[#7f7f7f] px-2.5 py-[3px] rounded-[4px]' : 'text-slate-400 px-2 py-0.5 rounded-md'}`}>
                        {startsDay ? <time dateTime={getLocalDateKey(new Date(msg.timestamp))}>{getLocalDateKey(new Date(msg.timestamp))} {timeStr}</time> : formatChatTimeDivider(msg.timestamp)}
                    </span>
                </div>
            )}
            <div
                data-group-message-id={msg.id}
                className={`${themeScopeClass} sully-chat-message ${isUser ? 'sully-chat-message-user justify-end' : 'sully-chat-message-ai justify-start'} ${isFirstInGroup ? 'sully-chat-message-group-first' : ''} ${isLastInGroup ? 'sully-chat-message-group-last' : ''} flex items-end ${spacingClass} px-3 w-full group relative transition-[padding] duration-300 ${selectionMode ? 'pl-12' : ''}`}
                style={{
                '--sully-chat-message-avatar-size': `${avatarSizePx}px`,
                '--sully-chat-avatar-time-space': showAvatarTime ? `${AVATAR_TIMESTAMP_HEIGHT}px` : undefined,
                minHeight: showAvatarTime && shouldShowAvatar && avatarPlacement === 'beside' ? avatarSizePx + AVATAR_TIMESTAMP_HEIGHT : undefined,
            } as React.CSSProperties}
            >
            {selectionMode && (
                <div className="absolute left-3 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={handleClick}>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-violet-500 border-violet-500' : 'border-slate-300 bg-white'}`}>
                        {isSelected && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                    </div>
                </div>
            )}

            {isFirstInGroup && !qqFrame && (
                <div className={`sully-chat-turn-avatar-slot hidden absolute top-0 z-0 ${isUser ? 'right-3' : (selectionMode ? 'left-14' : 'left-3')}`}>
                    {renderAvatar(true)}
                </div>
            )}

            {!isUser && (
                <div className={`sully-chat-message-avatar-slot absolute bottom-0 z-0 ${selectionMode ? 'left-14' : 'left-3'} transition-[left] duration-300`}>
                    {renderAvatar()}
                </div>
            )}

            <div className={`sully-chat-message-content relative min-w-0 max-w-[72%] ${isUser ? 'mr-12' : 'ml-12'}`}>
                <div
                    className={`relative flex flex-col ${isUser ? 'items-end' : 'items-start'} min-w-0 ${selectionMode ? 'pointer-events-none' : ''}`}
                    style={{
                        transform: `translateX(${replyOffset}px)`,
                        transition: isReplyGestureActive ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                        touchAction: 'pan-y',
                        userSelect: 'none',
                        WebkitUserSelect: 'none',
                        WebkitTouchCallout: 'none',
                    } as React.CSSProperties}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerCancel}
                    onContextMenu={(e) => {
                        e.preventDefault();
                        if (selectionMode || replyGestureActiveRef.current) return;
                        clearLongPressTimer();
                        activePointerId.current = null;
                        activePointerType.current = '';
                        resetReplyGesture();
                        onLongPress(msg.id);
                    }}
                    onDragStart={(e) => e.preventDefault()}
                    onClick={handleClick}
                >
                    {!isUser && isFirstInGroup && (
                        <span className="sully-chat-message-sender text-[10px] text-slate-400 ml-1 mb-1">{name}</span>
                    )}
                    <div className={selectionMode ? 'pointer-events-none' : ''}>
                        <ChatCardSurface message={msg}>{renderContent()}</ChatCardSurface>
                        {!selectionMode && !isUser && msg.type === 'text' && msg.metadata?.outputLimitTruncated === true && (
                            <div className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-300" title={outputLimitTruncatedHint()}>
                                {outputLimitTruncatedNote()}
                            </div>
                        )}
                    </div>
                    {showBelowTimestamp && (
                        <span className={`sully-chat-timestamp-slot absolute top-full ${isUser ? 'right-0' : 'left-0'} mt-0.5 px-1 text-[9px] text-slate-400/80 font-medium whitespace-nowrap pointer-events-none ${showTimestamp === 'hover' ? 'opacity-0 group-hover:opacity-100 transition-opacity' : ''}`}>
                            <span className="sully-chat-timestamp">{timeStr}</span>
                        </span>
                    )}
                </div>
            </div>

            {isUser && (
                <div className="sully-chat-message-avatar-slot absolute right-3 bottom-0 z-0">
                    {renderAvatar()}
                </div>
            )}
            </div>
        </>
    );
});

// --- Main Component ---

// A reply can outlive the page that started it.
let visibleGroupId: string | undefined;

const GroupChat: React.FC = () => {
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true, zIndex: 10010 });
    const [confirming, setConfirming] = useState(false);
    const [cleanupGroup, setCleanupGroup] = useState<string | null>(null);
    const playChatNotificationSound = useChatNotificationSound();
    const { closeApp, groups, apiPresets, createGroup, updateGroup, deleteGroup, characters, apiConfig, addToast, userProfile, virtualTime, characterGroups, theme: osTheme, customThemes, realtimeConfig } = useOS();
    const reducedBlur = useReducedBlur();
    const {inboxOrigin,clearUnread,unreadMessages} = useOS();
    const initialGroup = groups.find(g=>g.id===inboxOrigin?.groupId);
    const [view, setView] = useState<'list' | 'chat'>(initialGroup?'chat':'list');
    const [activeGroup, setActiveGroup] = useState<GroupProfile | null>(initialGroup || null);
    const [groupPage,setGroupPage]=useState('');
    const [savingGroup,setSavingGroup]=useState(false);
    const groupPages=[['群资料','群名、头像、群友'],['聊天','回复模式、语音、输入与发送'],['自主','云端运行、每日额度、顺手看群'],['作息','默认时段与每位成员的休息时间'],['上下文','私聊条数、群内历史、读取范围'],['外观','白框、气泡、背景、提示音'],['接口','独立 API 与调用监控'],['话题盒','总结与自动整理'],['管理','清理记录、解散群聊']];
    const [social,setSocial]=useState<SocialSettings>({});
    const [monitor,setMonitor]=useState(false);
    const route=(kind:Parameters<typeof groupApi>[3],member?:CharacterProfile)=>groupApi(apiConfig,apiPresets,activeGroup?.social,kind,member);
    const groupUnreadKey = view === 'chat' && activeGroup ? 'group:' + activeGroup.id : '';
    const unreadHere = unreadMessages?.[groupUnreadKey];
    useEffect(() => {
        if (!unreadHere || !groupUnreadKey) return;
        const mark = () => {
            if (document.visibilityState === 'visible') clearUnread(groupUnreadKey);
        };
        mark();
        document.addEventListener('visibilitychange', mark);
        return () => document.removeEventListener('visibilitychange', mark);
    }, [groupUnreadKey, unreadHere, clearUnread]);
    const videoInputRef=useRef<HTMLInputElement>(null);
    const videoRunRef=useRef<AbortController|null>(null);
    const videoOwnerRef=useRef(activeGroup?.id);videoOwnerRef.current=activeGroup?.id;
    const [videoProgress,setVideoProgress]=useState<{done:number;total:number}|null>(null);
    useEffect(()=>{videoRunRef.current?.abort();videoRunRef.current=null;setVideoProgress(null);return()=>{videoRunRef.current?.abort();};},[activeGroup?.id,view]);

    useAppShortcut(ShortcutAppID.GroupChat, intent => {
        const target = groups.find(group => group.id === intent.resourceId);
        setActiveGroup(target || null); setView(target ? 'chat' : 'list');
        setModalType('none'); setShowPanel('none'); setReplyTarget(null);
        if (activeGroup?.id !== target?.id) setMessages([]);
        if (intent.resourceId && !target) addToast('这个群聊已不存在，请重新设置槽位', 'error');
    });
    const [messages, setMessages] = useState<Message[]>([]);
    const [totalMsgCount, setTotalMsgCount] = useState(0);
    const MESSAGE_PAGE_SIZE = 50;
    const [visibleCount, setVisibleCount] = useState(MESSAGE_PAGE_SIZE);
    const qq=activeGroup?.social?.whitebox?activeGroup.social.whitebox==='qq':
        !stripWhiteboxSoundDirective(activeGroup?.chromeCustomCss).trim()&&activeGroup?.social?.qq!==false;
    const [wallpaper,setWallpaper]=useState<string>();
    const [media,setMedia]=useState<'voice'|'visual'>();
    const [busyVoice,setBusyVoice]=useState(false);
    const wallpaperPicker=useImagePicker('群聊背景',async file=>{
        const owner=activeGroup?.id;
        const image=await blobToDataUrl(await processImageToBlob(file,{maxWidth:1800,quality:0.86,forceJpeg:true,flattenGif:true}));
        if(owner&&owner===videoOwnerRef.current)setWallpaper(image);
    });
    const draft = groupDraft(activeGroup?.id || '');
    const setInput = draft.set;
    useLayoutEffect(() => {
        if (view !== 'chat' || !activeGroup?.id) return;
        return draft.subscribe(noteGroupEditing);
    }, [view, activeGroup?.id, draft]);
    const photo = activeGroup?.groupWallpaper;
    const photoStyle = useMemo<React.CSSProperties | undefined>(() =>
        photo && /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(photo)
            ? { backgroundImage: 'url("' + photo + '")', backgroundSize: 'cover', backgroundPosition: 'center' }
            : undefined, [photo]);
    const mentionedIds=useRef(new Map<string,string>());
    const insertMention=useCallback((member?:CharacterProfile,typed=false)=>{
        const name=member?groupAlias(member):'全体成员';
        if(member)mentionedIds.current.set(name,member.id);
        setInput(text=>{const before=typed?text.replace(/[@＠][^@＠\s]*$/,''):text;return before+(before&&!/\s$/.test(before)?' ':'')+'@'+name+' ';});
        requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.sully-chat-root .sully-chat-textarea')?.focus());
    },[setInput]);
    useEffect(()=>{mentionedIds.current.clear();setMedia(undefined);},[activeGroup?.id,view]);
    const [inputPreferences, setInputPreferences] = useState(loadChatInputPreferences);
    const [settingsInputPreferences, setSettingsInputPreferences] = useState(loadChatInputPreferences);
    const groupId = activeGroup?.id;
    const isTyping = React.useSyncExternalStore(subscribeChatReplies,
        () => !!groupId && isGroupReplyActive(groupId), () => false);
    const groupVoice = useGroupVoice({ group:view === 'chat' ? activeGroup : null, messages, characters, apiConfig, isTyping, addToast });
    const [tempTranslationEnabled, setTempTranslationEnabled] = useState(false);
    const [tempVoiceEnabled, setTempVoiceEnabled] = useState(false);
    const [progress, setProgress] = useState<Record<string, string>>({});
    const mcpStatus = groupId ? progress[groupId] || '' : '';
    const setMcpStatus = (status: string) => {
        if (groupId) setProgress(prev => ({ ...prev, [groupId]: status }));
    };
    useLayoutEffect(() => {
        visibleGroupId = view === 'chat' ? groupId : undefined; setVisibleGroup(visibleGroupId);
        return () => { if (visibleGroupId === groupId) {visibleGroupId = undefined;setVisibleGroup(undefined);} };
    }, [view, groupId]);
    const roundToast: typeof addToast = (message, type) =>
        addToast(activeGroup && visibleGroupId !== activeGroup.id ? '「' + activeGroup.name + '」' + message : message, type);
    // 世界书只由公共管线解析一次，群历史保留独立消息边界；附图仍由原有流程处理。
    const buildGroupRequestMessages = async (members: CharacterProfile[], prompt: string, history: GroupHistoryBlock) => {
        await DB.refreshWorldbookDeletions();
        return ContextBuilder.buildGroupWorldbookRequest<{ role: string; content: any }>({
            scene: 'group.groupChat',
            members, user: userProfile, history: history.messages || [],
            relationshipContext: await loadGroupRelationshipContext(members.map(c=>c.id), {performers:members}),
            render: (slots, messages) => [
                { role: 'system', content: slots.before + prompt + slots.after },
                ...messages,
                { role: 'user', content: buildUserMessageContent('请按以上规则继续本轮群聊。', history) },
            ],
        });
    };

    const [digest,setDigest]=useState<{group:string;text:string}>();
    const [digestBusy,setDigestBusy]=useState(false);
    const readToday=async()=>{
        if(!activeGroup||digestBusy)return;
        const llm=route('summary'),g=activeGroup;
        if(!isRunnableAuxiliaryApi(llm))return addToast('请检查群聊总结预设','error');
        setDigestBusy(true);
        try{
            const midnight=new Date().setHours(0,0,0,0);
            const rows=(await DB.getRecentGroupMessagesWithCount(g.id,300)).messages.filter(m=>m.timestamp>=midnight);
            if(!rows.length){setDigest({group:g.id,text:'今天群里还没有消息。'});return;}
            const history=buildGroupTopicPrompt(g,rows,charactersRef.current,userProfile.name);
            const prompt=(await loadGroupRelationshipContext(g.members,{sharedOnly:true}))+'\n'+history+'\n本次仅做今日速览，覆盖上面的归档输出格式。直接输出简短纯文本，按话题说明谁在聊什么、有什么约定或未解决的问题。只依据群里公开的发言。';
            const response=await fetch(llm.baseUrl.replace(/\/+$/,'')+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(llm.apiKey||'sk-none')},body:JSON.stringify({model:llm.model,messages:[{role:'user',content:prompt}],temperature:0.3,max_tokens:MIN_FIXED_OUTPUT_TOKENS}),__sullyMeta:{appId:'groupchat',appName:'群聊',purpose:'今日速览'}} as RequestInit);
            if(!response.ok)throw Error();
            const data=await safeResponseJson(response);
            const text=data.choices?.[0]?.message?.content;
            if(typeof text!=='string'||!text.trim()||isOutputLimitReason(readFinishReason(data)))throw Error();
            setDigest({group:g.id,text});
        }catch{addToast('速览失败，未更改聊天记录','error');}finally{setDigestBusy(false);}
    };
    /** 群公共话题盒整理状态——非空时显示顶部胶囊状态条 */
    const [groupPalaceStatus, setGroupPalaceStatus] = useState<string>('');

    // 公共成盒异步完成时使用最新角色名与成员资料，避免长回复期间闭包数据过期。
    const charactersRef = useRef(characters);
    charactersRef.current = characters;

    // 同理 ref 出最新 messages：派发循环里逐条落库时要按"当前窗口大小"刷新，
    // 闭包里的 messages 是触发那一刻的旧值，长度会越算越小
    const messagesRef = useRef<Message[]>([]);
    messagesRef.current = messages;

    // 群里的动静会进每个成员私聊 prompt 的【群聊背景】块，话题盒成盒时还直接往成员私聊
    // 历史里写卡片 —— 两者都是主动消息 2.0 云端快照（fire_pack）的素材。群里有事就给成员
    // 逐个打脏，不然角色到点还活在上一次私聊那会儿的群里。同一轮里的多次调用会在微任务内
    // 合并成一次上传，没开主动消息的成员被 markAmsgStateDirty 内部的门筛掉。
    const markGroupMembersDirty = useCallback((memberIds: string[], reason: AmsgDirtyReason = 'refresh', groupSend = false) => {
        for (const memberId of memberIds) {
            const member = charactersRef.current.find(c => c.id === memberId);
            if (member) markAmsgStateDirty({ char: member, userProfile, groups, realtimeConfig }, reason, groupSend);
        }
    }, [userProfile, groups, realtimeConfig]);

    // Token 统计 — 对齐私聊 ChatHeader 的 token badge
    type Usage = { prompt: number; completion: number; total: number; msgCount: number; pass: string };
    const [usage, setUsage] = useState<Record<string, Usage>>({});
    const tokenBreakdown = groupId ? usage[groupId] ?? null : null;
    const lastTokenUsage = tokenBreakdown?.total ?? null;
    const setTokenBreakdown = (value: Usage) => {
        if (groupId) setUsage(prev => ({ ...prev, [groupId]: value }));
    };
    
    // UI State — 面板状态对齐私聊 ChatInputArea 的 showPanel 约定
    const [showPanel, setShowPanel] = useState<'none' | 'actions' | 'emojis' | 'chars'>('none');
    const [activeEmojiCategory, setActiveEmojiCategory] = useState('default');
    const [modalType, setModalType] = useState<'none' | 'create' | 'settings' | 'transfer' | 'member_select' | 'message-options' | 'edit-message' | 'packet-detail' | 'chrome-css' | 'chrome-sound' | 'html-prompt' | 'help'>(inboxOrigin?.tool ? 'create' : 'none');
    const [tempHtmlPrompt, setTempHtmlPrompt] = useState('');
    const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
    const [replyTarget, setReplyTarget] = useState<Message | null>(null);
    const [editContent, setEditContent] = useState('');
    const [preserveContext, setPreserveContext] = useState(true);
    const [isSummarizing, setIsSummarizing] = useState(false);
    const [summaryProgress, setSummaryProgress] = useState('');
    const [topicPendingCount, setTopicPendingCount] = useState(0);
    const [editingTopicBoxId, setEditingTopicBoxId] = useState<string | null>(null);
    const [topicTitleDraft, setTopicTitleDraft] = useState('');
    const [topicSummaryDraft, setTopicSummaryDraft] = useState('');

    // Context limit (like Chat app's settingsContextLimit)
    const [contextLimit, setContextLimit] = useState<number>(() => {
        // localStorage 值损坏时 parseInt 得 NaN，slice(-NaN) 会把整段历史塞进 prompt
        try {
            const v = parseInt(localStorage.getItem('groupchat_context_limit') || '150', 10);
            return Number.isFinite(v) && v > 0 ? v : 30;
        } catch { return 30; }
    });
    
    // Selection Mode
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(new Set());
    const [voiceDialogueLines, setVoiceDialogueLines] = useState<DialogueLine[] | null>(null);
    useEffect(() => { setVoiceDialogueLines(null); }, [activeGroup?.id, view]);

    // Data State
    const [emojis, setEmojis] = useState<{name: string, url: string, categoryId?: string}[]>([]);
    const [categories, setCategories] = useState<EmojiCategory[]>([]); // New

    useEffect(() => {
        setInputPreferences(loadChatInputPreferences());
    }, [activeGroup?.id]);
    
    // Create/Edit Group State
    const [tempGroupName, setTempGroupName] = useState('');
    const [tempPrivateContextCap, setTempPrivateContextCap] = useState<number>(80);
    const [tempMemberTimelineCap, setTempMemberTimelineCap] = useState<number>(DEFAULT_MEMBER_TIMELINE_CAP);
    const [tempTopicArchiveThreshold, setTempTopicArchiveThreshold] = useState<string>(String(GROUP_TOPIC_BUFFER_THRESHOLD));
    const [tempNpcs, setTempNpcs] = useState<GroupNpc[]>([]);
    const [tempOrchestrated, setTempOrchestrated] = useState(false);
    const [tempReplyMode, setTempReplyMode] = useState<'director' | 'roundRobin'>('director');
    const [tempHumanStyleEnabled, setTempHumanStyleEnabled] = useState(true);
    const [tempMemberBubbleIndependent, setTempMemberBubbleIndependent] = useState(false);
    const [tempAvatarMode, setTempAvatarMode] = useState<'inherit' | 'grouped' | 'every_message'>('inherit');
    const [tempUserBubbleThemeId, setTempUserBubbleThemeId] = useState<string>('');
    const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
    const [memberGroupId, setMemberGroupId] = useState(GROUP_FILTER_ALL); // 建群选成员的分组筛选
    const [transferAmount, setTransferAmount] = useState('');
    // 红包 2.0：发送弹窗的 tab / 份数 / 专属目标 / 祝福语；明细弹层锁定的红包消息 id
    const [packetTab, setPacketTab] = useState<'lucky' | 'direct'>('lucky');
    const [packetShares, setPacketShares] = useState('5');
    const [packetTargetId, setPacketTargetId] = useState<string>('');
    const [packetNote, setPacketNote] = useState('');
    const [selectedPacketId, setSelectedPacketId] = useState<number | null>(null);
    
    // Refs
    const scrollRef = useRef<HTMLDivElement>(null);
    const [searchPage,setSearchPage]=useState<'closed'|'open'|'away'>('closed');
    const historyWindow=useChatHistoryWindow(scrollRef);
    const [historyRows,setHistoryRows]=useState<Message[]>([]);
    const [edges,setEdges]=useState({older:false,newer:false});
    const jumpRequest=useRef(0);
    const focusGroupResult=async(id:number)=>{
        const page=pageRef.current;
        if(!page.id) return false;
        const ticket=++jumpRequest.current;
        try {
            const {rows,older,newer}=await groupSearchWindow(page.id,id);
            if(page!==pageRef.current || ticket!==jumpRequest.current) return false;
            const index=rows.findIndex(m=>m.id===id);
            if(index<0){addToast('这条群消息已不存在','info');return false;}
            setEdges({older,newer});setHistoryRows(rows);
            historyWindow.open(id,index,rows.length,()=>{
                const target=scrollRef.current?.querySelector<HTMLElement>('[data-group-message-id="'+id+'"]');
                target?.animate?.([{backgroundColor:'#ffe08c99'},{backgroundColor:'transparent'}],{duration:2200});
                return target;
            });
            return true;
        } catch {addToast('暂时无法定位这条群消息','error');return false;}
    };
    const backToCurrent=useCallback(()=>{
        jumpRequest.current++;historyWindow.close();setHistoryRows([]);setSearchPage('closed');
        requestAnimationFrame(()=>{const list=scrollRef.current;if(list)list.scrollTop=list.scrollHeight;});
    },[historyWindow.close]);
    useLayoutEffect(()=>{jumpRequest.current++;historyWindow.close();setHistoryRows([]);setSearchPage('closed');},[groupId,view,historyWindow.close]);

    const fileInputRef = useRef<HTMLInputElement>(null);
    useLayoutEffect(() => {
        if (groupId && view === 'chat') return startGroupTiming();
    }, [groupId,view]);
    const textSends = useRef(new Set<string>());
    const topicArchiveLockRef = useRef(false);
    // 白框提示音回合计时（对齐私聊 Chat.tsx 的 soundSyncRef 方案）
    const SOUND_ROUND_GAP_MS = 3000;
    const soundSyncRef = useRef<{ groupId: string | null; maxId: number | null; lastAt: number | null }>({ groupId: null, maxId: null, lastAt: null });

    // Keep both the page size and read order scoped to the current group.
    const [directorPreview, setDirectorPreview] = useState<{
        groupId: string; bubbles: GroupPreviewBubble[]; handoverAfterId?: number;
    } | null>(null);
    const preview = directorPreview?.groupId === activeGroup?.id ? directorPreview : null;
    const followPreview = useRef(false);
    const unreadEntry=useRef(0);
    const pinned=useRef(true);
    const pageRef = useRef({ id: activeGroup?.id, limit: MESSAGE_PAGE_SIZE, request: 0, ready: false });
    useLayoutEffect(() => {
        unreadEntry.current=Math.max(0,unreadHere||0);
        pinned.current=true;
        pageRef.current = { id: activeGroup?.id, limit: Math.max(MESSAGE_PAGE_SIZE,Math.min(500,unreadEntry.current+4)), request: 0, ready: false };
        setDirectorPreview(null);
        setMessages([]);
        setCleanupGroup(null);
        setTotalMsgCount(0);
        setVisibleCount(pageRef.current.limit);
        setReplyTarget(null);
        setShowPanel('none');
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
    }, [activeGroup?.id,view]);

    useEffect(() => {
        if (!activeGroup || view !== 'chat') return;
        void refreshMessages(activeGroup.id, true);
    }, [activeGroup?.id, view]);

    const composing = useRef(false);
    const loadStickers = useMemo(() => lazyLibrary(async () => {
        const [emojis, categories] = await timedGroup('表情库', () =>
            Promise.all([DB.getEmojis(), DB.getEmojiCategories()]));
        return { emojis, categories };
    }), [groupId, view]);
    useLayoutEffect(() => { composing.current = false; setEmojis([]); setCategories([]); }, [loadStickers]);
    useEffect(() => {
        if (!groupId || view !== 'chat') return;
        let live = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let started = false;
        const show = () => {
            if (started) return;
            started = true;
            void loadStickers().then(data => {
                if (live) { setEmojis(data.emojis); setCategories(data.categories); }
            }).catch(() => {
                started = false;
                if (live && showPanel === 'emojis') addToast('表情库读取失败，请重新打开', 'error');
            });
        };
        const idle = () => {
            clearTimeout(timer);
            if (!started && inputPreferences.emojiSuggestions && draft.hasText()) {
                timer = setTimeout(() => {
                    if (composing.current) idle();
                    else show();
                }, 450);
            }
        };
        if (showPanel === 'emojis') show();
        else idle();
        const unsubscribe = draft.subscribe(idle);
        return () => { live = false; unsubscribe(); clearTimeout(timer); };
    }, [groupId, view, loadStickers, draft, inputPreferences.emojiSuggestions, showPanel]);

    // 白框提示音：成员新发的消息成为群里最后一条时响一次（用户自己/翻旧消息不响）。
    // 逻辑对齐私聊 Chat.tsx——切群只记基线不播、回合内多气泡只响首条、基线只增不减。
    useEffect(() => {
        const sync = soundSyncRef.current;
        const last = messages.length > 0 ? messages[messages.length - 1] : null;
        const lastId = last ? last.id : null;
        if (sync.groupId !== (activeGroup?.id ?? null)) {
            sync.groupId = activeGroup?.id ?? null;
            sync.maxId = lastId;
            sync.lastAt = null;
            return;
        }
        if (lastId == null) return;
        const isNew = sync.maxId == null || lastId > sync.maxId;
        const mute = activeGroup?.social?.mute;
        if (isNew && last?.role === 'assistant' && activeGroup && mute !== 'all'
            && (mute !== 'mentions' || mentionFor(last, userProfile.name))) {
            const now = Date.now();
            if (sync.lastAt == null || now - sync.lastAt > SOUND_ROUND_GAP_MS) {
                playChatNotificationSound('group', activeGroup.id);
            }
            sync.lastAt = now;
        }
        sync.maxId = sync.maxId == null ? lastId : Math.max(sync.maxId, lastId);
    }, [messages, activeGroup?.id, activeGroup?.chromeCustomCss, activeGroup?.chatSound, osTheme.chatChromeCustomCss, osTheme.chatSound]);

    const displayMessages = useMemo(() => historyWindow.range
        ? historyRows.slice(historyWindow.range.start,historyWindow.range.end)
        : messages.slice(-visibleCount), [messages,visibleCount,historyRows,historyWindow.range]);
    const renderedMessages = displayMessages;
    const pendingBubbles = preview && !historyWindow.range
        ? remainingPreview(preview.bubbles, messages, preview.handoverAfterId) : [];
    const visibleRows = useRef(renderedMessages);
    useLayoutEffect(()=>{ visibleRows.current=renderedMessages; },[renderedMessages]);
    const subtitleScopes = useMemo(() => {
        const scoped: Record<string,ChatSubtitleSettings> = {};
        for (const id of activeGroup?.members || []) {
            if (groupTranslationConfig(activeGroup,id) && readChatTranslationStyle(id)==='subtitle') scoped[id]=readSubtitleSettings(id);
        }
        return scoped;
    },[activeGroup,view]);
    const collapsedCount = Math.max(0, totalMsgCount - messages.length);

    const canReroll = useMemo(() => {
        if (isTyping || messages.length === 0) return false;
        const lastMsg = messages[messages.length - 1];
        return lastMsg.role === 'assistant';
    }, [isTyping, messages]);

    // --- Helpers ---

    const getTimeGapHint = (lastMsgTimestamp: number): string => {
        const now = Date.now();
        const diffHours = Math.floor((now - lastMsgTimestamp) / (1000 * 60 * 60));
        const diffMins = Math.floor((now - lastMsgTimestamp) / (1000 * 60));
        const diffDays = Math.floor(diffHours / 24);

        const currentHour = new Date().getHours();
        const isNight = currentHour >= 23 || currentHour <= 6;

        if (diffMins < 10) return '聊天正在火热进行中，大家都很活跃。';
        if (diffMins < 60) return `距离上次发言过了 ${diffMins} 分钟，话题可能有点冷场。`;
        if (diffHours < 12) return `距离上次发言过了 ${diffHours} 小时。${isNight ? '现在是深夜。' : ''}`;
        if (diffHours < 24) return `距离上次发言过了 ${diffHours} 小时，群里安静了大半天。`;
        // 隔天以上：明确"日子已经过去了"，别把上一条当作刚刚发生、无缝续上旧话题。
        return `距离群里上一条消息已经过了 ${diffDays} 天（${diffHours} 小时）。这段时间是真实流逝的——各自都过了好几天的生活，之前那个话题早就不是"刚才"的事了。除非有人明确重新提起，别当无事发生、直接续上几天前那句话；更自然的是有种"好久没聊了"的重启感，或者干脆聊点新的。`;
    };

    // New: Calculate private chat gap
    const getPrivateTimeGap = async (charId: string): Promise<string> => {
        // includeProcessed=true：私聊被记忆宫殿归档（高水位以下）后仍然算"聊过"，
        // 否则全量归档过的角色会被误报成"从未私聊过"
        const [lastMsg] = await DB.getRecentMessagesByCharId(charId, 1, true);
        if (!lastMsg) return '从未私聊过';
        const now = Date.now();
        const diffMins = Math.floor((now - lastMsg.timestamp) / (1000 * 60));
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        if (diffMins < 60) return '刚刚才私聊过';
        if (diffHours < 24) return `${diffHours}小时前私聊过`;
        return `${diffDays}天前私聊过`;
    };

    // 发消息/派发气泡后刷新消息窗口：只取"当前窗口 + 新增"这么多条并同步总数。
    // 之前每条气泡都 getGroupMessages 全表读，且 totalMsgCount 不更新，
    // 导致发送后"加载历史消息"按钮的计数失真（甚至消失）
    const refreshMessages = async (groupId: string, initial = false) => {
        const page = pageRef.current;
        const current = page.id === groupId;
        const request = current ? ++page.request : 0;
        if (current) page.ready = false;
        const limit = current ? page.limit : visibleCount;
        const { messages: msgs, totalCount } = await timedGroup('读取消息', () => DB.getRecentGroupMessagesWithCount(groupId, limit), limit);
        if (!current || pageRef.current !== page || request !== page.request) return msgs;
        page.ready = true;
        if (initial) soundSyncRef.current = { groupId, maxId: msgs.at(-1)?.id ?? null, lastAt: null };
        setMessages(prev=>reconcileGroupWindow(prev,msgs));
        setTotalMsgCount(totalCount);
        return msgs;
    };

    useLayoutEffect(() => {
        if (view !== 'chat' || !groupId) return;
        return subscribeGroupMessages(id => id === groupId ? refreshMessages(id) : undefined, pageRef.current);
    }, [groupId, view]);

    // --- Logic: Selection & Deletion ---

    const handleMessageLongPress = useCallback((id: number) => {
        const msg = visibleRows.current.find(m => m.id === id);
        if (msg) {
            setSelectedMessage(msg);
            setModalType('message-options');
        }
        setShowPanel('none');
    }, []);

    const handleCopyMessage = () => {
        if (!selectedMessage) return;
        navigator.clipboard.writeText(selectedMessage.content);
        setModalType('none');
        setSelectedMessage(null);
        addToast('已复制到剪贴板', 'success');
        trackEvent('复制一条群消息文字');
    };

    const handleEnterSelectionMode = () => {
        if (selectedMessage) {
            setSelectedMsgIds(new Set([selectedMessage.id]));
            setSelectionMode(true);
            setModalType('none');
            setSelectedMessage(null);
        }
    };

    const confirmGroupAction = async (title: string, message: string, confirmText: string) => {
        const page = pageRef.current;
        if (!activeGroup || page.id !== activeGroup.id) return false;
        setConfirming(true);
        try {
            const ok = await requestConfirm({ title, message, confirmText });
            return ok && pageRef.current === page;
        } finally {
            setConfirming(false);
        }
    };

    const handleHistoryCleanupDone = async (plan: ChatCleanupPlan) => {
        const group = groups.find(g => g.id === plan.groupId);
        if (group) markGroupMembersDirty(group.members, 'invalidate');
        if (!plan.groupId || pageRef.current.id !== plan.groupId) return;
        autoReply.cancel();
        setSelectedMessage(null);
        setReplyTarget(null);
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        pageRef.current.limit = MESSAGE_PAGE_SIZE;
        setVisibleCount(MESSAGE_PAGE_SIZE);
        await refreshMessages(plan.groupId, true);
    };

    const handleDeleteSingleMessage = async () => {
        if (!selectedMessage) return;
        if (!activeGroup || !await confirmGroupAction('删除这条群消息？', '删除后不可恢复。', '删除')) return;
        await DB.deleteMessage(selectedMessage.id);
        markGroupMembersDirty(activeGroup.members, 'invalidate');
        if (pageRef.current.id !== activeGroup.id) return;
        setTotalMsgCount(prev => Math.max(0, prev - 1));
        setMessages(prev => prev.filter(m => m.id !== selectedMessage.id));
        groupVoice.discardVoice([selectedMessage.id]);
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已删除', 'success');
        trackEvent('删除一条群消息');
    };

    const handleStartEditMessage = () => {
        if (!selectedMessage) return;
        setEditContent(selectedMessage.content);
        setModalType('edit-message');
    };

    const confirmEditMessage = async () => {
        if (!selectedMessage) return;
        await DB.updateMessage(selectedMessage.id, editContent);
        groupVoice.discardVoice([selectedMessage.id]);
        setMessages(prev => prev.map(m => m.id === selectedMessage.id ? { ...m, content: editContent } : m));
        setModalType('none');
        setSelectedMessage(null);
        addToast('消息已修改', 'success');
        trackEvent('编辑一条群消息');
    };

    const toggleMessageSelection = useCallback((id: number) => {
        setSelectedMsgIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const deleteSelectedMessages = async () => {
        if (selectedMsgIds.size === 0) return;
        if (!activeGroup || !await confirmGroupAction('删除选中的 ' + selectedMsgIds.size + ' 条群消息？', '删除后不可恢复。', '确认删除')) return;
        await DB.deleteMessages(Array.from(selectedMsgIds));
        groupVoice.discardVoice(Array.from(selectedMsgIds));
        markGroupMembersDirty(activeGroup.members, 'invalidate');
        if (pageRef.current.id !== activeGroup.id) return;
        setTotalMsgCount(prev => Math.max(0, prev - selectedMsgIds.size));
        setMessages(prev => prev.filter(m => !selectedMsgIds.has(m.id)));
        setSelectionMode(false);
        setSelectedMsgIds(new Set());
        addToast(`已删除 ${selectedMsgIds.size} 条消息`, 'success');
    };

    const handleReroll = async () => {
        if (!activeGroup || !canReroll) return;
        const members = characters.filter(c => activeGroup.members.includes(c.id));
        const ready = activeGroup.replyMode === 'roundRobin'
            ? members.length > 0 && members.every(member => isRunnableAuxiliaryApi(route('single',member)))
            : isRunnableAuxiliaryApi(route('director'));
        if (!ready) {
            addToast('请检查群聊 API 预设或全局配置，已保留原回复', 'error');
            return;
        }
        
        const lastMsg = messages[messages.length - 1];
        if (lastMsg.role !== 'assistant') return;

        // Find all contiguous assistant messages at the end
        const toDeleteIds: number[] = [];
        let index = messages.length - 1;
        while (index >= 0 && messages[index].role === 'assistant') {
            toDeleteIds.push(messages[index].id);
            index--;
        }

        if (toDeleteIds.length === 0) return;

        if (!await confirmGroupAction('重新生成上一轮群聊回复？', '将删除最后 ' + toDeleteIds.length + ' 条成员回复并重新生成。', '重新生成')) return;
        if (isGroupReplyActive(activeGroup.id) || pageRef.current.id !== activeGroup.id || messagesRef.current !== messages) {
            addToast('群聊已有变化，请重新选择', 'info');
            return;
        }
        autoReply.cancel();
        await DB.deleteMessages(toDeleteIds);
        groupVoice.discardVoice(toDeleteIds);
        markGroupMembersDirty(activeGroup.members, 'invalidate');
        if (pageRef.current.id !== activeGroup.id) return;
        setTotalMsgCount(prev => Math.max(0, prev - toDeleteIds.length));
        const newHistory = messages.slice(0, index + 1);
        setMessages(newHistory);
        addToast('回溯对话中...', 'info');
        trackEvent('重新生成群聊回复');

        triggerGroupAI(newHistory);
    };

    // --- Logic: Group Management ---

    const creatingGroup = useRef(false);
    const handleCreateGroup = async () => {
        if (creatingGroup.current) return;
        if (!tempGroupName.trim() || selectedMembers.size < 2) {
            addToast('请输入群名并至少选择2名成员', 'error');
            return;
        }
        creatingGroup.current = true;
        try { await createGroup(tempGroupName, Array.from(selectedMembers)); }
        catch { addToast('群聊创建失败，请重试', 'error'); return; }
        finally { creatingGroup.current = false; }
        setModalType('none');
        setTempGroupName('');
        setSelectedMembers(new Set());
        addToast('群聊已创建', 'success');
        if (inboxOrigin?.tool) closeApp();
    };

    const handleUpdateGroupInfo = async () => {
        if (!activeGroup) return;
        const updates = {
            name: tempGroupName || activeGroup.name,
            social,groupWallpaper:wallpaper,
            privateContextCap: tempPrivateContextCap,
            memberTimelineCap: tempMemberTimelineCap||undefined,
            topicArchiveThreshold: normalizeGroupTopicThreshold(tempTopicArchiveThreshold),
            replyMode: tempReplyMode,
            orchestrated: tempOrchestrated,
            npcs: finalizeGroupNpcs(tempNpcs, activeGroup.npcs, reservedGroupNpcNames(
                characters.filter(c => activeGroup.members.includes(c.id)), userProfile.name,
            )).npcs,
            translationEnabled: tempTranslationEnabled,
            voiceEnabled: tempVoiceEnabled,
            humanStyleEnabled: tempHumanStyleEnabled,
            memberBubbleIndependent: tempMemberBubbleIndependent,
            chatAvatarMode: tempAvatarMode === 'inherit' ? undefined : tempAvatarMode,
            // 空串 = 默认紫，存 undefined 保持向后兼容语义
            userBubbleThemeId: tempUserBubbleThemeId || undefined,
        };
        // 走 context 的 updateGroup：同步内存 groups + DB，避免退出后读回旧值
        if(savingGroup)return;
        setSavingGroup(true);
        try {
          if(social.cloud||activeGroup.social?.cloudRevision){
            const {configureCloud}=await import('../utils/groupChat/cloudClient');
            updates.social=await configureCloud(activeGroup,{...activeGroup,...updates},{characters,userProfile,apiPresets,apiConfig});
          }
          await updateGroup(activeGroup.id, updates);
        }catch(e){addToast(e instanceof Error?e.message:'群设置保存失败','error');return}
        finally{setSavingGroup(false)}
        saveChatInputPreferences(settingsInputPreferences);
        setInputPreferences(settingsInputPreferences);
        if (pageRef.current.id !== activeGroup.id) return;
        setActiveGroup(current => current && current.id === activeGroup.id ? { ...current, ...updates } : current);
        setModalType('none');
        addToast('群信息已更新', 'success');
    };

    const handleGroupAvatarUpload = async (blob: Blob) => {
        if (!activeGroup) return;
        const base64 = await blobToDataUrl(blob);
        if (pageRef.current.id !== activeGroup.id) throw new Error('当前群聊已切换，请重新选择头像');
        const avatar = base64;
        await updateGroup(activeGroup.id, { avatar });
        setActiveGroup(current => current && current.id === activeGroup.id ? { ...current, avatar } : current);
        addToast('群头像已修改', 'success');
    };
    const cropPicker = useCropPicker('群头像', handleGroupAvatarUpload, { target: activeGroup?.id });

    const toggleMemberSelection = (id: string) => {
        const next = new Set(selectedMembers);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedMembers(next);
    };

    const handleDeleteGroup = async (id: string) => {
        const targetGroup = groups.find(g => g.id === id);
        if (isGroupReplyActive(id) || topicArchiveLockRef.current) {
            addToast('请等本轮群聊或话题整理结束后再解散', 'info');
            return;
        }
        if (!targetGroup || !await confirmGroupAction('解散群聊「' + targetGroup.name + '」？',
            '解散后无法再打开本群，群记忆和成员私聊中关联的话题盒卡片会被清除。此操作不可撤销。', '解散群聊')) return;
        if(targetGroup.social?.cloudRevision){
          try{await (await import('../utils/groupChat/cloudClient')).stopCloud(targetGroup);}
          catch{addToast('云端任务未能停止，请联网后重试','error');return}
        }
        if (isGroupReplyActive(id) || topicArchiveLockRef.current) {
            addToast('请等本轮群聊或话题整理结束后再解散', 'info');
            return;
        }
        autoReply.cancel();
        // 清理旧版本可能留下的群记忆副本，以及公共话题盒投递到成员私聊的卡片。
        try {
            const result = await deleteGroupMemoriesByGroupId(id);
            if (result.deleted > 0) {
                console.log(`🗑️ [GroupChat] 解散群同时清理群记忆 ${result.deleted} 条`);
            }
        } catch (err) {
            console.warn('🗑️ [GroupChat] 清理群记忆失败（不影响解散）:', err);
        }
        if (targetGroup) {
            // 扫全部角色而非只扫当前成员：已经退群的人也可能留有早期成盒卡片。
            await Promise.all(characters.map(async ({ id: memberId }) => {
                const msgs = await DB.getMessagesByCharId(memberId, true);
                const ids = msgs.filter(m => m.type === 'group_topic_card' && m.metadata?.groupTopicBox?.groupId === id).map(m => m.id);
                if (ids.length) await DB.deleteMessages(ids);
            }));
        }
        await deleteGroup(id);
        if (pageRef.current.id === id) {
            setModalType('none');
            setActiveGroup(null);
            setView('list');
        }
        addToast('群聊已解散', 'success');
    };

    const handleClearHistory = async () => {
        if (!activeGroup) return;

        // Fetch ALL messages from DB, not just the loaded subset
        const allGroupMsgs = await DB.getGroupMessages(activeGroup.id);

        const msgsToDelete = preserveContext ? allGroupMsgs.slice(0, -10) : allGroupMsgs;

        if (msgsToDelete.length === 0) {
            addToast('消息太少，无需清理', 'info');
            return;
        }

        if (!await confirmGroupAction('清空群聊「' + activeGroup.name + '」？',
            '将永久删除 ' + msgsToDelete.length + ' 条群消息' + (preserveContext ? '，保留最近 10 条。' : '。'), '确认清空')) return;
        autoReply.cancel();
        await DB.deleteMessages(msgsToDelete.map(m => m.id));
        groupVoice.discardVoice(msgsToDelete.map(m=>m.id));

        // 群里说过的话会进每个成员私聊 fire_pack 的【群聊背景】块，所以清空群聊之后，
        // 成员在云端那份快照里还带着这段刚被删掉的群聊。这条路以前一次打脏都没有，
        // 用 invalidate 是因为没有待触发任务的成员轮不到重传，普通打脏会被门丢掉。
        markGroupMembersDirty(activeGroup.members || [], 'invalidate');

        if (pageRef.current.id !== activeGroup.id) return;
        setReplyTarget(null);
        await refreshMessages(activeGroup.id, true);
        if (pageRef.current.id !== activeGroup.id) return;
        addToast(`已清理 ${msgsToDelete.length} 条记录${preserveContext ? ' (保留最近10条)' : ''}`, 'success');
        trackEvent('清空群聊记录', { preserve: preserveContext ? 'on' : 'off' });
        setModalType('none');
    };

    // --- Logic: Group Summary & Distribution ---

    const handleVideoSelect=async(file:File)=>{
        if(!activeGroup||videoRunRef.current||isTyping)return;
        const owner=activeGroup.id,run=new AbortController();videoRunRef.current=run;
        const finish=autoReply.beginSend(owner);setShowPanel('none');setVideoProgress({done:0,total:2});
        try{const {selectedVideoApi}=await import('../utils/videoUnderstanding');if(!selectedVideoApi(apiConfig))throw Error('请先在设置 → API 配置 → 视频理解中保存视频 API');const {prepareRealMedia}=await import('../features/experience/media');const message=await prepareRealMedia(file,false,{group:true,apiConfig,signal:run.signal,onProgress:(done,total)=>{if(!run.signal.aborted)setVideoProgress({done,total});}});
            if(!run.signal.aborted&&videoOwnerRef.current===owner)await handleSendMessage(message.content,'text',message.metadata);
        }catch(error){if(!run.signal.aborted)addToast(error instanceof Error?error.message:'视频处理失败','error');}
        finally{if(videoRunRef.current===run){videoRunRef.current=null;setVideoProgress(null);}finish(false);}
    };

    // --- Logic: Messaging ---

    const handleSendMessage = async (content: string, type: MessageType = 'text', metadata?: any) => {
        if(historyWindow.isOpen()) backToCurrent();
        if (!activeGroup) return;
        if (type === 'text' && !content.trim()) return;
        // Video descriptions also travel as text, but don't own the composer.
        const fromDraft = type === 'text' && metadata === undefined;
        if (fromDraft && textSends.current.has(activeGroup.id)) return;
        const sendStart = performance.now();
        let appendedPage: object | undefined;
        const finishSend = autoReply.beginSend(activeGroup.id);
        let sent = false;
        if (fromDraft) {
            textSends.current.add(activeGroup.id);
            setInput(current => current === content ? '' : current);
        }
        try {
            // 借用户"发送"手势解锁音频上下文（移动端自动播放策略），稍后 AI 回复时提示音才响得了
            unlockWhiteboxAudio();
        
            const newMessage: any = {
                charId: 'user',
                groupId: activeGroup.id,
                role: 'user' as const,
                type,
                content,
                metadata
            };

            if(fromDraft){
                const targets=mentions(content,characters.filter(c=>activeGroup.members.includes(c.id))).filter(c=>!mentionedIds.current.has(groupAlias(c))||mentionedIds.current.get(groupAlias(c))===c.id);
                if(targets.length)newMessage.metadata={groupMentionIds:targets.map(c=>c.id)};
            }
            // 引用回复：落快照（对齐私聊 Chat.tsx 的做法），发完清空。
            // 图片 / 表情走占位符，不把 blobref 令牌原样存进快照。
            if (replyTarget) {
                newMessage.replyTo = {
                    id: replyTarget.id,
                    content: buildReplySnapshotContent(replyTarget),
                    name: replyTarget.role === 'user'
                        ? '我'
                        : (characters.find(c => c.id === replyTarget.charId)?.name || '成员'),
                };
                setReplyTarget(null);
            }

            try {
                const owner = pageRef.current;
                if (fromDraft) newMessage.timestamp = Date.now();
                const id = fromDraft ? await timedGroup('保存文字', () => DB.saveMessage(newMessage)) : await DB.saveMessage(newMessage);
                if (fromDraft && pageRef.current === owner && owner.id === activeGroup.id) {
                    mentionedIds.current.clear();
                    // Only committed rows. Invalidate an older read before it can erase this send.
                    if (owner.ready) appendedPage = owner;
                    owner.request++;
                    const limit = owner.limit;
                    setMessages(previous => appendSavedGroupText(previous, { ...newMessage, id }, limit));
                    setTotalMsgCount(n => n + 1);
                }
            } catch (error) {
                if (replyTarget && pageRef.current.id === activeGroup.id) setReplyTarget(current => current ?? replyTarget);
                if (!fromDraft) throw error;
                console.warn('[GroupChat] 发送写库失败', error);
                setInput(current => current || content);
                roundToast('发送失败，请重试', 'error');
                return;
            }
            sent = true;
            markGroupMembersDirty(activeGroup.members, 'refresh', fromDraft);
            // Skip only an up-to-date originating page. Interrupted reads and
            // remounted pages still need the canonical window.
            if (fromDraft) groupFrame('发送到下一帧', sendStart);
            await notifyGroupMessagesSaved(activeGroup.id, appendedPage);

            // Close panels
            if (pageRef.current.id === activeGroup.id && type !== 'text' && !inputPreferences.autoReply) {
                setShowPanel('none');
            }
        } finally {
            if (fromDraft) textSends.current.delete(activeGroup.id);
            finishSend(sent && ['text', 'emoji'].includes(type));
        }
    };

    const handleImageFile = async (file: File, original = false) => {
        if (!activeGroup) return;
        const finishImage = autoReply.beginPhoto(activeGroup.id);
        try {
            const token = await prepareChatPhoto(file, original, true);
            await handleSendMessage(token, 'image');
            if (await claimLargeImageRoundNotice([...messages, {role:'user', type:'image', content:token}])) {
                addToast(String(LARGE_IMAGE_ROUND_NOTICE.message), 'info');
            }
        } catch (err) {
            addToast('图片发送失败', 'error');
        } finally {
            finishImage();
        }
    };

    // --- Logic: 红包 2.0 ---

    const nameOf = useCallback(
        (id: string) => (id === 'user' ? userProfile.name : (characters.find(c => c.id === id)?.name || activeGroup?.npcs?.find(n => n.id === id)?.name || '成员')),
        [characters, userProfile.name, activeGroup?.npcs],
    );

    const handleSendPacket = () => {
        if (!activeGroup) return;
        const total = parseFloat(transferAmount);
        if (!Number.isFinite(total) || total <= 0) { addToast('请输入有效金额', 'error'); return; }
        let meta: GroupPacketMeta;
        if (packetTab === 'lucky') {
            const shares = parseInt(packetShares, 10);
            if (!Number.isFinite(shares) || shares < 1) { addToast('份数至少 1 份', 'error'); return; }
            if (total / shares < 0.01) { addToast('每份至少 0.01，份数太多啦', 'error'); return; }
            meta = makePacketMeta({ packetType: 'lucky', totalAmount: total, shares, note: packetNote, now: Date.now() });
        } else {
            if (!packetTargetId) { addToast('选一位成员作为专属红包对象', 'error'); return; }
            meta = makePacketMeta({ packetType: 'direct', totalAmount: total, targetId: packetTargetId, note: packetNote, now: Date.now() });
        }
        handleSendMessage('[红包]', 'transfer', meta);
        setModalType('none');
        setTransferAmount('');
        setPacketNote('');
    };

    const openPacketDetail = useCallback((msg: Message) => {
        setSelectedPacketId(msg.id);
        setModalType('packet-detail');
    }, []);

    // 应用内预览，避免移动浏览器打开 blob 新页时白屏或被拦截。
    const [previewImage, setPreviewImage] = useState<{images: ViewerImage[]; initial:number} | null>(null);

    const handleGroupImageClick = useCallback((message: Message) => {
        const photos = visibleRows.current.filter(m => m.type === 'image' && m.content && !readRealMedia(m.metadata?.realMedia));
        const initial = photos.findIndex(m => m.id === message.id);
        const images = (initial < 0 ? [message] : photos).map(m => ({ sources: [m.content], originalFile: true, name: '群聊图片' }));
        setPreviewImage({ images, initial: Math.max(initial, 0) });
    }, []);
    const handleGroupReply = useCallback((target: Message) => { setReplyTarget(target); trackEvent('引用回复一条群消息'); }, []);

    // 用户抢/收/退：updater 内重跑状态机（以库内最新 claims 判重，防与 AI 派发并发双写）
    const handleUserPacketAction = async (msg: Message, action: 'claim' | 'return') => {
        if (!activeGroup) return;
        const now = Date.now();
        let outcome = { ok: false, reason: 'not_pending' } as ClaimResult;
        try {
            await DB.updateMessageMetadata(msg.id, prev => {
                outcome = claimPacket(prev as GroupPacketMeta, 'user', now, action);
                return outcome.ok ? outcome.meta : prev;
            });
        } catch { /* 消息被删——按失败处理 */ }
        if (!outcome.ok) {
            const reasonText: Record<string, string> = {
                expired: '红包已过期',
                already_claimed: '你已经抢过这个红包了',
                sold_out: '手慢了，红包已被领完',
                not_target: '这个红包不是发给你的',
                not_pending: '红包已经被处理过了',
            };
            addToast(reasonText[outcome.reason] || '操作失败', 'info');
        } else {
            const senderName = msg.role === 'user' ? userProfile.name : nameOf(msg.charId);
            const receipt: PacketReceiptMeta = {
                packetReceipt: outcome.action,
                ref: msg.id,
                amount: outcome.action === 'claimed' ? outcome.amount : undefined,
                claimantName: userProfile.name,
                senderName,
            };
            await DB.saveMessage({
                charId: 'user',
                groupId: activeGroup.id,
                role: 'user',
                type: 'transfer',
                content: outcome.action === 'claimed' ? '[领取红包]' : '[退回红包]',
                metadata: receipt,
            });
            addToast(outcome.action === 'claimed' ? `你抢到了 ¥${outcome.amount}` : '已退回红包', 'success');
            trackEvent('领取或退回群红包', { action });
        }
        await refreshMessages(activeGroup.id);
        markGroupMembersDirty(activeGroup.members);
    };

    // --- Logic: 气泡体系 ---
    // 保留完整 ChatTheme：群聊不再只摘基础色值，气泡工坊 customCss 也一起复用。
    const userBubbleTheme = useMemo<ChatTheme>(() => (
        activeGroup?.userBubbleThemeId
            ? resolveChatTheme(activeGroup.userBubbleThemeId, customThemes, PRESET_THEMES)
            : PRESET_THEME_GROUP
    ), [activeGroup?.userBubbleThemeId, customThemes]);

    const memberBubbleThemes = useMemo(() => {
        const map = new Map<string, ChatTheme>();
        if (activeGroup?.memberBubbleIndependent) {
            for (const mid of activeGroup.members) {
                const c = characters.find(ch => ch.id === mid);
                map.set(mid, resolveChatTheme(c?.bubbleStyle, customThemes, PRESET_THEMES));
            }
        }
        return map;
    }, [activeGroup?.memberBubbleIndependent, activeGroup?.members, characters, customThemes]);

    const memberThemeScopeClasses = useMemo(() => {
        const map = new Map<string, string>();
        activeGroup?.members.forEach((mid, index) => map.set(mid, `sully-group-member-theme-${index}`));
        return map;
    }, [activeGroup?.members]);

    const groupBubbleCustomCss = useMemo(() => {
        const chunks: string[] = [];
        if (userBubbleTheme.customCss) {
            chunks.push(scopeBubbleThemeCss(userBubbleTheme.customCss, '.sully-group-user-theme'));
        }
        memberBubbleThemes.forEach((theme, mid) => {
            const scopeClass = memberThemeScopeClasses.get(mid);
            if (theme.customCss && scopeClass) {
                chunks.push(scopeBubbleThemeCss(theme.customCss, `.${scopeClass}`));
            }
        });
        return chunks.filter(Boolean).join('\n');
    }, [userBubbleTheme.customCss, memberBubbleThemes, memberThemeScopeClasses]);

    const animatedDecorations = useMemo(() => hasDecorationMotion(
        osTheme.chatChromeCustomCss, activeGroup?.chromeCustomCss, groupBubbleCustomCss,
    ), [osTheme.chatChromeCustomCss, activeGroup?.chromeCustomCss, groupBubbleCustomCss]);
    useChatDecorationViewport(scrollRef, activeGroup?.id, view === 'chat' && animatedDecorations);
    const tail = useRef<{ group?: string; id?: number }>();
    useLayoutEffect(() => {
        const list = scrollRef.current;
        if (!list) { tail.current = undefined; return; }
        const last = messages.at(-1);
        const previous = tail.current;
        tail.current = { group: activeGroup?.id, id: last?.id };
        if (selectionMode || !last || historyWindow.isOpen()) return;
        if (!previous || previous.group !== activeGroup?.id || previous.id !== last.id) {
            if(unreadEntry.current){
                const first=messages.slice(-unreadEntry.current)[0];
                unreadEntry.current=0;
                const el=list.querySelector<HTMLElement>('[data-group-message-id="'+first?.id+'"]');
                if(el){list.scrollTop+=el.getBoundingClientRect().top-list.getBoundingClientRect().top-32;return;}
            }
            if(!previous?.id||pinned.current||last.role==='user')list.scrollTop=list.scrollHeight;
        }
    }, [messages, activeGroup?.id, selectionMode, view]);
    useLayoutEffect(() => {
        const list = scrollRef.current;
        if (!historyWindow.isOpen() && isTyping && list && !selectionMode && list.scrollHeight - list.clientHeight - list.scrollTop <= 96) {
            list.scrollTop = list.scrollHeight;
        }
    }, [isTyping, selectionMode]);
    useLayoutEffect(() => {
        const list = scrollRef.current;
        if (!historyWindow.isOpen() && list && preview && followPreview.current && !selectionMode) list.scrollTop = list.scrollHeight;
    }, [preview, selectionMode]);
    useChatViewportAnchor(scrollRef, activeGroup?.id, view === 'chat' && !selectionMode);

    // 表情面板按分类过滤（对齐私聊 ChatInputArea 的行为）
    const filteredEmojis = useMemo(() => emojis.filter(e => {
        if (activeEmojiCategory === 'default') return !e.categoryId || e.categoryId === 'default';
        return e.categoryId === activeEmojiCategory;
    }), [emojis, activeEmojiCategory]);

    const loadTopicBoxStats = async (group: GroupProfile) => {
        try {
            const {pendingCount} = await readGroupTopicWindow(await openDB(), group.id, group.archivedThroughMessageId || 0, 'count');
            setTopicPendingCount(pendingCount);
        } catch {
            setTopicPendingCount(0);
        }
    };

    const openGroupSettings = () => {
        setSettingsInputPreferences(loadChatInputPreferences());
        setSocial(activeGroup?.social||{});setWallpaper(activeGroup?.groupWallpaper);
        setTempGroupName(activeGroup?.name || '');
        setTempPrivateContextCap(activeGroup?.privateContextCap ?? 100);
        setTempMemberTimelineCap(activeGroup?.memberTimelineCap ?? 0);
        setTempTopicArchiveThreshold(String(normalizeGroupTopicThreshold(activeGroup?.topicArchiveThreshold)));
        setTempNpcs(activeGroup?.npcs || []);
        setTempOrchestrated(activeGroup?.orchestrated === true);
        setTempReplyMode(activeGroup?.replyMode ?? 'director');
        setTempTranslationEnabled(activeGroup?.translationEnabled === true);
        setTempVoiceEnabled(activeGroup?.voiceEnabled === true);
        setTempHumanStyleEnabled(usesGroupHumanStyle(activeGroup));
        setTempMemberBubbleIndependent(activeGroup?.memberBubbleIndependent ?? false);
        setTempAvatarMode(activeGroup?.chatAvatarMode ?? 'inherit');
        setTempUserBubbleThemeId(activeGroup?.userBubbleThemeId ?? '');
        setTopicPendingCount(0);
        setGroupPage('');setModalType('settings');
        setShowPanel('none');
        trackEvent('打开群设置面板');
    };

    // ChatInputArea 的面板动作：群聊只处理表情发送/分类切换，
    // 表情包管理（导入/改名/删除/建分类）引导去私聊做——那套 Modal 全在 ChatModals 里
    const [recordManagerOpen, setRecordManagerOpen] = useState(false);
    const handlePanelAction = (type: string, payload?: any) => {
        switch (type) {
            case 'html-mode-settings': setTempHtmlPrompt(activeGroup?.htmlModeCustomPrompt || ''); setModalType('html-prompt'); setShowPanel('none'); break;
            case 'voice-close':if(!busyVoice)setMedia(undefined);break;
            case 'voice-input':if(!busyVoice){setShowPanel('none');setMedia(old=>old==='voice'?undefined:'voice');}break;
            case 'virtual-media':setMedia('visual');setShowPanel('none');break;
            case 'export-chat': setShowPanel('none'); setRecordManagerOpen(true); break;
            case 'send-emoji':
                handleSendMessage(payload.url, 'emoji');
                break;
            case 'select-category':
                setActiveEmojiCategory(payload);
                break;
            case 'emoji-import':
            case 'emoji-options':
            case 'category-options':
            case 'add-category':
            case 'delete-emoji-req':
                addToast('请在私聊的表情面板里管理表情包', 'info');
                break;
            default:
                break;
        }
    };

    // --- Logic: Group AI Generation (Director / Round-Robin) ---

    // 两种模式共用：系统头（群名/时间/共享场景）。
    // 共享场景块（用户档案 + 共有世界书 + 共有 worldview）——每个角色都"看见"的
    // 舞台只描述一次，避免按成员数 N 倍复制；角色的人设/印象/记忆仍保持完整。
    const buildGroupSystemHeader = (currentMsgs: Message[], groupMembers: CharacterProfile[]) => {
        const lastMsg = currentMsgs[currentMsgs.length - 1];
        const timeGapInfo = lastMsg ? getTimeGapHint(lastMsg.timestamp) : "这是群聊的第一条消息。";
        // 带上完整日期（年月日 + 星期），只给 HH:MM 时角色感知不到"过了几天"——
        // 这正是"很久以后还无缝续上旧话题"的一个来源。virtualTime 只有时分，日期取真实当天。
        const nowDate = new Date();
        const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        const currentTimeStr = `${nowDate.getFullYear()}年${nowDate.getMonth() + 1}月${nowDate.getDate()}日 ${weekNames[nowDate.getDay()]} ${virtualTime.hours.toString().padStart(2, '0')}:${virtualTime.minutes.toString().padStart(2, '0')}`;
        const liveMsgs = currentMsgs.filter(m => m.id > (activeGroup?.archivedThroughMessageId || 0));
        const sharedScene = ContextBuilder.buildGroupSharedScene(groupMembers.map(member => ({ ...member, mountedWorldbooks: [] })), userProfile, liveMsgs, 'group.groupChat');

        const header = `【系统：群聊模拟器配置】
当前群名: "${activeGroup?.name}"
${groupInteraction}
${groupRoster(groupMembers)}
当前系统时间: ${currentTimeStr}
时间流逝感知: ${timeGapInfo}

${sharedScene.text}${activeGroup ? buildGroupTopicContext(activeGroup) : ''}`;
        return { header, sharedScene };
    };

    // 两种模式共用：单个成员的角色档案块（记忆宫殿注入 + 私聊/群聊合并时间线）
    const buildMemberBlock = async (member: CharacterProfile,
        currentMsgs: Message[],
        sharedScene: ReturnType<typeof ContextBuilder.buildGroupSharedScene>,
        library: typeof emojis,
    ): Promise<string> => {
        if(!activeGroup)return "";
        const liveGroupMsgs = currentMsgs.filter(m => m.id > (activeGroup.archivedThroughMessageId || 0));
        const single = activeGroup.replyMode==='roundRobin';
        const {member: profile,priv: privateMsgs} = await localMember(member,activeGroup,liveGroupMsgs,characters,userProfile.name,single);
        // 角色块：跳过共享场景已包含的部分（用户档案 / 共有 worldview / 共有世界书）
        const humanStyle = usesGroupHumanStyle(activeGroup);
        const coreContext = (await ContextBuilder.buildCoreContext({ ...profile, ...(!humanStyle && !member.systemPrompt ? { systemPrompt: '遵循自身身份、性格与已有设定。' } : {}) }, userProfile, true, undefined, {
            skipUserProfile: true,
            skipRelationships: true,
            skipWorldview: sharedScene.worldviewIsShared,
            skipWorldbookIds: sharedScene.sharedWorldbookIds,
            headerOverride: `[Group Member Profile: ${member.name}]`,
        // conversational：群聊同样是用户正在说话的场合（见 buildTimeAwarenessBlock）
        }, { worldbookScene: 'group.groupChat', worldbookMessages: liveGroupMsgs, conversational: true, includeUserClock: true }));
        // Get private gap string
        const privateGapInfo = canReadPrivate(activeGroup,member.id) ? await getPrivateTimeGap(member.id) : '未开放';
        const memberTimeline = buildMemberTimeline({
            single,
            privateMsgs,
            groupMsgs: [],
            cap: Math.max(privateMsgs.length,1),
            resolveSpeaker: (m) => m.charId === member.id
                ? '我'
                : (characters.find(c => c.id === m.charId)?.name || '未知成员'),
            stickerName: url => stickerNameFromUrl(library, url),
        });

        // Construct Detailed Profile Wrapper
        // CRITICAL FIX: Emphasize Private Context logic
        return `
<<< 角色档案 START: ${member.name} (ID: ${member.id}) >>>
${coreContext}

[仅 ${member.name} 知情的私下背景，上次私聊：${privateGapInfo}]
${memberTimeline || '(暂无互动记录)'}
延续已有关系。私下近况不代替群内话题，也不要把其他成员的私人经历当成自己的见闻。
<<< 角色档案 END >>>
`;
    };

    // [[QUOTE: 片段]] 解析：从新到旧找 content 包含片段的文本消息，
    // 找不到返回 undefined（dispatch 会静默剥除标记，不丢正文）
    const resolveQuote = (snippet: string, msgs: Message[]) => {
        if (!snippet) return undefined;
        for (let i = msgs.length - 1; i >= 0; i--) {
            const m = msgs[i];
            if (m.type && m.type !== 'text') continue;
            const c = typeof m.content === 'string' ? m.content : '';
            if (c && (c.includes(snippet) || snippet.includes(c))) {
                return {
                    id: m.id,
                    content: c,
                    name: m.role === 'user'
                        ? userProfile.name
                        : (characters.find(ch => ch.id === m.charId)?.name || '成员'),
                };
            }
        }
        return undefined;
    };

    // 附图时 user 消息走结构化 content（text + image_url），否则纯文本，
    // 避免对不支持多模态字段的端点产生兼容问题
    const buildUserMessageContent = (prompt: string, history: GroupHistoryBlock): any =>
        history.attachedImages.length > 0
            ? [
                { type: 'text', text: prompt },
                ...history.attachedImages.map(img => ({ type: 'image_url', image_url: { url: img.url } })),
              ]
            : prompt;

    /** 群公共话题盒：每群只调用一次总结 API，不再按开启记忆宫殿的成员分别复制。 */
    const createNextGroupTopicBox = async (force: boolean = false): Promise<boolean> => {
        const llm=route('summary');
        if(!isRunnableAuxiliaryApi(llm)){if(force)addToast('群聊总结预设不可用，请检查 API','error');return false;}
        if (!activeGroup || topicArchiveLockRef.current) return false;
        const groupForArchive = activeGroup;
        topicArchiveLockRef.current = true;
        if (force) setIsSummarizing(true);
        try {
            const {pendingCount, batch: batchPlan} = await readGroupTopicWindow(
                await openDB(), groupForArchive.id, groupForArchive.archivedThroughMessageId || 0,
                force ? 'manual' : 'auto', groupForArchive.topicArchiveThreshold,
            );
            setTopicPendingCount(pendingCount);
            if (!batchPlan) {
                if (force) addToast(`最近 ${GROUP_TOPIC_HOT_ZONE} 条会保留原文；热区以前暂无可整理记录`, 'info');
                return false;
            }
            setGroupPalaceStatus(`正在把 ${batchPlan.messages.length} 条旧群聊整理成公共话题盒…`);
            setSummaryProgress(`正在整理 ${batchPlan.messages.length} 条旧群聊…`);
            const prompt = (await loadGroupRelationshipContext(groupForArchive.members,{sharedOnly:true}))+'\n只总结群内真实发言，不把关系背景写成新发生的事。\n'+buildGroupTopicPrompt(groupForArchive, batchPlan.messages, charactersRef.current, userProfile.name);
            const response = await fetch(`${llm.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${llm.apiKey || 'sk-none'}` },
                body: JSON.stringify({ model: llm.model, messages: [{ role: 'user', content: prompt }], temperature: 0.3, max_tokens: taskMaxTokens(llm, MIN_FIXED_OUTPUT_TOKENS) }),
                __sullyMeta: { appId: 'groupchat', appName: '群聊', purpose: '群话题归档总结' },
            } as RequestInit);
            if (!response.ok) throw new Error(`API 返回 ${response.status}`);
            const data = await safeResponseJson(response);
            if (isOutputLimitReason(readFinishReason(data))) throw new Error(outputLimitIncompleteMessage());
            const parsed = parseGroupTopicBox(data.choices?.[0]?.message?.content || '');
            if (!parsed) throw new Error('总结格式无法解析');

            const box = makeGroupTopicBox(groupForArchive, batchPlan.messages, parsed.title, parsed.summary);
            const updatedGroup: GroupProfile = {
                ...groupForArchive,
                topicBoxes: [...(groupForArchive.topicBoxes || []), box],
                archivedThroughMessageId: box.sourceEndMessageId,
            };
            await updateGroup(groupForArchive.id, {
                topicBoxes: updatedGroup.topicBoxes,
                archivedThroughMessageId: updatedGroup.archivedThroughMessageId,
            });
            setActiveGroup(current => current && current.id === updatedGroup.id ? {
                ...current, topicBoxes: updatedGroup.topicBoxes, archivedThroughMessageId: updatedGroup.archivedThroughMessageId,
            } : current);

            // 成盒时给所有当前成员一张私聊卡。正文可被私聊上下文/归档正常解析；
            // metadata 保留引用，后续编辑/删除公共盒时同步这些卡片。
            await Promise.all(groupForArchive.members.map(memberId => DB.saveMessage({
                charId: memberId,
                role: 'system',
                type: 'group_topic_card',
                content: `[群聊公共话题盒：${groupForArchive.name}｜${box.title}]\n${groupTopicSummaryText(box)}`,
                metadata: { groupTopicBox: { ...box, groupName: groupForArchive.name } },
            })));
            // 话题盒卡片是直接写进成员私聊历史的，也就是 fire_pack 转写的直接来源
            markGroupMembersDirty(groupForArchive.members);
            const remaining = Math.max(0, pendingCount - batchPlan.messages.length);
            setTopicPendingCount(remaining);
            addToast(`「${box.title}」已成盒，并送达 ${groupForArchive.members.length} 位成员私聊`, 'success');
            return true;
        } catch (err: any) {
            console.warn('[GroupChat] 公共话题盒整理失败:', err);
            if (force) addToast(`话题盒整理失败：${err.message || err}`, 'error');
            return false;
        } finally {
            topicArchiveLockRef.current = false;
            setGroupPalaceStatus('');
            setSummaryProgress('');
            if (force) setIsSummarizing(false);
        }
    };

    const runGroupTopicArchive = () => {
        if ((activeGroup?.topicArchiveMode || 'auto') !== 'auto') return;
        void createNextGroupTopicBox(false);
    };

    const saveTopicBoxEdit = async (boxId: string) => {
        if (!activeGroup || !topicTitleDraft.trim() || !topicSummaryDraft.trim()) return;
        const now = Date.now();
        const nextBoxes = (activeGroup.topicBoxes || []).map(box => box.id === boxId
            ? { ...box, title: topicTitleDraft.trim(), summary: topicSummaryDraft.trim(), updatedAt: now }
            : box);
        await updateGroup(activeGroup.id, { topicBoxes: nextBoxes });
        setActiveGroup(current => current && current.id === activeGroup.id ? { ...current, topicBoxes: nextBoxes } : current);
        const edited = nextBoxes.find(box => box.id === boxId)!;
        const deliveredIds = (activeGroup.topicBoxes || []).find(box => box.id === boxId)?.deliveredMemberIds || activeGroup.members;
        await Promise.all(deliveredIds.map(async memberId => {
            const msgs = await DB.getMessagesByCharId(memberId, true);
            const cards = msgs.filter(m => m.type === 'group_topic_card' && m.metadata?.groupTopicBox?.id === boxId);
            await Promise.all(cards.map(async card => {
                await DB.updateMessage(card.id, `[群聊公共话题盒：${activeGroup.name}｜${edited.title}]\n${groupTopicSummaryText(edited)}`);
                await DB.updateMessageMetadata(card.id, prev => ({ ...(prev || {}), groupTopicBox: { ...edited, groupName: activeGroup.name } }));
            }));
        }));
        setEditingTopicBoxId(null);
        addToast('话题盒已更新，成员私聊卡片同步完成', 'success');
    };

    const deleteTopicBox = async (boxId: string) => {
        if (!activeGroup) return;
        if (!await confirmGroupAction('删除这个公共话题盒？', '成员私聊里同步的话题盒卡片也会一并移除。', '删除')) return;
        const nextBoxes = (activeGroup.topicBoxes || []).filter(box => box.id !== boxId);
        await updateGroup(activeGroup.id, { topicBoxes: nextBoxes });
        setActiveGroup(current => current && current.id === activeGroup.id ? { ...current, topicBoxes: nextBoxes } : current);
        const deliveredIds = (activeGroup.topicBoxes || []).find(box => box.id === boxId)?.deliveredMemberIds || activeGroup.members;
        await Promise.all(deliveredIds.map(async memberId => {
            const msgs = await DB.getMessagesByCharId(memberId, true);
            const ids = msgs.filter(m => m.type === 'group_topic_card' && m.metadata?.groupTopicBox?.id === boxId).map(m => m.id);
            if (ids.length) await DB.deleteMessages(ids);
        }));
        addToast('话题盒和成员私聊卡片已删除', 'success');
    };

    const triggerDirector = async (currentMsgs: Message[], abort: AbortController) => {
        const llm=route('director');

        if (!activeGroup) return;
        if (!isRunnableAuxiliaryApi(llm)) {
            roundToast('请检查群聊 API 预设或全局配置', 'error');
            return;
        }
        const page = pageRef.current;
        let fullText = '';
        const pace = groupBubblePace(abort.signal, bubbles => {
            if (pageRef.current !== page || page.id !== activeGroup.id) return;
            const list = scrollRef.current;
            followPreview.current = !!list && list.scrollHeight - list.clientHeight - list.scrollTop <= 96;
            setDirectorPreview(bubbles.length ? {groupId:activeGroup.id, bubbles} : null);
        });
        const pump = createCoalescedRunner(() => {
            if (!abort.signal.aborted && pageRef.current === page) {
                pace.preview(directorPreviewBubbles(fullText, activeGroup.members, true));
            }
        }, STREAM_PREVIEW_INTERVAL_MS);
        const discard = () => {
            pace.finish();
            pump.stop();
            if (pageRef.current === page) setDirectorPreview(prev => prev?.groupId === activeGroup.id ? null : prev);
        };
        abort.signal.addEventListener('abort', discard, { once: true });

        try {
            const { emojis, categories } = await loadStickers();
            if (abort.signal.aborted) return;
            // 1. Prepare Group Context
            const groupMembers = characters.filter(c => activeGroup.members.includes(c.id));
            const { header, sharedScene } = buildGroupSystemHeader(currentMsgs, groupMembers);

            const npcs = activeGroupNpcs(activeGroup);
            let context = header + buildDirectorNpcBlock(npcs);

            // 2. Inject Member Context (Strict Isolation via ContextBuilder)
            for (const member of groupMembers) {
                context += await buildMemberBlock(member, currentMsgs, sharedScene, emojis);
            }

            // 3. Group History + 导演任务指令（模板原文照搬进 utils/groupChat/prompts.ts）
            const liveHistoryMsgs = currentMsgs.filter(m => m.id > (activeGroup.archivedThroughMessageId || 0));
            const historyWindow = liveHistoryMsgs.slice(-contextLimit);
            const preparedHistory = await materializeVisionDescriptions(historyWindow, apiConfig.visionApi, {
                appId: 'groupchat',
                appName: '群聊',
                purpose: '识图',
            });
            const history = buildGroupHistoryBlock(
                preparedHistory,
                characters,
                emojis,
                userProfile.name,
                3,
                { npcs: activeGroup.npcs, useVisionDescriptions: apiConfig.visionApi?.enabled === true },
            );
            const emojiContextStr = buildEmojiContextStr(emojis, categories, activeGroup.members);
            // HTML 模块模式：群开关开启时追加提示词。导演模式输出的是 JSON 数组，
            // 额外强调 [html] 块写在角色 content 字符串内部且 HTML 属性用单引号，避免破坏外层 JSON
            const htmlPromptExt = activeGroup.htmlModeEnabled
                ? `\n\n【群聊 HTML 适配】[html]...[/html] 块要写在某个角色自己的 content 字符串内部；HTML 属性一律用单引号（如 <div style='...'>），避免双引号破坏外层 JSON。\n${buildHtmlPrompt(activeGroup.htmlModeCustomPrompt)}`
                : '';
            const outputMembers = groupMembers.flatMap(member => {
                const translation = groupTranslationConfig(activeGroup, member.id);
                const voice = isGroupVoiceActive(activeGroup, member);
                return translation || voice ? [{name: member.name, translation, ...(voice ? {voiceLang: member.chatVoiceLang || ''} : {})}] : [];
            });
            const format = buildDirectorOutputFormatPrompt(outputMembers, outputMembers.some(m=>m.voiceLang !== undefined) ? voiceActingGuide() : '');
            const prompt = `${context}\n\n${buildDirectorInstruction({ ...history, text: '（见下方独立消息历史）' }, emojiContextStr, usesGroupHumanStyle(activeGroup))}${htmlPromptExt}\n` + format + groupDialectRules(dialectSpeakers(activeGroup,groupMembers,apiConfig));

            const data = await completeGroupChatWithMcp({
                reasoningEffort: llm.reasoningEffort,
                url: `${llm.baseUrl.replace(/\/+$/, '')}/chat/completions`,
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${llm.apiKey || 'sk-none'}` },
                body: {
                    model: llm.model,
                    messages: await buildGroupRequestMessages(groupMembers, prompt, history),
                    temperature: llm.temperature ?? 0.9,
                    max_tokens: dialogueMaxTokens(llm)
                },
                groupId: activeGroup.id,
                userName: userProfile.name,
                signal: abort.signal,
                previewHooks: llm.stream ? {
                    onDelta: (_delta, text) => { fullText = text; pump.schedule(); },
                } : undefined,
                onStatus: setMcpStatus,
                meta: { appId: 'groupchat', appName: '群聊', purpose: '群聊导演回复' },
            });

            pump.flush();
            const shown = pace.finish();
            pump.stop();
            if (abort.signal.aborted) return;

            // Token 统计：从导演响应里读 usage（兼容 OpenAI 兼容接口的标准字段）
            if (data.usage?.total_tokens) {
                setTokenBreakdown({
                    prompt: data.usage.prompt_tokens || 0,
                    completion: data.usage.completion_tokens || 0,
                    total: data.usage.total_tokens,
                    msgCount: currentMsgs.length,
                    pass: 'director',
                });
            }

            // 严格 JSON → 逐对象抢救 → 按当前群成员姓名恢复掉格式的正文。
            // 时明确提示用户，不再"正在输入…"消失后什么都不发生
            const rawContent = data.choices?.[0]?.message?.content ?? '';
            if (isOutputLimitReason(readFinishReason(data))) {
                if (!String(rawContent).trim()) throw new Error(outputLimitIncompleteMessage());
            }
            noteView(activeGroup.id,groupMembers.map(m=>m.id),currentMsgs.at(-1)?.id||0);
            if(/^\s*\[\s*\]\s*$/.test(rawContent))return;
            const actions = parseDirectorActions(rawContent, [...groupMembers, ...npcs]).slice(0,30);
            if (actions.length && isTruncatedCompletionAtOutputLimit(data)) roundToast(outputLimitTruncatedNote(), 'info');
            if (actions.length === 0 && String(rawContent).trim()) {
                console.error('Director Parse Error', rawContent);
                roundToast(isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage() : 'AI 输出格式无法解析，请重试', 'error');
            }

            // Execute Actions（PRIVATE 侧信道/表情/气泡分段/打字延迟在 utils/groupChat/dispatch.ts）
            const spokeAt = Date.now();
            if (shown.length && pageRef.current === page && page.id === activeGroup.id) {
                const baseline = messagesRef.current.at(-1)?.id ?? 0;
                setDirectorPreview(prev => prev ? { ...prev, handoverAfterId: baseline } : prev);
            }
            await dispatchMemberActions(actions, {
                npcs,
                outputLimitTruncated: isTruncatedCompletionAtOutputLimit(data),
                beforeBubble: pace.beforeBubble,
                onMemberSpoke: async id => {
                    const speaker = characters.find(item => item.id === id);
                    if (speaker) await recordPrivateReadFromActivity(speaker, spokeAt);
                },
                groupId: activeGroup.id,
                memberIds: activeGroup.members,
                characters,
                emojis,
                categories,
                refresh: async () => { await notifyGroupMessagesSaved(activeGroup.id); pace.refreshed(); },
                addToast: roundToast,
                signal: abort.signal,
                resolveQuote: snippet => resolveQuote(snippet, currentMsgs),
                userName: userProfile.name,
                htmlMode: !!activeGroup.htmlModeEnabled,
            });

        } catch (e: any) {
            if (!abort.signal.aborted) {
                console.error(e);
                roundToast(`群聊生成失败: ${e.message || e}`, 'error');
            }
        } finally {
            abort.signal.removeEventListener('abort', discard);
            discard();
            setMcpStatus('');
            // 中途报错 / 用户点停也照打：已经落库的那几条同样进了成员的私聊背景
            markGroupMembersDirty(activeGroup.members);
            runGroupTopicArchive();
        }
    };

    // 轮询模式：按成员固定顺序逐个调用，后发言者能看到前面成员本轮刚说的话
    // （串号天然无解可能 → 天然解决），角色可输出 [[SKIP]] 本轮沉默。
    // 单成员失败只跳过该成员，不杀整轮。
    const triggerRoundRobin = async (currentMsgs: Message[], abort: AbortController) => {

        if (!activeGroup) return;

        const failed: string[] = [];
        let tokenPrompt = 0;
        let tokenCompletion = 0;

        try {
            const { emojis, categories } = await loadStickers();
            if (abort.signal.aborted) return;
            const groupMembers = characters.filter(c => activeGroup.members.includes(c.id));
            let roundMsgs = [...currentMsgs];

            const npcs = activeGroupNpcs(activeGroup);
            const drafts: MemberDraft[] = [];
            let publicHistory: NonNullable<GroupHistoryBlock['messages']> = [];
            const contexts = new Map<string, Awaited<ReturnType<typeof buildGroupRequestMessages>>>();
            const observed = new Set<string>();
            const pace = groupBubblePace(abort.signal, () => {});
            const deliver = async (actions: {charId:string;content:string}[], options: {outputLimitTruncated:boolean}) => {
                    const spokeAt = Date.now();
                    await dispatchMemberActions(actions, {
                        ...options, npcs, beforeBubble: pace.beforeBubble,
                        onMemberSpoke: async id => {
                            if (observed.has(id)) return;
                            observed.add(id);
                            const speaker = characters.find(item => item.id === id);
                            if (speaker) await recordPrivateReadFromActivity(speaker, spokeAt);
                        },
                        groupId: activeGroup.id,
                        memberIds: activeGroup.members,
                        characters,
                        emojis,
                        categories,
                        refresh: async () => { await notifyGroupMessagesSaved(activeGroup.id); pace.refreshed(); },
                        addToast: roundToast,
                        signal: abort.signal,
                        resolveQuote: snippet => resolveQuote(snippet, roundMsgs),
                        userName: userProfile.name,
                        htmlMode: !!activeGroup.htmlModeEnabled,
                    });

            };
            const priority = (m?:Message) => m?.metadata?.groupMentionIds?.length ? groupMembers.filter(c=>m.metadata?.groupMentionIds?.includes(c.id)) : mentions(m?.content||'',groupMembers);
            const first=priority(currentMsgs.at(-1));
            const candidates=groupMembers.filter(c=>!first.includes(c));
            if(!activeGroup.orchestrated)for(let i=candidates.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[candidates[i],candidates[j]]=[candidates[j],candidates[i]];}
            const queue=activeGroup.orchestrated?[...groupMembers]:[...first,...candidates.slice(0,Math.max(0,2+Math.floor(Math.random()*3)-first.length))];
            const attempts=new Map<string,number>();
            let turns=0;
            while (queue.length && turns++ < (activeGroup.orchestrated?groupMembers.length:6)) {
                const member=queue.shift()!;
                attempts.set(member.id,(attempts.get(member.id)||0)+1);
                if (abort.signal.aborted) break;
                try {
                    const dialogueApi = route('single',member);
                    if (!isRunnableAuxiliaryApi(dialogueApi)) throw new Error("请配置该角色或设置中的 API");
                    // 每位成员基于"此刻"的群历史构建上下文——包含本轮先发言成员的新消息
                    const { header, sharedScene } = buildGroupSystemHeader(roundMsgs, groupMembers);
                    const memberBlock = await buildMemberBlock(member, roundMsgs, sharedScene, emojis);
                    const liveRoundMsgs = roundMsgs.filter(m => m.id > (activeGroup.archivedThroughMessageId || 0));
                    const historyWindow = liveRoundMsgs.slice(-Math.min(80,contextLimit));
                    const preparedHistory = await materializeVisionDescriptions(historyWindow, apiConfig.visionApi, {
                        appId: 'groupchat',
                        appName: '群聊',
                        purpose: '识图',
                    });
                    const preparedById = new Map(preparedHistory.map(message => [message.id, message]));
                    // 轮询模式后续成员继续复用本轮刚写回的描述，不能每位成员各识图一次。
                    roundMsgs = roundMsgs.map(message => preparedById.get(message.id) || message);
                    const history = buildGroupHistoryBlock(
                        preparedHistory,
                        characters,
                        emojis,
                        userProfile.name,
                        3,
                        { npcs: activeGroup.npcs, useVisionDescriptions: apiConfig.visionApi?.enabled === true },
                    );
                    const emojiContextStr = buildEmojiContextStr(emojis, categories, activeGroup.members);
                    const htmlPromptExt = activeGroup.htmlModeEnabled
                        ? `\n\n${buildHtmlPrompt(activeGroup.htmlModeCustomPrompt)}`
                        : '';
                    const translationConfig = groupTranslationConfig(activeGroup, member.id);
                    const output = translationConfig ? buildChatOutputStylePrompt({charName:member.name, userName:userProfile.name, translationConfig}).prompt : '';
                    const voice = isGroupVoiceActive(activeGroup, member) ? buildChatVoicePrompt(member) + groupDialectRules(dialectSpeakers(activeGroup,[member],apiConfig)) : '';
                    const prompt = `${header}${memberBlock}\n\n${buildRoundRobinInstruction(member.name, { ...history, text: '（见下方独立消息历史）' }, emojiContextStr, usesGroupHumanStyle(activeGroup))}${htmlPromptExt}\n` + output + voice;

                    const instruction = activeGroup.orchestrated
                        ? buildGroupNpcRosterBlock(npcs) + '\n先独立拟稿。若想等别人说完再接话，可以只写 [[WAIT: 简短理由]]。'
                        : '';
                    const messages = await buildGroupRequestMessages([member], prompt + instruction, history);
                    if (activeGroup.orchestrated) {
                        publicHistory = history.messages || [];
                        contexts.set(member.id, messages);
                    }
                    const data = await completeGroupChatWithMcp({
                        reasoningEffort: dialogueApi.reasoningEffort,
                        url: `${dialogueApi.baseUrl.replace(/\/+$/, '')}/chat/completions`,
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${dialogueApi.apiKey || 'sk-none'}` },
                        body: {
                            model: dialogueApi.model,
                            messages,
                            temperature: dialogueApi.temperature ?? 0.9,
                            stream: dialogueApi.stream ?? false,
                            max_tokens: dialogueMaxTokens(dialogueApi)
                        },
                        groupId: activeGroup.id,
                        userName: userProfile.name,
                        signal: abort.signal,
                        onStatus: status => setMcpStatus(status ? `${member.name}：${status}` : ''),
                        meta: { appId: 'groupchat', appName: '群聊', charId: member.id, charName: member.name, purpose: '群聊角色发言' },
                    });

                    // Token 统计：整轮累加显示
                    if (data.usage?.total_tokens) {
                        tokenPrompt += data.usage.prompt_tokens || 0;
                        tokenCompletion += data.usage.completion_tokens || 0;
                        setTokenBreakdown({
                            prompt: tokenPrompt,
                            completion: tokenCompletion,
                            total: tokenPrompt + tokenCompletion,
                            msgCount: roundMsgs.length,
                            pass: 'round-robin',
                        });
                    }

                    if (isOutputLimitReason(readFinishReason(data))) {
                        if (!String(data.choices?.[0]?.message?.content ?? '').trim()) throw new Error(outputLimitIncompleteMessage());
                        roundToast(outputLimitTruncatedNote(), 'info');
                    }
                    noteView(activeGroup.id,[member.id],roundMsgs.at(-1)?.id||0);
                    const { skipped, content } = stripSkipMarker(String(data.choices?.[0]?.message?.content ?? ''), member.name);
                    if (activeGroup.orchestrated) {
                        drafts.push(parseMemberDraft({ charId:member.id, name:member.name, letter:draftLetter(drafts.length) },
                            {skipped, content}, isTruncatedCompletionAtOutputLimit(data)));
                        continue;
                    }
                    if (skipped) continue; // 本轮潜水

                    await deliver([{charId:member.id,content}], {outputLimitTruncated: isTruncatedCompletionAtOutputLimit(data)});

                    // 刷新滚动历史给下一位成员
                    const previousId=roundMsgs.at(-1)?.id||0;
                    roundMsgs = (await DB.getRecentGroupMessagesWithCount(activeGroup.id,Math.max(80,contextLimit))).messages;
                    const fresh=roundMsgs.filter(m=>m.id>previousId&&m.charId===member.id);
                    const targets=[...new Set(fresh.flatMap(priority))];
                    for(const target of targets.reverse()){
                        if(target.id===member.id||(attempts.get(target.id)||0)>=2)continue;
                        if(queue.includes(target))queue.splice(queue.indexOf(target),1);
                        queue.unshift(target);
                    }
                    if(!targets.length&&fresh.some(m=>/[？?]/.test(m.content))){
                        const lastSpeaker=roundMsgs.slice().reverse().find(m=>m.id<=previousId&&m.charId!==member.id);
                        const reply=groupMembers.find(c=>c.id===lastSpeaker?.charId);
                        if(reply&&!queue.includes(reply)&&(attempts.get(reply.id)||0)===1)queue.unshift(reply);
                    }

                    // 成员间随机间隔，增强真实感
                    if (!abort.signal.aborted) {
                        await new Promise(r => setTimeout(r, 300 + Math.random() * 300));
                    }
                } catch (e: any) {
                    if (e?.name === 'AbortError') break;
                    console.error(`[GroupChat] 轮询模式 ${member.name} 回复失败:`, e);
                    failed.push(member.name);
                }
            }

            if (drafts.length && !abort.signal.aborted) {
                const actions = await arrangeRound({
                    groupName:activeGroup.name, userName:userProfile.name, drafts, npcs,
                    history:publicHistory, signal:abort.signal, nameOf, notice:text => roundToast(text,'info'),
                    request: async (tail, id) => {
                        const member = groupMembers.find(c => c.id === id);
                        const api = member ? route('single',member) : route('arrange');
                        if(!member)tail=[{role:'user',content:await loadGroupRelationshipContext(groupMembers.map(m=>m.id), {performers:groupMembers})+'\n'+groupInteraction},...tail];
                        if (!isRunnableAuxiliaryApi(api)) throw Error('请配置 API');
                        const purpose = member ? '群聊点名补答' : '群聊编排';
                        setMcpStatus(member ? member.name + ' 正在补答' : '正在安排发言顺序');
                        const data = await safeFetchJson(api.baseUrl.replace(/\/+$/, '')+'/chat/completions',{
                            method:'POST', signal:abort.signal,
                            headers:{'Content-Type':'application/json', Authorization:'Bearer '+(api.apiKey || 'sk-none')},
                            body:JSON.stringify({model:api.model,stream:false,max_tokens:dialogueMaxTokens(api),
                                messages:member ? [...(contexts.get(member.id) || []), ...tail] : tail}),
                        },0,90000,{appId:'groupchat',appName:'群聊',charId:id,charName:member?.name,purpose});
                        tokenPrompt += data.usage?.prompt_tokens || 0;
                        tokenCompletion += data.usage?.completion_tokens || 0;
                        setTokenBreakdown({prompt:tokenPrompt,completion:tokenCompletion,total:tokenPrompt+tokenCompletion,
                            msgCount:roundMsgs.length,pass:'round-robin'});
                        if (isTruncatedCompletionAtOutputLimit(data)) throw Error(outputLimitIncompleteMessage());
                        return extractContent(data);
                    },
                });
                if (!abort.signal.aborted) {
                    for (const action of actions) {
                        if (abort.signal.aborted) break;
                        await deliver([action], {outputLimitTruncated: action.truncated === true});
                    }
                }
            }

            if (!abort.signal.aborted && failed.length > 0) {
                roundToast(`${failed.join('、')} 本轮回复失败（已跳过）`, 'error');
            }
        } finally {
            setMcpStatus('');
            // 同导演模式：跑到一半被打断也要打脏，已发言成员的话已经落库了
            markGroupMembersDirty(activeGroup.members);
            runGroupTopicArchive();
        }
    };

    // 触发入口：按群设置分发到导演/轮询，同步占位先于第一次读库。只有明确点击停止才打断已有回复。
    const triggerGroupAI = async (_msgs?: Message[], stopIfBusy = false) => {
        autoReply.cancel();
        unlockWhiteboxAudio();
        if (!activeGroup) return;
        const group = activeGroup;
        if (textSends.current.has(group.id) && !isGroupReplyActive(group.id)) {
            if (stopIfBusy) roundToast('消息正在发送，请稍后再点', 'info');
            return;
        }
        try {
            await runGroupRound(group.id, async abort => {
                const promptCap = Math.max(contextLimit, group.memberTimelineCap ?? DEFAULT_MEMBER_TIMELINE_CAP, GROUP_TOPIC_HOT_ZONE);
                const { messages: freshMsgs } = await timedGroup('回复读库', () => DB.getRecentGroupMessagesWithCount(group.id, promptCap), promptCap);
                if (abort.signal.aborted) return;
                if (group.replyMode === 'roundRobin') {
                    await triggerRoundRobin(freshMsgs, abort);
                } else {
                    await triggerDirector(freshMsgs, abort);
                }
            }, stopIfBusy, () => roundToast('已停止生成', 'info'));
        } catch (error) {
            console.warn('[GroupChat] 回复失败', error);
            roundToast('群聊回复失败，请重试', 'error');
        }
    };

    // --- Renderers ---

    const autoReply = useChatAutoReply({
        enabled: inputPreferences.autoReply,
        conversationId: activeGroup?.id || null,
        active: view === 'chat' && !!activeGroup,
        draft,
        blocked: !!media || busyVoice || showPanel !== 'none' || modalType !== 'none'
            || selectionMode || isSummarizing || !!cleanupGroup || confirming,
        generating: isTyping,
        onGenerate: () => { void triggerGroupAI(); },
    });

    const groupFineTuneCss = useMemo(() => {
        const ownWhitebox = (osTheme.chatAvatarLayoutManual || osTheme.chatTimestampLayoutManual) && stripWhiteboxSoundDirective(activeGroup?.chromeCustomCss).trim();
        return buildChatFineTuneCss(ownWhitebox ? {...osTheme, chatAvatarLayoutManual:false, chatTimestampLayoutManual:false} : osTheme);
    }, [osTheme, activeGroup?.chromeCustomCss]);

    const mentionActions = useMemo(() => new Map(characters.filter(c=>activeGroup?.members.includes(c.id))
        .map(c=>[c.id,()=>insertMention(c)] as const)), [characters,activeGroup?.members,insertMention]);
    const memberScope = (id: string) => {
        const theme = memberBubbleThemes.get(id);
        const base = !theme || (theme.id === 'default' && theme.type === 'preset' && !theme.customCss);
        return (memberThemeScopeClasses.get(id) || 'sully-group-default-theme') + (base ? ' group-base-bubble' : '');
    };
    const renderStart = performance.now();
    const messageRows = useMemo(()=>{
        if (!activeGroup || view !== 'chat') return null;
        const byId = new Map(characters.map(c=>[c.id,c] as const));
        const translated = new Set(activeGroup.members.filter(id=>groupTranslationConfig(activeGroup,id)));
        const accents = new Map(activeGroup.members.map(id=>{
            const c=byId.get(id);
            return [id,c ? groupDialects(activeGroup,c,apiConfig) : []] as const;
        }));
        const voiceMembers = new Set(activeGroup.members.filter(id=>{
            const c = byId.get(id);
            return c && isGroupVoiceActive(activeGroup,c) && canSynthesizeSpeech(c,apiConfig);
        }));
        const dayStarts = computeTimeSegmentStarts(renderedMessages, true);
        const timeSegmentStarts = computeTimeSegmentStarts(renderedMessages);
        return renderedMessages.map((m, i) => {
                    const isUser = m.role === 'user';
                    const npc = activeGroup?.npcs?.find(n => n.id === m.charId);
                    const char = byId.get(m.charId) || (npc && {name:npc.name, avatar:groupNpcAvatarValue(npc)});
                    const prevMessage = i > 0 ? renderedMessages[i - 1] : null;
                    const nextMessage = i < renderedMessages.length - 1 ? renderedMessages[i + 1] : null;
                    const messageGroupGapMs = 30 * 60 * 1000;
                    const sameSpeaker = (other: Message | null) => !!other
                        && other.role === m.role
                        && other.charId === m.charId;
                    const isFirstInGroup = dayStarts[i] || !sameSpeaker(prevMessage)
                        || Math.abs(m.timestamp - prevMessage!.timestamp) > messageGroupGapMs;
                    const isLastInGroup = dayStarts[i + 1] || !sameSpeaker(nextMessage)
                        || Math.abs(nextMessage!.timestamp - m.timestamp) > messageGroupGapMs;
                    const memberTheme = memberBubbleThemes.get(m.charId);

                    return (
                        <GroupMessageItem
                            key={m.id || i}
                            msg={m}
                            translation={!isUser && translated.has(m.charId)}
                            voiceAction={!isUser && hasVoiceMarkup(m.content) && (groupVoice.voiceDataMap[m.id] || voiceMembers.has(m.charId) || accents.get(m.charId)?.some(d=>d===markedDialect(m.content))) ? groupVoice.onPlayVoice : undefined}
                            voiceState={groupVoice.voiceLoading.has(m.id) ? '生成中' : groupVoice.playingMsgId===m.id ? '停止播放' : groupVoice.voiceDataMap[m.id] ? '播放语音' : '合成并播放'}
                            isUser={isUser}
                            voiceData={groupVoice.voiceDataMap[m.id]}
                            qqFrame={qq}
                            allowedDialect={hasVoiceMarkup(m.content) ? accents.get(m.charId)?.find(d=>d===markedDialect(m.content)) : undefined}
                            onMention={isUser?undefined:mentionActions.get(m.charId)}
                            char={char}
                            userAvatar={userProfile.avatar}
                            onImageClick={handleGroupImageClick}
                            selectionMode={selectionMode}
                            isSelected={selectedMsgIds.has(m.id)}
                            onToggleSelect={toggleMessageSelection}
                            onLongPress={handleMessageLongPress}
                            onReply={handleGroupReply}
                            nameOf={nameOf}
                            onPacketClick={openPacketDetail}
                            styleConfig={isUser ? userBubbleTheme.user : (memberTheme?.ai || PRESET_THEME_GROUP.ai)}
                            themeScopeClass={isUser ? 'sully-group-user-theme' + (!activeGroup.userBubbleThemeId ? ' group-base-bubble' : '') : memberScope(m.charId)}
                            isFirstInGroup={qq||isFirstInGroup}
                            isLastInGroup={isLastInGroup}
                            isLatestMessage={!nextMessage}
                            avatarShape={qq?'rounded':osTheme.chatAvatarShape}
                            avatarSize={qq?'medium':osTheme.chatAvatarSize}
                            avatarPlacement={qq?'beside':osTheme.chatAvatarPlacement}
                            avatarMode={qq?'every_message':resolveGroupAvatarMode(activeGroup?.chatAvatarMode, osTheme.chatAvatarMode)}
                            bubbleVariant={osTheme.chatBubbleStyle}
                            messageSpacing={osTheme.chatMessageSpacing}
                            showTimestamp={osTheme.chatShowTimestamp}
                            timestampPosition={qq?'top_center':osTheme.chatTimestampPosition}
                            startsDay={dayStarts[i]}
                            startsTimeSegment={timeSegmentStarts[i] || dayStarts[i]}
                        />
                    );
                });
    },[view,activeGroup,characters,apiConfig,renderedMessages,memberBubbleThemes,groupVoice,mentionActions,
        userProfile.avatar,handleGroupImageClick,selectionMode,selectedMsgIds,toggleMessageSelection,
        handleMessageLongPress,handleGroupReply,nameOf,openPacketDetail,userBubbleTheme,memberThemeScopeClasses,qq,osTheme]);

    useLayoutEffect(() => {
        if (messageRows?.length) recordGroupTime('气泡提交', renderStart, messageRows.length);
    }, [messageRows]);

    const leaveConversation = () => {
        if (inboxOrigin?.groupId) closeApp();
        else setView('list');
    };
    const backFromSettings = () => {
        if (savingGroup) return;
        if (groupPage === '话题盒' && editingTopicBoxId) setEditingTopicBoxId(null);
        else if (groupPage) setGroupPage('');
        else setModalType('none');
    };
    // The shell routes web history, Android and floating navigation here.
    // Search, record manager and fullscreen tools have their own higher layers.
    useLocalBackHandler(() => {
        if (confirming) { confirmDialog.props.onCancel(); return true; }
        if (monitor) setMonitor(false);
        else if (previewImage) setPreviewImage(null);
        else if (voiceDialogueLines) setVoiceDialogueLines(null);
        else if (cleanupGroup) setCleanupGroup(null);
        else if (modalType === 'settings') backFromSettings();
        else if (modalType === 'create' && inboxOrigin?.tool) closeApp();
        else if (modalType !== 'none') {
            setModalType('none');
            setSelectedMessage(null);
            setSelectedPacketId(null);
        }
        else if (media) { if (!busyVoice) setMedia(undefined); }
        else if (showPanel !== 'none') setShowPanel('none');
        else if (selectionMode) { setSelectionMode(false); setSelectedMsgIds(new Set()); }
        else if (replyTarget) setReplyTarget(null);
        else if (searchPage === 'away') setSearchPage('open');
        else if (historyWindow.isOpen()) backToCurrent();
        else if (view === 'chat') leaveConversation();
        else return false;
        return true;
    }, 20);

    if (view === 'list') {
        return (
            <div className="pop-list h-full w-full flex flex-col">
                <ChatRuntimeStyle />
                {/* safe-top spacer 透明 + backdrop-blur，下方容器/list bubbles 透出+模糊（跟 iOS 系统 status bar 一致），避免 header 白 bg 在刘海下铺一条突兀白带 */}
                <div className="shrink-0 z-10 sticky top-0">
                    <div className={reducedBlur ? 'bg-white/95' : 'bg-transparent backdrop-blur-xl'} style={{ height: 'var(--safe-top)' }} />
                    <div className={`${reducedBlur ? 'bg-white/95' : 'bg-white/70 backdrop-blur-md'} flex items-end pb-3 px-4 border-b border-white/40 h-20`}>
                        <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                    </button>
                    <span className="font-medium text-slate-700 text-lg tracking-wide pl-2">群聊列表</span>
                    <div className="flex-1"></div>
                    <button aria-label="创建群聊" onClick={() => { setModalType('create'); setSelectedMembers(new Set()); setTempGroupName(''); setMemberGroupId(GROUP_FILTER_ALL); trackEvent('打开创建群聊弹窗'); }} className="p-2 -mr-2 text-violet-500 bg-violet-50 hover:bg-violet-100 rounded-full transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                    </button>
                    </div>
                </div>

                <div className="pop-groups p-4 space-y-3 overflow-y-auto">
                    <div className="pop-ticket">
                        <div><small>GROUP CHAT　/　{String(groups.length).padStart(2,'0')}</small>
                          <h2>{groups.length ? "大家都在这儿" : "建个群聊吧"}</h2></div>
                        <Popcorn className="pop-bucket"/>
                    </div>
                    {groups.map(g => (
                        <div key={g.id} onClick={() => { setActiveGroup(g); setView('chat'); }} className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex items-center gap-4 active:scale-[0.98] transition-all cursor-pointer group hover:bg-violet-50/30">
                            {/* Group Avatar Logic */}
                            <div className="w-14 h-14 rounded-2xl bg-slate-100 overflow-hidden border border-slate-200 relative shadow-sm">
                                {g.avatar ? (
                                    <TokenImg value={g.avatar} className="w-full h-full object-cover" />
                                ) : (
                                    <div className="grid grid-cols-2 gap-0.5 p-0.5 w-full h-full bg-slate-200">
                                        {g.members.slice(0, 4).map(mid => {
                                            const c = characters.find(char => char.id === mid);
                                            return <TokenImg key={mid} value={c?.avatar} className="w-full h-full object-cover rounded-sm bg-white" />;
                                        })}
                                    </div>
                                )}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="font-bold text-slate-700 truncate text-base">{g.name}</div>
                                <div className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM14.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.615 16.428a1.224 1.224 0 0 1-.569-1.175 6.002 6.002 0 0 1 11.908 0c.058.467-.172.92-.57 1.174A9.953 9.953 0 0 1 7 18a9.953 9.953 0 0 1-5.385-1.572ZM14.5 16h-.106c.07-.297.088-.611.048-.933a7.47 7.47 0 0 0-1.588-3.755 4.502 4.502 0 0 1 5.874 2.636.818.818 0 0 1-.36.98A7.465 7.465 0 0 1 14.5 16Z" /></svg>
                                    {g.members.length} 成员
                                </div>
                            </div>
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5 text-slate-300"><path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" /></svg>
                        </div>
                    ))}
                    {groups.length === 0 && (
                        <div className="text-center text-slate-400 text-xs py-10 flex flex-col items-center gap-2">
                            <UsersThree size={36} className="opacity-50" />
                            暂无群聊，点击右上角创建
                        </div>
                    )}
                </div>

                <Modal isOpen={modalType === 'create'} title="创建群聊" onClose={() => inboxOrigin?.tool ? closeApp() : setModalType('none')} footer={<button onClick={handleCreateGroup} className="w-full py-3 bg-violet-500 text-white font-bold rounded-2xl shadow-lg shadow-violet-200">创建</button>}>
                    <div className="space-y-4">
                        <input value={tempGroupName} onChange={e => setTempGroupName(e.target.value)} placeholder="群聊名称" className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-violet-500/20 transition-all" />
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">选择成员</label>
                            {/* 分组筛选（没建分组时不渲染）：只影响可选项的显示，不影响已勾选成员 */}
                            <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={memberGroupId} onChange={setMemberGroupId} className="mb-2" />
                            <div className="grid grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
                                {filterCharactersByGroup(characters, characterGroups, memberGroupId).map(c => (
                                    <div key={c.id} onClick={() => toggleMemberSelection(c.id)} className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-all cursor-pointer ${selectedMembers.has(c.id) ? 'border-violet-500 bg-violet-50 ring-1 ring-violet-500' : 'border-slate-100 bg-white hover:border-slate-300'}`}>
                                        <TokenImg value={c.avatar} className="w-10 h-10 rounded-full object-cover" />
                                        <span className="text-[9px] text-slate-600 truncate w-full text-center font-medium">{c.name}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </Modal>
            </div>
        );
    }

    // CHAT VIEW
    // 动森彩蛋模式（与私聊同一开关联动）
    const acnh = !qq && osTheme.skin === 'animalcrossing' && osTheme.acnhChatSync !== false;
    const chatChromeStyle = osTheme.chatChromeStyle || 'soft';
    const chatBackgroundStyle = osTheme.chatBackgroundStyle || 'plain';
    const groupChatRootClass = chatChromeStyle === 'pixel'
        ? 'h-full w-full bg-[#efe1cf] flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500'
        : chatChromeStyle === 'flat'
            ? 'h-full w-full bg-white flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500'
            : chatChromeStyle === 'floating'
                ? 'h-full w-full bg-[#eef2ff] flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500'
                : 'h-full w-full bg-[#f1f5f9] flex flex-col overflow-hidden font-sans relative transition-[background-image,background-color] duration-500';
    const groupChatRootStyle: React.CSSProperties = chatBackgroundStyle === 'grid'
        ? {
            backgroundColor: chatChromeStyle === 'pixel' ? '#efe1cf' : '#f8fafc',
            backgroundImage: 'linear-gradient(rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.14) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
        }
        : chatBackgroundStyle === 'paper'
            ? {
                backgroundColor: chatChromeStyle === 'pixel' ? '#f4e8d9' : '#f9f7f2',
                backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.12) 1px, transparent 0)',
                backgroundSize: '16px 16px',
            }
            : chatBackgroundStyle === 'mesh'
                ? {
                    backgroundColor: '#f8fafc',
                    backgroundImage: 'radial-gradient(circle at 15% 20%, rgba(59,130,246,0.18), transparent 28%), radial-gradient(circle at 85% 15%, rgba(244,114,182,0.18), transparent 24%), radial-gradient(circle at 60% 75%, rgba(45,212,191,0.18), transparent 26%)',
                }
                : { backgroundImage: 'none' };
    const finalGroupRootClass = acnh
        ? 'h-full w-full flex flex-col overflow-hidden font-sans relative transition-[background-color] duration-500'
        : groupChatRootClass;
    const finalGroupRootStyle = acnh
        ? { backgroundColor: '#F6F0D8', backgroundImage: 'none' }
        : photoStyle ? photoStyle
        : qq?{backgroundColor:'#f2f1ed',backgroundImage:'none'}:groupChatRootStyle;
    return (
        <div className="h-full w-full relative overflow-hidden text-slate-900">
            <ChatRuntimeStyle />
            <div onCompositionStartCapture={() => { composing.current = true; }}
                onCompositionEndCapture={() => { composing.current = false; }}
                onBlurCapture={() => { composing.current = false; }}
                onInputCapture={e => { if ((e.target as Element).matches?.('.sully-chat-textarea')) groupInputTiming(e.timeStamp); }} onFocusCapture={e => { if (e.target instanceof HTMLTextAreaElement) noteGroupEditing(); }} className={`sully-chat-root ${!acnh&&qq?'group-qq':''} ${activeGroup?.groupWallpaper?'group-photo':''} ${finalGroupRootClass}`} style={finalGroupRootStyle}>
            {/* 外观 App 的全局聊天细节与私聊共用同一份生成 CSS。 */}
            {!qq && groupFineTuneCss && <style>{groupFineTuneCss}</style>}
            {/* 白框自定义 CSS：全局默认在前、群专属在后（后者叠加覆盖）。作用于 .sully-chat-* 各零件。 */}
            {!qq && osTheme.chatChromeCustomCss && <BlobRefStyle css={osTheme.chatChromeCustomCss}/>}
            {!qq && activeGroup?.chromeCustomCss && <BlobRefStyle css={activeGroup.chromeCustomCss}/>}
            {/* 气泡工坊 CSS 排在白框之后，与私聊优先级一致；每套成员主题都限定在自己的消息上。 */}
            {groupBubbleCustomCss && <style>{groupBubbleCustomCss}</style>}
            <style>{`
                .sully-bubble-tail-hidden::before,
                .sully-bubble-tail-hidden::after { content: none !important; display: none !important; }
            `}</style>
            {/* 守护样式（注在用户 CSS 之后）：保证返回键与输入区永远可见可点。 */}
            {(osTheme.chatChromeCustomCss || activeGroup?.chromeCustomCss || groupBubbleCustomCss) && (
                <style>{`
                    .sully-chat-back{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
                    .sully-chat-inputbar{visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
                    .sully-chat-inputbar textarea,.sully-chat-inputbar button{pointer-events:auto!important;visibility:visible!important;}
                `}</style>
            )}
            {/* 公共话题盒整理状态 — 不阻塞交互 */}
            {groupPalaceStatus && (
                <div
                    className="absolute top-[100px] left-1/2 z-[150] animate-fade-in"
                    style={{
                        transform: 'translateX(-50%)',
                        pointerEvents: 'none',
                        willChange: 'transform, opacity',
                    }}
                >
                    <div
                        className="flex items-center gap-2.5 pl-2.5 pr-3.5 py-2 max-w-[20rem]"
                        style={{
                            background: 'rgba(255,255,255,0.88)',
                            borderRadius: 999,
                            border: '1px solid rgba(139,92,246,0.22)',
                            boxShadow: '0 6px 18px -6px rgba(15,23,42,0.22)',
                        }}
                    >
                        <span
                            className="shrink-0 inline-block w-3.5 h-3.5 rounded-full border-2 border-slate-200 animate-spin"
                            style={{ borderTopColor: '#8b5cf6', animationDuration: '0.9s' }}
                        />
                        <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                            公共话题成盒中
                        </span>
                        <span className="text-[10px] text-slate-400 truncate">{groupPalaceStatus}</span>
                    </div>
                </div>
            )}

            {/* Header — 复用私聊 ChatHeaderShell（7 种头部风格随 OS 外观设置） */}
            <ChatHeaderShell
                selectionMode={selectionMode}
                selectedCount={selectedMsgIds.size}
                onCancelSelection={() => { setSelectionMode(false); setSelectedMsgIds(new Set()); }}
                activeCharacter={{
                    id: activeGroup?.id || 'group',
                    name: activeGroup?.name || '群聊',
                    avatar: activeGroup?.avatar || characters.find(c => c.id === activeGroup?.members[0])?.avatar || '',
                    activeBuffs: [],
                }}
                isTyping={isTyping}
                isSummarizing={isSummarizing}
                isMemoryPalaceProcessing={!!groupPalaceStatus}
                memoryPalaceStatusText={groupPalaceStatus}
                lastTokenUsage={lastTokenUsage}
                tokenBreakdown={tokenBreakdown}
                statusText={`${activeGroup?.members.length ?? 0} 成员`}
                extraAction={{
                    label: '群设置',
                    icon: <span style={{fontSize:22,lineHeight:1}}>🍿</span>,
                    onClick: openGroupSettings,
                }}
                triggerIcon={isTyping ? 'stop' : 'lightning'}
                hideTrigger={inputPreferences.sendButtonGenerates && !isTyping}
                onClose={leaveConversation}
                onTriggerAI={() => triggerGroupAI(messages, true)}
                onShowCharsPanel={()=>setShowPanel('none')}
                hideBuffs
                headerStyle={qq?undefined:osTheme.chatHeaderStyle}
                avatarShape={qq?'rounded':osTheme.chatAvatarShape}
                headerAlign={qq?'left':osTheme.chatHeaderAlign}
                headerDensity={osTheme.chatHeaderDensity}
                statusStyle={osTheme.chatStatusStyle}
                chromeStyle={qq?'flat':osTheme.chatChromeStyle}
                acnh={acnh}
            />

            {/* Messages Area */}
            {apiConfig.ttsProvider === 'elevenlabs' && <div className="flex shrink-0 justify-end px-4 py-1">
                <button className="rounded-full bg-white/80 px-3 py-1.5 text-xs text-emerald-700" onClick={() => {
                    if (!selectionMode) { setSelectionMode(true); setSelectedMsgIds(new Set()); return; }
                    const lines = messages.filter(message => selectedMsgIds.has(message.id) && message.role === 'assistant' && message.type === 'text')
                        .map(message => ({ text: message.content, character: characters.find(character => character.id === message.charId) }))
                        .filter((line): line is DialogueLine => !!line.character);
                    if (!lines.length) { addToast('请先选中要配音的角色文字消息', 'info'); return; }
                    setVoiceDialogueLines(lines);
                }}>{selectionMode ? `为所选角色消息配音` : '选择消息配音'}</button>
            </div>}
            <div className="flex-1 overflow-y-auto overflow-x-hidden pt-6 pb-6 no-scrollbar" data-chat-scrollport="" ref={scrollRef} onScroll={e=>{const list=e.currentTarget;pinned.current=list.scrollHeight-list.scrollTop-list.clientHeight<96;historyWindow.handleScroll();}} onClick={() => { if (inputPreferences.autoReply) setShowPanel('none'); }}>
                <ChatSubtitleLayer enabled={Object.keys(subtitleScopes).length>0} scopedSettings={subtitleScopes}>
                {!!historyWindow.range && <div className="sticky top-0 z-20 flex justify-center gap-2 pb-2 text-xs font-bold text-slate-700">
                    {searchPage==='away' && <button className="rounded-full bg-white px-3 py-2 shadow" onClick={()=>setSearchPage('open')}>返回搜索结果</button>}
                    <button className="rounded-full bg-white px-3 py-2 shadow" onClick={backToCurrent}>回到当前聊天</button>
                </div>}
                {historyWindow.range && edges.older && <button type="button" className="mx-auto block rounded-full bg-white px-3 py-2 text-xs text-slate-700" onClick={()=>void focusGroupResult(historyRows[0].id)}>查看更早的消息</button>}
                {!historyWindow.range && collapsedCount > 0 && activeGroup && (
                    <div className="flex justify-center mb-6">
                        <button onClick={async () => {
                            const page = pageRef.current;
                            page.limit += MESSAGE_PAGE_SIZE;
                            setVisibleCount(page.limit);
                            await refreshMessages(activeGroup.id);
                        }} className="px-4 py-2 bg-white/60 rounded-full text-xs text-slate-500 shadow-sm border border-white hover:bg-white transition-colors">
                            加载历史消息 ({collapsedCount})
                        </button>
                    </div>
                )}
                {messageRows}
                {historyWindow.range && edges.newer && <button type="button" className="mx-auto block rounded-full bg-white px-3 py-2 text-xs text-slate-700" onClick={()=>void focusGroupResult(historyRows[historyRows.length-1].id)}>查看之后的消息</button>}
                {!selectionMode && pendingBubbles.map((bubble, i, all) => (
                    <div key={`director-preview-${(preview?.bubbles.length ?? 0) - all.length + i}`} data-stream-preview={i} style={{ pointerEvents: 'none' }}>
                        <GroupMessageItem
                            msg={{ id: -1 - i, role: 'assistant', charId: bubble.charId, type: 'text', content: bubble.text, timestamp: Date.now() }}
                            isUser={false} qqFrame={qq} char={characters.find(c => c.id === bubble.charId)}
                            userAvatar={userProfile.avatar} nameOf={nameOf}
                            onImageClick={() => {}} onPacketClick={() => {}} onLongPress={() => {}}
                            onReply={() => {}} onToggleSelect={() => {}} selectionMode={false} isSelected={false}
                            styleConfig={memberBubbleThemes.get(bubble.charId)?.ai || PRESET_THEME_GROUP.ai}
                            themeScopeClass={memberScope(bubble.charId)}
                            isFirstInGroup={qq||all[i - 1]?.charId !== bubble.charId}
                            isLastInGroup={all[i + 1]?.charId !== bubble.charId}
                            isLatestMessage={i === all.length - 1}
                            avatarShape={qq?'rounded':osTheme.chatAvatarShape} avatarSize={qq?'medium':osTheme.chatAvatarSize}
                            avatarPlacement={qq?'beside':osTheme.chatAvatarPlacement}
                            avatarMode={qq?'every_message':resolveGroupAvatarMode(activeGroup?.chatAvatarMode, osTheme.chatAvatarMode)}
                            bubbleVariant={osTheme.chatBubbleStyle} messageSpacing={osTheme.chatMessageSpacing}
                            showTimestamp="never"
                        />
                    </div>
                ))}
                {isTyping && (
                    <div className="flex items-center gap-2 pl-4 py-2 animate-pulse opacity-70">
                        <div className="flex -space-x-1">
                            <div className="w-6 h-6 rounded-full bg-slate-300 border-2 border-white"></div>
                            <div className="w-6 h-6 rounded-full bg-slate-200 border-2 border-white"></div>
                        </div>
                        <span className="text-xs text-slate-400 font-medium">{mcpStatus || '成员正在输入...'}</span>
                    </div>
                )}
                </ChatSubtitleLayer>
            </div>

            {/* Redesigned Input Area (WeChat/iOS Style) */}
            {/* 回复预览条（对齐私聊 Chat.tsx 的样式与位置） */}
            {replyTarget && !selectionMode && (
                <div className="flex items-center justify-between px-4 py-2 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 shrink-0 z-40">
                    {/* 引用的是图片 / 表情时这里显示占位符，跟落库的快照同一口径 */}
                    <div className="flex items-center gap-2 truncate"><span className="font-bold text-slate-700">正在回复:</span><span className="truncate max-w-[200px]">{buildReplySnapshotContent(replyTarget)}</span></div>
                    <button onClick={() => setReplyTarget(null)} className="p-1 text-slate-400 hover:text-slate-600">×</button>
                </div>
            )}

            {/* 输入区 — 复用私聊 ChatInputArea（输入/表情面板/多选删除随 OS 外观设置），
                actions 面板整体替换为群聊自己的 4 格 */}
            <AlbumPhotoPicker key={"album:"+activeGroup?.id} inputRef={fileInputRef} onImageSelect={handleImageFile} />
            <input type="file" ref={videoInputRef} className="hidden" accept="video/*" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void handleVideoSelect(file);}}/>
            {videoProgress&&<div role="status" className="px-4 py-2 text-xs text-slate-500">视频处理中 {videoProgress.done}/{videoProgress.total}<button onClick={()=>{videoRunRef.current?.abort();setVideoProgress(null);}} className="ml-4">取消</button></div>}
            {!selectionMode&&activeGroup&&<GroupMentionPicker draft={draft} members={characters.filter(c=>activeGroup.members.includes(c.id))} insert={m=>insertMention(m,true)}/>}
            <ChatInputArea
                personalMediaEnabled voicePanelOpen={media==='voice'} voiceBusy={busyVoice}
                skinActive={qq}
                key={activeGroup?.id}
                input={draft}
                setInput={setInput}
                isTyping={isTyping}
                selectionMode={selectionMode}
                showPanel={showPanel}
                setShowPanel={setShowPanel}
                onSend={() => handleSendMessage(draft.read())}
                onGenerate={() => { void triggerGroupAI(undefined, true); }}
                sendButtonGenerates={inputPreferences.sendButtonGenerates}
                enterToSend={inputPreferences.enterToSend}
                autoReplyEnabled={inputPreferences.autoReply}
                autoReplySeconds={autoReply.seconds}
                onCancelAutoReply={autoReply.cancel}
                onInputFocusChange={autoReply.onInputFocusChange}
                nativeGroupInput
                onDeleteSelected={deleteSelectedMessages}
                selectedCount={selectedMsgIds.size}
                emojis={filteredEmojis}
                emojiSuggestionsEnabled={inputPreferences.emojiSuggestions}
                suggestionEmojis={emojis}
                activeCharacterId={activeGroup?.id || ''}
                categories={categories}
                activeCategory={activeEmojiCategory}
                onPanelAction={handlePanelAction}
                onImageSelect={handleImageFile}
                isSummarizing={isSummarizing}
                onReroll={handleReroll}
                canReroll={canReroll}
                inputStyle={osTheme.chatInputStyle}
                sendButtonStyle={osTheme.chatSendButtonStyle}
                chromeStyle={qq?'flat':osTheme.chatChromeStyle}
                acnh={acnh}
                actionsContent={
                    <div role="group" aria-label="群聊功能面板" className="px-3 py-5 grid grid-cols-4 gap-x-1 gap-y-5">
                        <button data-chat-action="virtual-media" type="button" disabled={busyVoice} onClick={() => { autoReply.cancel(); handlePanelAction('virtual-media'); }}
                            className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600 disabled:opacity-50">
                            <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-amber-50 text-amber-500 border-amber-100">
                                <ImageIcon className="w-6 h-6" weight="bold"/>
                            </div>
                            <span className="text-xs font-bold">虚拟影像</span>
                        </button>
                        <button data-chat-action="video" disabled={!!videoProgress||isTyping} onClick={()=>videoInputRef.current?.click()} className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600"><div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-sky-50 text-sky-400 border-sky-100"><VideoCamera className="w-6 h-6" weight="bold"/></div><span className="text-xs font-bold">视频</span></button>
                        <button data-chat-action="image" onClick={() => {autoReply.cancel(); fileInputRef.current?.click();}} className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-pink-50 text-pink-400 border-pink-100">
                                <ImageIcon className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="text-xs font-bold">相册</span>
                        </button>

                        <button data-chat-action="red-packet" onClick={() => { setModalType('transfer'); setShowPanel('none'); trackEvent('打开发红包面板'); }} className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-orange-50 text-orange-400 border-orange-100">
                                <Money className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="text-xs font-bold">红包</span>
                        </button>


                        <button data-chat-action="reroll"
                            onClick={() => { if (canReroll) { setShowPanel('none'); handleReroll(); } }}
                            disabled={!canReroll}
                            className={`flex flex-col items-center gap-2 active:scale-95 transition-transform ${canReroll ? 'text-slate-600' : 'text-slate-300 opacity-50'}`}
                        >
                            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border ${canReroll ? 'bg-emerald-50 text-emerald-400 border-emerald-100' : 'bg-slate-50 text-slate-300 border-slate-100'}`}>
                                <ArrowsClockwise className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="text-xs font-bold">重新生成</span>
                        </button>

                        <button data-chat-action="chrome-css" onClick={() => { setModalType('chrome-css'); setShowPanel('none'); }} className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-sky-50 text-sky-500 border-sky-100">
                                <PaintBrush className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="text-xs font-bold">白框</span>
                        </button>

                        <button data-chat-action="chrome-sound" onClick={() => { setModalType('chrome-sound'); setShowPanel('none'); }} className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600">
                            <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border bg-amber-50 text-amber-500 border-amber-100">
                                <BellSimpleRinging className="w-6 h-6" weight="bold" />
                            </div>
                            <span className="text-xs font-bold">提示音</span>
                        </button>

                        {/* HTML 模式：tap 切换开关；右键/长按打开自定义提示词（交互对齐私聊） */}
                        <button data-chat-action="html-mode-toggle"
                            onClick={() => {
                                if (!activeGroup) return;
                                const next = !activeGroup.htmlModeEnabled;
                                updateGroup(activeGroup.id, { htmlModeEnabled: next });
                                setActiveGroup({ ...activeGroup, htmlModeEnabled: next });
                                addToast(next ? 'HTML 模式已开启' : 'HTML 模式已关闭', 'info');
                                trackEvent('开启群聊 HTML 模式', { state: next ? 'on' : 'off' });
                            }}
                            onContextMenu={(e) => { e.preventDefault(); setTempHtmlPrompt(activeGroup?.htmlModeCustomPrompt || ''); setModalType('html-prompt'); setShowPanel('none'); }}
                            className="flex flex-col items-center gap-2 active:scale-95 transition-transform text-slate-600 relative"
                        >
                            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-sm border relative ${activeGroup?.htmlModeEnabled ? 'bg-fuchsia-100 text-fuchsia-600 border-fuchsia-200' : 'bg-fuchsia-50 text-fuchsia-500 border-fuchsia-100'}`}>
                                <Code className="w-6 h-6" weight="bold" />
                                {activeGroup?.htmlModeEnabled && <span className="sully-chat-badge-dot absolute -top-1 -right-1 w-3 h-3 rounded-full bg-fuchsia-500 border-2 border-white" />}
                            </div>
                            <span className="text-xs font-bold">{activeGroup?.htmlModeEnabled ? 'HTML已开' : 'HTML模式'}</span>
                        </button>
                    </div>

                }
            />
            {media&&activeGroup&&!selectionMode&&<PersonalMediaComposer key={activeGroup.id+media} conversationId={activeGroup.id}
              sheet={media==='visual'} visualOnly={media==='visual'} onClose={()=>setMedia(undefined)} onBusyChange={setBusyVoice}
              onRecognize={isAudioApiReady(apiConfig.audioApi)?async blob=>recognizeUserRecording(await audioBlobToPayload(await recordingToWav(blob),'voice.wav'),apiConfig.audioApi!,undefined,true):undefined}
              onSend={async(content,blob,duration,signal,pending,done)=>{
                if(blob){
                 const result=done||await pending?.catch(()=>undefined);
                 const ref=await putImageBlob(await recordingToWav(blob));signal?.throwIfAborted();
                 if(videoOwnerRef.current!==activeGroup.id)return;
                 await handleSendMessage(ref,'audio',{duration,fileName:'voice.wav',...(result?recordingMetadata(result,true):{})});
                } else {
                    if (signal?.aborted || videoOwnerRef.current !== activeGroup.id) return;
                    await handleSendMessage(content,'text',{});
                }
                setMedia(undefined);
              }}/>}
            </div>
            {/* .sully-chat-root 仅包裹群聊舞台；对话框与底部面板挂载在舞台外，避免白框顶层规则继承进系统界面。 */}

            {voiceDialogueLines && <DialogueVoicePanel lines={voiceDialogueLines} apiConfig={apiConfig} onClose={() => setVoiceDialogueLines(null)} />}
            {previewImage && <ImageViewer {...previewImage} onClose={() => setPreviewImage(null)} />}

            {monitor&&<UsagePanel group onClose={()=>setMonitor(false)}/>}
            {/* --- Modals --- */}

            {/* Group Settings Modal */}

            {modalType==='settings'&&activeGroup&&<div className="popcorn-settings" role="dialog" aria-label="群设置">
              <header><button type="button" aria-label="返回" disabled={savingGroup} onClick={backFromSettings}>‹</button>
               <b>{groupPage||'群设置'}</b>
               <button disabled={savingGroup} className="pop-save" onClick={handleUpdateGroupInfo}>{savingGroup?'保存中…':'保存修改'}</button>
              </header>
              <main key={groupPage}>
              {!groupPage&&<>
                <div className="pop-heading"><span>🍿</span><div><strong>{tempGroupName}</strong><p>{activeGroup.members.length} 位成员 · {social.enabled?(social.cloud?'云端自主聊天':'前台自主聊天'):'自主聊天关闭'}</p></div></div>
                <GroupTiming />
                <nav>{groupPages.map(([title,sub])=><button key={title} type="button" onClick={()=>{setGroupPage(title);if(title==='话题盒')void loadTopicBoxStats(activeGroup);}}>
                 <span>{title}<small>{sub}</small></span><span aria-hidden="true">›</span></button>)}</nav>
                    <div className="rounded-2xl bg-yellow-50 p-4 text-sm text-stone-800">
                    <button type="button" className="font-bold" disabled={digestBusy} onClick={()=>void readToday()}>{digestBusy?'整理中…':'生成今日速览 ↗'}</button>
                    <p className="text-xs mt-1">今天 · 1 次调用</p>
                    {digest&&digest.group===activeGroup?.id&&<div className="whitespace-pre-wrap mt-3">{digest.text}</div>}</div>

              </>}
              {groupPage==='群资料'&&<section>
                    {/* Header Info */}
                    <div className="flex justify-center">
                        <div onClick={() => cropPicker.open()} className="w-24 h-24 rounded-3xl bg-slate-100 border-2 border-dashed border-slate-300 flex items-center justify-center cursor-pointer overflow-hidden relative group hover:border-violet-400">
                            {activeGroup?.avatar ? <TokenImg value={activeGroup.avatar} className="w-full h-full object-cover opacity-90 group-hover:opacity-100" /> : <span className="text-xs text-slate-400 font-bold">更换头像</span>}
                            <div className="absolute inset-0 bg-black/20 hidden group-hover:flex items-center justify-center text-white"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" /><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" /></svg></div>
                        </div>
                        {cropPicker.element}
                    </div>
                    <div>
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">群名称</label>
                        <input value={tempGroupName} onChange={e => setTempGroupName(e.target.value)} className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:bg-white focus:border-violet-300 transition-all" />
                    </div>

                    <div className="space-y-2 border-t pt-3 text-xs text-slate-700">
                        <div className="flex justify-between items-center"><b>手动群友</b>
                        <button className="p-2 text-violet-600 disabled:opacity-40" disabled={activeGroupNpcs({npcs:tempNpcs}).length >= GROUP_NPC_MAX_ACTIVE}
                            onClick={() => setTempNpcs([...tempNpcs,createGroupNpc()])}>＋ 添加群友</button></div>
                        <p className="text-slate-500">仅在导演或编排轮询中发言。移除后保留历史消息。重名时自动加数字。</p>
                        {tempNpcs.map((npc,i) => {
                            if (npc.removedAt) return null;
                            const patch = (change: Partial<GroupNpc>) => setTempNpcs(list => list.map((n,j) => i===j ? {...n,...change} : n));
                            return <div key={npc.id} className="rounded-xl p-2 bg-slate-50">
                                <div className="flex gap-2"><input className="flex-1 min-w-0 p-2 rounded" placeholder="名字（留空即移除）" maxLength={12} value={npc.name} onChange={e => patch({name:e.target.value})}/>
                                <button className="p-2 text-red-500" onClick={() => patch({removedAt:Date.now()})}>移除</button></div>
                                <textarea className="mt-2 w-full rounded p-2" placeholder="简单写写这个人" maxLength={80} value={npc.persona} onChange={e => patch({persona:e.target.value})}/>
                            </div>;
                        })}
                    </div>


              </section>}
              {groupPage==='聊天'&&<section>
                    <div className="pt-2 border-t border-slate-100">
                        <h3 className="mb-2 text-xs font-bold text-slate-600">输入与发送</h3>
                        <ChatInputSettings value={settingsInputPreferences} onChange={setSettingsInputPreferences} scope="group" />
                    </div>

                    {/* Reply Mode */}
                    <div className="pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">回复生成模式</label>
                        <div className="flex flex-col gap-2">
                            <div
                                onClick={() => { setTempReplyMode('director'); trackEvent('切换群聊回复生成模式', { mode: 'director' }); }}
                                className={`p-3 rounded-xl border cursor-pointer transition-all ${tempReplyMode === 'director' ? 'border-violet-400 bg-violet-50 ring-1 ring-violet-400' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                            >
                                <div className="text-xs font-bold text-slate-700">导演模式（默认）</div>
                                <p className="text-[9px] text-slate-400 mt-1 leading-tight">一次 API 调用生成整轮群聊。快、省 token，但角色偶尔可能串号。</p>
                            </div>
                            <div
                                onClick={() => { setTempReplyMode('roundRobin'); trackEvent('切换群聊回复生成模式', { mode: 'roundRobin' }); }}
                                className={`p-3 rounded-xl border cursor-pointer transition-all ${tempReplyMode === 'roundRobin' ? 'border-violet-400 bg-violet-50 ring-1 ring-violet-400' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                            >
                                <div className="text-xs font-bold text-slate-700">自由轮询</div>
                                <p className="text-[9px] text-slate-400 mt-1 leading-tight">每位成员单独调用，点名优先，可接话、潜水。自由轮询最多 6 次。更真实、彻底防串号，但更慢，token 消耗约为导演模式 × 成员数。</p>
                            </div>
                        </div>
                    </div>

                    <label className="block text-sm py-2"><input type="checkbox" checked={tempTranslationEnabled} onChange={e=>setTempTranslationEnabled(e.target.checked)}/> 群聊译文
                        <span className="block mt-1 text-xs text-slate-500">按成员私聊的双语设置生成，可能增加文字用量。</span></label>
                    <label className="block text-sm py-2"><input type="checkbox" checked={tempVoiceEnabled} onChange={e=>setTempVoiceEnabled(e.target.checked)}/> 群聊语音
                        <span className="block mt-1 text-xs text-slate-500">沿用成员的语音和自动播放设置。播放时可能产生语音合成费用。</span></label>
                    {tempReplyMode === 'roundRobin' && <label className="block text-xs text-slate-700">
                        <input type="checkbox" checked={tempOrchestrated} onChange={e => setTempOrchestrated(e.target.checked)} /> 编排轮询
                        <p className="text-[11px] mt-1 text-slate-500">独立拟稿后排序，额外调用 API。</p>
                    </label>}
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-700">拟人化提示词</div>
                            <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">关闭后不强制真人日常、口语短句或情绪模拟，成员按自身设定自由表达。仅影响本群。</p>
                        </div>
                        <button type="button" role="switch" aria-label="拟人化提示词" aria-checked={tempHumanStyleEnabled}
                            onClick={() => setTempHumanStyleEnabled(v => !v)}
                            className={`w-10 h-6 rounded-full shrink-0 transition-colors relative ${tempHumanStyleEnabled ? 'bg-violet-500' : 'bg-slate-200'}`}>
                            <span className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform left-1 ${tempHumanStyleEnabled ? 'translate-x-4' : ''}`} />
                        </button>
                    </div>


              </section>}
              {groupPage==='作息'&&<GroupRestSettings members={characters.filter(c=>activeGroup.members.includes(c.id))} s={social} patch={fields=>setSocial({...social,...fields})}/>}
              {groupPage==='外观'&&<>
               <section><h3>群聊白框</h3>
                <div className="pop-skins">{([['qq','黑黄 QQ'],['custom','跟随装扮']] as const).map(([id,name])=>
                <button key={id} type="button" aria-pressed={(social.whitebox??(qq?'qq':'custom'))===id} onClick={()=>setSocial({...social,whitebox:id,qq:id==='qq'})}>{name}</button>)}</div>

                <button className="pop-reset" type="button" onClick={()=>{
                  setSocial({...social,qq:true,whitebox:'qq'});setTempUserBubbleThemeId('');setTempMemberBubbleIndependent(false);
                  setTempAvatarMode('inherit');setWallpaper(undefined);addToast('已恢复默认外观，点保存修改生效','info');
                }}>一键恢复默认外观</button></section>
                    <div className="p-4 rounded-2xl bg-stone-100 text-sm"><b>本群聊天背景</b>
                     {wallpaper&&<img alt="背景预览" src={wallpaper} className="rounded-xl h-24 object-cover w-full mt-3"/>}
                     <div className="flex gap-2 mt-2">{wallpaperPicker.input}<button disabled={wallpaperPicker.reading} className="bg-yellow-300 p-3 rounded-xl flex-1" onClick={wallpaperPicker.open}>选择图片</button><button className="p-3 bg-white rounded-xl" onClick={()=>setWallpaper(undefined)}>恢复默认</button></div></div>
<section>                    {/* Bubble Appearance */}
                    <div className="pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">气泡外观</label>
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex-1 pr-3">
                                <div className="text-xs font-bold text-slate-700">成员独立气泡</div>
                                <p className="text-[9px] text-slate-400 mt-0.5 leading-tight">开启后每位成员完整沿用其私聊气泡主题（AI 侧，包含自定义 CSS 与装饰）；关闭则全员统一。</p>
                            </div>
                            <div
                                onClick={() => setTempMemberBubbleIndependent(v => !v)}
                                className={`w-11 h-6 rounded-full cursor-pointer transition-colors relative shrink-0 ${tempMemberBubbleIndependent ? 'bg-violet-500' : 'bg-slate-200'}`}
                            >
                                <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${tempMemberBubbleIndependent ? 'left-[22px]' : 'left-0.5'}`} />
                            </div>
                        </div>
                        <div className="mb-4">
                            <div className="text-xs font-bold text-slate-700 mb-2">头像显示方式（仅本群）</div>
                            <div className="grid grid-cols-3 gap-1.5">
                                {([
                                    { value: 'inherit', label: '跟随通用' },
                                    { value: 'every_message', label: '每条都有' },
                                    { value: 'grouped', label: '连续合并' },
                                ] as const).map(option => (
                                    <button
                                        key={option.value}
                                        type="button"
                                        aria-pressed={tempAvatarMode === option.value}
                                        onClick={() => setTempAvatarMode(option.value)}
                                        className={`rounded-xl border px-1 py-2.5 text-[11px] font-bold transition-colors ${tempAvatarMode === option.value ? 'border-violet-500 bg-violet-50 text-violet-700' : 'border-slate-200 bg-white text-slate-500'}`}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-1.5">每条都有＝每个气泡都显示头像；连续合并＝同一人连续发言只显示一次。跟随通用则不影响旧设置。</p>
                        </div>
                        <div className="text-xs font-bold text-slate-700 mb-2">我的气泡</div>
                        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                            {[{ id: '', name: social.qq!==false?'默认·浅黄':'默认·紫', color: social.qq!==false?'#fff0ad':PRESET_THEME_GROUP.user.backgroundColor },
                              ...Object.values(PRESET_THEMES).map(t => ({ id: t.id, name: t.name, color: t.user.backgroundColor })),
                              ...customThemes.map(t => ({ id: t.id, name: `${t.name} (DIY)`, color: t.user.backgroundColor }))].map(opt => (
                                <button
                                    key={opt.id || '_default'}
                                    onClick={() => setTempUserBubbleThemeId(opt.id)}
                                    className={`shrink-0 px-3 py-2 rounded-xl border text-[10px] font-bold flex items-center gap-1.5 transition-all ${tempUserBubbleThemeId === opt.id ? 'border-violet-500 bg-violet-50 ring-1 ring-violet-500 text-violet-700' : 'border-slate-200 bg-white text-slate-500'}`}
                                >
                                    <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ backgroundColor: opt.color }} />
                                    {opt.name}
                                </button>
                            ))}
                        </div>
                    </div>

</section></>}
              {groupPage==='上下文'&&<>
                <section><h3>群聊读取私聊</h3>
                    {/* Member Timeline Cap */}
                    <div className="pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">每人最近条数（含线下和活动卡） ({tempMemberTimelineCap||"自动"})</label>
                        <input type="range" min="0" max="200" step="10" value={tempMemberTimelineCap} onChange={e => setTempMemberTimelineCap(parseInt(e.target.value))} className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-violet-500" />
                        <div className="flex justify-between text-[10px] text-slate-400 mt-1"><span>自动</span><span>200 (上限)</span></div>
                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">在角色可读范围内，私聊、陪伴、真实剧情和活动卡合计取最近 N 条，不限天数。自动为导演 70 条、单人 100 条。长剧情按原文读取，条数越多，用量越高。</p>
                    </div>



                </section>
                    {activeGroup&&<GroupSocialSettings page={groupPage} fallback={tempMemberTimelineCap} group={activeGroup.id} members={characters.filter(c=>activeGroup.members.includes(c.id))} value={social} set={setSocial} presets={apiPresets} monitor={()=>setMonitor(true)}/>}
<section><h3>群聊记录</h3>                    {/* Context Limit */}
                    <div className="pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">群聊读取群历史 ({contextLimit}) · 独立轮询最多 80 条</label>
                        <input type="range" min="20" max="5000" step="10" value={contextLimit} onChange={e => { const v = parseInt(e.target.value); setContextLimit(v); localStorage.setItem('groupchat_context_limit', String(v)); }} className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-violet-500" />
                        <div className="flex justify-between text-[10px] text-slate-400 mt-1"><span>20 (省流)</span><span>5000 (超长记忆)</span></div>
                    </div>

                    {/* Private Chat Group Context Cap */}
                    <div className="pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">私聊读取群聊 ({tempPrivateContextCap})</label>
                        <input type="range" min="0" max="500" step="10" value={tempPrivateContextCap} onChange={e => setTempPrivateContextCap(parseInt(e.target.value))} className="w-full h-2 bg-slate-200 rounded-full appearance-none accent-violet-500" />
                        <div className="flex justify-between text-[10px] text-slate-400 mt-1"><span>关闭</span><span>500 (上限)</span></div>
                        <p className="text-[9px] text-slate-400 mt-1 leading-tight">近 7 天 · 0 关闭</p>
                    </div>

</section></>}
              {['接口','自主','外观'].includes(groupPage)&&<>
                    {activeGroup&&<GroupSocialSettings page={groupPage} fallback={tempMemberTimelineCap} group={activeGroup.id} members={characters.filter(c=>activeGroup.members.includes(c.id))} value={social} set={setSocial} presets={apiPresets} monitor={()=>setMonitor(true)}/>}
</>}
              {groupPage==='话题盒'&&<section>                    {/* 公共话题盒：一次总结，全群共享，并在成盒时送达所有成员私聊。 */}
                    <div className="pt-2 border-t border-slate-100 space-y-3">
                        <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">群聊总结 · 公共话题盒</label>
                            <span className="text-[10px] text-violet-500 font-bold">{activeGroup?.topicBoxes?.length || 0} 个盒子</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
                            {([
                                { id: 'auto' as const, title: '自动整理', desc: `满${normalizeGroupTopicThreshold(activeGroup?.topicArchiveThreshold)}条触发` },
                                { id: 'manual' as const, title: '手动整理', desc: '只在点击时成盒' },
                            ]).map(option => {
                                const active = (activeGroup?.topicArchiveMode || 'auto') === option.id;
                                return (
                                    <button key={option.id} onClick={async () => {
                                        if (!activeGroup) return;
                                        await updateGroup(activeGroup.id, { topicArchiveMode: option.id });
                                        setActiveGroup({ ...activeGroup, topicArchiveMode: option.id });
                                        trackEvent('切换群聊总结整理方式', { mode: option.id });
                                    }} className={`rounded-xl px-3 py-2.5 text-left transition-all ${active ? 'bg-white shadow-sm ring-1 ring-violet-100' : 'text-slate-400'}`}>
                                        <div className={`text-[11px] font-bold ${active ? 'text-violet-600' : 'text-slate-500'}`}>{option.title}</div>
                                        <div className="text-[9px] mt-0.5">{option.desc}</div>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center justify-between gap-3 rounded-2xl border border-violet-100 bg-white px-3 py-3">
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold text-slate-700">自动成盒间隔</p>
                                <p className="mt-1 text-[10px] leading-4 text-slate-400">可设 20～500 条，每个群独立；点底部「保存」生效</p>
                            </div>
                            <label className="flex shrink-0 items-center gap-1 rounded-xl border border-violet-100 bg-violet-50/70 px-2 py-1.5 text-violet-700">
                                <input
                                    aria-label="热区以外多少条群聊自动整理成盒"
                                    type="number"
                                    inputMode="numeric"
                                    min={20}
                                    max={500}
                                    step={1}
                                    value={tempTopicArchiveThreshold}
                                    onChange={event => setTempTopicArchiveThreshold(event.target.value)}
                                    className="w-14 bg-transparent text-center text-sm font-bold outline-none"
                                />
                                <span className="text-[10px] font-medium">条</span>
                            </label>
                        </div>
                        <div className="rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50 to-indigo-50 p-3.5 space-y-2">
                            <p className="text-[11px] font-bold text-violet-700">一份总结，全群共同记住</p>
                            <p className="text-[10px] leading-5 text-violet-600/80">
                                最近 {GROUP_TOPIC_HOT_ZONE} 条始终保留原文；更早的记录累计 {normalizeGroupTopicThreshold(tempTopicArchiveThreshold)} 条后{(activeGroup?.topicArchiveMode || 'auto') === 'auto' ? '自动整理' : '等待你手动整理'}成公共话题盒。
                                盒子只属于本群，同时会作为卡片送到每位成员私聊，之后可被各自的私聊上下文与归档正常理解。
                            </p>
                            <div className="flex items-center justify-between rounded-xl bg-white/70 px-3 py-2 text-[10px]">
                                <span className="text-slate-500">热区以前待整理</span>
                                <span className={`font-bold ${topicPendingCount >= normalizeGroupTopicThreshold(tempTopicArchiveThreshold) ? 'text-amber-500' : 'text-slate-500'}`}>{topicPendingCount} / {normalizeGroupTopicThreshold(tempTopicArchiveThreshold)} 条</span>
                            </div>
                        </div>

                        <div className="bg-white border border-slate-100 rounded-2xl p-3 flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-violet-50 flex items-center justify-center">✦</div>
                            <div>
                                <div className="text-[10px] font-bold text-slate-600">内置 · 群聊共同记忆总结</div>
                                <p className="text-[9px] text-slate-400 mt-0.5 leading-4">总结机会读取全体成员的简介、核心设定、世界观、写作人格与核心记忆，不再复用私聊归档风格。</p>
                            </div>
                        </div>

                        <button onClick={() => { void createNextGroupTopicBox(true); trackEvent('手动整理群话题盒'); }} disabled={isSummarizing || topicPendingCount === 0} className={`w-full py-3 rounded-2xl border font-bold text-xs flex items-center justify-center gap-2 ${topicPendingCount === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-violet-500 border-violet-500 text-white shadow-lg shadow-violet-200'}`}>
                            {isSummarizing ? <><span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />{summaryProgress || '正在成盒…'}</> : '立即整理当前可归档内容'}
                        </button>

                        <div className="space-y-2">
                            {(activeGroup?.topicBoxes || []).slice().reverse().map(box => {
                                const editing = editingTopicBoxId === box.id;
                                return (
                                    <div key={box.id} className="rounded-2xl border border-slate-100 bg-white p-3 shadow-sm">
                                        {editing ? (
                                            <div className="space-y-2">
                                                <input value={topicTitleDraft} onChange={e => setTopicTitleDraft(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 placeholder:text-slate-400" placeholder="话题盒标题" />
                                                <textarea value={topicSummaryDraft} onChange={e => setTopicSummaryDraft(e.target.value)} className="w-full min-h-28 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 leading-5 resize-y" placeholder="共同回忆总结" />
                                                <div className="flex gap-2">
                                                    <button onClick={() => setEditingTopicBoxId(null)} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-bold">取消</button>
                                                    <button onClick={() => void saveTopicBoxEdit(box.id)} className="flex-1 py-2 rounded-xl bg-violet-500 text-white text-[11px] font-bold">保存并同步卡片</button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="flex items-start gap-2">
                                                    <div className="w-8 h-8 rounded-xl bg-violet-50 flex items-center justify-center shrink-0">💬</div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="text-xs font-bold text-slate-700">{box.title}</div>
                                                        <div className="text-[9px] text-slate-400 mt-0.5">归档 {box.messageCount} 条 · {new Date(box.createdAt).toLocaleDateString('zh-CN')}</div>
                                                    </div>
                                                </div>
                                                <GroupTopicDate box={box} />
                                                <p className="mt-2.5 text-[11px] leading-5 text-slate-600 whitespace-pre-wrap">{box.summary}</p>
                                                <div className="mt-3 flex gap-2 justify-end">
                                                    <button onClick={() => { setEditingTopicBoxId(box.id); setTopicTitleDraft(box.title); setTopicSummaryDraft(box.summary); }} className="px-3 py-1.5 rounded-lg bg-violet-50 text-violet-600 text-[10px] font-bold">修改</button>
                                                    <button onClick={() => void deleteTopicBox(box.id)} className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-500 text-[10px] font-bold">删除</button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                );
                            })}
                            {(activeGroup?.topicBoxes?.length || 0) === 0 && (
                                <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-5 text-center text-[10px] text-slate-400">聊天还在近期热区里。内容足够多后，会自动出现第一只公共话题盒。</div>
                            )}
                        </div>
                    </div>

</section>}
              {groupPage==='管理'&&<section>                    {/* Danger Zone */}
                    <div className="pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-bold text-red-400 uppercase tracking-widest mb-3 block">危险区域</label>
                        
                        <div className="flex items-center gap-2 mb-3 cursor-pointer" onClick={() => setPreserveContext(!preserveContext)}>
                             <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${preserveContext ? 'bg-violet-500 border-violet-500' : 'bg-slate-100 border-slate-300'}`}>
                                 {preserveContext && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                             </div>
                             <span className="text-xs text-slate-600">清空时保留最后10条记录 (维持语境)</span>
                        </div>

                        <div className="flex gap-2">
                            <button onClick={handleClearHistory} className="flex-1 py-3 bg-red-50 text-red-500 font-bold rounded-2xl border border-red-100 active:scale-95 transition-transform flex items-center justify-center gap-2 text-xs">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                                清空聊天
                            </button>
                            <button onClick={() => { if(activeGroup) handleDeleteGroup(activeGroup.id); }} className="flex-1 py-3 text-white bg-red-500 hover:bg-red-600 rounded-2xl text-xs font-bold transition-colors shadow-lg shadow-red-200">解散群聊</button>
                        </div>
                        <button type="button" disabled={isTyping || isSummarizing} onClick={() => {
                            if (!activeGroup) return;
                            setModalType('none');
                            setCleanupGroup(activeGroup.id);
                        }} className="mt-2 w-full rounded-2xl border border-red-100 bg-red-50 py-3 text-xs font-bold text-red-700 disabled:opacity-50">清理指定范围 / 保留最近 N 条</button>
                    </div>
</section>}
              </main>
            </div>}

            {/* Message Options Modal */}
            <Modal isOpen={modalType === 'message-options'} title="消息操作" onClose={() => { setModalType('none'); setSelectedMessage(null); }}>
                <div className="space-y-3">
                    <button
                        onClick={() => {
                            if (selectedMessage) setReplyTarget(selectedMessage);
                            setModalType('none');
                            setSelectedMessage(null);
                        }}
                        className="w-full py-3 bg-violet-50 text-violet-600 font-medium rounded-2xl active:bg-violet-100 transition-colors flex items-center justify-center gap-2"
                    >
                        引用 / 回复
                    </button>
                    <button onClick={handleEnterSelectionMode} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2">
                        多选 / 批量删除
                    </button>
                    {selectedMessage?.type === 'text' && (
                        <button onClick={handleCopyMessage} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2">
                            复制文字
                        </button>
                    )}
                    {selectedMessage?.type === 'text' && (
                        <button onClick={handleStartEditMessage} className="w-full py-3 bg-slate-50 text-slate-700 font-medium rounded-2xl active:bg-slate-100 transition-colors flex items-center justify-center gap-2">
                            修改内容
                        </button>
                    )}
                    <button onClick={handleDeleteSingleMessage} className="w-full py-3 bg-red-50 text-red-500 font-medium rounded-2xl active:bg-red-100 transition-colors flex items-center justify-center gap-2">
                        删除消息
                    </button>
                </div>
            </Modal>

            {/* Edit Message Modal */}
            <Modal
                isOpen={modalType === 'edit-message'} title="编辑内容" onClose={() => { setModalType('none'); setSelectedMessage(null); }}
                footer={<><button onClick={() => { setModalType('none'); setSelectedMessage(null); }} className="flex-1 py-3 bg-slate-100 text-slate-700 rounded-2xl">取消</button><button onClick={confirmEditMessage} className="flex-1 py-3 bg-primary text-white font-bold rounded-2xl">保存</button></>}
            >
                <textarea
                    value={editContent}
                    onChange={e => setEditContent(e.target.value)}
                    className="w-full h-32 bg-slate-100 rounded-2xl p-4 resize-none focus:ring-1 focus:ring-primary/20 transition-all text-sm text-slate-800 leading-relaxed"
                />
            </Modal>

            {/* Transfer Modal — 红包 2.0：拼手气 / 专属 */}
            <Modal isOpen={modalType === 'transfer'} title="发送红包" onClose={() => setModalType('none')} footer={<button onClick={handleSendPacket} className="w-full py-3 bg-orange-500 text-white font-bold rounded-2xl shadow-lg shadow-orange-200">塞进红包</button>}>
                <div className="space-y-4">
                    {/* Tab 切换 */}
                    <div className="flex gap-2">
                        {([['lucky', '拼手气'], ['direct', '专属']] as const).map(([key, label]) => (
                            <button
                                key={key}
                                onClick={() => setPacketTab(key)}
                                className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${packetTab === key ? 'bg-orange-500 text-white shadow-md' : 'bg-slate-100 text-slate-500'}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    <div className="text-center py-2 animate-bounce"><img src={twemojiUrl('1f9e7')} alt="red envelope" className="w-12 h-12 mx-auto" /></div>

                    <input type="number" value={transferAmount} onChange={e => setTransferAmount(e.target.value)} placeholder={packetTab === 'lucky' ? '总金额' : '金额'} className="w-full px-4 py-4 bg-slate-100 rounded-2xl text-center text-2xl font-bold outline-none text-slate-800 placeholder:text-slate-300" autoFocus />

                    {packetTab === 'lucky' ? (
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">份数（大家抢，随机金额）</label>
                            <input type="number" value={packetShares} onChange={e => setPacketShares(e.target.value)} min={1} className="w-full px-4 py-3 bg-slate-100 rounded-2xl text-center text-lg font-bold outline-none text-slate-800" />
                        </div>
                    ) : (
                        <div>
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">发给谁（只有 ta 能收）</label>
                            <div className="grid grid-cols-4 gap-2 max-h-36 overflow-y-auto pr-1">
                                {(activeGroup?.members || []).map(mid => {
                                    const c = characters.find(ch => ch.id === mid);
                                    if (!c) return null;
                                    return (
                                        <div key={mid} onClick={() => setPacketTargetId(mid)} className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-all cursor-pointer ${packetTargetId === mid ? 'border-orange-500 bg-orange-50 ring-1 ring-orange-500' : 'border-slate-100 bg-white hover:border-slate-300'}`}>
                                            <TokenImg value={c.avatar} className="w-10 h-10 rounded-full object-cover" />
                                            <span className="text-[9px] text-slate-600 truncate w-full text-center font-medium">{c.name}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <input value={packetNote} onChange={e => setPacketNote(e.target.value)} placeholder="恭喜发财（祝福语，可不填）" className="w-full px-4 py-3 bg-slate-100 rounded-2xl text-sm outline-none text-slate-700 placeholder:text-slate-300" />
                </div>
            </Modal>

            {/* Packet Detail Modal — 领取明细 + 用户抢/收/退 */}
            <Modal isOpen={modalType === 'packet-detail'} title="红包详情" onClose={() => { setModalType('none'); setSelectedPacketId(null); }}>
                {(() => {
                    const pMsg = messages.find(m => m.id === selectedPacketId);
                    const meta = pMsg?.metadata as GroupPacketMeta | undefined;
                    if (!pMsg || !meta?.packet) return <div className="text-center text-xs text-slate-400 py-6">这个红包的数据不见了</div>;
                    const status = effectivePacketStatus(meta, Date.now());
                    const senderName = pMsg.role === 'user' ? userProfile.name : nameOf(pMsg.charId);
                    const userClaimed = meta.claims.some(c => c.claimantId === 'user');
                    const canGrabLucky = meta.packetType === 'lucky' && status === 'pending' && !userClaimed;
                    const canResolveDirect = meta.packetType === 'direct' && status === 'pending' && meta.targetId === 'user';
                    return (
                        <div className="space-y-4">
                            <div className="text-center">
                                <div className="text-4xl mb-1">🧧</div>
                                <div className="font-bold text-slate-800">{senderName} 的{meta.packetType === 'lucky' ? '拼手气' : '专属'}红包</div>
                                <div className="text-xs text-slate-400 mt-1">「{meta.note}」</div>
                                <div className="text-2xl font-black text-orange-500 mt-2">¥{meta.totalAmount}</div>
                                {meta.packetType === 'lucky' && (
                                    <div className="text-[10px] text-slate-400 mt-1">共 {meta.shares} 份 · 已领 {meta.claims.length} 份{status === 'expired' ? ' · 已过期' : ''}</div>
                                )}
                                {meta.packetType === 'direct' && (
                                    <div className="text-[10px] text-slate-400 mt-1">发给 {nameOf(meta.targetId || '')} · {status === 'pending' ? '待领取' : status === 'done' ? '已收下' : status === 'returned' ? '已退回' : '已过期'}</div>
                                )}
                            </div>

                            {meta.claims.length > 0 && (
                                <div className="space-y-2 max-h-44 overflow-y-auto">
                                    {meta.claims.map((c, i) => {
                                        const avatar = c.claimantId === 'user' ? userProfile.avatar : characters.find(ch => ch.id === c.claimantId)?.avatar;
                                        return (
                                            <div key={i} className="flex items-center gap-3 bg-slate-50 rounded-xl px-3 py-2">
                                                <TokenImg value={avatar} className="w-8 h-8 rounded-full object-cover" />
                                                <div className="flex-1 min-w-0">
                                                    <div className="text-xs font-bold text-slate-700 truncate">{nameOf(c.claimantId)}</div>
                                                    <div className="text-[9px] text-slate-400">{new Date(c.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                                                </div>
                                                <div className="text-sm font-black text-orange-500">¥{c.amount}</div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {canGrabLucky && (
                                <button onClick={() => handleUserPacketAction(pMsg, 'claim')} className="w-full py-3 bg-gradient-to-r from-orange-500 to-rose-500 text-white font-bold rounded-2xl shadow-lg shadow-orange-200 active:scale-95 transition-transform">
                                    抢红包
                                </button>
                            )}
                            {canResolveDirect && (
                                <div className="flex gap-2">
                                    <button onClick={() => handleUserPacketAction(pMsg, 'claim')} className="flex-1 py-3 bg-orange-500 text-white font-bold rounded-2xl shadow-lg shadow-orange-200 active:scale-95 transition-transform">收下</button>
                                    <button onClick={() => handleUserPacketAction(pMsg, 'return')} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95 transition-transform">退回</button>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </Modal>

            {/* 群「白框自定义」底部 sheet —— 写到 group.chromeCustomCss，叠加在全局之上（对齐私聊做法） */}
            {activeGroup && modalType === 'chrome-css' && (
                <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/5" onClick={() => setModalType('none')}>
                    <div
                        className="w-full max-h-[68vh] overflow-y-auto rounded-t-3xl border-t border-white/60 bg-white/95 text-slate-800 p-5 shadow-[0_-12px_40px_rgba(15,23,42,0.18)] backdrop-blur-xl [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="mb-2 flex items-start justify-between">
                            <div>
                                <div className="text-sm font-bold text-slate-800">白框自定义 · {activeGroup.name}</div>
                                <div className="mt-0.5 text-[10px] text-slate-400">↑ 上方群聊界面即实时预览；仅对本群生效，叠加在全局设置之上。</div>
                            </div>
                            <button onClick={() => setModalType('none')} className="px-2 text-xl leading-none text-slate-400 hover:text-slate-600">{'×'}</button>
                        </div>
                        <ChromeCssEditor
                            value={activeGroup.chromeCustomCss || ''}
                            onChange={(css) => { const patch={chromeCustomCss:css,social:{...activeGroup.social,whitebox:'custom' as const,qq:false}};updateGroup(activeGroup.id,patch);setActiveGroup({...activeGroup,...patch}); }}
                        />
                    </div>
                    {/* 脱离 CSS 控制的救援键：portal 到 body + id 守护，坏 CSS 也点得到（逐字复用私聊方案） */}
                    {createPortal(
                        <>
                            <style>{`#sully-safe-reset{position:fixed!important;top:calc(var(--safe-top) + 6px)!important;left:50%!important;transform:translateX(-50%)!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;display:flex!important;z-index:2147483647!important;}`}</style>
                            <button
                                id="sully-safe-reset"
                                onClick={() => {const patch={social:{...activeGroup.social,whitebox:'qq' as const,qq:true}};updateGroup(activeGroup.id,patch);setActiveGroup({...activeGroup,...patch});addToast('已还原本群白框','success');}}
                                style={{
                                    position: 'fixed', top: 'calc(var(--safe-top) + 6px)', left: '50%', transform: 'translateX(-50%)',
                                    zIndex: 2147483647, display: 'flex', alignItems: 'center', gap: '4px',
                                    padding: '5px 12px', borderRadius: '999px',
                                    background: 'rgba(15,23,42,0.62)', color: '#fff', fontSize: '11px', fontWeight: 700,
                                    border: '1px solid rgba(255,255,255,0.3)', cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,0.35)',
                                }}
                            >⟲ 还原本群白框</button>
                        </>,
                        document.body,
                    )}
                </div>
            )}

            {/* 群「提示音」底部 sheet —— 默认独立存 group.chatSound；绑定后写进 chromeCustomCss 的 @sully-sound 指令 */}
            {activeGroup && modalType === 'chrome-sound' && (() => {
                const boundSound = parseWhiteboxSound(activeGroup.chromeCustomCss);
                const isBound = !!activeGroup.chatSoundBound || !!boundSound;
                const curSound: WhiteboxSound | null = isBound ? boundSound : (activeGroup.chatSound || null);
                const applyGroup = (patch: Partial<GroupProfile>) => { updateGroup(activeGroup.id, patch); setActiveGroup({ ...activeGroup, ...patch }); };
                const changeSound = (s: WhiteboxSound | null) => {
                    if (isBound) {
                        applyGroup({ chromeCustomCss: upsertWhiteboxSound(activeGroup.chromeCustomCss || '', s), chatSound: undefined });
                    } else {
                        applyGroup({ chatSound: s || undefined });
                    }
                };
                const changeBound = (b: boolean) => {
                    if (b) {
                        applyGroup({ chromeCustomCss: upsertWhiteboxSound(activeGroup.chromeCustomCss || '', curSound), chatSound: undefined, chatSoundBound: true });
                    } else {
                        applyGroup({ chromeCustomCss: stripWhiteboxSoundDirective(activeGroup.chromeCustomCss || ''), chatSound: curSound || undefined, chatSoundBound: false });
                    }
                };
                return (
                    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/5" onClick={() => setModalType('none')}>
                        <div
                            className="w-full max-h-[68vh] overflow-y-auto rounded-t-3xl border-t border-white/60 bg-white/95 text-slate-800 p-5 shadow-[0_-12px_40px_rgba(15,23,42,0.18)] backdrop-blur-xl [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                            style={{ paddingBottom: 'calc(1.25rem + var(--safe-bottom))' }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="mb-3 flex items-start justify-between">
                                <div>
                                    <div className="text-sm font-bold text-slate-800">提示音 · {activeGroup.name}</div>
                                    <div className="mt-0.5 text-[10px] text-slate-400">成员新发的消息成为最新一条时响一次。默认独立于白框，可选绑定一起分享。</div>
                                </div>
                                <button onClick={() => setModalType('none')} className="px-2 text-xl leading-none text-slate-400 hover:text-slate-600">{'×'}</button>
                            </div>
                            <WhiteboxSoundEditor
                                sound={curSound}
                                bound={isBound}
                                onChangeSound={changeSound}
                                onChangeBound={changeBound}
                                hint={<>🔔 只在 <b>成员新发的消息成为最新一条</b> 时响一次。这里是<b>本群专属</b>；不设则用「外观 → 聊天界面」里的全局默认提示音。</>}
                            />
                        </div>
                    </div>
                );
            })()}


            {/* HTML 模式自定义提示词 Modal（瓦片右键/长按进入） */}
            <Modal
                isOpen={modalType === 'html-prompt'} title="HTML 模式 · 自定义提示词" onClose={() => setModalType('none')}
                footer={<button onClick={() => { if (activeGroup) { updateGroup(activeGroup.id, { htmlModeCustomPrompt: tempHtmlPrompt }); setActiveGroup({ ...activeGroup, htmlModeCustomPrompt: tempHtmlPrompt }); } setModalType('none'); addToast('已保存', 'success'); }} className="w-full py-3 bg-fuchsia-500 text-white font-bold rounded-2xl shadow-lg shadow-fuchsia-200">保存</button>}
            >
                <div className="space-y-3">
                    <p className="text-[10px] text-slate-400 leading-relaxed">追加在内置 HTML 提示词之后（不覆盖）。可以写卡片风格偏好、常用配色、想要的卡片类型等。</p>
                    <textarea
                        value={tempHtmlPrompt}
                        onChange={e => setTempHtmlPrompt(e.target.value)}
                        placeholder="例如：卡片统一用暖色系、圆角 16px；多用进度条和标签组……"
                        className="w-full h-36 bg-slate-100 rounded-2xl p-4 resize-none focus:ring-1 focus:ring-fuchsia-300 transition-all text-sm text-slate-800 placeholder:text-slate-400 leading-relaxed"
                    />
                </div>
            </Modal>

            {confirmDialog}
            {activeGroup && cleanupGroup === activeGroup.id && <ChatHistoryCleanupModal key={cleanupGroup}
                character={{ id: activeGroup.id, name: activeGroup.name }} group={{ nameOf }}
                onClose={() => setCleanupGroup(null)} onDeleted={handleHistoryCleanupDone} />}
            {searchPage!=='closed' && activeGroup && <ChatHistorySearch key={'search:'+activeGroup.id} scene="群聊" charId="" groupId={activeGroup.id}
                userName={userProfile.name} nameOf={m=>nameOf(m.charId)} accept={m=>m.type!=='secret_note'}
                hidden={searchPage==='away'} onClose={()=>{jumpRequest.current++;setSearchPage('closed');}}
                onJump={async id=>{
                    const ok=await focusGroupResult(id);
                    if(ok) setSearchPage('away');
                    return ok;
                }} />}
            {recordManagerOpen && activeGroup && <ChatRecordManager key={"records:"+activeGroup.id} owner={{ id: activeGroup.id, group: true }} name={activeGroup.name} onFind={() => {setRecordManagerOpen(false);setSearchPage("open");}} onClose={() => setRecordManagerOpen(false)} onImported={() => { void refreshMessages(activeGroup.id); }} />}

        </div>
    );
};

export default GroupChat;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
