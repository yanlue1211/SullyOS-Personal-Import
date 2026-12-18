// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import View from '../features/experience/RealMediaView';
vi.mock('./blobRef',()=>({useBlobRefUrl:()=> 'blob:original-local-video'}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
it('plays the original video locally and folds full video/audio evidence without claiming zero frames',async()=>{const host=document.createElement('div'),root=createRoot(host);const media={kind:'video',originalRef:'blobref:video',name:'原视频.mp4',inPerson:false,frames:[],understanding:{visual:'画面变蓝',audio:'有人轻声说你好',audioStatus:'separate'}};try{await act(async()=>root.render(<View value={media}/>));expect(host.querySelector('video')?.getAttribute('src')).toBe('blob:original-local-video');expect(host.querySelector('video')?.hasAttribute('controls')).toBe(true);expect(host.querySelector('details')?.open).toBe(false);expect(host.textContent).toContain('完整视频理解');expect(host.textContent).toContain('轻声说你好');expect(host.textContent).not.toContain('0 帧');}finally{await act(async()=>root.unmount());}});
it('keeps old frame-only video records readable without fabricating sound',async()=>{const host=document.createElement('div'),root=createRoot(host);try{await act(async()=>root.render(<View value={{kind:'video',originalRef:'blobref:old',name:'旧视频',inPerson:false,frames:[{timeSeconds:1,image:'blobref:frame'}]}}/>));expect(host.textContent).toContain('1 帧');expect(host.textContent).not.toContain('完整视频理解');}finally{await act(async()=>root.unmount());}});
