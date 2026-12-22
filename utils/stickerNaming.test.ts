import {it,expect,vi} from 'vitest';
import {parseStickerNames,suggestStickerNames} from './stickerNaming';
import * as safe from './safeApi';
vi.mock('./stickerVisionImage',()=>({prepareStickerVisionImage:async(s:string)=>s}));
it('部分返回按编号匹配，跳过越界、重复、空名和指令',()=>{
 expect([...parseStickerNames('```json\n[{"id":2,"name":"探头"},{"id":1,"name":"错"},{"id":1,"name":"重复"},{"id":4,"name":"越界"},{"id":3,"name":"[[xx]]"}]\n```',3)]).toEqual([[2,'探头']]);
 expect(()=>parseStickerNames('[]',1)).toThrow();
});
it('手动请求不重试，取消不调用，候选不写库',async()=>{
 const request=vi.spyOn(safe,'safeFetchJson').mockResolvedValue({choices:[{message:{content:'[{"id":1,"name":"探头"}]'}}]});
 try{
 const api={baseUrl:'https://test.invalid/v1',model:'m',apiKey:'test'};
 const rows=[{name:'旧名',url:'data:image/png;base64,QQ=='}];
 const cancel=new AbortController();cancel.abort();
 await expect(suggestStickerNames(rows,api,cancel.signal)).rejects.toThrow();
 expect(request).not.toHaveBeenCalled();
 expect((await suggestStickerNames(rows,api,new AbortController().signal)).get(1)).toBe('探头');
 expect(request.mock.calls[0][2]).toBe(0);
 expect(rows[0].name).toBe('旧名');
 }finally{request.mockRestore();}
});
