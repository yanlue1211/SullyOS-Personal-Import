// @vitest-environment jsdom
import React,{act} from 'react';import {createRoot} from 'react-dom/client';import {it,expect,vi} from 'vitest';import ScheduleApp from '../apps/ScheduleApp';
const m=vi.hoisted(()=>({remove:vi.fn(),toast:vi.fn(),tasks:[{id:'done',title:'已完成事项',supervisorId:'',tone:'gentle',isCompleted:true,createdAt:1}]}));
vi.mock('../context/OSContext',()=>({useOS:()=>({theme:{},characters:[],characterGroups:[],apiConfig:{},userProfile:{},addToast:m.toast,openApp:vi.fn(),closeApp:vi.fn()})}));
vi.mock('./db',()=>({DB:{getAllTasks:async()=>m.tasks,getAllAnniversaries:async()=>[],deleteTask:m.remove}}));
it('cancel never deletes; failed confirmation keeps the row; successful confirmation removes it',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.getAttribute('aria-label')===name||b.textContent===name)!;
 try{
  await act(async()=>root.render(React.createElement(ScheduleApp)));
  await act(async()=>button('删除已完成待办 已完成事项').click());expect(m.remove).not.toHaveBeenCalled();
  await act(async()=>button('取消').click());expect(m.remove).not.toHaveBeenCalled();
  m.remove.mockRejectedValueOnce(new Error('quota'));
  await act(async()=>button('删除已完成待办 已完成事项').click());await act(async()=>host.querySelector<HTMLButtonElement>('[role=dialog] button:last-child')!.click());
  expect(m.remove).toHaveBeenCalledOnce();expect(m.toast).toHaveBeenCalledWith('保存失败，请重试；原记录仍保留','error');expect(button('删除已完成待办 已完成事项')).toBeDefined();
  m.remove.mockResolvedValueOnce(undefined);await act(async()=>button('删除已完成待办 已完成事项').click());await act(async()=>host.querySelector<HTMLButtonElement>('[role=dialog] button:last-child')!.click());
  expect(m.remove).toHaveBeenCalledTimes(2);expect(button('删除已完成待办 已完成事项')).toBeUndefined();
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
