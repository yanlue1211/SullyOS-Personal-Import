import { applyGameTurn } from './gameProgress';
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

it('推演晚到时保留骰子和 SAN 开关，只接纳同一进度的一次结果', async () => {
    const id = 'delayed-turn';
    const base = { id, createdAt: 1, logs: [{ id: 'a', content: '出发' }, { id: 'b', content: '旧结果' }],
        status: { health: 0, sanity: 42, gold: 5, inventory: [] } } as unknown as GameSession;
    const replacement = [{id: 'c', content: '新结果'}] as GameSession['logs'];
    const finish = () => DB.updateGame(id, row => applyGameTurn(row, base, 1, replacement,
        { hpChange: 3, sanityChange: -5, goldChange: NaN }));
    await DB.saveGame(base);
    await DB.updateGame(id, row => ({ ...row, diceDisabled: true, sanityLocked: true }));
    const results = await Promise.all([finish(), finish()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.find(Boolean)).toMatchObject({ diceDisabled: true, sanityLocked: true,
        status: { health: 3, sanity: 42, gold: 5 }, logs: [base.logs[0], replacement[0]] });
    await DB.saveGame({ ...base, logs: base.logs.map(log => ({ ...log, content: '修改' })) });
    expect(await finish()).toBeNull();
    expect(applyGameTurn(base, base, 1, [], null)).toBeNull();
    await DB.deleteGame(id);
    expect(await finish()).toBeNull();
    expect((await DB.getAllGames()).some(g => g.id === id)).toBe(false);
});
