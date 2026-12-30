// Only interpret evidence in the current conversation. Never redate a message,
// infer another person's sleep, or advance a calendar/health counter.
export const USER_NIGHT = '用户和每个角色各有自己的生活日。按说话人和事件主体分别核对，用户说“我醒了”只说明用户的情况。跨零点仍清醒就延续同一生活日；有明确依据表明本人结束主睡眠、正式起床，才进入下一个生活日。午睡、回笼觉、夜里短醒不另算一天。晚安、预计时段、消息间隔或单次回复都不足以证明入睡或起床，证据不足就不推断。生活日只帮助理解睡前和起床后的先后，真实日期、约定和日程仍按实际时间，回忆具体事件按原日期和时分核对，凌晨仍是当日凌晨。';
