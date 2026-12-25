/** 一页的字节预算。单条超过预算时独占一页。 */
export const PAGE_BYTE_BUDGET = 4 * 1024 * 1024;
/** 一页的条数上限。内存由字节预算管住，这条只防小记录很多的表一页塞进几十万条；
 * 设得太小，上百万行的表（如记忆关联）会分出上万页：导出上万个只读事务和压缩包条目，恢复上万个写事务。 */
export const PAGE_ROW_LIMIT = 1000;

// 记忆网络可有数百万行。仍按字节封页，小记录才会用到较高的条数上限。
export const backupPageRowLimit = (table: string, defaultLimit: number) =>
    table === 'memory_links' || table === 'memory_nodes' ? 8192 : defaultLimit;

/** 记录体积的粗估，只用来封页：字符串按码元数，二进制按字节数，其余每项按 8 字节。 */
export function approxRecordBytes(value: unknown): number {
    if (typeof value === 'string') return value.length;
    if (value instanceof Blob) return value.size;
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
    if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + approxRecordBytes(item), 8);
    if (value && typeof value === 'object') {
        let sum = 8;
        for (const [key, item] of Object.entries(value)) sum += key.length + approxRecordBytes(item);
        return sum;
    }
    return 8;
}

