// 作者 #973 单库适配。连接与凭据成对保留，绝不把本机密钥填到外来的地址。
import { USER_LOCATION_STORAGE_KEY } from './userLocationPrivacy';
/**
 * 字段匹配规则：拿「字段名路径」去比，数组下标不算，对象键用点连起来，
 * 如 `visionApi.apiKey`、`customHeaders.value`、`config.apiKey`。`'whole'` 表示整个值都是密钥。
 */
type SecretRule = RegExp | 'whole';

/** 各处的 API 配置：主对话、识图、语音、预设、副 API、角色独立 API……字段名都以 apiKey 结尾。 */
const API_KEY = /apiKey$/i;

/** 本地设置键（localStorage）。两种格式都按这张表处理，单用户格式里的同名字段见 SINGLE_FIELDS。 */
export const LOCAL_SECRET_KEYS: Readonly<Record<string, SecretRule>> = {
    os_api_config: API_KEY,
    os_api_presets: API_KEY,
    check_phone_api: API_KEY,
    study_api_config: API_KEY,
    world_home_api: API_KEY,
    os_memory_palace_config: API_KEY,
    os_realtime_config: /(?:ApiKey|AppSecret|\.cookie|XsecToken)$/i,
    os_remote_vector_config: /^supabaseAnonKey$/,
    os_cloud_backup_config: /^(?:password|githubToken)$/,
    push_vapid_v1: /^vapidPrivateKey$/,
    'aetheros.mcp.servers': /^(?:token|proxyKey|customHeaders\.value)$/,
    'sully:weibo-session:v1': 'whole',
    'sully:weibo-session:v2': 'whole',
    os_xhs_spider_v3_session: 'whole',
    sully_music_cfg_v1: /^cookie$/,
    [USER_LOCATION_STORAGE_KEY]: /^(?:amapKey|geoapifyKey)$/,
    browser_brave_key: 'whole',
    sully_firecrawl_api_key: 'whole',
    sully_firecrawl_api_key_v1: 'whole',
    'sully:tikhub:key:v1': 'whole',
    sully_video_parse_key_v1: 'whole',
    vr_po_admin_token: 'whole',
    'aetheros.luckin.mcpToken': 'whole',
    'aetheros.mcd.mcpToken': 'whole',
    // 美化作者身份没有密码就用不了，整份去掉，恢复时本机那份保留。
    'sully-beauty-author-identity-v1': 'whole',
    'sully-beauty-author-session-v1': 'whole',
    // 主动消息 2.0 待上传的凭据（含 API 密钥）和凭据指纹，跟着密钥一起去掉。
    amsg2_pending_llm_creds: 'whole',
    amsg2_llm_cred_fingerprints: 'whole',
};

/** 按名字规律共用的键（与 userSpaces.ts 的 isSharedSpaceKey 同一套规律）。 */
const LOCAL_SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, SecretRule]> = [
    [/(?:^|_)api_key$/, 'whole'],
    [/(?:^|_)api_config$/, API_KEY],
];

export function localSecretRule(key: string): SecretRule | undefined {
    if (Object.hasOwn(LOCAL_SECRET_KEYS, key)) return LOCAL_SECRET_KEYS[key];
    return LOCAL_SECRET_PATTERNS.find(([pattern]) => pattern.test(key))?.[1];
}

const keyMaps = ['eventNotifFlags','worldHomeLocal','luckinLocal','mcdLocal','memoryPalaceFlags','mcpLocal'];
const connectionFields = ['apiConfig','apiPresets','checkPhoneApi','realtimeConfig','memoryPalaceConfig',
    'studyApiConfig','cloudBackupConfig','remoteVectorConfig','pushVapid','beautyAuthorLocal','vrPostOffice',
    'userLocationSettings','browserConfig','availableModels'];
export const privateAssets = ['ls_mirror_v1','friend_feed_api','desktop_pet_api','moments_kanata_api_v1'];
const secretField = /(?:apiKey|appSecret|serverToken|masterKey|githubToken|cookie|xsecToken|braveKey|anonKey|vapidPrivateKey|^password$|^proxyKey)$/i;

// Only visit known configuration owners. Never scan or rewrite chat strings, images or memory bodies.
function clean(value:any, local?:any):any {
    if (!value || typeof value !== 'object' || (typeof Blob !== 'undefined' && value instanceof Blob)) return value;
    if (Array.isArray(value)) {
        const byId = new Map(Array.isArray(local) ? local.filter(x=>typeof x?.id==='string').map(x=>[x.id,x] as const) : []);
        return value.map(x=>clean(x,byId.get(x?.id)));
    }
    if(Object.getPrototypeOf(value)!==Object.prototype)return value;
    const keys=Object.keys(value);
    // A connection is atomic. Do not copy a key into an imported endpoint, even when the model name matches.
    if(keys.includes('apiKey') && keys.includes('baseUrl') && typeof local?.apiKey==='string' && local.apiKey && typeof local.baseUrl==='string')return local;
    let out=value;
    for(const key of keys){
        const child=value[key];
        const next=secretField.test(key) && typeof child==='string' ? '' :
            clean(child, local && Object.hasOwn(local,key) ? local[key] : undefined);
        if(next!==child) {
            if(out===value)out={...value};
            Object.defineProperty(out,key,{value:next,enumerable:true,writable:true,configurable:true});
        }
    }
    return out;
}

export function stripSingleBackupSettings(data:Record<string,any>) {
    data.apiKeysStripped=true;
    // Exclude whole endpoint groups, including URLs containing query credentials and serialized MCP headers.
    for(const key of connectionFields)delete data[key];
    for(const field of keyMaps)if(data[field])data[field]=Object.fromEntries(
        Object.entries(data[field]).filter(([key])=>key !== 'os_analytics' && !localSecretRule(key) && !/(?:secret|token|cookie|password|api_?key|auth|credential)/i.test(key)));
    if(data.collaborationSettings)data.collaborationSettings=clean(data.collaborationSettings);
    delete data.amsg2GlobalConfig;
}

export function backupRow(store:string,row:any,local?:any){
    if(!row)return row;
    if(store==='assets'){
        if(privateAssets.includes(row.id))return undefined;
        if(row.id!=='tapnest_config_v2')return row;
        // 点点栖按角色 ID 存独立连接。无法解析时中止，避免原文落包。
        const parsed=JSON.parse(row.data);
        if(!parsed?.bindings || typeof parsed.bindings!=='object')throw Error('点点栖配置损坏，无法安全处理独立 API');
        const old=local?.data ? JSON.parse(local.data) : undefined;
        return {...row,data:JSON.stringify(clean(parsed,old))};
    }
    if(store==='vr_settings' && row.id==='api')return undefined;
    if(['characters','worlds','life_sim','collab_settings'].includes(store)){
        const next=clean(row,local);
        if(!local)return next;
        // An older role may not yet have these slots. Restore only an existing owner's connection.
        const slots=store==='characters' ? ['dialogueApi','embeddingConfig','emotionConfig.api','vrState.api',
            'activeMsg2Config.independentApi','activeMsg2Config.secondaryApi'] :
            store==='worlds'?['api']:store==='life_sim'?['independentApiConfig']:['immersive','focused'];
        const result={...next};
        for(const slot of slots){
            const [parent,child]=slot.split('.');
            if(!child){
                if(!next[parent] && local[parent]?.apiKey)result[parent]=local[parent];
            }else if((next[parent] || parent==='emotionConfig') && !next[parent]?.[child] && local[parent]?.[child]?.apiKey){
                result[parent]={...(result[parent] ?? {enabled:false}),[child]:local[parent][child]};
            }
        }
        return result;
    }
    return row;
}

// Read the matching record before its store is cleared. No writing back deleted owners.
export async function retainConnections(db:IDBDatabase,store:string,rows:any[]){
    if(!rows.length && store!=='assets')return rows;
    const ids=store==='assets' ? [...privateAssets,'tapnest_config_v2'] : rows.map(row=>row.id);
    const source=db.transaction(store,'readonly').objectStore(store);
    const saved=new Map(await Promise.all(ids.map(id=>new Promise<[string,any]>((resolve,reject)=>{
        const req=source.get(id);
        req.onsuccess=()=>resolve([id,req.result]);
        req.onerror=()=>reject(req.error);
    }))));
    const result=rows.map(row=>backupRow(store,row,saved.get(row.id))).filter(Boolean);
    if(store==='assets'){
        for(const id of privateAssets)if(saved.has(id)&&saved.get(id))result.push(saved.get(id));
    }
    return result;
}

/** Apply before staging. A declined connection never gets paired with local credentials. */
export async function chooseBackupConnections(
    data: Record<string, any>, mediaOnly: boolean,
    confirmConnections?: () => Promise<boolean> | boolean,
    confirmAuthor?: () => Promise<boolean> | boolean,
) {
    if (mediaOnly || data.apiKeysStripped === true || !(await confirmConnections?.())) {
        stripSingleBackupSettings(data);
        return;
    }
    if (data.beautyAuthorLocal) {
        const { readRememberedBeautyAuthor } = await import('./beautyAuthorBackup');
        const { readBeautySession } = await import('./beautyShareClient');
        const saved = readRememberedBeautyAuthor();
        const active = readBeautySession();
        const incoming = data.beautyAuthorLocal;
        if ((saved && (saved.authorCode !== incoming.authorCode || saved.password !== incoming.password))
            || (active && active.authorCode !== incoming.authorCode)) {
            if (!(await confirmAuthor?.())) delete data.beautyAuthorLocal;
        } else if (saved) {
            // Avoid clearing a valid login just to write the same identity back.
            delete data.beautyAuthorLocal;
        }
    }
}
