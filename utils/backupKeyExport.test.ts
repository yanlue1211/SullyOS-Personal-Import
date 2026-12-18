// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { DB, openDB } from './db';
import JSZip from 'jszip';
import {Blob as NativeBlob} from 'node:buffer';
import {vi} from 'vitest';

it('Settings exports keep credentials out of all ZIP entries in each mode',async()=>{
    let os!:ReturnType<typeof useOS>;
    function Capture(){os=useOS();return null;}
    renderToString(createElement(OSProvider,{children:createElement(Capture)}));
    const api={baseUrl:'https://example.invalid',model:'demo',apiKey:'qa-credential-9191'};
    await openDB();
    await DB.saveCharacter({id:'one',name:'test',dialogueApi:api,emotionConfig:{api,enabled:true}} as any);
    await DB.saveAsset('friend_feed_api',JSON.stringify(api));
    await DB.saveAsset('tapnest_config_v2',JSON.stringify({bindings:{one:{api}}}));
    await DB.saveAssetRaw('ls_mirror_v1',{data:{os_api_config:JSON.stringify(api)}});
    localStorage.setItem('study_api_config',JSON.stringify(api));
    vi.stubGlobal('Blob',NativeBlob);
    try{
        for(const mode of ['full','text_only','media_only'] as const){
            const blob=await os.exportSystem(mode,{includeApiKeys:false,includeBackendConnection:true});
            const zip=await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
            expect(JSON.parse(await zip.file('metadata.json')!.async('string')).apiKeysStripped).toBe(true);
            for(const file of Object.values(zip.files)){
                if(!file.dir)expect((await file.async('string')).includes(api.apiKey),mode+file.name).toBe(false);
            }
        }
        expect((await DB.getCharacter('one'))?.dialogueApi?.apiKey).toBe(api.apiKey);
    }finally{
        localStorage.removeItem('study_api_config');
        vi.unstubAllGlobals();
    }
},30000);
