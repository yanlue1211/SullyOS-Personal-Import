// v3 备份的 blob 旁路（纯逻辑，不碰 React / DOM / IndexedDB，node 测试直接测）。
//
// v2 的做法是导出前把 blobref 令牌解析回 data URL、再由 zip 抽取管线解码成 assets/* 文件，
// 一来一回两次 base64 编解码，令牌身份也在恢复端丢失（恢复成 data: 后要靠惰性迁移重新
// 变回 blob，且同一张图的多处引用会各自变成独立副本）。v3 把这条路拆直：
//   · 令牌原样留在 JSON 里（JSON 分片一个字节不用改写）；
//   · 二进制以原文件形态直写 zip 的 blobs/<id> 条目（图片本身已压缩，STORE 不再压）；
//   · blobs/index.json 记 id → { type, size }，导入端用它重建带 mime 的 Blob；
//   · 导入端按原 id 写回（SDK 的 restore），令牌身份保住，零重编码、去重天然保留。
//
// 令牌收集不走对象树扫描，而是从「真正落包的 JSON 文本」里提（backupFormat 的
// onSerialized 钩子 + SDK 的 extractRefs）——和孤儿 GC 的 mark 阶段同一套认字逻辑，
// 令牌藏在嵌套 JSON 字符串里（如 assets 表里的 appearance_preset_* JSON）也逐字可见。
// 这样导出端没有「哪些 store 要处理」的名单可漏：任何字段里的令牌都会被收进来。

import { extractRefs, DEFAULT_PREFIX } from '@rei-standard/blob-store';
import { assertBackupStillReadable, createDamagedPictureGuard, type ZipFileWriter, type ZipFileReader } from './backupFormat';
import { crc32 } from './crc32';

/** blob 旁路索引在 zip 里的固定文件名。v2 老包没有这个文件（读端以此区分，无需看版本号）。 */
export const BLOBS_INDEX_FILE = 'blobs/index.json';

/** 单个 blob 在 zip 里的条目路径。id 已被字符集校验约束，不会拼出越界路径。 */
export const blobEntryPath = (id: string) => `blobs/${id}`;

/** 与 SDK 令牌 id 的字符集一致（extractRefs / GC 的边界字符集）。 */
const ID_CHARSET = /^[A-Za-z0-9_]+$/;

export interface BackupBlobIndexEntry {
    id: string;
    /** Blob 的 mime（如 image/png）。可能为空串（存入时就没有 type），恢复时原样重建。 */
    type: string;
    /** 字节数。导入端校验 zip 条目实际字节数与它一致，抓截断的包。 */
    size: number;
}

/** 从一段已序列化的 JSON 文本里提取全部 blobref 令牌，去重收进 into。 */
export function collectBlobRefs(serialized: string, into: Set<string>): void {
    for (const ref of extractRefs(serialized)) into.add(ref);
}

/**
 * 把收集到的令牌对应的 Blob 逐个直写 zip（blobs/<id>，STORE 不压缩），
 * 收尾写 blobs/index.json。一个都没写成时不落索引文件，产物与「无 blob 的包」同形。
 *
 * 解析不到的令牌（图已丢）跳过并计入 missing——死令牌会原样留在 JSON 里，恢复端
 * 渲染为空图，与 v2「置空串」的用户可见结果等价，但这里能把丢图数量如实报给调用方。
 * 字符集不合法的「令牌」同样计入 missing：它写不进合法的 zip 路径，而 extractRefs
 * 收集来的令牌结构上不会命中这条，命中即调用方传了未经收集器的裸字符串。
 *
 * 支持 fileBlob 的写入器只排队 Blob 引用，压缩时才读字节；旧写入器仍使用字节旁路。
 */
export async function writeBlobsToZip(
    zip: ZipFileWriter,
    tokens: Iterable<string>,
    getBlob: (token: string) => Promise<Blob | null>,
    opts: {
        onYield?: () => Promise<void>;
        onProgress?: (done: number, total: number) => void;
    } = {},
): Promise<{ written: number; missing: string[] }> {
    // 排序让产物字节稳定（同一份数据两次导出 diff 得出来），也方便测试断言。
    const list = [...tokens].sort();
    const entries: BackupBlobIndexEntry[] = [];
    const missing: string[] = [];
    let done = 0;

    for (const token of list) {
        done++;
        const id = token.startsWith(DEFAULT_PREFIX) ? token.slice(DEFAULT_PREFIX.length) : '';
        if (!ID_CHARSET.test(id)) {
            missing.push(token);
            continue;
        }
        const blob = await getBlob(token);
        if (!blob) {
            missing.push(token);
            continue;
        }
        if (zip.fileBlob) zip.fileBlob(blobEntryPath(id), blob, { compression: 'STORE' });
        else zip.file(blobEntryPath(id), new Uint8Array(await blob.arrayBuffer()), { compression: 'STORE' });
        entries.push({ id, type: blob.type || '', size: blob.size });
        opts.onProgress?.(done, list.length);
        if (opts.onYield) await opts.onYield();
    }

    if (entries.length > 0) {
        zip.file(BLOBS_INDEX_FILE, JSON.stringify(entries));
    }
    return { written: entries.length, missing };
}

/**
 * 读并校验 blobs/index.json。文件不存在返回 []（v2 老包 / 纯文字包）。
 * 所有校验（结构、字符集、声明的条目文件都在；普通迁移显式允许个别图片缺失）在返回前完成——调用方拿到非空结果时
 * 可以放心开始写回，不会出现「校验到一半才发现缺文件」的半程状态。
 */
export async function readBlobsIndex(zip: ZipFileReader & { files?: Record<string, { dir?: boolean }> }, options: { allowMissingImages?: boolean } = {}): Promise<BackupBlobIndexEntry[]> {
    const indexFile = zip.file(BLOBS_INDEX_FILE);
    if (!indexFile) {
        // A legitimate old/empty backup has neither an index nor blob entries.
        // Existing binary files without their index indicate a structurally
        // incomplete archive, not a single missing photo.
        if (Object.entries(zip.files ?? {}).some(([name, file]) => name.startsWith('blobs/') && !file.dir)) {
            throw new Error('损坏的备份包：有图片二进制但缺少 blobs/index.json，已中止导入。');
        }
        return [];
    }

    let parsed: unknown;
    const indexText = await indexFile.async('string'); // 读取放在 try 外面：读文件失败、内存不足原样抛出
    try {
        parsed = JSON.parse(indexText);
    } catch {
        throw new Error('损坏的备份包：blobs/index.json 解析失败，已中止导入（数据未改动）。');
    }
    if (!Array.isArray(parsed)) {
        throw new Error('损坏的备份包：blobs/index.json 不是数组，已中止导入（数据未改动）。');
    }

    const indexedIds = new Set<string>();
    for (const e of parsed as BackupBlobIndexEntry[]) {
        if (!e || typeof e.id !== 'string' || !ID_CHARSET.test(e.id)
            || indexedIds.has(e.id)
            || typeof e.type !== 'string'
            || !Number.isSafeInteger(e.size) || e.size < 0) {
            throw new Error('损坏的备份包：blobs/index.json 含非法条目，已中止导入（数据未改动）。');
        }
        indexedIds.add(e.id);
        if (!zip.file(blobEntryPath(e.id)) && !(options.allowMissingImages && isImageType(e.type))) {
            throw new Error(`损坏的备份包：索引声明了 blobs/${e.id} 但 zip 里没有，已中止导入（数据未改动）。`);
        }
    }
    return parsed as BackupBlobIndexEntry[];
}

export type UnavailableImageReason = 'missing' | 'damaged';
const isImageType = (type: string) => /^image\/[a-z0-9.+-]+$/i.test(type);
const imageName = (name: string) => /\.(?:png|apng|jpe?g|jfif|gif|webp|avif|bmp|ico|svg|heic|heif|tiff?|jxl|pbm|pgm|ppm|xbm)$/i.test(name);
const generatedImage = (name: string) => /^asset_\d+(?:_\d+)?\.[a-z0-9]+$/i.test(name) && imageName(name);
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];

/** Only test recognizable PNG bytes, not mislabeled historic JPEG/WebP or platform decode limits.
 * A complete PNG must have valid chunk boundaries and CRC, IHDR, IDAT and IEND.
 * Archive-level CRC checking still applies to every file, including non-PNG.
 */
export function hasProvablyBrokenPng(bytes: Uint8Array): boolean {
    if (!bytes.length) return true;
    if (bytes.length < 8 || !pngSignature.every((v, i) => bytes[i] === v)) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 8, header = false, data = false;
    while (pos + 12 <= bytes.length) {
        const length = view.getUint32(pos), kind = view.getUint32(pos + 4), end = pos + 12 + length;
        if (end > bytes.length || crc32(bytes.subarray(pos + 4, end - 4)) !== view.getUint32(end - 4)) return true;
        if (!header) {
            if (kind !== 0x49484452 || length !== 13 || !view.getUint32(pos + 8) || !view.getUint32(pos + 12)) return true;
            header = true;
        }
        if (kind === 0x49444154) data = true;
        if (kind === 0x49454e44) return !data || length !== 0;
        pos = end;
    }
    return true;
}

function isProvablyBrokenLegacyImage(base64: string): boolean {
    if (!base64.length) return true;
    // Avoid another large byte allocation on mobile. The ZIP has already checked its CRC.
    if (!base64.startsWith('iVBORw0KGgo') || base64.length > 4 * 1024 * 1024) return false;
    return hasProvablyBrokenPng(Uint8Array.from(atob(base64), c => c.charCodeAt(0)));
}

/**
 * 把 blobs/* 逐个还原成带 mime 的 Blob，经 restore 按原令牌 id 写回宿主存储。
 * 单个条目在包里坏了（CRC 不符、解压失败）按缺图处理：不写回、报给 onDamaged、继续下一个，
 * 引用它的令牌在恢复后渲染为空图——一张坏图不该挡住其余数据的恢复。第一次遇到时会先确认
 * 备份文件本身还读得到（见 createDamagedPictureGuard），读不到就按读文件失败中止。
 * 其余失败（读文件失败、内存不足、写库失败）直接上抛，调用方应中止整个导入——此时主数据
 * （JSON 分片）尚未写库，已写回的部分 blob 只是暂时的孤儿，由孤儿 GC 收口，不构成数据损坏。
 * 字节数与索引声明不符视为包被截断，同样上抛。
 */
export async function restoreBlobsFromZip(
    zip: ZipFileReader,
    entries: BackupBlobIndexEntry[],
    restore: (token: string, blob: Blob) => Promise<void>,
    opts: {
        onYield?: () => Promise<void>;
        onProgress?: (done: number, total: number, id: string) => void;
        onDamaged?: (entry: BackupBlobIndexEntry) => void;
        /** The personal restore only tolerates proven picture failures. Other blobs remain critical. */
        onUnavailableImage?: (entry: BackupBlobIndexEntry, reason: UnavailableImageReason) => void | Promise<void>;
    } = {},
): Promise<number> {
    let done = 0;
    let handled = 0;
    const skipDamaged = createDamagedPictureGuard(zip);
    for (const entry of entries) {
        handled++;
        const file = zip.file(blobEntryPath(entry.id));
        if (!file) {
            if (!opts.onUnavailableImage || !isImageType(entry.type)) throw new Error(`损坏的备份包：缺少 blobs/${entry.id}，已中止导入。`);
            await assertBackupStillReadable(zip);
            await opts.onUnavailableImage(entry, 'missing');
            opts.onProgress?.(handled, entries.length, entry.id);
            continue;
        }
        const bytes = opts.onUnavailableImage && !isImageType(entry.type)
            ? await file.async('uint8array') : await skipDamaged(() => file.async('uint8array'));
        if (!bytes) {
            if (opts.onUnavailableImage) await opts.onUnavailableImage(entry, 'damaged');
            else opts.onDamaged?.(entry);
            opts.onProgress?.(handled, entries.length, entry.id);
            continue;
        }
        if (bytes.byteLength !== entry.size) {
            throw new Error(
                `损坏的备份包：blobs/${entry.id} 实际 ${bytes.byteLength} 字节、索引声明 ${entry.size} 字节，` +
                '备份可能被截断，已中止导入。',
            );
        }
        if (opts.onUnavailableImage && isImageType(entry.type) && hasProvablyBrokenPng(bytes)) {
            await assertBackupStillReadable(zip);
            await opts.onUnavailableImage(entry, 'damaged');
            opts.onProgress?.(handled, entries.length, entry.id);
            continue;
        }
        // zip 读出的视图可能背靠更大的共享 buffer（TS 5.7 起类型上也是 ArrayBufferLike）；
        // slice() 拷出等长独立 ArrayBuffer 再喂 Blob，与 avatarModelBackup 同款处理。
        const buf = bytes.slice().buffer;
        const blob = entry.type ? new Blob([buf], { type: entry.type }) : new Blob([buf]);
        await restore(DEFAULT_PREFIX + entry.id, blob);
        done++;
        opts.onProgress?.(handled, entries.length, entry.id);
        if (opts.onYield) await opts.onYield();
    }
    return done;
}

const estimateBase64Bytes = (base64: string) => {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor(base64.length * 3 / 4) - padding);
};

/**
 * v1/v2 备份的图片是 zip 里的 assets/* 文件，JSON 里只留 `assets/<文件名>` 路径。
 * 就地把 root 里的这些路径换回 data URL。旧调用者行为不变；普通迁移通过 onUnavailableImage 明确识别并置空坏图，普通静态路径仍保留。
 * skipDamaged 传 createDamagedPictureGuard 的结果，一次恢复共用一个。
 */
export async function restoreAssetFilesInPlace(
    zip: { file(name: string): { async(type: 'base64'): Promise<string>; uncompressedSize?: number; compressedSize?: number } | null },
    root: any,
    hooks: {
        skipDamaged: <T>(read: () => Promise<T>) => Promise<T | null>;
        /** 读每个文件之前：文件名、目录里记的大小、这次要处理的文件数 */
        onFile?: (filename: string, size: number | undefined, fileCount: number) => void;
        onRestored?: (filename: string, size: number, fileCount: number) => void;
        onDamaged?: (filename: string) => void;
        /** Personal restore: distinguish archive entries from static paths, clear unavailable image fields only. */
        onUnavailableImage?: (filename: string, reason: UnavailableImageReason) => void | Promise<void>;
        verifySource?: () => Promise<void>;
        onYield?: () => Promise<void>;
    },
): Promise<void> {
    type Ref = { parent: any; key: string | number };
    const refsByFile = new Map<string, Ref[]>();
    const seen = new WeakSet<object>();
    const stack: any[] = [root];
    const visit = (parent: any, key: string | number) => {
        const v = parent[key];
        if (typeof v === 'string' && v.startsWith('assets/')) {
            const filename = v.slice('assets/'.length);
            if (hooks.onUnavailableImage) {
                // Literal path mentioned in a plain-text message is not an image field.
                if (key === 'content' && parent.type === 'text' && typeof parent.role === 'string') return;
                // Legacy exports can contain literal filenames in human-readable fields.
                if (typeof key === 'string' && ['name','title','bio','visionDescription'].includes(key)
                    && !zip.file(v)) return;
                if (!((imageName(filename) && zip.file(v)) || generatedImage(filename))) return;
            }
            const refs = refsByFile.get(filename) || [];
            refs.push({ parent, key });
            refsByFile.set(filename, refs);
        } else if (v && typeof v === 'object') {
            stack.push(v);
        }
    };
    while (stack.length) {
        const node = stack.pop();
        if (node === null || typeof node !== 'object') continue;
        if (seen.has(node)) continue;
        seen.add(node);
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) visit(node, i);
        } else {
            for (const k in node) {
                if (Object.prototype.hasOwnProperty.call(node, k)) visit(node, k);
            }
        }
    }

    const fileCount = refsByFile.size;
    for (const [filename, refs] of refsByFile) {
        const fileInZip = zip.file(`assets/${filename}`);
        hooks.onFile?.(filename, fileInZip?.uncompressedSize || fileInZip?.compressedSize, fileCount);
        if (!fileInZip) {
            console.warn(`Missing asset in backup: assets/${filename}`);
            if (hooks.onUnavailableImage) {
                await hooks.verifySource?.();
                await hooks.onUnavailableImage(filename, 'missing');
                for (const ref of refs) ref.parent[ref.key] = '';
            }
            continue;
        }
        const base64 = await hooks.skipDamaged(() => fileInZip.async('base64'));
        if (base64 === null || (hooks.onUnavailableImage && isProvablyBrokenLegacyImage(base64))) {
            console.warn(`Failed to restore asset: assets/${filename}`);
            if (hooks.onUnavailableImage) {
                if (base64 !== null) await hooks.verifySource?.();
                await hooks.onUnavailableImage(filename, 'damaged');
                for (const ref of refs) ref.parent[ref.key] = '';
            } else hooks.onDamaged?.(filename);
        } else {
            const ext = (filename.split('.').pop() || 'png').toLowerCase();
            const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
                : ext === 'gif' ? 'image/gif'
                : ext === 'webp' ? 'image/webp'
                : 'image/png';
            const dataUri = `data:${mime};base64,${base64}`;
            for (const ref of refs) ref.parent[ref.key] = dataUri;
            hooks.onRestored?.(filename, estimateBase64Bytes(base64), fileCount);
        }
        if (hooks.onYield) await hooks.onYield();
    }
}
