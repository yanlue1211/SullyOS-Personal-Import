import { dataUrlToBlob, getBlobForRef, isBlobRef } from './blobRef';

const MAX_SIDE = 1024;

export async function prepareStickerVisionImage(source: string): Promise<string | null> {
    try {
        const blob = isBlobRef(source) ? await getBlobForRef(source)
            : /^data:image\//i.test(source) ? await dataUrlToBlob(source)
            : /^https?:\/\//i.test(source) ? await fetchSticker(source) : null;
        if (!blob) return null;

        const signature = await blob.slice(0, 6).text();
        if (!/^GIF8[79]a$/.test(signature) && !/^image\/gif\b/i.test(blob.type)) {
            return /^image\/(png|jpeg|webp)(?:;|$)/i.test(blob.type) ? source : null;
        }

        const frame = await createImageBitmap(blob);
        try {
            const scale = Math.min(1, MAX_SIDE / Math.max(frame.width, frame.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(frame.width * scale));
            canvas.height = Math.max(1, Math.round(frame.height * scale));
            const context = canvas.getContext('2d');
            if (!context) return null;
            context.drawImage(frame, 0, 0, canvas.width, canvas.height);
            const png = canvas.toDataURL('image/png');
            return png.startsWith('data:image/png;base64,') ? png : null;
        } finally {
            frame.close();
        }
    } catch {
        return null;
    }
}

async function fetchSticker(source: string): Promise<Blob | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
        const response = await fetch(source, { signal: controller.signal, credentials: 'omit' });
        return response.ok ? await response.blob() : null;
    } finally {
        clearTimeout(timeout);
    }
}
