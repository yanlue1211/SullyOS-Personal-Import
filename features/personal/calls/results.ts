export const labels = {
  declined: '已拒绝', missed: '未接来电', refused: '对方已拒绝',
  unanswered: '对方未接听', cancelled: '已取消',
};
export type Target = {charId:string; mode:'voice'|'video'};
export type Result = Target & {outcome:keyof typeof labels};
export const summary = (r:Result) => (r.mode === 'video' ? '视频通话' : '语音通话') + ' · ' + labels[r.outcome];
export const RESULT = 'personal-call-result';
export const REDIAL = 'personal-call-redial';
export const LAUNCH = 'personal-call-outgoing';
export function showResult(result:Result) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(RESULT,{detail:result}));
}
export function historyChanged(charId:string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('call-history-updated',{detail:{charId}}));
}
let pending:Target|undefined;
export function queueRedial(target:Target) {
  pending=target;
  window.dispatchEvent(new Event(LAUNCH));
}
export function takeRedial() {
  const request=pending;
  pending=undefined;
  return request;
}
