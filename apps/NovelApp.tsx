import {readState as readRelationships} from '../features/interweave/storage';

import '../components/novel/novel.css';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useOS } from '../context/OSContext';
import { NovelBook, NovelCreativeIdentity, NovelCreativeSettings, NovelNarration, NovelProtagonist, CharacterProfile } from '../types';
import Modal from '../components/os/Modal';
import ConfirmDialog from '../components/os/ConfirmDialog';
import { processImage } from '../utils/file';
import { NOVEL_THEMES, NOVEL_WRITING_STYLES, analyzeWriterPersonaSimple, buildNovelChapterContext, estimateNovelTokens, getNovelWorldbookMembers, importedNovelProtagonist, getNovelFocusPeople, normalizeNovelNarration, novelIncludesUser, novelThemeStyle } from '../utils/novelUtils';
import NovelNarrationSettings, { NarrativePersonSelect } from '../components/novel/NovelNarrationSettings';
import NovelWriter from '../components/novel/NovelWriter';
import { CharacterGroupFilterBar, filterCharactersByGroup, GROUP_FILTER_ALL } from '../components/character/CharacterGroupFilter';
import { Robot, MaskHappy, PenNib, Books, FolderOpen } from '@phosphor-icons/react';
import { trackEvent } from '../utils/analytics';
import TokenImg from '../components/novel/NovelAvatar';
import { PencilSimple as BookEdit, Trash as BookTrash } from '@phosphor-icons/react';
import NovelThemePicker,{NovelMotif,NOVEL_DEFAULT_THEME,novelMotif} from '../components/novel/NovelThemePicker';

const NovelApp: React.FC = () => {
    const { closeApp, novels, addNovel, updateNovel, deleteNovel, characters, updateCharacter, apiConfig, addToast, userProfile, worldbooks, characterGroups } = useOS();
    
    // Navigation State
    const [view, setView] = useState<'shelf' | 'create' | 'write' | 'settings' | 'library'>('shelf');
    const [selectedBook, setActiveBook] = useState<NovelBook | null>(null);
    const activeBook = novels.find(book => book.id === selectedBook?.id) || selectedBook;
    const [activeTheme, setActiveTheme] = useState(() => NOVEL_THEMES.find(t=>t.id===NOVEL_DEFAULT_THEME) || NOVEL_THEMES[0]);

    // Create / Settings Form
    const [settingsTab, setSettingsTab] = useState<'书稿' | '人物' | '叙述' | '资料'>('书稿');
    const [showWriterPicker, setShowWriterPicker] = useState(false);
    const [shelfFilter, setShelfFilter] = useState('all');
    const [worldbookQuery, setWorldbookQuery] = useState('');
    const [tempTitle, setTempTitle] = useState('');
    const [tempSubtitle, setTempSubtitle] = useState('');
    const [tempSummary, setTempSummary] = useState('');
    const [creativeSettings, setCreativeSettings] = useState<NovelCreativeSettings>({});
    const [creativeIdentity, setCreativeIdentity] = useState<NovelCreativeIdentity>('collaborative');
    const [userAsProtagonist, setUserAsProtagonist] = useState(false);
    const includeUser = novelIncludesUser({ creativeIdentity, userAsProtagonist });
    const [writingMode, setWritingMode] = useState<NovelBook['writingMode']>('chapters');
    const [tokenLimits, setTokenLimits] = useState<NonNullable<NovelBook['tokenLimits']>>({});
    const [targetWords, setTargetWords] = useState('');
    const [relationshipNetworkIds,setRelationshipNetworkIds]=useState<string[]>([]);
    const [relationshipNetworks,setRelationshipNetworks]=useState<Array<{id:string;name:string}>>([]);
    useEffect(()=>{void readRelationships().then(s=>setRelationshipNetworks(s.networks)).catch(()=>{});},[]);
    const [sourceSettings, setSourceSettings] = useState<NonNullable<NovelBook['sourceSettings']>>({});
    const [chapterContext, setChapterContext] = useState<NonNullable<NovelBook['chapterContext']>>({});
    const [narration, setNarration] = useState<NovelNarration>({});
    const [tempWorld, setTempWorld] = useState('');
    const [selectedCollaborators, setSelectedCollaborators] = useState<Set<string>>(new Set());
    const [collabGroupId, setCollabGroupId] = useState(GROUP_FILTER_ALL); // 共创者选择的分组筛选
    const [tempProtagonists, setTempProtagonists] = useState<NovelProtagonist[]>([]);
    
    // Cover Image State
    const [settingsOrigin, setSettingsOrigin] = useState<'shelf' | 'write'>('write');
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const formVersion = useRef(0);
    const uploadVersion = useRef(0);
    const saveLock = useRef(false);
    const invalidateUpload = () => {
        uploadVersion.current++;
        setUploading(false);
    };
    const resetRequests = () => {
        formVersion.current++;
        invalidateUpload();
        saveLock.current = false;
        setSaving(false);
    };
    const [coverInputUrl, setCoverInputUrl] = useState('');
    const [tempCoverImage, setTempCoverImage] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);
    
    // Protagonist Modal State
    const [editingProtagonist, setEditingProtagonist] = useState<NovelProtagonist | null>(null);
    const [isProtagonistModalOpen, setIsProtagonistModalOpen] = useState(false);
    
    // Protagonist Import State
    const [isProtoImportOpen, setIsProtoImportOpen] = useState(false);
    const [importTab, setImportTab] = useState<'system' | 'history'>('system');

    // Worldbook Import Modal State
    const [isWorldbookModalOpen, setIsWorldbookModalOpen] = useState(false);

    // Persona View Modal State
    const [showPersonaModal, setShowPersonaModal] = useState(false);
    const [libraryPersonaChar, setLibraryPersonaChar] = useState<CharacterProfile | null>(null);
    const [libraryGroupId, setLibraryGroupId] = useState(GROUP_FILTER_ALL); // 角色库的分组筛选
    const [isEditingPersona, setIsEditingPersona] = useState(false);
    const [personaDraft, setPersonaDraft] = useState('');

    // 弹窗展示期间角色可能被 updateCharacter 更新（如保存档案后），始终从 characters 取最新数据
    const libraryChar = useMemo(() => libraryPersonaChar ? (characters.find(c => c.id === libraryPersonaChar.id) || libraryPersonaChar) : null, [libraryPersonaChar, characters]);

    const closePersonaModal = () => { setShowPersonaModal(false); setIsEditingPersona(false); };

    const startEditPersona = () => {
        if (!libraryChar) return;
        setPersonaDraft(libraryChar.writerPersona || analyzeWriterPersonaSimple(libraryChar));
        setIsEditingPersona(true);
    };

    const savePersonaDraft = () => {
        if (!libraryChar) return;
        if (!personaDraft.trim()) { addToast('档案内容不能为空', 'error'); return; }
        updateCharacter(libraryChar.id, { writerPersona: personaDraft.trim(), writerPersonaGeneratedAt: Date.now() });
        setIsEditingPersona(false);
        addToast('创作档案已保存', 'success');
        trackEvent('保存角色创作档案');
    };

    // Dialog
    const [confirmDialog, setConfirmDialog] = useState<{ isOpen: boolean; title: string; message: string; variant: 'danger' | 'warning' | 'info'; confirmText?: string; onConfirm: () => void; } | null>(null);

    // Writer State (Lifted slightly for init)
    const [targetCharId, setTargetCharId] = useState<string | null>(null);
    useAppShortcut(ShortcutAppID.Novel, intent => {
        resetRequests();
        setShowPersonaModal(false); setIsEditingPersona(false);
        if (intent.entryId === 'library') {
            const target = characters.find(c => c.id === intent.characterId);
            setView('library'); setLibraryPersonaChar(target || null); setShowPersonaModal(!!target);
        } else if (intent.entryId === 'create') { resetTempState(); setActiveTheme(getTheme(NOVEL_DEFAULT_THEME)); setView('create'); }
        else {
            const target = novels.find(book => book.id === intent.resourceId);
            setActiveBook(target || null); setTargetCharId(null); setView(target ? 'write' : 'shelf');
            if (intent.resourceId && !target) addToast('这份书稿已不存在，请重新设置槽位', 'error');
        }
    });

    // Helpers
    const getTheme = (styleId: string) => NOVEL_THEMES.find(t => t.id === styleId) || NOVEL_THEMES[0];

    const collaborators = useMemo(() => {
        if (!activeBook) return [];
        return characters.filter(c => activeBook.collaboratorIds.includes(c.id));
    }, [activeBook, characters]);

    const historyProtagonists = useMemo(() => {
        const all: NovelProtagonist[] = [];
        const seen = new Set<string>();
        novels.forEach(n => {
            n.protagonists.forEach(p => {
                const key = `${p.name}-${p.role}`;
                if (!seen.has(key)) { seen.add(key); all.push(p); }
            });
        });
        return all;
    }, [novels]);

    useEffect(() => {
        if (activeBook && collaborators.length > 0 && !targetCharId) {
            setTargetCharId(collaborators[0].id);
        }
    }, [activeBook, collaborators]);

    useEffect(() => {
        if (activeBook && view === 'write') {
            setActiveTheme(getTheme(activeBook.coverStyle));
        }
    }, [activeBook, view]);

    // --- CRUD ---

    const focusPeople = useMemo(() => getNovelFocusPeople({ collaboratorIds: [...selectedCollaborators], protagonists: tempProtagonists }, characters), [selectedCollaborators, tempProtagonists, characters]);
    useEffect(() => {
        if (view !== 'settings' && view !== 'create') return;
        const next = normalizeNovelNarration(narration, focusPeople, includeUser);
        if (JSON.stringify(next.viewpoint) !== JSON.stringify(narration.viewpoint)) {
            setNarration(next);
            addToast('原视角人物已不可用，已恢复自动或有效视角，请核对叙述设置', 'info');
        }
    }, [focusPeople, view, narration, includeUser]);
    const availableBooks = new Map<string, { title: string; owners: string[] }>();
    const sourceMembers = getNovelWorldbookMembers({
        collaboratorIds: [...selectedCollaborators], protagonists: tempProtagonists, narration,
    }, characters);
    for (const character of sourceMembers) {
        for (const book of character.mountedWorldbooks || []) {
            const available = availableBooks.get(book.id);
            if (available) available.owners.push(character.name);
            else availableBooks.set(book.id, { title: book.title, owners: [character.name] });
        }
    }

    const handleCreateBook = async () => {
        const newBook: NovelBook = {
            id: `novel-${Date.now()}`,
            title: tempTitle.trim(), subtitle: tempSubtitle, summary: tempSummary.trim(),
            coverStyle: activeTheme.id, coverImage: coverInputUrl.trim() || tempCoverImage, worldSetting: tempWorld,
            collaboratorIds: Array.from(selectedCollaborators), protagonists: tempProtagonists, narration: normalizeNovelNarration(narration, focusPeople, includeUser), creativeSettings, creativeIdentity, userAsProtagonist, writingMode, sourceSettings, relationshipNetworkIds, tokenLimits, targetWords: Number(targetWords) || undefined,
            segments: [], createdAt: Date.now(), lastActiveAt: Date.now()
        };
        const version = formVersion.current;
        await addNovel(newBook);
        if (version !== formVersion.current) return;
        setActiveBook(newBook);
        setView('write');
        resetTempState();
        trackEvent('新建一本书稿');
    };

    const handleEditBookSettings = (book: NovelBook, origin: 'shelf' | 'write') => {
        resetRequests();
        setSettingsOrigin(origin);
        setActiveBook(book);
        setCoverInputUrl(/^https?:/i.test(book.coverImage || '') ? book.coverImage! : '');
        setSettingsTab('书稿');
        setWorldbookQuery('');
        setTempTitle(book.title || '');
        setTempSubtitle(book.subtitle || '');
        setTempSummary(book.summary || '');
        setTempWorld(book.worldSetting || '');
        setNarration(book.narration || {});
        setChapterContext(book.chapterContext || {});
        setSourceSettings(book.sourceSettings || {});setRelationshipNetworkIds(book.relationshipNetworkIds || []);
        setCreativeIdentity(book.creativeIdentity || 'collaborative');
        setUserAsProtagonist(book.userAsProtagonist === true);
        setWritingMode(book.writingMode || 'chapters');
        setTargetWords(String(book.targetWords || ''));
        setTokenLimits(book.tokenLimits || {});
        setCreativeSettings(book.creativeSettings || {});
        setActiveTheme(getTheme(book.coverStyle));
        setTempCoverImage(book.coverImage || '');
        setSelectedCollaborators(new Set(book.collaboratorIds));
        setTempProtagonists(book.protagonists);
        setView('settings');
        trackEvent('打开小说设定页');
    };

    const handleSaveSettings = async () => {
        if (!activeBook) return;
        const updated = {
            title: tempTitle.trim(), subtitle: tempSubtitle, summary: tempSummary.trim(),
            worldSetting: tempWorld, coverStyle: activeTheme.id, coverImage: coverInputUrl.trim() || tempCoverImage,
            collaboratorIds: Array.from(selectedCollaborators), protagonists: tempProtagonists, narration: normalizeNovelNarration(narration, focusPeople, includeUser), creativeSettings, creativeIdentity, userAsProtagonist, writingMode, sourceSettings, relationshipNetworkIds, tokenLimits, targetWords: Number(targetWords) || undefined,
            chapterContext, lastActiveAt: Date.now()
        };
        const version = formVersion.current;
        await updateNovel(activeBook.id, updated);
        if (version !== formVersion.current) return;
        setActiveBook({ ...activeBook, ...updated });
        setView(settingsOrigin);
        addToast('设定已更新，内容完好', 'success');
    };

    const submitBook = async () => {
        if (uploading || saveLock.current) return;
        const version = formVersion.current;
        saveLock.current = true;
        setSaving(true);
        try {
            if (view === 'create') await handleCreateBook();
            else await handleSaveSettings();
        } catch (error) {
            console.warn('[Novel] 书稿保存失败', error);
            if (version === formVersion.current) addToast('书稿保存失败，已保留填写内容，请重试', 'error');
        } finally {
            if (version === formVersion.current) { saveLock.current = false; setSaving(false); }
        }
    };

    const resetTempState = () => {
        resetRequests();
        setSettingsTab('书稿');
        setWorldbookQuery('');
        setNarration({});
        setChapterContext({});
        setSourceSettings({});setRelationshipNetworkIds([]);
        setCreativeIdentity('collaborative');
        setUserAsProtagonist(false);
        setWritingMode('chapters');
        setTargetWords('');
        setTokenLimits({});
        setCreativeSettings({});
        setTempTitle(''); setTempSubtitle(''); setTempSummary(''); setTempWorld(''); setSelectedCollaborators(new Set()); setTempProtagonists([]); setTempCoverImage(''); setCoverInputUrl('');
    };

    const handleDeleteBook = async (id: string) => {
        setConfirmDialog({
            isOpen: true, title: '删除作品', message: '确定要删除这本小说吗？此操作无法撤销。', variant: 'danger',
            onConfirm: async () => {
                setConfirmDialog(null);
                try {
                    await deleteNovel(id);
                    addToast('已删除', 'success');
                    trackEvent('删除一本书稿');
                } catch { addToast('删除失败，请重试', 'error'); }
            }
        });
    };

    // --- Cover Image Logic ---
    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file && !saveLock.current) {
            const version = ++uploadVersion.current;
            setUploading(true);
            try {
                const base64 = await processImage(file, { maxWidth: 800, quality: 0.8 });
                if (version !== uploadVersion.current) return;
                setCoverInputUrl('');
                setTempCoverImage(base64);
                trackEvent('上传书稿封面图');
            } catch (error) {
                console.warn('[Novel] 封面图处理失败', error);
                if (version === uploadVersion.current) addToast('图片处理失败', 'error');
            } finally {
                if (version === uploadVersion.current) setUploading(false);
            }
        }
    };


    // --- Protagonist Management ---
    const openProtagonistEdit = (p?: NovelProtagonist) => {
        setEditingProtagonist(p || { id: `proto-${Date.now()}`, name: '', role: '主角', description: '' });
        setIsProtagonistModalOpen(true);
    };

    const saveProtagonist = () => {
        if (!editingProtagonist || !editingProtagonist.name.trim()) { addToast('角色名不能为空', 'error'); return; }
        setTempProtagonists(prev => {
            const exists = prev.find(p => p.id === editingProtagonist.id);
            return exists ? prev.map(p => p.id === editingProtagonist.id ? editingProtagonist : p) : [...prev, editingProtagonist];
        });
        setIsProtagonistModalOpen(false);
        setEditingProtagonist(null);
        trackEvent('保存一个剧中人');
    };

    const handleImportProtagonist = (p: Omit<NovelProtagonist, 'id' | 'role'> & { role?: string }) => {
        const newP: NovelProtagonist = { id: `proto-${Date.now()}-${Math.random()}`, sourceCharacterId: p.sourceCharacterId, narrativePerson: p.narrativePerson, name: p.name, role: p.role || '主角', description: p.description || '' };
        setTempProtagonists(prev => [...prev, newP]);
        setIsProtoImportOpen(false);
        addToast(`已导入角色: ${p.name}`, 'success');
        trackEvent('导入一个剧中人', { source: importTab });
    };

    const importWorldbook = (wb: any) => {
        const textToAppend = `\n\n【${wb.title}】\n${wb.content}`;
        setTempWorld(prev => (prev + textToAppend).trim());
        setIsWorldbookModalOpen(false);
        addToast(`已导入设定: ${wb.title}`, 'success');
        trackEvent('导入一条世界书设定');
    };

    const ProtagonistCard = ({ p, onDelete, onClick }: { p: NovelProtagonist, onDelete?: () => void, onClick?: () => void }) => (
        <div onClick={onClick} className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm relative group cursor-pointer hover:border-slate-400 transition-colors">
            <div className="font-bold text-slate-800 text-sm flex justify-between"><span>{p.name}</span><span className="text-[10px] bg-slate-100 px-1.5 rounded text-slate-500 font-normal">{p.role}</span></div>
            <div className="text-xs text-slate-500 mt-1 line-clamp-2">{p.description || "未填写小说专属设定"} · {({ first: "第一人称", second: "第二人称", third: "第三人称", auto: "自动人称" })[p.narrativePerson || "auto"]}</div>
            {onDelete && <button onClick={(e) => { e.stopPropagation(); onDelete(); }} aria-label={`移除${p.name}`} className="absolute top-0 right-0 p-2 text-slate-400">×</button>}
        </div>
    );

    // --- Renderers ---

    // 4. Character Library View
    if (view === 'library') {
        return (
            <div className="novel-studio novel-library h-full w-full flex flex-col font-sans" style={novelThemeStyle(NOVEL_DEFAULT_THEME)}>
                <div className="bg-white/80 backdrop-blur-md border-b border-slate-200 shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center px-6 py-3">
                    <div className="flex justify-between items-center w-full">
                        <button onClick={() => setView('shelf')} className="p-2 -ml-2 rounded-full hover:bg-slate-100 active:scale-90 transition-transform">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                        </button>
                        <span className="font-bold text-slate-800 text-lg tracking-wide">角色库</span>
                        <div className="w-8"></div>
                    </div>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar">
                    <section>
                        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2"><Robot size={14} /> 系统角色 (AI Collaborators)</h3>
                        {/* 分组筛选（没建分组时不渲染） */}
                        <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={libraryGroupId} onChange={setLibraryGroupId} className="mb-4" />
                        <div className="grid grid-cols-2 gap-4">
                            {filterCharactersByGroup(characters, characterGroups, libraryGroupId).map(c => (
                                <div key={c.id} onClick={() => { setLibraryPersonaChar(c); setShowPersonaModal(true); }} className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center gap-3 cursor-pointer hover:shadow-md transition-all active:scale-95">
                                    <TokenImg value={c.avatar} className="w-16 h-16 rounded-full object-cover border-2 border-slate-50" />
                                    <div className="text-center"><div className="font-bold text-slate-700 text-sm">{c.name}</div><div className="text-[10px] text-slate-400 mt-1 px-2 py-0.5 bg-slate-50 rounded-full">共创者</div></div>
                                </div>
                            ))}
                        </div>
                    </section>
                    <section>
                        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2"><MaskHappy size={14} /> 历史剧中人 (From History)</h3>
                        {historyProtagonists.length === 0 ? <div className="text-center py-8 text-slate-400 text-xs">暂无历史角色数据</div> : <div className="grid grid-cols-1 gap-3">{historyProtagonists.map((p, idx) => (<div key={idx} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm"><div className="flex justify-between items-start mb-2"><span className="font-bold text-slate-800">{p.name}</span><span className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded border border-indigo-100">{p.role}</span></div><p className="text-xs text-slate-500 leading-relaxed line-clamp-3">{p.description || "暂无描述"}</p></div>))}</div>}
                    </section>
                </div>

                <Modal isOpen={showPersonaModal} title={libraryChar?.name || '角色风格'} onClose={closePersonaModal} footer={
                    isEditingPersona ? (<>
                        <button onClick={() => setIsEditingPersona(false)} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform">取消</button>
                        <button onClick={savePersonaDraft} className="flex-1 py-3 bg-slate-800 text-white font-bold rounded-2xl active:scale-95 transition-transform">保存</button>
                    </>) : (<>
                        <button onClick={startEditPersona} className="flex-1 py-3 bg-indigo-50 text-indigo-600 font-bold rounded-2xl active:scale-95 transition-transform">编辑档案</button>
                        <button onClick={closePersonaModal} className="flex-1 py-3 bg-slate-100 text-slate-500 font-bold rounded-2xl active:scale-95 transition-transform">关闭</button>
                    </>)
                }>
                    <div className="max-h-[60vh] overflow-y-auto space-y-4 p-1">
                        {libraryChar ? (
                            isEditingPersona ? (
                                <div className="space-y-2">
                                    <textarea value={personaDraft} onChange={e => setPersonaDraft(e.target.value)} className="w-full h-64 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm leading-relaxed resize-none outline-none focus:border-slate-400 font-mono" />
                                    <button onClick={() => { setPersonaDraft(analyzeWriterPersonaSimple(libraryChar)); trackEvent('重置创作档案为自动分析'); }} className="text-xs text-slate-400 underline">重置为自动分析</button>
                                </div>
                            ) : (
                                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">{libraryChar.writerPersona || analyzeWriterPersonaSimple(libraryChar)}</div>
                            )
                        ) : null}
                    </div>
                </Modal>
            </div>
        );
    }

    // 1. Shelf View
    if (view === 'shelf') {
        return (
            <div className="novel-studio novel-bookshelf h-full w-full flex flex-col font-sans relative" style={novelThemeStyle(NOVEL_DEFAULT_THEME)}>
                <ConfirmDialog isOpen={!!confirmDialog} title={confirmDialog?.title || ''} message={confirmDialog?.message || ''} variant={confirmDialog?.variant} confirmText={confirmDialog?.confirmText || (confirmDialog?.onConfirm ? '确认' : 'OK')} onConfirm={confirmDialog?.onConfirm || (() => setConfirmDialog(null))} onCancel={() => setConfirmDialog(null)} />
                <div className="bg-white/80 backdrop-blur-md z-20 shrink-0 border-b border-slate-100" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="flex items-center justify-between px-6 py-3">
                    <button aria-label="返回桌面" onClick={closeApp} className="p-3 -ml-3 rounded-full hover:bg-slate-100 active:scale-95 transition-all"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg></button>
                    <span className="novel-shelf-title">笔友会</span>
                    <div className="flex gap-2">
                        <button aria-label="打开角色库" onClick={() => { setView('library'); trackEvent('打开角色库'); }} className="w-10 h-10 bg-white text-slate-600 border border-slate-200 rounded-full flex items-center justify-center shadow-sm active:scale-95 transition-transform hover:bg-slate-50"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" /></svg></button>
                        <button aria-label="新建书稿" onClick={() => { setView('create'); resetTempState(); setActiveTheme(getTheme(NOVEL_DEFAULT_THEME)); trackEvent('打开新建书稿页'); }} className="w-10 h-10 bg-slate-900 text-white rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform hover:bg-black"><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg></button>
                    </div>
                    </div>
                </div>
                <div className="novel-filters" aria-label="书稿筛选">{[['all', '全部'], ['active', '创作中'], ['done', '已完结']].map(([id, label]) => <button key={id} aria-pressed={shelfFilter === id} onClick={() => setShelfFilter(id)}>{label}</button>)}</div>
                <div className="novel-shelf-grid p-4 grid grid-cols-2 gap-3 overflow-y-auto pb-12 content-start">
                    <section className="novel-shelf-hero"><div><small>THE WRITING ROOM</small><h2>我的手稿</h2><p>{novels.length} 本书稿　·　{novels.filter(b=>b.completion?.completedAt).length} 本已完结</p></div><NovelMotif id={NOVEL_DEFAULT_THEME} className="novel-shelf-motif"/></section>
                    {novels.filter(b => shelfFilter === 'all' || (shelfFilter === 'done' ? !!b.completion?.completedAt : !b.completion?.completedAt)).map(book => {
                        const style = getTheme(book.coverStyle);
                        const wordCount = book.segments.reduce((acc, seg) => acc + (seg.type === 'story' ? seg.content.length : 0), 0);
                        const bgStyle = book.coverImage ? { backgroundImage: `url(${book.coverImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {};
                        return (
                            <div key={book.id} onClick={() => { setActiveBook(book); setView('write'); trackEvent('打开书稿写作页'); }} style={novelThemeStyle(style.id)} data-photo={!!book.coverImage} className="novel-shelf-card group relative overflow-hidden cursor-pointer flex flex-col">
                                <div className={`novel-cover shrink-0 ${style.bg} relative p-4 flex flex-col justify-end`} style={{ ...novelThemeStyle(style.id), ...bgStyle }}>
                                    <div className={`absolute inset-0 ${book.coverImage ? 'bg-black/30' : ''}`}></div>
                                    {!book.coverImage&&<NovelMotif id={style.id} className="novel-cover-motif"/>}
                                    <div className="relative z-10"><h3 className={`font-bold text-lg leading-tight line-clamp-2 ${book.coverImage ? 'text-white drop-shadow-md' : style.text}`}>{book.title?.trim() || '待命名书稿'}</h3>{book.subtitle && <p className={`text-[10px] font-bold opacity-80 uppercase tracking-wide truncate ${book.coverImage ? 'text-white' : style.text}`}>{book.subtitle}</p>}</div>
                                </div>
                                <div className="novel-book-info flex flex-col justify-between">
                                    <p className="text-xs opacity-80 mb-2">{book.completion?.completedAt ? "已完结" : "创作中"} · {book.segments.filter(s => s.focus === "chapter_summary").length + 1} 章</p>
                                    <div className="flex items-center justify-between pt-3 border-t border-slate-50"><div className="flex -space-x-2">{characters.filter(c => book.collaboratorIds.includes(c.id)).map(c => (<TokenImg key={c.id} value={c.avatar} className="w-6 h-6 rounded-full border-2 border-white object-cover" />))}</div><span className="text-[10px] text-slate-400 font-mono bg-slate-50 px-2 py-0.5 rounded-full">{(wordCount/1000).toFixed(1)}k 字</span></div>
                                </div>
                                <button onClick={e => { e.stopPropagation(); handleEditBookSettings(book, 'shelf'); }} aria-label={`编辑${book.title || "书稿"}`} className="book-edit"><BookEdit size={16}/></button>
                                <button onClick={(e) => { e.stopPropagation(); handleDeleteBook(book.id); }} aria-label={`删除${book.title || "书稿"}`} className="book-trash"><BookTrash size={16}/></button>
                            </div>
                        );
                    })}
                    {novels.length === 0 && <div className="col-span-2 flex flex-col items-center justify-center h-64 text-slate-300 gap-3"><PenNib size={48} className="opacity-50" /><span className="text-sm font-sans">点击右上角，开始创作</span></div>}
                </div>
            </div>
        );
    }

    // 2. Create / Settings View
    // 写作页打开设定时保留组件，避免丢失输入草稿和恢复内容。
    const writer = activeBook && (view === 'write' || (view === 'settings' && settingsOrigin === 'write')) ? (
        <div className="h-full w-full" hidden={view === 'settings'}>
            <NovelWriter key={activeBook.id} hiddenForSettings={view === 'settings'}
                activeBook={activeBook}
                updateNovel={updateNovel}
                characters={characters}
                userProfile={userProfile}
                apiConfig={apiConfig}
                onBack={() => setView('shelf')}
                updateCharacter={updateCharacter}
                collaborators={collaborators}
                targetCharId={targetCharId}
                setTargetCharId={setTargetCharId}
                onOpenSettings={() => handleEditBookSettings(activeBook, 'write')}
            />
        </div>
    ) : null;

    if (view === 'create' || view === 'settings') {
        return (
            <>{writer}
            <div className="novel-studio novel-settings h-full w-full flex flex-col font-sans relative" data-personal-theme={novelMotif(activeTheme.id)} style={novelThemeStyle(activeTheme.id)}>
                <ConfirmDialog isOpen={!!confirmDialog} title={confirmDialog?.title || ''} message={confirmDialog?.message || ''} variant={confirmDialog?.variant} confirmText={confirmDialog?.confirmText || (confirmDialog?.onConfirm ? '确认' : 'OK')} onConfirm={confirmDialog?.onConfirm || (() => setConfirmDialog(null))} onCancel={() => setConfirmDialog(null)} />
                <div className="bg-white border-b border-slate-200 shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)' }}>
                    <div className="h-16 flex items-center justify-between px-4">
                    <button disabled={saving} onClick={() => { resetRequests(); setView(view === 'create' ? 'shelf' : settingsOrigin); }} className="text-slate-500 text-sm">取消</button>
                    <span className="font-bold text-slate-800">{view === 'create' ? '新建书稿' : '小说设定'}</span>
                    <button disabled={saving || uploading} onClick={submitBook} className="bg-slate-800 text-white px-4 py-1.5 rounded-full text-xs font-bold shadow-md active:scale-95 transition-transform">{uploading ? '处理中' : saving ? '保存中' : '保存'}</button>
                    </div>
                </div>
                <nav aria-label="书稿设置分区" className="shrink-0 border-b border-slate-200 bg-white px-6 pb-3 pt-1">
                    <div className="mx-auto grid max-w-xl grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1">
                    {(['书稿', '人物', '叙述', '资料'] as const).map(tab => (
                        <button key={tab} type="button" aria-pressed={tab === settingsTab}
                            className={`rounded-full py-2 text-sm font-bold ${tab === settingsTab ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                            onClick={() => setSettingsTab(tab)}>{tab}</button>
                    ))}
                    </div>
                </nav>
                <div key={settingsTab} className="flex-1 min-h-0 overflow-y-auto px-4 py-4 pb-12"><div className="mx-auto max-w-xl space-y-5">
                    {settingsTab === '书稿' && <>
                    <section className="novel-book-info space-y-4">
                        <input value={tempTitle} onChange={e => setTempTitle(e.target.value)} placeholder="书名（可留空，首段正文时自拟）" className="w-full text-2xl font-bold bg-transparent border-b border-slate-200 py-2 outline-none focus:border-slate-800 font-serif" />
                        <input value={tempSubtitle} onChange={e => setTempSubtitle(e.target.value)} placeholder="卷名/副标题" className="w-full text-sm font-bold bg-transparent border-b border-slate-200 py-2 outline-none focus:border-slate-800 text-slate-600" />
                        <textarea value={tempSummary} onChange={e => setTempSummary(e.target.value)} placeholder="一句话简介（可留空，首段正文时生成）..." className="w-full h-20 bg-slate-100 rounded-xl p-3 text-sm resize-none outline-none" />
                        <p className="text-xs text-slate-400">书名和简介留空，会在首次生成正文时一起拟定；已填写的内容不会被覆盖。副标题可不填。</p>
                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">内页风格</label>
                            <NovelThemePicker value={activeTheme.id} onChange={id=>setActiveTheme(getTheme(id))} labelPrefix="主题："/>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase mb-2 block">自定义封面</label>
                            <div className="flex gap-3 items-center">
                                <div role="button" aria-label="上传封面" tabIndex={0} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click(); }} onClick={() => fileInputRef.current?.click()} className="novel-mini-cover w-16 h-24 bg-slate-100 rounded-md border border-slate-300 flex items-center justify-center cursor-pointer hover:border-slate-500 relative overflow-hidden">{tempCoverImage ? <img src={tempCoverImage} className="w-full h-full object-cover" /> : <span className="px-1 text-center text-[10px]">{tempTitle || "未命名书稿"}</span>}<input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleCoverUpload} /></div>
                                <div className="flex-1 space-y-2"><input value={coverInputUrl} disabled={saving} onChange={e => { invalidateUpload(); setCoverInputUrl(e.target.value); }}
                                    onBlur={() => { if (coverInputUrl.trim()) setTempCoverImage(coverInputUrl.trim()); }} placeholder="粘贴图片链接..." className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-400" />{tempCoverImage && <button onClick={() => { invalidateUpload(); setTempCoverImage(''); setCoverInputUrl(''); }} className="text-xs text-red-400 underline">清除封面</button>}</div>
                            </div>
                        </div>
                    </section>
                    </>}
                    {settingsTab === '人物' && <>
                    <section><h2 className="mb-2 text-sm">创作身份</h2><div className="novel-segmented">{([['ai','普通 AI'],['independent','独立执笔'],['collaborative','共同创作']] as const).map(([id,label]) => <button key={id} aria-pressed={creativeIdentity === id} onClick={() => setCreativeIdentity(id)}>{label}</button>)}</div></section>
                    <section className="space-y-4">
                        <label className="text-xs font-bold text-slate-400 uppercase block">执笔者</label>
                        {/* 分组筛选（没建分组时不渲染）：只影响可选项的显示，不影响已勾选共创者 */}
                        <div className="space-y-2">{characters.filter(c => selectedCollaborators.has(c.id)).map(c => <div key={c.id} className="novel-person-row"><TokenImg value={c.avatar} className="w-8 h-8 rounded-full object-cover" /><span className="flex-1 text-sm">{c.name} <small className="opacity-50">执笔者</small></span><button aria-label={`移除执笔者${c.name}`} onClick={() => setSelectedCollaborators(prev => new Set([...prev].filter(id => id !== c.id)))}>移除</button></div>)}</div>
                        <button className="novel-add" onClick={() => setShowWriterPicker(true)}>＋ 添加执笔者</button>
                    </section>
                    <section className="space-y-4">
                        <div className="flex justify-between items-center"><label className="text-xs font-bold text-slate-400 uppercase">剧中人</label><div className="flex gap-2"><button onClick={() => { setIsProtoImportOpen(true); trackEvent('打开导入剧中人弹窗'); }} className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-1 rounded font-bold hover:bg-indigo-100 border border-indigo-100 flex items-center gap-1"><FolderOpen size={12} /> 导入</button><button onClick={() => openProtagonistEdit()} className="text-[10px] bg-slate-100 px-2 py-1 rounded text-slate-600 hover:bg-slate-200 transition-colors">+ 添加</button></div></div>
                        {creativeIdentity === 'ai' && <label className="novel-person-row cursor-pointer"><TokenImg value={userProfile.avatar} className="w-8 h-8 rounded-full object-cover" /><span className="flex-1 text-sm">{userProfile.name} · User<small className="block opacity-60">勾选后作为剧中人，读取 User 人设</small></span><input type="checkbox" aria-label="User 作为剧中人" checked={userAsProtagonist} onChange={e => setUserAsProtagonist(e.target.checked)} /></label>}
                        <div className="grid grid-cols-1 gap-2">{tempProtagonists.map((p, idx) => (<ProtagonistCard key={p.id} p={p} onClick={() => openProtagonistEdit(p)} onDelete={() => setTempProtagonists(tempProtagonists.filter((_, i) => i !== idx))} />))}</div>
                    </section>
                    </>}
                    {settingsTab === '叙述' && <>
                        <section className="space-y-3 border-b border-slate-200 pb-5">
                            <h2 className="text-xs font-bold text-slate-500">视角与人称</h2>
                            <NovelNarrationSettings value={narration} onChange={setNarration} characters={focusPeople} protagonists={tempProtagonists} userName={userProfile.name} includeUser={includeUser}
                                onPersonChange={(person, narrativePerson) => person.protagonistId
                                    ? setTempProtagonists(prev => prev.map(p => p.id === person.protagonistId ? { ...p, narrativePerson } : p))
                                    : setNarration({ ...narration, people: { ...narration.people, [person.id]: narrativePerson } })} />
                        </section>
                    <section className="space-y-3 border-b border-slate-200 pb-5">
                        <h2 className="text-xs font-bold text-slate-500">文风与剧情构想</h2>
                        <div className="mt-3 space-y-3 text-xs text-slate-600">
                            <label className="block">
                                主要文风
                                <select value={creativeSettings.style || 'free'}
                                    onChange={e => setCreativeSettings({ ...creativeSettings, style: e.target.value as NovelCreativeSettings['style'] })}
                                    className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                                    {Object.entries(NOVEL_WRITING_STYLES).map(([id, style]) => <option key={id} value={id}>{style.name}</option>)}
                                    <option value="custom">自定义文风</option>
                                </select>
                            </label>
                            {([
                                ['customStyle', '自定义文风'],
                                ['extraStyle', '追加文风'],
                                ['plotOutline', '整体剧情构想'],
                                ['openingScene', '开篇情景'],
                            ] as const).filter(([field]) => field !== 'customStyle' || creativeSettings.style === 'custom').map(([field, label]) => (
                                <label key={field} className="block">
                                    {label}
                                    <textarea rows={3} value={creativeSettings[field] || ''}
                                        onChange={e => setCreativeSettings({ ...creativeSettings, [field]: e.target.value })}
                                        className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
                                </label>
                            ))}
                        </div>
                    </section>
                    <section className="space-y-3 border-b border-slate-200 pb-5">
                        <h2 className="text-xs font-bold text-slate-500">正文生成</h2>
                        <label className="mt-3 block text-sm">
                            创作模式
                            <select value={writingMode} onChange={e => setWritingMode(e.target.value === 'single' ? 'single' : 'chapters')}
                                disabled={view === 'settings' && !!activeBook?.segments.some(segment => segment.focus === 'chapter_summary')}
                                className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2">
                                <option value="chapters">分章节创作</option>
                                <option value="single">生成全文</option>
                            </select>
                        </label>
                        <label className="mt-3 block text-sm">
                            {writingMode === 'single' ? '全文目标字数' : '当前章节目标字数'}
                            <input type="number" min={1} step={1} value={targetWords} placeholder="自动"
                                onChange={e => setTargetWords(e.target.value)}
                                className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2" />
                        </label>
                        <details className="mt-3">
                            <summary className="cursor-pointer text-xs text-slate-600">模型 Token 上限</summary>
                            <div className="mt-2 space-y-2 text-xs text-slate-700">
                                {([['context', '主模型上下文上限'], ['output', '主模型输出上限'], ['summaryInput', '副 API 输入上限']] as const).map(([key, label]) => (
                                    <label key={key} className="block">
                                        {label}
                                        <input type="number" min={1} step={1} value={tokenLimits[key] || ''} placeholder="留空使用渠道默认"
                                            onChange={event => setTokenLimits({ ...tokenLimits, [key]: Number(event.target.value) > 0 ? Number(event.target.value) : undefined })}
                                            className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2" />
                                    </label>
                                ))}
                            </div>
                        </details>
                    </section>
                    {view === 'settings' && writingMode !== 'single' && activeBook?.segments.some(segment => segment.focus === 'chapter_summary') && (
                        <details className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                            <summary className="cursor-pointer text-sm font-bold text-slate-700">章节上下文</summary>
                            <p className="mt-2 text-xs text-slate-600">所选章节与当前正文粗估约 {estimateNovelTokens(buildNovelChapterContext(activeBook.segments, chapterContext)).toLocaleString()} Tokens。实际用量依模型而异。</p>
                            {!!tokenLimits.context && estimateNovelTokens(buildNovelChapterContext(activeBook.segments, chapterContext)) > tokenLimits.context && (
                                <p role="alert" className="mt-2 text-xs text-rose-700">所选内容超过配置的上下文预算，请调整章节读取方式或核对模型上限。</p>
                            )}
                            {activeBook.segments.filter(segment => segment.focus === 'chapter_summary').map((segment, index, summaries) => (
                                <label key={segment.id} className="mt-2 flex items-center justify-between gap-2 text-sm text-slate-700">
                                    第 {index + 1} 章
                                    <select value={chapterContext[segment.id] || (index === summaries.length - 1 ? 'original' : 'summary')}
                                        onChange={e => setChapterContext({ ...chapterContext, [segment.id]: e.target.value === 'original' ? 'original' : 'summary' })}
                                        className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                                        <option value="original">章节原文</option>
                                        <option value="summary">剧情总结</option>
                                    </select>
                                </label>
                            ))}
                        </details>
                    )}
                    </>}
                    {settingsTab === '资料' && <>
                    <section className="space-y-3"><h2 className="text-xs font-bold text-slate-500">关联人物关系网</h2><p className="text-xs text-slate-400">仅勾选本作品需要的关系网，默认不读取现实关系。</p>{relationshipNetworks.map(n=><label className="flex items-center gap-2 text-sm" key={n.id}><input type="checkbox" checked={relationshipNetworkIds.includes(n.id)} onChange={e=>setRelationshipNetworkIds(e.target.checked?[...relationshipNetworkIds,n.id]:relationshipNetworkIds.filter(id=>id!==n.id))}/>{n.name}</label>)}</section>

                    <section className="space-y-4">
                        <div className="flex justify-between items-center"><label className="text-xs font-bold text-slate-400 uppercase block">世界观设定</label><button onClick={() => { setIsWorldbookModalOpen(true); trackEvent('打开导入世界书弹窗'); }} className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-1 rounded font-bold hover:bg-indigo-100 flex items-center gap-1"><Books size={12} /> 导入世界书</button></div>
                        <textarea value={tempWorld} onChange={e => setTempWorld(e.target.value)} placeholder="世界观设定..." className="w-full h-32 bg-white border border-slate-200 rounded-xl p-3 text-sm resize-none outline-none focus:border-slate-400" />
                    </section>
                    <section className="space-y-3">
                        <h2 className="text-xs font-bold text-slate-500">世界书与记忆</h2>
                        <div className="mt-3 space-y-2 text-sm text-slate-700">
                            {([['recallMemory', '长期记忆（使用已配置的向量召回）'], ['recentChat', '最近聊天上下文']] as const).map(([key, label]) => (
                                <label key={key} className="flex items-center gap-2">
                                    <input type="checkbox" checked={sourceSettings[key] ?? false}
                                        onChange={event => setSourceSettings({ ...sourceSettings, [key]: event.target.checked })} />
                                    {label}
                                </label>
                            ))}
                            <p className="text-xs opacity-70">三种创作身份均读取 User 与关联角色的基础人设作为人物参考；小说设定优先，不要求人物出场。记忆、聊天和世界书仍独立选择。</p>
                            <div className="flex items-center justify-between gap-2 pt-2"><span className="font-bold">本作品的世界书 · 已选 {[...availableBooks.keys()].filter(id => sourceSettings.worldbookIds?.includes(id)).length}/{availableBooks.size}</span>
                            {!!availableBooks.size && <button type="button" onClick={() => {
                                const all = [...availableBooks.keys()];
                                const ids = new Set(sourceSettings.worldbookIds || []);
                                if (all.every(id => ids.has(id))) all.forEach(id => ids.delete(id)); else all.forEach(id => ids.add(id));
                                setSourceSettings({ ...sourceSettings, worldbookIds: [...ids] });
                            }}>{[...availableBooks.keys()].every(id => sourceSettings.worldbookIds?.includes(id)) ? '取消全选' : '一键全选'}</button>}</div>
                            {worldbookQuery && <p className="text-xs opacity-60">全选作用于全部可选世界书，含搜索未显示项。</p>}
                            {!availableBooks.size && <p className="text-xs text-slate-500">可勾选共创者、剧中人和视角角色已挂载的世界书。</p>}
                            {availableBooks.size > 0 && <input type="search" aria-label="搜索世界书" placeholder="搜索书名或人物"
                                value={worldbookQuery} onChange={event => setWorldbookQuery(event.target.value)}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />}
                            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                            {[...availableBooks].filter(([, book]) => [book.title, ...book.owners].some(value => value.toLowerCase().includes(worldbookQuery.trim().toLowerCase()))).map(([id, book]) => (
                                <label key={id} className="flex min-h-12 items-center gap-3 px-3 py-2">
                                    <input className="mt-1" type="checkbox" checked={sourceSettings.worldbookIds?.includes(id) ?? false}
                                        onChange={event => {
                                            const ids = new Set(sourceSettings.worldbookIds || []);
                                            if (event.target.checked) ids.add(id);
                                            else ids.delete(id);
                                            setSourceSettings({ ...sourceSettings, worldbookIds: [...ids] });
                                        }} />
                                    <span>{book.title}<small className="block text-slate-500">{book.owners.join('、')}</small></span>
                                </label>
                            ))}
                            </div>
                        </div>
                    </section>
                    </>}
                </div>
                </div>
                <Modal isOpen={showWriterPicker} title="选择执笔者" onClose={() => setShowWriterPicker(false)}>
                    <CharacterGroupFilterBar characters={characters} groups={characterGroups} value={collabGroupId} onChange={setCollabGroupId} />
                    <div className="max-h-[55vh] overflow-y-auto space-y-2">{filterCharactersByGroup(characters, characterGroups, collabGroupId).map(c => <button key={c.id} className="novel-person-row w-full text-left" aria-pressed={selectedCollaborators.has(c.id)} onClick={() => setSelectedCollaborators(prev => { const next = new Set(prev); next.has(c.id) ? next.delete(c.id) : next.add(c.id); return next; })}><TokenImg value={c.avatar} className="w-8 h-8 rounded-full object-cover" /><span className="flex-1">{c.name}</span><span>{selectedCollaborators.has(c.id) ? '已选' : '选择'}</span></button>)}</div>
                </Modal>
                <Modal isOpen={isProtagonistModalOpen} title="编辑角色" onClose={() => setIsProtagonistModalOpen(false)} footer={<button onClick={saveProtagonist} className="w-full py-3 bg-slate-800 text-white font-bold rounded-2xl">保存</button>}>{editingProtagonist && (<div className="space-y-4"><div><label className="text-xs font-bold text-slate-400 uppercase block mb-1">姓名</label><input value={editingProtagonist.name} onChange={e => setEditingProtagonist({...editingProtagonist, name: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold" /></div><div><label className="text-xs font-bold text-slate-400 uppercase block mb-1">定位</label><input value={editingProtagonist.role} onChange={e => setEditingProtagonist({...editingProtagonist, role: e.target.value})} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm" placeholder="主角 / 反派" /></div><div><label className="text-xs font-bold text-slate-400 uppercase block mb-1">本作品设定（可留空）</label><textarea value={editingProtagonist.description} onChange={e => setEditingProtagonist({...editingProtagonist, description: e.target.value})} placeholder="例如：是一只人鱼。留空则根据世界观与剧情自然安排。" className="w-full h-32 bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm resize-none leading-relaxed" /></div><label className="block text-xs text-slate-600">正文人称
                        <NarrativePersonSelect value={editingProtagonist.narrativePerson}
                            onChange={narrativePerson => setEditingProtagonist({ ...editingProtagonist, narrativePerson })} />
                    </label><label className="block text-xs text-slate-600">关联角色（自动读取人设卡，世界书另选）
                        <select className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                            value={editingProtagonist.sourceCharacterId ?? '__match__'}
                            onChange={event => setEditingProtagonist({ ...editingProtagonist, sourceCharacterId: event.target.value === '__match__' ? undefined : event.target.value })}>
                            <option value="__match__">按同名匹配</option>
                            <option value="">不关联</option>
                            {characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
                        </select>
                    </label></div>)}</Modal>
                <Modal isOpen={isProtoImportOpen} title="导入角色" onClose={() => setIsProtoImportOpen(false)}><div className="flex p-1 bg-slate-100 rounded-xl mb-3"><button onClick={() => setImportTab('system')} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${importTab === 'system' ? 'bg-white shadow text-indigo-600' : 'text-slate-400'}`}>系统角色 (AI)</button><button onClick={() => setImportTab('history')} className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${importTab === 'history' ? 'bg-white shadow text-indigo-600' : 'text-slate-400'}`}>历史角色</button></div><div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-3 p-1">{importTab === 'system' && characters.map(c => (<button key={c.id} onClick={() => handleImportProtagonist(importedNovelProtagonist(c))} className="w-full flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 shadow-sm active:scale-95 transition-all text-left"><TokenImg value={c.avatar} className="w-8 h-8 rounded-full object-cover" /><div className="flex-1 min-w-0"><div className="font-bold text-sm text-slate-700">{c.name}</div><div className="text-[10px] text-slate-400 truncate">{c.description}</div></div></button>))}{importTab === 'history' && historyProtagonists.map((p, idx) => (<button key={`hist-${idx}`} onClick={() => handleImportProtagonist(p)} className="w-full flex items-center gap-3 p-3 bg-white border border-slate-100 rounded-xl hover:border-indigo-200 shadow-sm active:scale-95 transition-all text-left"><div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500 border border-slate-200">{p.name[0]}</div><div className="flex-1 min-w-0"><div className="font-bold text-sm text-slate-700">{p.name}</div><div className="text-[10px] text-slate-400 truncate">{p.role} - {p.description || "无描述"}</div></div></button>))}</div></Modal>
                <Modal isOpen={isWorldbookModalOpen} title="导入世界书设定" onClose={() => setIsWorldbookModalOpen(false)}><div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-2 p-1">{worldbooks.map(wb => (<button key={wb.id} onClick={() => importWorldbook(wb)} className="w-full text-left p-3 rounded-xl border border-slate-100 hover:border-indigo-300 bg-white shadow-sm active:scale-95 transition-all"><div className="font-bold text-slate-700 text-sm">{wb.title}</div><div className="text-[10px] text-slate-400 mt-1">{wb.category || '未分类'}</div></button>))}</div></Modal>
            </div>
            </>
        );
    }

    return <>{writer}</>;
};

export default NovelApp;
import { useAppShortcut } from '../utils/appShortcutLaunch';
import { AppID as ShortcutAppID } from '../types';
