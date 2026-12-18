import React,{useState} from 'react';
import type {Star} from './model';
export default function StarNotes({star,charName,busy,onSave,onGenerate,canInvite}:{star:Star;charName:string;busy:boolean;onSave:(text:string)=>Promise<boolean>;onGenerate:()=>void;canInvite:boolean}){
 const [draft,setDraft]=useState('');
 return <section className="swish-notes" aria-label="星旁小笺"><div className="swish-notes-heading"><span aria-hidden="true">✧</span><div><small>WORDS BESIDE A STAR</small><h2>星旁小笺</h2><p>读到这里，又想对你说。</p></div></div>
 <div className="swish-note-list">{star.notes?.length?star.notes.map(note=><article className={`swish-note swish-note-${note.author}`} key={note.id}><header><strong>{note.author==='user'?'我':charName}</strong><time dateTime={new Date(note.at).toISOString()}>{new Date(note.at).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</time></header><p>{note.text}</p></article>):<p className="swish-note-empty">留一行批注、一句回应，或此刻的小小感想。</p>}</div>
 <div className="swish-note-compose"><label htmlFor="swish-note-draft">我的小笺</label><textarea id="swish-note-draft" maxLength={10000} disabled={busy} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="在这颗星星旁，写下想说的话……"/><div className="swish-actions"><button className="swish-button swish-button-primary" disabled={busy||!draft.trim()} onClick={async()=>{if(await onSave(draft))setDraft('');}}>留下这则小笺</button>{canInvite&&<button className="swish-button" disabled={busy} onClick={onGenerate}>请{charName}写感言</button>}</div></div></section>;
}
