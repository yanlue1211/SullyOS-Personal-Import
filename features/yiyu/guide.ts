import {encodeMonoWav} from '../personal/chatMedia/recording';

// C major, 100 bpm, one eighth note per symbol, 0 rest and - sustain.
export function validGuide(value:unknown):value is string{
  return typeof value==='string' && /^[0-7-]{1,1000}$/.test(value) &&
    !/(^-|0-)/.test(value) && value.replace(/[0-]/g,'').length>=1;
}

export function guideWave(score:string){
  if(!validGuide(score))throw Error('旋律需要最多1000格简谱，至少一个音，延音须紧跟音符');
  const step=14400, samples=new Float32Array(step*score.length);
  for(let i=0;i<score.length;i++){
    if(score[i]==='0')continue;
    const begin=i*step;
    const semitone=[0,0,2,4,5,7,9,11][Number(score[i])];
    const omega=2*Math.PI*261.625565*2**(semitone/12)/48000;
    while(score[i+1]==='-')i++;
    const length=(i+1)*step-begin;
    for(let j=0;j<length;j++){
      const env=Math.min(1,j/720,(length-1-j)/2200);
      const phase=j*omega;
      samples[begin+j]=env*(.52*Math.sin(phase)+.13*Math.sin(phase*2)+.04*Math.sin(phase*3));
    }
  }
  return encodeMonoWav(samples,48000);
}

export function phraseWindow(lrc:string,position:number,duration:number,limit=300){
  if(!Number.isFinite(position)||position<0||!Number.isFinite(duration)||duration<=position||lrc.length>200000)throw Error('时间或歌词无效');
  const offset=Number(lrc.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000;
  const rows=lrc.split(/\r?\n/).flatMap(line=>{
    const words=line.replace(/\[[^\]]*\]/g,'').trim();
    return Array.from(line.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g),m=>({
      at:Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||0))-offset,words
    }));
  }).filter(x=>x.at>=0&&x.at<=duration).sort((a,b)=>a.at-b.at);
  const first=rows.findIndex(x=>x.at>=position&&x.words);
  if(first<0)throw Error('当前位置后没有完整的同步歌词');
  const start=rows[first].at;
  let end=start;
  for(let i=first+1;i<rows.length&&rows[i].at-start<=Math.min(300,limit);i++){
    end=rows[i].at;
    if(!rows[i].words)break;
  }
  if(end-start<1)throw Error('没有可确认的完整乐句，请往前选');
  return {start,end,lyrics:rows.filter(x=>x.at>=start&&x.at<end&&x.words).map(x=>x.words).join('\n')};
}
