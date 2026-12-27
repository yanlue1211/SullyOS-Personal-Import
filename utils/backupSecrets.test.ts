import { expect,it } from 'vitest';
import {chooseBackupConnections,backupRow,stripSingleBackupSettings,privateAssets} from './backupSecrets';
import {persistEmotionSettings} from './emotionApiSync';
import {DB,openDB} from './db';
import {readBackupPreferences,updateBackupPreferences,BACKUP_PREFERENCES_KEY} from './backupPreferences';
import JSZip from 'jszip';
import {assembleV2Backup,writeV2Backup} from './backupFormat';
const api={apiKey:'test-private',baseUrl:'https://local.invalid',model:'local'};
it('defaults to no credentials, respects explicit opt in',()=>{
    localStorage.removeItem(BACKUP_PREFERENCES_KEY);
    expect(readBackupPreferences().includeApiKeys).toBe(false);
    updateBackupPreferences({includeApiKeys:true});
    expect(readBackupPreferences().includeApiKeys).toBe(true);
    updateBackupPreferences({includeApiKeys:false});
    expect(readBackupPreferences().includeApiKeys).toBe(false);
    localStorage.removeItem(BACKUP_PREFERENCES_KEY);
});
it('excludes connection groups and duplicate mirrors, retains ordinary settings',()=>{
    const data:any={apiConfig:api,apiPresets:[api],cloudBackupConfig:{password:api.apiKey},pushVapid:api,
        realtimeConfig:api,beautyAuthorLocal:api,amsg2GlobalConfig:{masterKey:api.apiKey},
        mcpLocal:{'aetheros.mcp.servers':JSON.stringify(api)},worldHomeLocal:{world_home_api:api,world_custom_styles:'style'},
        eventNotifFlags:{sullyos_test_token:api.apiKey,sullyos_update_seen:'1'},collaborationSettings:{focused:api}};
    stripSingleBackupSettings(data);
    expect(JSON.stringify(data)).not.toContain(api.apiKey);
    expect(data.worldHomeLocal.world_custom_styles).toBe('style');
    expect(data.eventNotifFlags.sullyos_update_seen).toBe('1');
    for(const id of privateAssets)expect(backupRow('assets',{id,data:api})).toBeUndefined();
    expect(backupRow('vr_settings',{id:'api',config:api})).toBeUndefined();
    expect(api.apiKey).toBe('test-private');
});
it('tapnest preserves only same-character connections, never copies keys to new endpoints',()=>{
    const row=(id:string)=>({id:'tapnest_config_v2',data:JSON.stringify({bindings:{[id]:{api}}})});
    const incoming=backupRow('assets',row('a'));
    expect(incoming.data).not.toContain(api.apiKey);
    expect(backupRow('assets',incoming,row('b')).data).not.toContain(api.apiKey);
    expect(backupRow('assets',incoming,row('a')).data).toContain(api.apiKey);
    expect(()=>backupRow('assets',{...incoming,data:'{'})).toThrow();
});
it.each(['full','text_only'] as const)('roundtrip %s keeps destination keys without restoring stale roles',async mode=>{
    const old={id:'same',name:'old',emotionConfig:{enabled:false,api},dialogueApi:api};
    await DB.importFullData({characters:[old,{...old,id:'removed'}]} as any);
    await DB.saveAsset('friend_feed_api',JSON.stringify(api));
    const other={...api,baseUrl:'https://other.invalid'};
    const incoming={...old,name:'restored',emotionConfig:{enabled:true,api:other},dialogueApi:other};
    const payload:any={characters:[incoming,{...incoming,id:'new'}].map(c=>backupRow('characters',c)),[mode==='full'?'assets':'activityTextAssets']:[]};
    stripSingleBackupSettings(payload);
    expect(JSON.stringify(payload)).not.toContain(api.apiKey);
    const zip=new JSZip();
    await writeV2Backup(zip as any,payload,{mode,createdAt:1,assetCount:0});
    const data=await assembleV2Backup(zip as any,JSON.parse(await zip.file('manifest.json')!.async('string')));
    expect(data.apiKeysStripped).toBe(true);
    await DB.importFullData(data as any);
    expect(await DB.getCharacter('removed')).toBeUndefined();
    expect(await DB.getCharacter('same')).toMatchObject({name:'restored',emotionConfig:{enabled:true,api},dialogueApi:api});
    expect((await DB.getCharacter('new'))?.dialogueApi?.apiKey).toBe('');
    expect(await DB.getAsset('friend_feed_api')).toContain(api.apiKey);
});
it('old emotion dialogs cannot recreate deleted roles or modify a new roster',async()=>{
    const db=await openDB();
    const roster=[{id:'other',name:'fresh',emotionConfig:{enabled:false}},{id:'owner',name:'new'}];
    await DB.importFullData({characters:roster} as any);
    expect((await persistEmotionSettings(db,'gone',{enabled:true,api})).size).toBe(0);
    expect(await DB.getCharacter('gone')).toBeUndefined();
    expect((await DB.getCharacter('other'))?.emotionConfig?.api).toBeUndefined();
    await persistEmotionSettings(db,'owner',{enabled:true,api});
    expect(await DB.getCharacter('other')).toMatchObject({name:'fresh',emotionConfig:{enabled:false,api}});
    expect(await DB.getCharacter('owner')).toMatchObject({name:'new',emotionConfig:{enabled:true,api}});
});

it('keeps an existing role API when an older backup has no slot',()=>{
    const local={id:'a',dialogueApi:api,emotionConfig:{api,enabled:true}};
    expect(backupRow('characters',{id:'a',name:'new'},local)).toEqual({
        id:'a',name:'new',dialogueApi:api,emotionConfig:{enabled:false,api},
    });
});
it('data-only selection keeps all connection groups local including cloud backup, vector store and usage preference',async()=>{
    const data:any={cloudBackupConfig:api,remoteVectorConfig:api,apiConfig:api,amsg2GlobalConfig:api,beautyAuthorLocal:api,
        eventNotifFlags:{os_analytics:'1'},characters:[{id:'keep'}]};
    await chooseBackupConnections(data,false,()=>false);
    expect(data).toEqual({apiKeysStripped:true,eventNotifFlags:{},characters:[{id:'keep'}]});
});
it('requires separate consent for conflicting beauty identities',async()=>{
    const author=await import('./beautyAuthorBackup');
    author.rememberBeautyAuthor('A-0123456789ABCDEF','test-password-1234');
    try {
        const incoming={...author.readRememberedBeautyAuthor(),authorCode:'A-FEDCBA9876543210'};
        const data:any={apiConfig:api,beautyAuthorLocal:incoming};
        await chooseBackupConnections(data,false,()=>true,()=>false);
        expect(data).toEqual({apiConfig:api});
        data.beautyAuthorLocal=incoming;
        await chooseBackupConnections(data,false,()=>true,()=>true);
        expect(data.beautyAuthorLocal).toEqual(incoming);
    } finally { author.forgetBeautyAuthor(); }
});
