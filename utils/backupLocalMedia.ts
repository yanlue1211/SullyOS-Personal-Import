// Adapted from master 3cb5c405 for the single-user store. Never infer ownership from a display name.
import { approxRecordBytes } from './backupPageReader';
import { isUnreadableRecordError } from './characterSafetySnapshots';
export const isBackupImage = (value: string): boolean =>
    /^(?:blobref:|data:(?:(?:image|audio|video|font|model)\/[\w.+-]+|application\/(?:octet-stream|(?:x-)?font-[\w.+-]+|vnd\.ms-fontobject))[;,])/i.test(value);

/** 文字备份不带的内容：上面的图片字符串，和直接存在记录里的二进制。 */
export const isBackupMedia = (value: unknown): value is string | Blob => typeof value === 'string' ? isBackupImage(value) : value instanceof Blob;
/** 用户导入的 VRM / Live2D 模型：文件在图片池里，记录里只有编号 assetId。应用自带的模型不算。 */
export const isModelMedia = (value: any): boolean => (value?.format === 'live2d' || value?.format === 'vrm') && !!value.assetId && !value.builtIn;
/** 文字备份在原位置留下的空位：字符串留空串，二进制留 null。 */
export const emptiedMedia = (value: string | Blob): '' | null => typeof value === 'string' ? '' : null;
/** 旧的单用户备份把语音和歌曲放在 JSON 之外，原位置换成带这个键的对象。 */
export const VOICE_BACKUP_MARKER = '__sullyChatVoiceBlobV1';
/**
 * current 是不是一个空位，能不能把备份里的 saved 填进去。图片字符串只认空串。二进制认文字备份留下的 null，
 * 和旧版本恢复时留下的空对象、文件标记；令牌、网址、data: 和 ArrayBuffer 都是有效内容。
 */
export const isEmptiedMedia = (current: unknown, saved: string | Blob): boolean => typeof saved === 'string' ? current === ''
    : current === null || isRecord(current) && (Object.keys(current).length === 0 || VOICE_BACKUP_MARKER in current);

/** 普通对象。Blob、Date、ArrayBuffer 的键也是空的，不能当成空对象或拆开重建。 */
const isRecord = (value: unknown): value is Record<string, unknown> => Object.prototype.toString.call(value) === '[object Object]';
/** 字符串里嵌的 JSON 对象或数组；不是 JSON 时返回 undefined。 */
export const parseJsonText = (text: string): unknown => {
    if (!/^\s*[\[{]/.test(text)) return undefined;
    try { return JSON.parse(text); } catch { return undefined; } // 只是以括号开头的普通文字
};
/**
 * 把字符串里嵌的 JSON 改成 after，只替换变了的值，其余一字不动。用户写的 JSON 可能有缩进、长数字、1.0 和重复的键，整段重新序列化会改掉它们。
 * before 是 JSON.parse(text) 的结果，after 由它改出来；没有变化时返回 text 本身。
 */
export function spliceJsonText(text: string, before: unknown, after: unknown): string {
    let at = 0, copied = 0, out = '';
    const blank = () => { while (at < text.length && ' \n\r\t'.includes(text[at])) at++; };
    const string = () => {
        const start = at;
        do {
            at = text.indexOf('"', at + 1);
            let slashes = 0;
            while (text[at - 1 - slashes] === '\\') slashes++;
            if (slashes % 2 === 0) break;
        } while (true);
        return text.slice(start, ++at);
    };
    const sameShape = (a: any, b: any) => !!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)
        && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.hasOwn(b, key));
    // compare 为假时只是走过去：外层要么没变，要么整段换掉。
    const value = (a: any, b: any, compare: boolean) => {
        blank();
        const start = at, open = text[at], nested = open === '{' || open === '[', inner = compare && nested && sameShape(a, b);
        if (nested) {
            const close = open === '{' ? '}' : ']';
            at++; blank();
            for (let index = 0; text[at] !== close; index++) {
                let key: string | number = index;
                if (open === '{') { key = JSON.parse(string()) as string; blank(); at++; }
                value(a?.[key], b?.[key], inner);
                blank();
                if (text[at] === ',') { at++; blank(); }
            }
            at++;
        } else if (open === '"') string();
        else while (at < text.length && !',]} \n\r\t'.includes(text[at])) at++;
        if (!compare || inner || Object.is(a, b)) return;
        out += text.slice(copied, start) + JSON.stringify(b);
        copied = at;
    };
    value(before, after, true);
    return copied ? out + text.slice(copied) : text;
}

export const IMAGE_PATCH_EXEMPT: Readonly<Record<string, string>> = {
    blob_assets: '图片二进制本身，按引用走共享素材',
    api_call_log: '本机调用记录，不进任何备份',
    memory_nodes: '记录只有文字和数值，没有图片字段；可达上百万行，扫描代价高',
    memory_links: '记录只有编号和权重，没有图片字段；可达上百万行，扫描代价高',
    memory_vectors: '记录只有编号和向量，没有图片字段；体积最大的一张表',
    collab_assets: '文字包不带附件，整行随媒体包走',
    custom_apps: '只有图标会被置空，由已有的图标字段带走；恢复时要重新核对审核状态，不能直接填回',
    custom_app_data: '第三方 App 写的任意文本，各种备份都原样带走，不收集引用',
    custom_app_writes: '同上，内容原文由第三方 App 给出',
};
export const isImagePatchStore = (store: string) => !Object.hasOwn(IMAGE_PATCH_EXEMPT, store);

/**
 * 编号可能被另一条记录重用的表，恢复时还要核对这些字段：自增编号的表必须登记（backupMediaComplete.test.ts 核对）；
 * 相册和表情沿用已有的补图核对条件。
 */
export const IMAGE_PATCH_IDENTITY: Readonly<Record<string, readonly string[]>> = {
    messages: ['charId', 'groupId', 'role', 'type', 'timestamp'],
    gallery: ['charId', 'timestamp', 'sourceMessageId'],
    emojis: ['contentHash'],
};

const hasOwn = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
/** 存着图片的字段会被文字包清空，不管叫什么名字都不能当身份。 */
const itemId = (item: any, key = 'id'): string | number | undefined => {
    const id = item && typeof item === 'object' ? item[key] : undefined;
    return typeof id === 'string' && id !== '' && !isBackupImage(id) || typeof id === 'number' ? id : undefined;
};
/** 数组元素的身份字段不叫 id 时，补丁在这一项里记下它的名字。 */
const ID_FIELD = '#id';
/** 像身份的字段名：id 结尾的（_libraryId、assetId、uid），以及 hash、key、code。 */
const isIdentityName = (key: string) => /(?:^|_)(?:u?id|uuid)$|Id$|^(?:hash|key|code)$/.test(key);
/** 一组元素用哪个字段认：优先 id，其次每个元素都有、且互不相同的身份字段。按值认，新的字段名不用登记。 */
function identityField(items: readonly unknown[]): string | undefined {
    if (items.some(item => itemId(item) !== undefined)) return 'id';
    const [first] = items;
    if (!first || typeof first !== 'object') return undefined;
    return Object.keys(first).find(key => isIdentityName(key) && items.every(item => itemId(item, key) !== undefined)
        && new Set(items.map(item => itemId(item, key))).size === items.length);
}

/** 不靠 id 认的数组元素在补丁里带这两项：元素里图片以外的文字的摘要，和算进摘要的字段名，用来确认是不是同一个元素。 */
const TEXT_DIGEST = '#', DIGEST_KEYS = '#k';
/** 只看文字，不看数字和开关；空串和图片都不算文字。 */
function textDigest(value: unknown): string | undefined {
    let hash = 0x811c9dc5, found = false;
    const visit = (current: unknown, path: string) => {
        if (typeof current === 'string') {
            if (!current || isBackupImage(current)) return;
            const parsed = parseJsonText(current);
            if (parsed !== undefined) return visit(parsed, path);
            found = true;
            const text = path + '\n' + current + '\n';
            for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
        } else if (Array.isArray(current)) current.forEach((item, index) => visit(item, `${path}/${index}`));
        else if (current && typeof current === 'object') for (const key of Object.keys(current).sort()) visit((current as any)[key], `${path}/${key}`);
    };
    visit(value, '');
    return found ? (hash >>> 0).toString(36) : undefined;
}

/** 只算导出时就有的字段：恢复和应用读出旧记录时会补编号、补默认值，不能因此当成换了元素。 */
const onlyKeys = (item: unknown, keys: unknown) => item && typeof item === 'object' && Array.isArray(keys)
    ? Object.fromEntries(keys.filter(key => hasOwn(item, key)).map(key => [key, (item as any)[key]])) : item;

/**
 * 取出 value 里会被文字包置空的图片和二进制，保留路径：对象只留通往图片的键；数组保持原长度，没有图的位置为 null，
 * 元素有 id 或别的身份字段的带上它，没有的带上文字摘要；字符串里嵌的 JSON 拆开继续找。没有图片时返回 undefined。
 * blobs 为 false 时不收二进制，旧的单用户格式的补丁是纯 JSON，带不走。
 * onText 收到其余含有 blobref: 的字符串（令牌夹在正文、样式或 JSON 里，文字包原样保留），调用方据此把对应的二进制也带上。
 */
export function pickImages(value: unknown, onText?: (text: string) => void, blobs = true): unknown {
    if (isBackupMedia(value)) return blobs || typeof value === 'string' ? value : undefined;
    if (typeof value === 'string') {
        const refs = value.includes('blobref:');
        if (refs) onText?.(value);
        return refs || value.includes('data:') ? pickImages(parseJsonText(value)) : undefined;
    }
    if (!value || typeof value !== 'object') return undefined;
    if (Array.isArray(value)) {
        let found = false;
        const field = identityField(value);
        const items = value.map(item => {
            const images = pickImages(item, onText, blobs);
            if (images === undefined) return null;
            found = true;
            if (!images || isBackupMedia(images) || typeof images !== 'object' || Array.isArray(images) || !item || typeof item !== 'object') return images;
            const id = field && itemId(item, field);
            if (id !== undefined && field === 'id') return { id, ...images };
            // 摘要不含身份字段：它是在本机没有这个字段时用来核对的
            const keys = Object.keys(item).filter(key => key !== field && textDigest((item as any)[key]) !== undefined);
            return { ...(id !== undefined && { [ID_FIELD]: field, [field!]: id }), ...(keys.length && { [TEXT_DIGEST]: textDigest(onlyKeys(item, keys)), [DIGEST_KEYS]: keys }), ...images };
        });
        return found ? items : undefined;
    }
    const entries: [string, unknown][] = [];
    for (const [key, item] of Object.entries(value)) {
        const images = pickImages(item, onText, blobs);
        if (images !== undefined) entries.push([key, images]);
    }
    if (!entries.length) return undefined;
    // 造型作品（带 project 的对象）按保存时间分版本，图片只能补回同一版，恢复时据此核对。
    if ('project' in value && 'updatedAt' in value) entries.push(['updatedAt', value.updatedAt]);
    return Object.fromEntries(entries);
}

/**
 * 补丁数组里第 index 个元素对应本机数组的哪一个，对不上返回 -1。
 * 两边元素都有 id（或补丁记下的身份字段）时按它找，同一个 id 出现多次时只认下标也对得上的那个；
 * 没有时用文字摘要认：同一下标的摘要相同就是它，挪动过的找唯一一个摘要相同的。既没有身份又没有文字的只能按下标，两边长度要相同。
 */
export function matchingIndex(local: unknown[], images: unknown[], index: number): number {
    const field = (images[index] as any)?.[ID_FIELD] ?? 'id', id = itemId(images[index], field);
    if (id !== undefined && local.some(item => itemId(item, field) !== undefined)) {
        const same = (items: unknown[]) => items.flatMap((item, at) => itemId(item, field) === id ? [at] : []);
        const matches = same(local);
        return matches.length === 1 && same(images).length === 1 ? matches[0] : matches.includes(index) ? index : -1;
    }
    const saved = images[index] as any, digest = saved?.[TEXT_DIGEST];
    // 记过身份、本机却没有这个字段，又没有文字可核对：说不准是哪个，不填
    if (digest === undefined) return local.length === images.length && saved?.[ID_FIELD] === undefined ? index : -1;
    const matches = (item: unknown) => textDigest(onlyKeys(item, saved[DIGEST_KEYS])) === digest;
    if (local.length === images.length && matches(local[index])) return index;
    const found = local.flatMap((item, at) => matches(item) ? [at] : []);
    return found.length === 1 && images.filter((item: any) => item?.[TEXT_DIGEST] === digest).length === 1 ? found[0] : -1;
}

/** 旧的单用户文字包删掉通话截图、改记「已过期」，没有空串可填；补回截图时把标记一起去掉。 */
const isExpiredSnapshot = (current: any, key: string) => key === 'cameraSnapshotRef' && !current[key] && current.cameraSnapshotExpired === true;

/**
 * 把 images 填进 local 里文字包留下的空位（isEmptiedMedia）。不新增键和元素，不动已有内容；没有变化时返回 local 本身。
 * onSkip 在图片找不到对应位置时调用；那里已经有别的图不算。
 */
export function fillImages<T>(local: T, images: unknown, onSkip?: () => void): T {
    const fill = (current: any, saved: any): any => {
        if (typeof saved === 'string' || saved instanceof Blob) return isBackupMedia(saved) && isEmptiedMedia(current, saved) ? saved : current;
        if (!saved || typeof saved !== 'object') return current;
        if (typeof current === 'string') {
            const parsed = parseJsonText(current);
            if (parsed === undefined) { onSkip?.(); return current; }
            return spliceJsonText(current, parsed, fill(parsed, saved));
        }
        if (!current || typeof current !== 'object' || Array.isArray(current) !== Array.isArray(saved)) { onSkip?.(); return current; }
        let next = current;
        const change = () => { if (next === current) next = Array.isArray(current) ? [...current] : { ...current }; return next; };
        if (Array.isArray(saved)) {
            saved.forEach((item, index) => {
                if (item === null) return;
                const at = matchingIndex(current, saved, index);
                if (at < 0) { onSkip?.(); return; }
                const filled = fill(current[at], item);
                if (filled !== current[at]) change()[at] = filled;
            });
        } else {
            if (hasOwn(saved, 'updatedAt') && saved.updatedAt !== current.updatedAt) { onSkip?.(); return current; }
            for (const key of Object.keys(saved)) {
                if (key === 'id' && !isBackupMedia(saved.id) || key === 'updatedAt' || key === TEXT_DIGEST || key === DIGEST_KEYS || key === ID_FIELD || key === saved[ID_FIELD]) continue;
                if (isExpiredSnapshot(current, key) && typeof saved[key] === 'string') {
                    delete change().cameraSnapshotExpired;
                    next[key] = saved[key];
                } else if (hasOwn(current, key)) {
                    const filled = fill(current[key], saved[key]);
                    if (filled !== current[key]) change()[key] = filled;
                } else onSkip?.();
            }
        }
        return next;
    };
    return fill(local, images);
}

/** 文字包不带、由媒体包整行带走的一行：本机没有就补上，有就只填空位。不用动时返回 undefined。 */
export function addOrFill<T>(current: T | undefined, saved: T): T | undefined {
    if (current === undefined) return saved;
    const next = fillImages(current, pickImages(saved));
    return next === current ? undefined : next;
}

/** 编号会被重用的表：两边是不是同一条记录。 */
export const sameImageOwner = (store: string, current: any, identity: any): boolean =>
    !IMAGE_PATCH_IDENTITY[store]?.some(field => current[field] !== identity?.[field]);

/** Match and patch under the same lock, including successive entries with the same ID. */
export function patchRowsInPlace<Saved, Row>(
    db: IDBDatabase, table: string, rows: readonly Saved[],
    keyOf: (saved: Saved) => IDBValidKey,
    patchRow: (current: Row | undefined, saved: Saved) => Row | undefined,
    /** 本机那条记录坏了、读不出来：返回 true 就当作本机没有，否则整批中止。 */
    skipUnreadable?: (error: unknown) => boolean,
): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
        let index = 0, failure: unknown;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(failure ?? tx.error ?? new Error(`补图中断：${table}`));
        function next() {
            if (index === rows.length) return;
            // Pipeline independent key lookups only. Local rows may be much
            // larger than their missing-media counterparts in this archive.
            // Never retain a result across callbacks or cross a repeated ID
            // until all preceding puts are queued in the same transaction.
            const seen = new Set<string>();
            let bytes = 0, pending = 0;
            try {
                while (index < rows.length && pending < 4) {
                    const saved = rows[index];
                    const size = 2 * approxRecordBytes(saved);
                    const key = keyOf(saved), id = JSON.stringify(key);
                    if (pending && (seen.has(id) || bytes + size > 512 * 1024)) break;
                    index++;
                    bytes += size;
                    seen.add(id);
                    pending++;
                    const request = store.get(key);
                    const patch = (current: Row | undefined) => {
                        try {
                            const patched = patchRow(current, saved);
                            if (patched) store.put(patched);
                            if (--pending === 0) next();
                        } catch (error) { failure = error; tx.abort(); }
                    };
                    request.onsuccess = () => patch(request.result);
                    request.onerror = event => {
                        if (!skipUnreadable?.(request.error)) return;
                        event.preventDefault();
                        patch(undefined);
                    };
                }
            } catch (error) { failure = error; tx.abort(); }
        }
        next();
    });
}

const hasMedia = (value: unknown): boolean => pickImages(value) !== undefined;
/** 按保存时间分版本的造型作品：工程（或部件选择）和成品图是一体的，不能拿一版的图配另一版的工程。 */
const isDesign = (value: any): boolean => 'updatedAt' in value && ('project' in value || 'state' in value && 'img' in value);

/**
 * 包里的值带上本机同一处的图：空位填上；包里没有这个字段的，本机那个字段里有图就整个带上，
 * 只补图片的路径会得到缺了名字、缺了列表的半截对象，界面读到会出错。
 */
function keep(row: any, local: any): any {
    if (isBackupMedia(local)) return isEmptiedMedia(row, local) ? local : row;
    // 字符串里嵌的 JSON 可能是用户写的正文，只填空位，不新增字段
    if (typeof row === 'string' || typeof local === 'string') return fillImages(row, pickImages(local));
    if (!row || !local || typeof row !== 'object' || typeof local !== 'object' || Array.isArray(row) !== Array.isArray(local)) return row;
    let next = row;
    const change = () => next === row ? next = Array.isArray(row) ? [...row] : { ...row } : next;
    if (Array.isArray(local)) {
        if (local.length && local.every(isBackupMedia) && row.every((item: unknown) => item === '' || item === null)) return local;
        const images = pickImages(local) as unknown[] | undefined;
        images?.forEach((saved, index) => {
            const at = saved === null ? -1 : matchingIndex(row, images, index);
            if (at < 0) return;
            const kept = keep(row[at], local[index]);
            if (kept !== row[at]) change()[at] = kept;
        });
        return next;
    }
    if (isDesign(local) && row.updatedAt !== local.updatedAt && hasMedia(local)) return local;
    for (const [key, value] of Object.entries(local)) {
        if (row[key] === undefined || row[key] === null) {
            if (!hasMedia(value)) continue;
            change()[key] = value;
            if (key === 'cameraSnapshotRef') delete next.cameraSnapshotExpired; // 旧的单用户文字包删掉通话截图、改记「已过期」
        } else {
            const kept = keep(row[key], value);
            if (kept !== row[key]) change()[key] = kept;
        }
    }
    return next;
}
/** 设置和应用数据整项存成 JSON 文本，由应用写，不是用户的正文：拆开最外一层再处理。 */
function keepJson(row: string, local: string, merge: (row: any, local: any) => any = keep): string {
    const [saved, current] = [parseJsonText(row), parseJsonText(local)];
    return saved === undefined || current === undefined ? keep(row, local) : spliceJsonText(row, saved, merge(saved, current));
}

const identity = (item: any) => item?.id ?? item?._libraryId ?? item?.name;
/** 一组图片素材：包里有的按上面的规则，本机多出来的留着，与单独成行的素材一样。 */
function keepSet(row: any, local: any): any {
    if (!Array.isArray(row) || !Array.isArray(local)) return keep(row, local);
    const packed = new Set(row.map(identity));
    const added = local.filter(item => identity(item) !== undefined && !packed.has(identity(item)));
    return added.length ? [...added, ...keep(row, local)] : keep(row, local);
}

/** 角色的立绘套装、上传的陪伴形象和导入的模型都是成组的素材，存在角色记录里。 */
function keepCharacter(row: any, local: any): any {
    const { videoAvatar, videoAvatarWardrobe, ...rest } = local, next = { ...keep(row, rest) };
    if (row.dateSkinSets && rest.dateSkinSets) next.dateSkinSets = keepSet(row.dateSkinSets, rest.dateSkinSets);
    if (row.companionAvatar?.imageWardrobe && rest.companionAvatar?.imageWardrobe) {
        next.companionAvatar = { ...next.companionAvatar, imageWardrobe: keepSet(row.companionAvatar.imageWardrobe, rest.companionAvatar.imageWardrobe) };
    }
    // 本机正在用的模型继续用：跨格式换模型会删掉原来那个的文件，换回包里的就没有模型可显示了。
    // 模型按文件编号认，同一个的设置以包里的为准、带上本机的图。
    const current = [videoAvatar, ...videoAvatarWardrobe ?? []].filter(model => model?.assetId);
    if (!current.length) return next;
    const packed = [row.videoAvatar, ...row.videoAvatarWardrobe ?? []].filter(model => model?.assetId);
    const pool = new Map<string, any>(packed.map(model => [model.assetId, model]));
    for (const model of current) pool.set(model.assetId, pool.has(model.assetId) ? keep(pool.get(model.assetId), model) : model);
    next.videoAvatar = pool.get((videoAvatar ?? row.videoAvatar)?.assetId);
    // 其余的收进衣柜。衣柜只列与当前模型同一格式的（companionWardrobe.ts），包里另一种格式的收了也看不到
    const owned = new Set(current.map(model => model.assetId));
    const wardrobe = [...pool.values()].filter(model => model !== next.videoAvatar
        && (owned.has(model.assetId) || !next.videoAvatar || model.format === next.videoAvatar.format));
    // 备份里没有衣柜、也没有要收的模型时不添空名单，文字与备份保持一致
    if (row.videoAvatarWardrobe || wardrobe.length) next.videoAvatarWardrobe = wardrobe;
    return next;
}


const materials = new Set(['assets','gallery','themes','emojis','emoji_categories','journal_stickers','cc_custom_parts','pixel_home_assets','pixel_home_layouts']);
export function preserveLocalMedia(store: string, local: any, row: any) {
    if (!local || !row || !sameImageOwner(store,local,row)) return row;
    if (store === 'user_profile' && local.avatar) return {...keep(row,local),avatar:local.avatar};
    if (store === 'characters') {
        const next = keepCharacter(row,local);
        // A text snapshot cannot restore an older outfit over the current one.
        for (const key of ['avatar','companionAvatar','chatBackground','dateBackground','dateEntryBackground','activeSkinSetId','sprites','spriteConfig','customDateSprites','chatWhiteboxBackground']) {
            if (local[key]) next[key] = local[key];
        }
        return next;
    }
    if (store === 'assets' && typeof row.id === 'string' && row.id.startsWith('font_library_') && local.data) return {...row,data:local.data};
    if (store === 'assets' && typeof row.data === 'string' && typeof local.data === 'string') {
        return {...row, data:keepJson(row.data,local.data)};
    }
    return keep(row,local);
}

export function supplementRow(store: string, current: any, row: any, skip: () => void) {
    if (!current) {
        if (materials.has(store) && store !== 'gallery') return row;
        skip(); return;
    }
    if (!sameImageOwner(store,current,row)) { skip(); return; }
    const next = fillImages(current,pickImages(row),skip);
    return next === current ? undefined : next;
}

/** Reconcile a page while its originals are still available. Only retain primary keys across pages. */
export class LocalMediaRestore {
    private readonly ids = new Set<string>();
    private readonly key: (row: any) => IDBValidKey;
    constructor(private db: IDBDatabase, private table: string, private patch: boolean, private skip:(id:string)=>void) {
        const path = db.transaction(table).objectStore(table).keyPath;
        this.key = row => Array.isArray(path) ? path.map(k => row[k]) : row[String(path)];
    }
    async write(rows: any[]) {
        await patchRowsInPlace(this.db,this.table,rows,this.key,(current,row)=>{
            if (this.patch) return supplementRow(this.table,current,row,()=>this.skip(String(this.key(row))));
            this.ids.add(JSON.stringify(this.key(row)));
            return preserveLocalMedia(this.table,current,row);
        },isUnreadableRecordError);
    }
    async finish(replace: boolean) {
        if (!replace || this.patch || materials.has(this.table)) return;
        const tx = this.db.transaction(this.table,'readwrite'), store=tx.objectStore(this.table);
        await new Promise<void>((resolve,reject)=>{
            tx.oncomplete=()=>resolve();
            tx.onabort=()=>reject(tx.error || new Error('文字恢复中断'));
            const req=store.openKeyCursor();
            req.onsuccess=()=>{
                const cursor=req.result;
                if (!cursor) return;
                if (!this.ids.has(JSON.stringify(cursor.primaryKey))) store.delete(cursor.primaryKey);
                cursor.continue();
            };
        });
    }
}

export function textRestoreScope(local: {id:string;name:string}[], incoming: {id:string;name:string}[] | undefined, currentCount:number, count?:number) {
    const saved = new Set(incoming?.map(c=>c.id));
    const names = (rows: typeof local) => rows.map(c=>c.name || c.id).join('、') || '无';
    const lines = incoming ? ['将替换角色：'+names(local.filter(c=>saved.has(c.id))), '将移除角色：'+names(local.filter(c=>!saved.has(c.id)))] : ['角色资料保持不变'];
    lines.push(count === undefined ? '聊天记录保持不变' : incoming ? '本机全部 '+currentCount+' 条聊天将替换为备份中的 '+count+' 条，包含群聊。' : '按编号写入 '+count+' 条聊天，重复编号将替换。');
    return lines.join('\n');
}

// Media exports from older clients also contain schedules, settings and text.
// Filter before any side effects, including when called directly via DB.
const supplementFields = new Set([
    'collaborationBackupMode','collaborationAssetIndex','mediaAssets','messages','friendFeedMedia',
    'customThemes','savedEmojis','emojiCategories','assets','galleryImages','savedJournalStickers',
    'customAppIcons','userProfile','bankState','bankDollhouse','pixelHomeAssets','pixelHomeLayouts',
    'theme','apiKeysStripped','dailySchedules','customCreatorParts',
]);
export function restrictSupplement(data: object) {
    for (const key of Object.keys(data)) if (!supplementFields.has(key)) delete (data as any)[key];
}
