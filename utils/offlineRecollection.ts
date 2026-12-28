import type { WorldbookSceneId } from './worldbookScenes';

// Fictional scenes may have their own clock. Never derive an interval from device time here.
export const OFFLINE_RECOLLECTION = '【往事表达】对白、旁白、心声、幕后、小剧场和关系描述都按人物记性回忆。时间戳只供核对先后，优先说事情本身，能省日期就省。需要定位时按场景内真实间隔说“前两天”“上星期”；超过一个月通常只说月份、那阵子或有依据的节日。别照报几月几号、几点几分或相隔天数。缺乏依据就说“那回”或坦白记不清，不猜时间，不套用现实日期。明确问日期、核对约定、纪念日或情节确需时按可靠事实说。时间栏、日程、触发条件等结构化时间字段照原要求填写。';

export function withOfflineRecollection(prompt: string, scene: WorldbookSceneId | undefined): string {
    return scene?.startsWith('offline.') ? prompt + '\n\n' + OFFLINE_RECOLLECTION : prompt;
}
