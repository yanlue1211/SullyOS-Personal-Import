/**
 * 瑞幸点单用到的设备坐标（docs/user-location.md「瑞幸点单」）。
 *
 * 坐标只留在这个模块的内存里：发给瑞幸的请求由 callLuckinTool 在发出前填上，返回的结果先去掉
 * 请求回显和精确距离再交出去。提示词、给模型的工具结果、聊天记录和备份因此都拿不到它。
 * 门店自己的坐标是公开信息，照样保留，刷新后结账用的就是它。
 */

export interface LuckinCoordinates { longitude: number; latitude: number }

let sessionLocation: LuckinCoordinates | null = null;
/** 用户为这次点单选的位置；结束点单时传 null。刷新后自然丢掉。 */
export const setLuckinSessionLocation = (location: LuckinCoordinates | null): void => { sessionLocation = location; };
export const hasLuckinSessionLocation = (): boolean => sessionLocation !== null;

export const coordinatesOf = (value: any): LuckinCoordinates | undefined => {
    const longitude = Number(value?.longitude ?? NaN), latitude = Number(value?.latitude ?? NaN);
    return Number.isFinite(longitude) && Number.isFinite(latitude) ? { longitude, latitude } : undefined;
};

/** 去掉参数或工具定义里的经纬度：它们只由宿主填，模型给的不作数。 */
export const omitCoordinates = (value: any): any => {
    if (!value || typeof value !== 'object') return value;
    const { longitude: _longitude, latitude: _latitude, ...rest } = value;
    return rest;
};

/** 查门店和下单要带位置。本次点单的定位优先；没有时用调用方给的门店坐标，两样都没有返回 null。 */
export const fillLuckinLocation = (toolName: string, args: Record<string, any>): Record<string, any> | null => {
    if (!/queryShopList|createOrder/i.test(toolName)) return args;
    const location = coordinatesOf(args) ?? sessionLocation;
    return location ? { ...args, ...location } : null;
};

const COORDINATE_KEY = /^(?:longitude|latitude|lng|lon|lat)$/i;
const near = (a: LuckinCoordinates, b: LuckinCoordinates) => Math.abs(a.longitude - b.longitude) < 1e-4 && Math.abs(a.latitude - b.latitude) < 1e-4;
/** 几家门店的精确距离加上门店坐标，能算回用户的位置；只留整公里。 */
const wholeKilometres = (distance: number) => Math.max(1, Math.round(distance));

function scrubText(text: string, known: LuckinCoordinates[]): string {
    let out = text.replace(/(distance["']?\s*[:=]\s*["']?)(\d+(?:\.\d+)?)/gi, (_, label: string, distance: string) => label + wholeKilometres(Number(distance)));
    for (const value of known.flatMap(({ longitude, latitude }) => [longitude, latitude])) {
        // 小数点后两位约一公里，更细的才算精确位置；按前缀匹配，四舍五入和截断过的回显也认得出。
        const prefix = /^-?(\d+)\.(\d\d)/.exec(String(value));
        if (prefix) out = out.replace(new RegExp(`(^|[^\\d.])${prefix[1]}\\.${prefix[2]}\\d+`, 'g'), '$1***');
    }
    return out;
}

/** 去掉工具结果里的用户位置。只有门店记录留得住坐标，与已知设备坐标重合的不算门店。 */
export function withoutDeviceLocation(value: any, known: LuckinCoordinates[]): any {
    if (typeof value === 'string') return scrubText(value, known);
    if (Array.isArray(value)) return value.map(item => withoutDeviceLocation(item, known));
    if (!value || typeof value !== 'object') return value;
    const own = coordinatesOf(value);
    const isStore = typeof value.deptName === 'string' && value.orderId === undefined && value.orderIdStr === undefined
        && !!own && !known.some(location => near(location, own));
    const out: any = {};
    for (const [key, item] of Object.entries(value)) {
        if (COORDINATE_KEY.test(key)) { if (isStore) out[key] = item; continue; }
        if (/^distance/i.test(key)) {
            // 瑞幸的 distance 单位是千米；别的写法认不准单位，不留
            const distance = key === 'distance' ? Number(item ?? NaN) : NaN;
            if (Number.isFinite(distance)) out.distance = wholeKilometres(distance);
            continue;
        }
        out[key] = withoutDeviceLocation(item, known);
    }
    return out;
}

/** 工具结果交给调用方之前过这里：调用方只会拿到不带用户位置的那份。 */
export const redactLuckinResult = (value: any, args: Record<string, any>): any =>
    withoutDeviceLocation(value, [sessionLocation, coordinatesOf(args)].filter((item): item is LuckinCoordinates => !!item));

/** 早先的聊天记录里存过设备坐标。展示、用户手动清理和写备份包都经过这一条规则。 */
export function withoutLuckinLocation<T>(message: T): T {
    const source: any = message;
    if (source?.type !== 'luckin_card' || !source.metadata) return message;
    const { luckinLoc, luckinToolRawText: _raw, ...metadata } = source.metadata;
    const known = [luckinLoc, metadata.luckinToolArgs, metadata.luckinOrderContext].map(coordinatesOf)
        .filter((item): item is LuckinCoordinates => !!item);
    for (const key of ['luckinToolArgs', 'luckinOrderContext']) if (metadata[key]) metadata[key] = omitCoordinates(metadata[key]);
    for (const key of ['luckinToolResult', 'luckinToolError']) if (metadata[key]) metadata[key] = withoutDeviceLocation(metadata[key], known);
    return { ...source, metadata };
}

/** 仅在设置页确认后调用。只遍历瑞幸卡片，任一写入失败回滚整批。 */
export async function clearLuckinLocations(db: IDBDatabase): Promise<number> {
    return new Promise((resolve,reject) => {
        const tx = db.transaction('messages','readwrite');
        const store = tx.objectStore('messages');
        let count = 0;
        tx.oncomplete = () => resolve(count);
        tx.onabort = () => reject(tx.error || new Error('清理未完成'));
        const scan = store.index('charId_type').openCursor();
        scan.onsuccess = () => {
            const row = scan.result;
            if (!row) return;
            const [id,type] = row.key as [string,string];
            const pos = indexedDB.cmp(type,'luckin_card');
            if (pos < 0) return row.continue([id,'luckin_card']);
            if (pos > 0) return row.continue([id,[]]);
            const clean = withoutLuckinLocation(row.value);
            if (JSON.stringify(clean) !== JSON.stringify(row.value)) {
                row.update(clean);
                count++;
            }
            row.continue();
        };
    });
}

/** 刷新后结账：从查过的门店里找所选那家自己的坐标。 */
export function findLuckinStoreLocation(deptId: number | string, messages: Array<{ metadata?: any }>): LuckinCoordinates | undefined {
    const search = (value: any): LuckinCoordinates | undefined => {
        if (!value || typeof value !== 'object') return undefined;
        if (!Array.isArray(value) && value.deptId !== undefined && String(value.deptId) === String(deptId)) {
            const own = coordinatesOf(value);
            if (own) return own;
        }
        for (const item of Object.values(value)) {
            const found = search(item);
            if (found) return found;
        }
        return undefined;
    };
    for (let i = messages.length - 1; i >= 0; i--) {
        const found = search(withoutLuckinLocation({ ...messages[i], type: "luckin_card" }).metadata?.luckinToolResult);
        if (found) return found;
    }
    return undefined;
}
