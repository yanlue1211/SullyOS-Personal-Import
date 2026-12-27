import { openDB } from './db';

/** 解锁与前台刷新只需要角色编号，不加载角色档案、记忆和头像。 */
export async function readCharacterIds(): Promise<string[]> {
    const db = await openDB();
    return new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction('characters', 'readonly');
        const request = tx.objectStore('characters').getAllKeys();
        tx.oncomplete = () => resolve(request.result.filter((key): key is string => typeof key === 'string'));
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('读取角色编号失败'));
    });
}
