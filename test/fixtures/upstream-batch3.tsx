import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import BeautyShareChannel from '../../components/appearance/BeautyShareChannel';
import {DB} from '../../utils/db';
import {DECORATION_STORE} from '../../utils/decorationLibrary';
import {replaceWorkshopCss} from '../../utils/decorationWorkshop';
import type {CharacterProfile} from '../../types';
import '../../components/chat/chatRuntime.generated.css';
const css=replaceWorkshopCss('', 'avatar', '.sully-chat-avatar-wrap::after {content:"";border:2px solid green;}');
const initial:CharacterProfile={id:'batch3-char',name:'装扮测试',description:'本地合成角色',systemPrompt:'仅用于界面测试',avatar:'',memories:[],chromeCustomCss:css};
await DB.saveCharacter(initial);
await DB.saveAsset(DECORATION_STORE,JSON.stringify(['a','b'].map(id=>({format:'sullyos-chat-decoration',version:1,name:'收藏'+id,_libraryId:'restored-'+id,parts:{css}}))));
function Fixture(){
 const [char,setChar]=useState(initial);const noop=()=>{};
 const updateCharacter=async(_id:string,patch:Partial<CharacterProfile>|((c:CharacterProfile)=>Partial<CharacterProfile>))=>{const next={...char,...(typeof patch==='function'?patch(char):patch)};await DB.saveCharacter(next);setChar(next);};
 const value={characters:[char],activeCharacterId:char.id,theme:{},userProfile:{name:'用户'},customThemes:[],customIcons:{},appearancePresets:[],updateCharacter,updateTheme:async()=>{},addCustomTheme:async()=>{},registerBackHandler:()=>noop,closeApp:noop,exportAppearancePreset:async()=>new Blob(),importAppearancePreset:async()=>''};
 return <OSPreviewProvider value={value as any}><BeautyShareChannel presets={[]} onExport={async()=>new Blob()} onImport={async()=>''} onBusyChange={noop} targetCharacterId={char.id} initialCategory="avatar"/></OSPreviewProvider>;
}
document.body.style.margin='0';createRoot(document.getElementById('root')!).render(<Fixture/>);
