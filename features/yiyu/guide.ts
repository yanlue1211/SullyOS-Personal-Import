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
