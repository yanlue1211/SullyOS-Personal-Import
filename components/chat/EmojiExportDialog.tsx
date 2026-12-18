import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Emoji, EmojiCategory } from '../../types';
import Modal from '../os/Modal';
import { prepareEmojiExport, prepareStickerPackExport } from '../../utils/emojiExport';
import { shareOrDownloadBlob } from '../../utils/shareExport';

export default function EmojiExportDialog({ emojis, title = '表情包', groups, onClose }: { emojis: Emoji[]; groups?: EmojiCategory[]; title?: string; onClose: () => void }) {
    const [file, setFile] = useState<{ blob: Blob; fileName: string; pack: boolean; source: Emoji[]; groups?: EmojiCategory[]; title: string } | null>(null);
    const [error, setError] = useState('');
    const [pack, setPack] = useState(false);
    const [sharing, setSharing] = useState(false);
    useEffect(() => {
        let cancelled = false;
        setFile(null); setError('');
        (pack ? prepareStickerPackExport(emojis, title, groups) : prepareEmojiExport(emojis, title)).then(result => { if (!cancelled) setFile({...result, pack, source: emojis, groups, title}); }, e => { if (!cancelled) setError(e instanceof Error ? e.message : '读取原文件失败'); });
        return () => { cancelled = true; };
    }, [emojis, title, groups, pack]);
    const ready = file && file.pack === pack && file.source === emojis && file.groups === groups && file.title === title ? file : null;
    const share = async () => {
        if (!ready || sharing) return;
        setSharing(true); setError('');
        try {
            const result = await shareOrDownloadBlob({ blob: ready.blob, fileName: ready.fileName, shareTitle: title, nativeChunked: true });
            if (result !== 'cancelled') onClose();
        } catch (e) { setError(e instanceof Error ? e.message : '无法拉起分享，请重试'); }
        finally { setSharing(false); }
    };
    return createPortal(<Modal isOpen title="导出表情" onClose={onClose} footer={<button disabled={!ready || sharing} onClick={share} className="w-full py-3 bg-primary text-white rounded-2xl disabled:opacity-40">{sharing ? '正在分享…' : '分享 / 保存文件'}</button>}>
        <fieldset className="mb-3 flex gap-3 text-sm" disabled={sharing}>
            <label><input type="radio" name="sticker-export-format" checked={!pack} onChange={() => setPack(false)} /> 原图下载</label>
            <label><input type="radio" name="sticker-export-format" checked={pack} onChange={() => setPack(true)} /> 分组包 ZIP</label>
        </fieldset>
        {pack && <p className="mb-3 text-sm text-slate-600">分组包保存完整名称和分组，本地图片保留原文件，图床表情只带链接。导入新分组默认仅自己使用，不携带角色分配。</p>}
        <p className="text-sm text-slate-600">{ready ? pack ? `${emojis.length} 张表情的分组包已准备好。` : `${emojis.length} 张表情已准备好。${emojis.length > 1 ? 'ZIP 内保留每张图片的原始格式与动图。' : '保留原始格式与动图。'}` : error ? '文件准备失败，请关闭后重试。' : '正在读取表情原文件…'}</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>}
    </Modal>, document.body);
}
