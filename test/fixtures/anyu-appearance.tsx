import React from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import AnyuApp from '../../apps/AnyuApp';
import {DB} from '../../utils/db';
const characters = [{id:'qa-health-a',name:'小雨',avatar:'',memories:[],mountedWorldbooks:[]},{id:'qa-health-b',name:'小星',avatar:'',memories:[],mountedWorldbooks:[]}];
for(const character of characters) await DB.saveCharacter(character as any);
createRoot(document.getElementById('root')!).render(<OSPreviewProvider value={{characters,activeCharacterId:characters[0].id,userProfile:{name:'示例用户'},apiConfig:{},realtimeConfig:{},closeApp(){},openApp(){},addToast(){}} as any}><AnyuApp/></OSPreviewProvider>);
