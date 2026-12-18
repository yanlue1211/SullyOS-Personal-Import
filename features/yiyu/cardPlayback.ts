import type {Item} from './schema';
import {getItem} from './storage';
import {prepare,query,submit} from './singing';

export function cardKind(item:Item){
  if(item.author==='char'&&(item.singingTask||item.performance&&item.music||item.type==='singing'&&item.score))
    return item.performance?.mode==='cover'?'翻唱':'清唱';
  if(item.type==='music'&&item.music)return '原曲';
}
export const cardIdentity=(i:Item)=>JSON.stringify([i.charId,i.id,i.at,i.title,i.text,i.music,i.performance,i.score,i.author,i.type]);

export async function playCard(item:Item,current:()=>boolean,progress:(s:string)=>void,task:(id:string)=>void){
  function check(){if(!current())throw Error('播放已取消')}
  const live=await getItem(item.charId,item.id);
  check();
  const kind=cardKind(live);
  if(!kind||cardIdentity(live)!==cardIdentity(item))throw Error('作品已变化，请重新打开');
  if(kind==='原曲'){
    progress('获取原曲…');
    const {loadMusicPlayback}=await import('./musicPlayback');
    return loadMusicPlayback(item.charId,item.id);
  }
  let id=live.singingTask;
  const recover=!!id;
  if(!id){
    if(item.singingTask||live.singingPending)throw Error('提交结果待核对，请先查看海绵任务');
    progress(live.music?'读取音迹与原曲…':'准备旋律…');
    const clip=await prepare(item.charId,item.id);
    check();
    if(cardIdentity(await getItem(item.charId,item.id))!==cardIdentity(item))throw Error('作品已变化');
    check();
    progress('上传中…');
    id=(await submit(clip,true,current)).id;
  }
  check();
  task(id);
  progress('查询进度…');
  for(let n=0;n<70;n++){
    check();
    const file=await query(id,progress,current,recover);
    check();
    if(file)return {url:URL.createObjectURL(file.blob),revoke:true};
    if(recover)throw Error("暂时未取到成品，已保留原任务，稍后可再查");
    await new Promise(resolve=>setTimeout(resolve,n<10?3000:8000));
  }
  throw Error('仍在生成，稍后点播放继续查询');
}
