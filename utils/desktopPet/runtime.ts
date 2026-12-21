import type {CharacterProfile} from '../../types';
import type {SongReader} from './singAlong';

export type Project = NonNullable<NonNullable<CharacterProfile['chibiStudio']>['vectorPet']>['project'];

export type QuickLookSummary = {
    name: string;
    style: string;
    collection?: string;
    preview?: (base: Project | null, options: SeedQuickOptions) => Promise<string>;
    body: '01' | '02' | 'original';
};

export type PetExpression = 'normal' | 'happy' | 'sleepy' | 'pout' | 'dizzy' | 'blush';

export type PetAct = {id:string;label:string;count:number;duration:number};
export function segmentedProject(char:CharacterProfile){
    const project=char.chibiStudio?.vectorPet?.project;
    const body=(project?.figure as {body?:string} | undefined)?.body;
    return body==='01'||body==='02' ? project : undefined;
}

export type PetPlayer = {
    play: (motion: string, dir?: number, onStride?: (fraction:number)=>void, onEnd?:()=>void, song?: SongReader) => boolean | void;
    setTalking: (value: boolean) => void;
    setExpression?: (expr: PetExpression) => void;
    dispose: () => void;
};

export type SeedQuickOptions = {
    resetFace?: boolean;
    seed?: string;
    body?: QuickLookSummary['body'];
};

export type ClosetRow = {
    id:string; name:string; category:string; kind:'item'|'outfit'; slots:string[]; shelfLabel?:string;
};
export type ClosetIndex = {categories:string[]; rows:ClosetRow[]};
export type ClosetChange = {action:'add'|'delete'|'assign'|'rename';name:string;id?:string;newName?:string};
export type PetClosetSession = {
    body:QuickLookSummary['body'];
    list:()=>Promise<ClosetIndex>;
    filter:(rows:ClosetRow[],options:{query:string;category?:string;kind?:ClosetRow['kind']})=>ClosetRow[];
    organize:(change:ClosetChange)=>Promise<void>;
    save:(name:string,category?:string)=>Promise<string>;
    preview:(row:ClosetRow)=>Promise<{src:string;fits:boolean}>;
    tryOn:(row:ClosetRow)=>Promise<Project>;
};
type Runtime = {
    petCloset:(space:string,raw?:Project)=>PetClosetSession;
    createSullyProject: () => Project;
    stickerLayers:(raw:Project)=>Promise<{sources:Record<string,string>;wearingSleepCap:boolean;eyesOverHair:boolean;browsOverHair:boolean;tone?:string|null;eyeColors?:string[];browColors?:string[]}>;
    postcardPose:(host:Element,raw:Project,id:string,t:number)=>Promise<SVGSVGElement|null>;
    listPetActions: () => Promise<PetAct[]>;
    mountPetEnsemble: (host:Element, projects:Project[], id:string, onEnd:()=>void)=>Promise<()=>void>;
    mountVectorPet: (host: Element, project: Project) => Promise<PetPlayer>;
    exportPetThumbnail: (project: Project, options?: {optional?: boolean}) => Promise<string>;
    exportPetPortrait: (project: Project) => Promise<Blob>;
    seedQuickVectorProject: (lookName?: string, baseProject?: Project | null, options?: SeedQuickOptions, previewList?: QuickLookSummary[]) => Promise<Project>;
    listQuickVectorLooks: (withPreviews?: boolean, body?: QuickLookSummary['body']) => Promise<QuickLookSummary[]>;
};

export const studioBase = import.meta.env.BASE_URL + 'like520/vector-studio/';
export const loadPetRuntime = (): Promise<Runtime> =>
    import(/* @vite-ignore */ new URL(studioBase + 'petRuntime.js' + (import.meta.env.DEV ? '?dock=1' : ''), document.baseURI).href);
