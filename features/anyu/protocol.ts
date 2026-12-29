// Shared with the Worker. Never send the model's private receipt as chat text.
export function splitCare(raw: string) {
  const actions: Record<string,string>[] = [];
  const text = raw.replace(/<安愈\s*>([\s\S]*?)(<\/安愈\s*>|$)/g, (_, body, end) => {
    if (end && body.length <= 3000 && actions.length < 3) {
      try {
        const a = JSON.parse(body);
        if (a && typeof a === "object" && !Array.isArray(a)) actions.push(a);
      } catch { /* A malformed receipt never becomes a message. */ }
    }
    return "";
  }).trim();
  return {text,actions,action:actions[0]};
}

const work = ["带伤硬撑","连续演出","彩排","演唱会","晚会","舞台","通宵排练","集训","普通排练","动作戏","体力综艺","综艺","通宵","缺觉","熬夜","转机","长途飞行","短途","高铁","久坐","久站","负重","录歌","全天拍摄","拍戏","商务","物料","散步","普通工作","其他过劳","采访","直播","配音","航班","赶行程"];
const care = ["综合护理","随手揉","短暂护理","专属护理","按摩","膏药","拉伸","热敷","普通护理"];
const rehab = ["理疗","集中疗养","专项康复","常规康复","普通治疗"];
const rest = ["普通休息","半天休养","全天休养","集中休养","夜睡","午睡","回笼觉","补觉"];
export const sleepTypes = rest.slice(4);
export const loadTypes = ["工作","负荷","过劳","出行"];
export const guidance = '。仅记录本轮实际发生或首次告知的本人事件，最多3项，回复末尾隐藏附<安愈>{"主体":"角色本人","病项":"已有原名","事件":"护理","状态":"已完成","分类":"热敷","强度":"常规","影响":"局部及全身","详情":"具体事实"}</安愈>。结合上下文核对谁接受护理、谁睡醒。用户或他人经历、照顾别人、玩笑、转述、否定、仅计划、重复及不确定均不报。工作/出行/过劳只记主要实际负荷一次，按职业选低/常规/高，分类选'+work.join('/')+'。不影响病项时影响填仅疲劳。护理选'+care.join('/')+'。康复/治疗选'+rehab.join('/')+'。休息选'+rest.join('/')+'，睡眠须本人已醒，附“实睡分钟”数字（扣清醒段），无时长但本人确已醒填“已醒”:true，由程序核对作息。未提睡眠但隔夜符合本人作息且日程允许可附“自然夜睡”:true；通宵、夜班、晚睡但睡足勿误判。仅本人准备睡或确已入睡可单独报事件“睡眠起点”，状态“准备”或“已入睡”，不结算。午休和回笼觉分开。其他事件选就诊/复查/预约/取消预约/动作达成。挂号候诊不算就诊完成，预约附日期YYYY-MM-DD。约好等用户陪同须实际同行才报，附陪同人和“用户在场”:true。复查获准动作、实际完成分别用同名数组照抄目标。';

export function validAction(a:Record<string,string>) {
  if (a.主体 !== "角色本人" || typeof a.详情 !== "string" || !a.详情.trim()) return false;
  const type=a.事件;
  if (type==="睡眠起点") return ["准备","已入睡"].includes(a.状态);
  if (a.状态!=="已完成") return false;
  const list = loadTypes.includes(type) ? work : type==="护理" ? care :
    ["治疗","康复"].includes(type) ? rehab : type==="休息" ? rest : undefined;
  return !list || list.includes(a.分类);
}
