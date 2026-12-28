type ImageOptions = { maxWidth?: number, quality?: number, forceJpeg?: boolean, flattenGif?: boolean, skipCompression?: boolean, outputType?: 'image/webp' };

/** 不经压缩、原样保存的上限，再大可能让应用崩溃 */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const imageOutputType = (file: Blob, forceJpeg?: boolean) =>
    !forceJpeg && (file.type === 'image/png' || file.type === 'image/webp') ? file.type : 'image/jpeg';

function drawForEncoding(ctx: CanvasRenderingContext2D, image: HTMLImageElement, canvas: HTMLCanvasElement, mime: string) {
    // 透明像素直接写成 JPEG 会变黑。PNG 和 WebP 保持透明。
    if (mime === 'image/jpeg') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
}

export const processImage = (file: File, options?: { maxWidth?: number, quality?: number, forceJpeg?: boolean, skipCompression?: boolean }): Promise<string> => {
    return new Promise((resolve, reject) => {
        // 简单验证
        if (!file.type.startsWith('image/')) {
            reject(new Error('请上传图片文件'));
            return;
        }

        // 1. 如果开启了 skipCompression (用于壁纸等)，直接读取原文件返回，不经过Canvas重绘
        if (options?.skipCompression) {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.onerror = (e) => reject(new Error('文件读取失败'));
            return;
        }

        // GIF 不压缩直接读取（放宽限制至 50MB）
        if (file.type === 'image/gif') {
            if (file.size > 50 * 1024 * 1024) {
                reject(new Error('GIF 图片过大(>50MB)，可能导致应用崩溃'));
                return;
            }
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.onerror = (e) => reject(e);
            return;
        }

        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target?.result as string;
            img.onload = () => {
                // 压缩逻辑
                // 默认 1200 (高画质)，如果传入 options 则使用传入值 (如 Chat 中传 600)
                const MAX_WIDTH = options?.maxWidth || 1200; 
                const MAX_HEIGHT = MAX_WIDTH; // 保持比例限制
                
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > MAX_WIDTH) {
                        height *= MAX_WIDTH / width;
                        width = MAX_WIDTH;
                    }
                } else {
                    if (height > MAX_HEIGHT) {
                        width *= MAX_HEIGHT / height;
                        height = MAX_HEIGHT;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Canvas context error'));
                    return;
                }
                
                const mimeType = imageOutputType(file, options?.forceJpeg);
                drawForEncoding(ctx, img, canvas, mimeType);

                // 质量控制: 默认 0.85，传入值优先
                const quality = options?.quality || 0.85;
                
                const dataUrl = canvas.toDataURL(mimeType, quality);
                resolve(dataUrl);
            };
            img.onerror = (err) => reject(new Error('图片加载失败，请更换为 JPG 或 PNG 图片'));
        };
        reader.onerror = (err) => reject(new Error('文件读取失败'));
    });
};

/**
 * 与 processImage 同款压缩逻辑，但产出 Blob 而非 base64 data URL —— 供改存 Blob 的
 * 场景（壁纸、小屋等，见 utils/blobRef.ts）使用，省掉一次 base64 编码 + 常驻内存。
 * GIF / skipCompression 直接返回原文件（File 本身即 Blob，不经 Canvas 重绘）。
 */
export const processImageToBlob = async (file: Blob, options?: ImageOptions): Promise<Blob> => {
    // 有的系统认不出格式、类型为空，留给下面的解码去判断
    if (file.type && !file.type.startsWith('image/')) throw new Error('请上传图片文件');
    const keepsGif = file.type === 'image/gif' && !options?.flattenGif;
    if (keepsGif && file.size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 50 MB');
    if (keepsGif && !options?.skipCompression) return file;
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve(); img.onerror = () => reject(new Error('图片加载失败，请更换为 JPG 或 PNG 图片', { cause: `${file.type || '未知格式'}，${file.size} 字节` })); img.src = url;
        });
        // 存原图前也先试着打开：损坏的文件、此设备不支持的格式存下来只会是一片空白
        if (options?.skipCompression) return file;
        const scale = Math.min(1, (options?.maxWidth || 1200) / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法处理图片');
        const mimeType = options?.outputType ?? imageOutputType(file, options?.forceJpeg);
        drawForEncoding(ctx, img, canvas, mimeType);
        return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
            blob => blob ? resolve(blob) : reject(new Error('图片压缩失败')), mimeType, options?.quality ?? 0.85,
        ));
    } finally { URL.revokeObjectURL(url); }
};

export const CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Keep small images byte-for-byte; reduce oversized still images only as far as needed. */
export async function processChatImage(file: File): Promise<Blob> {
    if (!file.type.startsWith('image/')) throw new Error('请上传图片文件');
    if (file.size <= CHAT_IMAGE_MAX_BYTES) return file;
    if (file.type === 'image/gif') throw new Error('动图超过5MB，请手动压缩后发送，以保留动画');
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error('图片加载失败，请手动压缩后发送'));
            image.src = url;
        });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('图片处理不可用，请手动压缩后发送');
        // Preserve resolution first. Never force long screenshots down to a fixed 600px edge.
        for (const scale of [1, 0.9, 0.8, 0.7]) {
            canvas.width = Math.max(1, Math.round(image.width * scale));
            canvas.height = Math.max(1, Math.round(image.height * scale));
            drawForEncoding(context, image, canvas, 'image/jpeg');
            for (const quality of [0.95, 0.9, 0.85]) {
                const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
                if (!blob) throw new Error('图片压缩失败，请手动压缩后发送');
                if (blob.size < CHAT_IMAGE_MAX_BYTES) return blob;
            }
        }
        throw new Error('保留清晰度时无法压至5MB以下，请手动压缩后发送');
    } finally { URL.revokeObjectURL(url); }
}

/** 按文件头认图片格式，用于类型为空或扩展名不可靠的文件；认不出或读不出时返回 null。 */
export async function sniffImageMime(blob: Blob): Promise<string | null> {
    try {
        const head = String.fromCharCode(...new Uint8Array(await blob.slice(0, 32).arrayBuffer()));
        if (head.startsWith('\x89PNG')) return 'image/png';
        if (head.startsWith('\xff\xd8')) return 'image/jpeg';
        if (/^GIF8[79]a/.test(head)) return 'image/gif';
        if (head.startsWith('RIFF') && head.startsWith('WEBP', 8)) return 'image/webp';
        if (head.startsWith('BM')) return 'image/bmp';
        if (head.startsWith('ftyp', 4)) {
            // 主格式可能只写通用的 mif1，真正的格式在后面的兼容列表里
            if (/avi[fs]/.test(head.slice(8))) return 'image/avif';
            if (/hei[cxms]|hev[cxms]/.test(head.slice(8))) return 'image/heic';
            if (/^mif1|^msf1/.test(head.slice(8))) return 'image/heif';
        }
        return null;
    } catch {
        return null; // 调用方都有兜底；文件真的读不出时，后续读取会报出原因
    }
}

/** PNG 是不是 APNG：acTL 块按规定出现在第一个 IDAT 之前。文件头里两个都没找到时返回 undefined。 */
export async function isAnimatedPng(blob: Blob): Promise<boolean | undefined> {
    const header = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer());
    for (let offset = 8; offset + 8 <= header.byteLength;) {
        const type = header.getUint32(offset + 4);
        if (type === 0x6163544c) return true;  // acTL
        if (type === 0x49444154) return false; // IDAT
        offset += 12 + header.getUint32(offset);
    }
}

/** 会动的图，画进画布就只剩第一帧。GIF 一律算动图。 */
export async function isAnimatedImage(blob: Blob): Promise<boolean> {
    if (blob.type === 'image/gif' || blob.type === 'image/apng') return true;
    if (blob.type === 'image/png') return await isAnimatedPng(blob) === true;
    if (blob.type !== 'image/webp') return false;
    // 扩展格式（VP8X）的标志字节里，第 2 位表示有动画
    const header = new DataView(await blob.slice(0, 21).arrayBuffer());
    return header.byteLength > 20 && header.getUint32(12) === 0x56503858 && (header.getUint8(20) & 2) !== 0;
}
