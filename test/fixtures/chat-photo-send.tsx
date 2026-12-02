import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import ChatInputArea from '../../components/chat/ChatInputArea';
import {prepareChatPhoto} from '../../utils/chatPhotoUpload';
import {getBlobForRef} from '../../utils/blobRef';
import '../../components/chat/chatRuntime.generated.css';
const sha = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
function App() {
    const [owner,setOwner]=useState('private-a'),[panel,setPanel]=useState<'none'|'actions'|'emojis'|'chars'>('none');
    const qa = (window as any).photoQA ||= {sent:[],videos:[],errors:[]};
    return <><nav>{['private-a','private-b','group-a'].map(id=><button key={id} onClick={()=>setOwner(id)}>{id}</button>)}</nav><ChatInputArea input="草稿" setInput={()=>{}} isTyping={false} selectionMode={false} selectedCount={0} emojis={[]} showPanel={panel} setShowPanel={setPanel} activeCharacterId={owner} onSend={()=>{}} onDeleteSelected={()=>{}} onPanelAction={()=>{}} onReroll={()=>{}} canReroll={false} isSummarizing={false} photoProcessingHint={owner.startsWith('private')?'普通发送保留5MB内的原始文件，较大静态图按需压缩；勾选原图则保留文件原始画质。':undefined} onVideoSelect={file=>qa.videos.push(file.name)} onImageSelect={async(file,original)=>{try {const token=await prepareChatPhoto(file,original,owner.startsWith('group')),blob=(await getBlobForRef(token))!;const bitmap=await createImageBitmap(blob);qa.sent.push({owner,original,token,size:blob.size,type:blob.type,sourceHash:await sha(file),storedHash:await sha(blob),width:bitmap.width,height:bitmap.height});bitmap.close();}catch(e){qa.errors.push(String(e));}}}/></>;
}
createRoot(document.getElementById('root')!).render(<App/>);
