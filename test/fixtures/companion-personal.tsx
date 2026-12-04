import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import CompanionApp from '../../apps/CompanionApp';
const char={id:'companion-fixture',name:'测试伙伴',avatar:'',description:'测试角色',systemPrompt:'保持自然口语',memories:[],memoryPalaceEnabled:false};
function Preview(){const [api,setApi]=useState({baseUrl:'https://fixture.invalid/v1',apiKey:'fixture-only',model:'fixture-only'});return <main style={{position:'relative',height:'100dvh',overflow:'hidden'}}><OSPreviewProvider value={{characters:[char],characterGroups:[],groups:[],activeCharacterId:char.id,userProfile:{name:'User'},apiConfig:api,updateApiConfig:(patch:any)=>setApi(old=>({...old,...patch})),updateCharacter:()=>{},memoryPalaceConfig:{},realtimeConfig:{},closeApp:()=>{},openApp:()=>{},addToast:()=>{},theme:{}} as any}><CompanionApp/></OSPreviewProvider></main>}
createRoot(document.getElementById('root')!).render(<Preview/>);
