import { expect, it } from 'vitest';
import { DB } from './db';
import type { GameSession } from '../types';

it('跑团回退按最新存档和原记录 ID 定位，拒绝错位、重复和已删除的记录', async () => {
    const id = 'rollback-test';
    const game = (ids:string[]) => ({ id, name:'新存档名', logs: ids.map(id => ({id})) } as unknown as GameSession);
    const rollback = (logId:string) => DB.rollbackGameLog(id, logId, () => true);
    await DB.saveGame(game(['a','new','c']));
    expect(await rollback('old')).toBeNull();
    expect(await DB.rollbackGameLog(id,'a',() => false)).toBeNull();
    expect((await DB.getAllGames()).find(g => g.id === id)).toEqual(game(['a','new','c']));
    expect(await rollback('new')).toEqual(game(['a','new']));
    await DB.saveGame(game(['a','a']));
    expect(await rollback('a')).toBeNull();
    await DB.deleteGame(id);
    expect(await rollback('a')).toBeNull();
});
