import { expect, it } from 'vitest';
import { DB } from './db';
import { readSharedMomentsKanataApi, writeSharedMomentsKanataApi } from './momentsKanataApi';
import { getVRApi, setVRApi } from './vrWorld/vrApi';

const makeApi = (model: string) => ({ baseUrl: 'https://example.invalid/v1', apiKey: 'test-key', model });

it('shares both defaults and overrides without replacing the independent Kanata configuration', async () => {
    await setVRApi(makeApi('old-kanata'));
    expect(await readSharedMomentsKanataApi()).toBeNull();
    await writeSharedMomentsKanataApi({ config: makeApi('shared') });
    expect(await getVRApi()).toMatchObject({ model: 'shared' });
    expect(await DB.getVRApiConfig()).toMatchObject({ model: 'old-kanata' });
    await writeSharedMomentsKanataApi({ config: null });
    expect(await getVRApi()).toBeNull();
    expect(await readSharedMomentsKanataApi()).toEqual({ config: null });
    await writeSharedMomentsKanataApi(null);
    expect(await getVRApi()).toMatchObject({ model: 'old-kanata' });
});
