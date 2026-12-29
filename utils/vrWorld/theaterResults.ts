import type { VRScript, VRStagedPlay } from '../../types';
import { DB } from '../db';

// 跨剧院的卸载 / 重开通知已提交的结果。不持有整部剧本或放映页面。
export const THEATER_SAVED = 'sully-theater-saved';
export async function saveWrittenScript(script: VRScript) {
    await DB.saveVRScript(script);
    window.dispatchEvent(new Event(THEATER_SAVED));
}

export async function saveProduction(play: VRStagedPlay) {
    await DB.saveVRStagedPlay(play);
    window.dispatchEvent(new CustomEvent(THEATER_SAVED, { detail: { id: play.id, scriptId: play.scriptId } }));
    const castNames = play.cast.map(actor => actor.actorName).join('、');
    const act = `参演的舞台剧《${play.title}》落幕了（演员：${castNames}）。综评 ${play.rating}`;
    let failed = 0;
    for (const actor of play.cast) {
        if (actor.isNpc) continue;
        try {
            await DB.saveMessage({
                charId: actor.actorId, role: 'assistant', type: 'vr_card', content: `「彼方 · 剧院」${act}`,
                metadata: { vrCard: true, room: 'theater', activity: act },
            });
        } catch (error) {
            failed++;
            console.warn('[Theater] 落幕卡片写入失败', error);
        }
    }
    return failed;
}
