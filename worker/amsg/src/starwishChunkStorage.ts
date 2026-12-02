const ROOT='starwish-authority-v1',PENDING='starwish-authority-pending-v1',CHUNK=64*1024;
interface Manifest{format:'starwish-chunks-v1';prefix:string;count:number}
interface Storage{get(key:string):Promise<any>;put(key:string,value:any):Promise<void>;delete?(keys:string|string[]):Promise<unknown>}
function manifest(raw:any):raw is Manifest{return raw?.format==='starwish-chunks-v1'&&/^starwish-data-[a-f0-9-]+$/.test(raw.prefix)&&Number.isSafeInteger(raw.count)&&raw.count>0&&raw.count<=4096;}
async function remove(storage:Storage,value:unknown){if(!storage.delete||!manifest(value))return;for(let start=0;start<value.count;start+=128)await storage.delete(Array.from({length:Math.min(128,value.count-start)},(_,i)=>`${value.prefix}:${start+i}`));}
export async function readWishCipher(storage:Storage):Promise<string|null>{const root=await storage.get(ROOT);if(!root)return null;if(typeof root==='string')return root;if(!manifest(root))throw Error('星愿瓶存储索引损坏，原文未清除');let text='';for(let i=0;i<root.count;i++){const part=await storage.get(`${root.prefix}:${i}`);if(typeof part!=='string')throw Error('星愿瓶分片缺失，原文未清除');text+=part;}return text;}
/** The small root pointer is committed only after every encrypted chunk is durable. Old generations survive any interrupted write. */
export async function writeWishCipher(storage:Storage,cipher:string):Promise<void>{
 const old=await storage.get(ROOT),pending=await storage.get(PENDING);
 if(pending&&(!manifest(old)||pending.prefix!==old.prefix))await remove(storage,pending);
 const next:Manifest={format:'starwish-chunks-v1',prefix:'starwish-data-'+crypto.randomUUID(),count:Math.ceil(cipher.length/CHUNK)};if(!manifest(next))throw Error('星愿瓶存档超出安全分片预算，旧存档保留');
 await storage.put(PENDING,next);for(let i=0;i<next.count;i++)await storage.put(`${next.prefix}:${i}`,cipher.slice(i*CHUNK,(i+1)*CHUNK));await storage.put(ROOT,next);
 // Cleanup is after the commit. A cleanup failure must not turn a committed operation into a false failure.
 try{await storage.delete?.(PENDING);await remove(storage,old);}catch{}
}
