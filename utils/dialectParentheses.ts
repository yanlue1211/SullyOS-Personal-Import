// Preserve concrete scheduling information, without reintroducing voice or stage cues.
export function spokenSchedule(text:string){
  return text.replace(/[（(]([^()（）\n]{1,48})[）)]/g,(all,body:string)=>{
    if(!/周[一二三四五六日天]|星期[一二三四五六日天]|礼拜[一二三四五六日天]|[0-9一二三四五六七八九十]+[月日号点]|\d{1,2}[:：]\d{2}/.test(body)
      || /笑|语气|轻声|停顿|叹|旁白|秒|动作|唱|哭|\[|【/.test(body))return all;
    return '，'+body;
  });
}
