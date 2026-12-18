import {ChatPrompts} from './chatPrompts';
import {it,expect} from 'vitest';
import {characterDiaryInstructions, filterDiaryGenerationHistory} from './characterDiary';
import {DB} from './db';
import type {DiaryEntry, Message} from '../types';
import {normalizeMessageContent} from './messageFormat';
it('supports an independent diary without a user entry and retains exchange mode',()=>{
 expect(characterDiaryInstructions(true,'2026-10-31')).toContain('不需要用户先写');expect(characterDiaryInstructions(false,'2026-10-31')).toContain('回应具体内容');
});
it('does not describe an independent diary as a response to a blank user page',()=>{
 const text=normalizeMessageContent({type:'score_card',role:'system',content:JSON.stringify({type:'diary_card',diaryKind:'character',date:'2026-10-31',charText:'今天打了个哈欠。',userText:''})} as any,'甲','我');expect(text).toContain('个人日记');expect(text).not.toContain('那页是空的');
});

it('keeps the actual chat history aware that the diary was written independently',()=>{
 const {apiMessages}=ChatPrompts.buildMessageHistory([{id:1,charId:'a',timestamp:Date.now(),type:'score_card',role:'system',content:JSON.stringify({type:'diary_card',diaryKind:'character',date:'2026-10-31',charText:'在花店买了盆薄荷。'})}] as any,20,{id:'a',name:'甲'} as any,{name:'我'} as any,[]);
 expect(JSON.stringify(apiMessages)).toContain('个人日记');expect(JSON.stringify(apiMessages)).not.toContain('那页是空的');
});

const diary = (id: string, kind: 'character' | 'exchange' = 'character'): DiaryEntry => ({
 id, kind, charId: id, date: '2026-12-07', timestamp: 1, isArchived: false, userPage: {text:'用户原文',paperStyle:'plain',stickers:[]}, charPage:{text:'旧稿',paperStyle:'plain',stickers:[]}
});
const card = (entry: DiaryEntry, text: string, legacy = false): Omit<Message,'id'|'timestamp'> => ({
 charId: entry.charId, role:'system',type:'score_card',content:JSON.stringify({type:'diary_card',...(legacy?{}:{diaryId:entry.id}),diaryKind:entry.kind,date:entry.date,charText:text})
});
it('asks for subjective diary writing, preserves separate lengths',()=>{
 expect(characterDiaryInstructions(true,'2026-12-07')).toContain('600—1000');
 expect(characterDiaryInstructions(false,'2026-12-07')).toContain('400—700');
 expect(characterDiaryInstructions(true,'2026-12-07')).toContain('主观体验');
});
it('filters the precise old card without hiding other dates, exchange diary or ordinary messages',()=>{
 const e={...diary('filter'),chatCardMessageId:3};
 const rows=[{...card(e,'OLD',true),id:3,timestamp:1},{...card({...e,kind:'exchange'},'exchange',true),id:4,timestamp:1},{...card({...e,date:'2026-12-06'},'yesterday',true),id:5,timestamp:1},{...card(e,'duplicate'),id:6,timestamp:1},{id:7,charId:e.charId,role:'user',type:'text',content:'other',timestamp:1}] as Message[];
 expect(filterDiaryGenerationHistory(rows,e).map(m=>m.id)).toEqual([4,5,7]);
});
it('atomically deletes only the linked old card, sends a new ID, and keeps other messages and user page',async()=>{
 const e=diary('replace'); const old=await DB.saveMessage(card(e,'旧稿',true));
 const other=await DB.saveMessage({charId:e.charId,role:'user',type:'text',content:'later chat'});
 const expected={...e,chatCardMessageId:old}; await DB.saveDiary(expected);
 const next={...expected,charPage:{...expected.charPage!,text:'新稿'}};
 const result=await DB.replaceGeneratedDiaryCard(next,expected,card(next,'新稿'));
 expect(result.chatCardMessageId!).toBeGreaterThan(other);
 expect(await DB.getMessageById(old)).toBeNull();
 expect((await DB.getMessageById(other))?.content).toBe('later chat');
 expect((await DB.getMessageById(result.chatCardMessageId!))?.content).toContain('新稿');
 expect((await DB.getDiariesByCharId(e.charId))[0]).toEqual(result);
 expect(result.userPage).toEqual(expected.userPage);
 await expect(DB.replaceGeneratedDiaryCard(next,expected,card(next,'新稿'))).rejects.toThrow('日记已被修改');
 expect(await DB.getMessageById(result.chatCardMessageId!)).not.toBeNull();
});
it('refuses an unrelated linked message without deleting anything or saving the candidate',async()=>{
 const e=diary('bad-link');const unrelated=await DB.saveMessage({charId:e.charId,role:'user',type:'text',content:'do not delete'});
 const expected={...e,chatCardMessageId:unrelated};await DB.saveDiary(expected);
 const next={...expected,charPage:{...e.charPage!,text:'新稿'}};
 await expect(DB.replaceGeneratedDiaryCard(next,expected,card(next,'新稿'))).rejects.toThrow('关联异常');
 expect((await DB.getMessageById(unrelated))?.content).toBe('do not delete');
 expect((await DB.getDiariesByCharId(e.charId))[0]).toEqual(expected);
});
