import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OSPreviewProvider } from '../../context/OSContext';
import NovelApp from '../../apps/NovelApp';
import type { NovelBook } from '../../types';
import { DB } from '../../utils/db';
import { handleLocalBack } from '../../utils/localBackHandlers';
const books = [
    { id:'a',title:'春山回信',summary:'保留的简介',coverStyle:'sage',worldSetting:'AU_TEST_海底世界',protagonists:[],collaboratorIds:['a'],segments:[
        {id:'old-body',type:'story',authorId:'a',content:'上一章正文。',timestamp:1},
        {id:'recap',type:'analysis',authorId:'system',focus:'chapter_summary',content:'上一章总结',timestamp:2},
        {id:'body',type:'story',authorId:'a',content:Array.from({length:60},(_,i)=>`第${i+1}段，晚风从山谷吹来，带着草木的潮湿气息。我们沿着石阶往上走，听见脚下碎叶轻轻裂开的声音。`).join('\n\n'),timestamp:3},
        {id:'aside',type:'discussion',authorId:'a',content:'单独的感想，不是小说正文。',timestamp:4},
    ],createdAt:1,lastActiveAt:1},
    { id:'b',title:'星坠之城',summary:'',coverStyle:'midnight',worldSetting:'',protagonists:[],collaboratorIds:[],segments:[],completion:{summary:'旧总结',completedAt:1},createdAt:1,lastActiveAt:1},
] as NovelBook[];
const characters = [{id:'a',name:'执笔甲',avatar:'',systemPrompt:'AUTHOR_CORE',mountedWorldbooks:[{id:'wa',title:'世界设定',content:'WB_ENABLED',constant:true,position:1},{id:'wb',title:'人物资料',content:'WB_DISABLED',constant:true,position:1,disable:true}]},{id:'b',name:'执笔乙',avatar:'',systemPrompt:'SECOND_CORE',mountedWorldbooks:[]},{id:'outside',name:'未参与角色',avatar:'',systemPrompt:'OUTSIDE_CORE',mountedWorldbooks:[]}];
function Fixture(){
 const [novels,setNovels]=useState(()=>{try{return JSON.parse(localStorage.getItem('novel-redesign-fixture')||'null')||books;}catch{return books;}});
 const current = React.useRef<NovelBook[]>(novels);
 const update=(next:NovelBook[])=>{current.current=next;setNovels(next);localStorage.setItem('novel-redesign-fixture',JSON.stringify(next));};
 const value={novels,characters,characterGroups:[],worldbooks:[],userProfile:{name:'测试用户',avatar:'',bio:'USER_BASE_BIO_画家'},apiConfig:{baseUrl:location.origin+'/novel-test-main/v1',apiKey:'mock',model:'mock-main',stream:false},memoryPalaceConfig:{embedding:{},lightLLM:{baseUrl:location.origin+'/novel-test-summary/v1',apiKey:'mock',model:'mock-summary'}},addToast:(message:string)=>console.log(message),closeApp:()=>{},addNovel:(book:NovelBook)=>update([...current.current,book]),deleteNovel:(id:string)=>update(current.current.filter((b:NovelBook)=>b.id!==id)),updateNovel:async(id:string,patch:import('../../utils/db').NovelUpdate)=>update(current.current.map((b:NovelBook)=>b.id===id?{...b,...(typeof patch==='function'?patch(b):patch)}:b)),updateCharacter:()=>{}};
 (window as any).novelQA={novels,DB,back:handleLocalBack};
 return <OSPreviewProvider value={value as any}><NovelApp/></OSPreviewProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
