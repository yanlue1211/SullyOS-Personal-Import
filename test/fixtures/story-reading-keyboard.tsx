import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import StoryTheaterSession from '../../components/date/story/StoryTheaterSession';
import {StoryTheaterThemeProvider} from '../../components/date/story/StoryTheaterTheme';
import {BUILTIN_NIGHT_SCREENING_PRESET,createStoryTheaterDraft,storyTheaterThreadId} from '../../utils/storyTheater';
import {DB} from '../../utils/db';
import type {StoryTheaterEntry} from '../../types';

function Preview(){
    const [entry,setEntry]=useState<StoryTheaterEntry>();
    const [chars]=useState(()=>[{id:'keyboard-test-actor',name:'小雨',memories:[]}]);
    useEffect(()=>{void(async()=>{
        const draft={...createStoryTheaterDraft(),id:'keyboard-reading',title:'输入栏位置测试',characterIds:chars.map(c=>c.id)};
        const thread=storyTheaterThreadId(draft.id);
        if(!(await DB.getMessagesByCharId(thread,true)).length){
            await DB.saveCharacter(chars[0] as any);
            for(let i=0;i<18;i++){
                await DB.saveMessage({charId:thread,role:'assistant',type:'text',content:'第'+i+'段。\n'+('坐在窗前读书，等雨慢慢停下来。'.repeat(8)+'\n').repeat(3)+'<backstage>窗外下雨</backstage>',metadata:{source:'story_theater',theaterId:draft.id}});
            }
        }
        setEntry(draft);
    })();},[chars]);
    const os={theme:{storyAppearance:{preset:new URLSearchParams(location.search).has('plain')?'none':'novel'}},characters:chars,userProfile:{name:'我'},apiConfig:{baseUrl:'https://example.invalid/v1',model:'demo',apiKey:''},groups:[],memoryPalaceConfig:{embedding:{baseUrl:'',apiKey:'',model:''},lightLLM:{baseUrl:'',apiKey:'',model:''}},remoteVectorConfig:{enabled:false},addToast:()=>{},registerBackHandler:()=>()=>{},updateCharacter:async()=>{}} as any;
    return <OSPreviewProvider value={os}><StoryTheaterThemeProvider>{entry&&<StoryTheaterSession entry={entry} preset={BUILTIN_NIGHT_SCREENING_PRESET} masks={[]} onBack={()=>{}} onEdit={()=>{}} onEntryChange={setEntry}/>}</StoryTheaterThemeProvider></OSPreviewProvider>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
