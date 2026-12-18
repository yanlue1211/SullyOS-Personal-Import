import React from "react";
import {createRoot} from "react-dom/client";
import CoverStudio from "../../components/song/CoverStudio";
import {guideWave} from "../../features/yiyu/guide";
import {DB} from "../../utils/db";
export async function mount(){
  const asset='test-cover-song';
  await DB.saveAssetRaw(asset,guideWave('12345'.repeat(24)));
  await DB.saveAsset('music-user-playlists',JSON.stringify([{id:'one',title:'歌单',songs:[{
    id:17,name:'测试歌',artists:'歌手',duration:36,local:true,localLyrics:'[00:00]测试歌词',localAssetKey:asset
  }]}]));
  await DB.saveAssetRaw("songwriting:haimian-voice:yiyu-a",{id:"42",state:"ready"});
  localStorage.setItem("songwriting:haimian-credentials:v1",JSON.stringify({token:"fake-only",cookie:"fixture"}));
  const root=document.createElement('div');
  document.body.replaceChildren(root);
  createRoot(root).render(<CoverStudio back={()=>{}} characters={[{id:'yiyu-a',name:'小明'}]} colors={{bg:'white',primary:'green',muted:'grey',soft:'white',text:'black'}}/>);
}
