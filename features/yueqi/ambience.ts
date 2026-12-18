import rain from '../../assets/yueqi/window-rain.mp3?url';
import leaves from '../../assets/yueqi/wind-in-leaves.mp3?url';
import fire from '../../assets/yueqi/campfire.mp3?url';
import sea from '../../assets/yueqi/night-sea.mp3?url';

export type YueqiMusicTrack={id:string;name:string;audio:string};

// URL imports are emitted as independent, hashed Vite assets. HTMLAudioElement
// requests the media only when the listener explicitly plays an entry.
export const BUILTIN_AMBIENCE:readonly YueqiMusicTrack[]=[
 {id:'yueqi:built-in:rain',name:'窗外细雨',audio:rain},
 {id:'yueqi:built-in:leaves',name:'风吹树叶',audio:leaves},
 {id:'yueqi:built-in:fire',name:'篝火',audio:fire},
 {id:'yueqi:built-in:sea',name:'夜里的海潮',audio:sea},
];
