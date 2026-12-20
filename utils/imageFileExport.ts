import { useEffect, useState } from 'react';
import { dataUrlToBlob, getBlobForRef, isBlobRef } from './blobRef';
import { fetchBlobForShare, shareOrDownloadBlob } from './shareExport';

export async function readImageForExport(value: string): Promise<Blob> {
    const blob = isBlobRef(value) ? await getBlobForRef(value)
        : /^data:image\//i.test(value) ? dataUrlToBlob(value)
        : await fetchBlobForShare(value);
    if (!blob?.size || !/^image\//i.test(blob.type)) throw new Error('原图不可读取');
    return blob;
}

export function imageExportName(name: string | undefined, mimeType: string): string {
    const types: Record<string, string> = {
        'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
        'image/avif': 'avif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
        'image/heic': 'heic', 'image/heif': 'heif', 'image/tiff': 'tiff',
    };
    const ext = types[mimeType.toLowerCase().split(';')[0]];
    const clean = (name || 'photo').replace(/[\\/:*?"<>|]/g, '_');
    if (!ext) return clean;
    if (clean.toLowerCase().endsWith('.' + ext) || (ext === 'jpg' && /\.jpeg$/i.test(clean))) return clean;
    return clean.replace(/\.[a-z0-9]{2,5}$/i, '') + '.' + ext;
}

/** 预览时先读取原始文件，保存点击直接调用 Web Share，避免异步读取耗尽用户手势。 */
export function useImageFileExport(value: string | undefined, name?: string, original?: Blob) {
    const [prepared, setPrepared] = useState<{ value: string; blob: Blob | null }>();
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState('');
    useEffect(() => {
        let active = true;
        setStatus('');
        setPrepared(undefined);
        if (value && original?.size && /^image\//i.test(original.type)) {
            setPrepared({ value, blob: original });
        } else if (value) readImageForExport(value).then(
            blob => { if (active) setPrepared({ value, blob }); },
            () => { if (active) setPrepared({ value, blob: null }); },
        );
        return () => { active = false; };
    }, [value, original]);
    const current = prepared?.value === value ? prepared : undefined;
    const save = async () => {
        if (!current?.blob || saving) return;
        setSaving(true);
        setStatus('');
        try {
            const result = await shareOrDownloadBlob({
                blob: current.blob, fileName: imageExportName(name, current.blob.type),
                imageDataUrl: value?.startsWith('data:image/') ? value : undefined,
                shareTitle: '保存图片',
            });
            if (result === 'downloaded') setStatus('已发起下载；若浏览器拒绝，请使用支持文件分享的浏览器重试。');
        } catch {
            setStatus('保存失败，请重试或使用支持文件分享的浏览器。');
        } finally { setSaving(false); }
    };
    return { save, saving, ready: !!current?.blob, status: status || (current && !current.blob ? '无法读取原图；可尝试浏览器长按保存。' : '') };
}
