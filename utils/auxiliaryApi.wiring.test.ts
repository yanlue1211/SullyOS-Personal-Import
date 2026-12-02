import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
const read=(file:string)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
it('ordinary Study/LifeSim route credentials atomically while explicit scheduled routes retain their own contract',()=>{
 const study=read('apps/StudyApp.tsx'),life=read('apps/LifeSimApp.tsx');
 expect(study).toContain('resolveAuxiliaryApi(studyApi, apiConfig)');expect(study).not.toContain('studyApi.apiKey || apiConfig.apiKey');
 expect(life).toContain('resolveAuxiliaryApi(state.independentApiConfig, apiConfig)');expect(life).not.toContain('override.apiKey?.trim() || apiConfig.apiKey');
 expect(study).toContain('validation.kind===\'incomplete\'');expect(life).toContain("if(validation.kind==='incomplete')throw new Error(validation.message)");
 const scheduled=read('utils/characterApi.ts');expect(scheduled).toContain('已阻止回退到主聊天模型');expect(scheduled).toContain('config?.useSecondaryApi !== true');
});
