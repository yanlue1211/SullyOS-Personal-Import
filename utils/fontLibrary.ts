export interface SavedFont { id: string; name: string; /** 字体文件原始字节数；旧索引没有这一项时在对账时补上。 */ bytes?: number }
interface FontFile { id: string; name: string; mime: string; base64: string }
const PREFIX = 'font_library_';
const INDEX = 'font_library_index_v1';
export type SavedFontId = `font_library_${string}`;
// 收窄成模板字面量类型：否定分支里普通字符串（网络地址、data URL）的类型保持 string，不会被收窄成 never。
export const isSavedFontId = (value: unknown): value is SavedFontId => typeof value === 'string' && /^font_library_[a-f0-9]{64}$/.test(value);

// 新增、删除、对账都改写同一份索引，串成一条队列，避免两次写入互相覆盖。
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = writeQueue.then(task);
    writeQueue = run.catch(() => {});
    return run;
}

const base64Bytes = (base64: string) => Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
const asBytes = (font: FontFile) => Uint8Array.from(atob(font.base64), c => c.charCodeAt(0));

async function readIndex(): Promise<SavedFont[]> {
    const { DB } = await import('./db');
    const raw = await DB.getAsset(INDEX);
    let list: unknown = [];
    try { list = raw ? JSON.parse(raw) : []; } catch { list = []; }
    return Array.isArray(list)
        ? list.filter(row => isSavedFontId(row?.id) && typeof row.name === 'string').map(({ id, name, bytes }) =>
            typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? { id, name, bytes } : { id, name })
        : [];
}

/**
 * 以实际存在的字体文件为准修正索引：文件没了的条目去掉，有文件却不在索引里的补上，缺大小的补上大小。
 * 媒体包恢复会把备份里的索引原样盖到本机，盖完的索引可能漏掉本机后来导入的字体，所以每次读列表都对一遍账。
 * 只读键名判断文件在不在；需要补名字或大小时才读那一个文件。
 */
async function reconcile(): Promise<SavedFont[]> {
    const { DB } = await import('./db');
    const [index, keys] = await Promise.all([readIndex(), DB.listAssetKeys(PREFIX)]);
    const files = new Set<string>(keys.filter(isSavedFontId));
    let changed = false;
    const rows: SavedFont[] = [];
    const seen = new Set<string>();
    for (const row of index) {
        if (!files.has(row.id) || seen.has(row.id)) { changed = true; continue; }
        seen.add(row.id);
        if (row.bytes === undefined) {
            const font = await readSavedFont(row.id);
            if (font) { rows.push({ ...row, bytes: base64Bytes(font.base64) }); changed = true; continue; }
        }
        rows.push(row);
    }
    for (const id of files) {
        if (seen.has(id)) continue;
        const font = await readSavedFont(id);
        // 读不出来的文件不进列表，也不在这里删：删除只发生在用户亲手确认之后。
        if (!font) { continue; }
        rows.push({ id, name: font.name, bytes: base64Bytes(font.base64) });
        changed = true;
    }
    if (changed) await DB.saveAsset(INDEX, JSON.stringify(rows)).catch(() => { /* 索引可重建，写满时仍允许查看 */ });
    return rows;
}

export function listSavedFonts(): Promise<SavedFont[]> {
    return enqueue(reconcile);
}

export async function readSavedFont(id: string): Promise<FontFile | null> {
    if (!isSavedFontId(id)) return null;
    const { DB } = await import('./db');
    const raw = await DB.getAsset(id);
    if (!raw) return null;
    let font: any;
    try { font = JSON.parse(raw); } catch { return null; }
    if (font?.id !== id || typeof font.name !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(font.mime)
        || typeof font.base64 !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(font.base64)) return null;
    return font;
}

export async function rememberFontDataUrl(dataUrl: string, name: string): Promise<SavedFont> {
    const match = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
    if (!match) throw new Error('字体文件格式无法读取，请重新导入');
    if (match[2].length > 40 * 1024 * 1024) throw new Error('请使用小于 30 MB 的字体文件');
    const font: FontFile = { id: '', name: name.trim().slice(0, 100) || '导入字体', mime: match[1], base64: match[2] };
    const bytes = asBytes(font);
    // Validate before saving: a renamed image/invalid font must not replace the working selection.
    if (typeof FontFace !== 'undefined') await new FontFace('SullyFontImportCheck', bytes).load().catch(() => { throw new Error('这份文件无法作为字体加载，请换一个字体文件'); });
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
    font.id = PREFIX + hash;
    return enqueue(async () => {
        const { DB } = await import('./db');
        const list = await reconcile();
        const existing = list.find(row => row.id === font.id);
        if (existing) return existing;
        const row: SavedFont = { id: font.id, name: font.name, bytes: bytes.byteLength };
        await DB.saveAssetBatch([{ id: font.id, data: JSON.stringify(font) }, { id: INDEX, data: JSON.stringify([...list, row]) }]);
        return row;
    });
}


/** 手动确认后复查引用。磁盘预设与删除共用一个事务，防止其他窗口的预设漏检。 */
export function deleteUnusedFont(id: string, inUse: () => boolean): Promise<void> {
    return enqueue(async () => {
        if (!isSavedFontId(id)) throw Error('字体编号无效');
        const { openDB } = await import('./db');
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('assets', 'readwrite');
            const store = tx.objectStore('assets');
            let reason = '删除失败，字体已保留';
            tx.onabort = () => reject(Error(reason));
            tx.oncomplete = () => resolve();
            const block = () => { reason = '字体仍被引用，请先更换字体或预设'; tx.abort(); };
            const presets = store.openCursor(IDBKeyRange.bound('appearance_preset_', 'appearance_preset_\uffff'));
            presets.onsuccess = () => {
                const cursor = presets.result;
                if (cursor) {
                    if (typeof cursor.value.data !== 'string' || cursor.value.data.includes(id)) return block();
                    cursor.continue();
                    return;
                }
                const request = store.get(INDEX);
                request.onsuccess = () => {
                    try {
                        if (loaded.has(id) || inUse() || localStorage.getItem('os_theme')?.includes(id)) return block();
                        const rows = JSON.parse(request.result?.data || '[]');
                        if (!Array.isArray(rows)) throw Error();
                        store.put({id: INDEX, data: JSON.stringify(rows.filter(row => row?.id !== id))});
                        store.delete(id);
                    } catch { tx.abort(); }
                };
            };
        });
    });
}

export async function importFontFile(file: File): Promise<SavedFont> {
    if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('仅支持 TTF、OTF、WOFF 和 WOFF2 字体');
    if (file.size > 30 * 1024 * 1024) throw new Error('请使用小于 30 MB 的字体文件');
    const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('字体读取失败，请重试')); reader.readAsDataURL(file);
    });
    // Some OS file pickers provide an empty MIME type.
    return rememberFontDataUrl(dataUrl.replace(/^data:;base64,/, 'data:application/octet-stream;base64,'), file.name.replace(/\.[^.]+$/, ''));
}

export async function savedFontDataUrl(id: string): Promise<string | null> {
    const font = await readSavedFont(id);
    return font ? `data:${font.mime};base64,${font.base64}` : null;
}

/** 给 @font-face 用的地址。比把几十 MB 的 data URL 塞进样式表省内存；调用方负责 revokeObjectURL。 */
export async function savedFontObjectUrl(id: string): Promise<string | null> {
    const font = await readSavedFont(id);
    return font ? URL.createObjectURL(new Blob([asBytes(font)], { type: font.mime })) : null;
}

type Loaded = { refs: number; ready: Promise<string>; face?: FontFace };
const loaded = new Map<string, Loaded>();
export function acquireSavedFont(id: string): { ready: Promise<string>; release: () => void } {
    let entry = loaded.get(id);
    if (!entry) {
        const created: Loaded = { refs: 0, ready: Promise.resolve('') };
        entry = created; loaded.set(id, entry);
        created.ready = (async () => {
            const font = await readSavedFont(id);
            if (!font) throw new Error('字体文件未找到，请重新导入');
            const family = 'SullyFont_' + id.slice('font_library_'.length);
            const face = await new FontFace(family, asBytes(font)).load();
            if (created.refs > 0) { document.fonts.add(face); created.face = face; }
            return family;
        })();
    }
    entry.refs++;
    let released = false;
    return { ready: entry.ready, release: () => {
        if (released) return; released = true;
        if (--entry!.refs === 0) { if (entry!.face) document.fonts.delete(entry!.face); if (loaded.get(id) === entry) loaded.delete(id); }
    } };
}

export interface FontUsage { appearance: boolean; presetNames: string[]; subtitleCharIds: string[] }
export function collectFontUsage(id: string, sources: {
    themeFont?: string;
    presets: ReadonlyArray<{ name: string; theme?: { customFont?: string } }>;
    subtitles: Readonly<Record<string, { font?: string; fontId?: string }>>;
}): FontUsage {
    return {
        appearance: sources.themeFont === id,
        presetNames: sources.presets.filter(preset => preset.theme?.customFont === id).map(preset => preset.name),
        subtitleCharIds: Object.entries(sources.subtitles).filter(([, settings]) => settings.font === 'custom' && settings.fontId === id).map(([charId]) => charId),
    };
}

/** Installed only while an appearance font is selected. Bubble themes can declare
 * important fonts on the paragraph itself, so inheritance from the chat root is insufficient. */
export function appearanceFontCss(source?: string): string {
    if (!source) return '';
    return `
        @font-face {
            font-family: 'CustomUserFont';
            src: url(${JSON.stringify(source)});
            font-display: swap;
        }
        :root {
            --app-font: 'CustomUserFont', 'Quicksand', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
        }
        @layer sully-reading-font {
            .sully-chat-prose, .sully-chat-prose :where(div, strong, em) {
                font-family: var(--app-font) !important;
            }
        }`;
}
