import React from 'react';
import {createRoot} from 'react-dom/client';
import {OSPreviewProvider} from '../../context/OSContext';
import DesktopPetApp from '../../apps/DesktopPetApp';
import {DB} from '../../utils/db';
import {togglePet,emptyPets} from '../../utils/desktopPet/state';
async function preview(){
 const c={id:'pet-qa',name:'小伙伴',avatar:'',description:'',memories:[],systemPrompt:''};
 await DB.saveCharacter(c as any);
 const s=emptyPets();togglePet(s,c.id);s.enabled=true;
 await DB.saveAsset('desktop_pet_v1',JSON.stringify(s));
 createRoot(document.getElementById('root')!).render(<OSPreviewProvider value={{characters:[c],activeCharacterId:c.id,apiConfig:{},userProfile:{name:'User',avatar:''},theme:{},groups:[],realtimeConfig:{},closeApp:()=>{},addToast:console.log,openApp:()=>{},setActiveCharacterId:()=>{}} as any}><div className="sully-phone-shell" style={{height:'100%'}}><DesktopPetApp/></div></OSPreviewProvider>);
}
void preview();
