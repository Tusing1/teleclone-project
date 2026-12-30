import { readNote, writeNote } from './localNotes';

export type AnswerDraft={ids:number[];answers:number[];step:number};
type Envelope<T>={expires:number;value:T};
const lifetime=24*60*60*1000;

export async function quizSlot(code:string){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code));
  return 'quiz:'+Array.from(new Uint8Array(digest)).join('.');
}
export function validProgress(d:AnswerDraft,ids:number[]){
  return Array.isArray(d?.ids)&&Array.isArray(d.answers)&&ids.length>0&&
    ids.length===d.ids.length&&ids.every((id,i)=>id===d.ids[i])&&
    Number.isInteger(d.step)&&d.step>=0&&d.step<ids.length&&d.answers.length>=d.step&&
    d.answers.length<=ids.length&&d.answers.every(x=>Number.isInteger(x)&&x>=0&&x<4);
}
export async function resumeQuiz<T>(owner:string,slot:string){
  const draft=await readNote<Envelope<T>>(owner,slot);
  if(!draft)return;
  if(draft.expires>Date.now()&&draft.expires<=Date.now()+lifetime)return draft.value;
  await writeNote(owner,slot,null);
}
export function rememberQuiz<T>(owner:string,slot:string,value:T|null){
  return writeNote(owner,slot,value===null?null:{expires:Date.now()+lifetime,value});
}
