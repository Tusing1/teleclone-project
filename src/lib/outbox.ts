import {supabase} from '@/integrations/supabase/client';
import {encryptForAccount} from './encryptionSession';
import {readNote,writeNote,noteIds} from './localNotes';
import {android,device} from './android';

export type Job={id:string;owner:string;chat:string;label:string;text:string;time:number;
  kind:'reminder'|'text';roomType?:string;peer?:string;reply?:string;quote?:string;failed?:string;attempts?:number;retryAt?:number};
export const JOBS='studygram-outbox';
const slot=(j:Job)=>'job:'+j.chat+':'+j.id;
const changed=()=>window.dispatchEvent(new Event(JOBS));
const locks=new Map<string,Promise<unknown>>();
async function locked<T>(name:string,fn:()=>Promise<T>):Promise<T>{
  if(navigator.locks)return navigator.locks.request('studygram-job-'+name,fn);
  const run=(locks.get(name)||Promise.resolve()).catch(()=>{}).then(fn);
  locks.set(name,run);
  try{return await run;}finally{if(locks.get(name)===run)locks.delete(name);}
}
const chatLock=(job:Pick<Job,'owner'|'chat'>)=>job.owner+':'+job.chat;
const retryable=(e:unknown)=>{
  const {status,code,message}=e as {status?:number;code?:string;message?:string}||{};
  if(status===403||code==='42501'||code==='23503'||code==='23514'||code==='PGRST116')return false;
  return !navigator.onLine || status===0 || status===408 || status===429 || (status??0)>=500 ||
    /failed to fetch|load failed|network(error| request)|connection (lost|timed out)|when connected|check your connection|fetch failed|timeout|timed out|aborted|offline\b/i.test(message||'');
};
const readonlyFailure='Not sent. Check access to this chat, then retry or cancel.';
let sequence=0;
const now=()=>sequence=Math.max(Date.now(),sequence+1);
export type DraftJob=Pick<Job,'owner'|'chat'|'label'|'text'|'peer'|'reply'|'quote'|'roomType'>;

// Commit a sealed copy before attempting the fast online path. A lost response
// and a subsequent retry use the same primary key, including after a restart.
export async function submitText(input:DraftJob,when:number|undefined,send:(id:string)=>Promise<unknown>){
  if(!input.owner||!input.text.trim()||!input.chat)throw Error('Check your message.');
  if(when){await schedule({...input,time:when,kind:'text'});return 'scheduled';}
  const job:Job={...input,id:crypto.randomUUID(),time:now(),kind:'text'};
  return locked(chatLock(job),async()=>{
    let older=false;
    try {
      older=(await jobs(job.owner)).some(j=>j.chat===job.chat&&j.kind==='text'&&j.time<=job.time&&!j.failed);
      await writeNote(job.owner,slot(job),job);
    }catch{
      if(!navigator.onLine || older)throw Error('Could not save to the outbox. Check device storage.');
      if(!await send(job.id))throw Error('Could not send. Your draft is still here.');
      return 'sent';
    }
    if(!navigator.onLine || older){changed();return 'queued';}
    try{
      if(!await send(job.id))throw Error('Message was not sent. Check access to this chat.');
    }catch(e){
      if(retryable(e)){changed();return 'queued';}
      await writeNote(job.owner,slot(job),null);
      throw e;
    }
    // Once acknowledged, cleanup failures must never prompt a new message ID.
    try{await writeNote(job.owner,slot(job),null);}catch{changed();}
    return 'sent';
  });
}
export async function jobs(owner:string){
  const ids=await noteIds(owner,'job:');
  const all=await Promise.all(ids.map(id=>readNote<Job>(owner,id)));
  return all.filter((j):j is Job=>!!j && j.owner===owner).sort((a,b)=>a.time-b.time);
}
export async function schedule(input:Omit<Job,'id'>){
  if(!input.owner || !input.text.trim() || !Number.isFinite(input.time))throw new Error('Check your text and time.');
  const job={...input,id:crypto.randomUUID()};
  await writeNote(job.owner,slot(job),job);
  if(android && job.kind==='reminder'){
    try {await device.reminder({owner:job.owner,id:job.id,time:job.time});}
    catch {changed();return false;}
  }
  changed();
  return true;
}
export async function manage(job:Job,action:'cancel'|'retry'){
  return locked(chatLock(job),async()=>{
    const saved=await readNote<Job>(job.owner,slot(job));
    if(!saved)return;
    if(android && saved.kind==='reminder')await device.reminder({owner:job.owner,id:job.id,time:0});
    await writeNote(job.owner,slot(job),action==='cancel'?null:{...saved,failed:undefined,attempts:0,retryAt:0});
    changed();
  });
}
export async function deliver(job:Job) {
  // Recheck identity at dispatch. Never infer that a missing recipient means plaintext.
  const {data:{session}}=await supabase.auth.getSession();
  if(session?.user.id!==job.owner)throw new Error('Sign in to the original account.');
  const {data:room,error:roomError}=await supabase.from('conversations').select('type').eq('id',job.chat).maybeSingle();
  if(roomError)throw roomError;
  if(!room || job.roomType && room.type!==job.roomType)throw new Error('Conversation unavailable.');
  if(room.type==='direct'){
    const {data:members,error}=await supabase.from('conversation_participants').select('user_id').eq('conversation_id',job.chat);
    if(error)throw error;
    const membersNow=members.map(m=>m.user_id);
    if(!membersNow.includes(job.owner) || (job.peer ? membersNow.length!==2 || !membersNow.includes(job.peer) : membersNow.length!==1))throw new Error('The chat members changed.');
  } else if(job.peer) throw new Error('The chat changed.');
  const encrypted=job.peer?await encryptForAccount(job.owner,job.peer,job.text):null;
  if((await supabase.auth.getSession()).data.session?.user.id!==job.owner)throw new Error('Account changed.');
  const {error,status}=await supabase.from('messages').insert({id:job.id,sender_id:job.owner,conversation_id:job.chat,
    message_type:'text',content:encrypted?encrypted.encryptedContent:job.text,is_encrypted:!!encrypted,
    encryption_metadata:encrypted?{...encrypted.metadata}:null,reply_to_channel_message_id:job.reply||null,...(job.quote?{reply_to_message_id:job.quote}:{})});
  if(error?.code==='23505'){
    const {data,error:check}=await supabase.from('messages').select('id').eq('id',job.id).eq('sender_id',job.owner).eq('conversation_id',job.chat).maybeSingle();
    if(check)throw check;
    if(data)return;
  }
  if(error)throw {...error,status};
}
export async function dispatch(owner:string,active:()=>boolean,done:(job:Job)=>void,reconnected=false) {
  const blocked=new Set<string>();
  for(const saved of await jobs(owner)){
    if(!active())return;
    if(saved.kind==='text'&&blocked.has(saved.chat))continue;
    await locked(chatLock(saved),async()=>{
      const job=await readNote<Job>(owner,slot(saved));
      if(!active() || !job || job.owner!==owner || job.time>Date.now() || job.failed)return;
      if(job.kind==='text'){
        if(!navigator.onLine || (!reconnected && (job.retryAt||0)>Date.now())){blocked.add(job.chat);return;}
        try {await deliver(job);}
        catch(e){
          if(!active())return;
          const attempts=(job.attempts||0)+1;
          const network=retryable(e);
          const permanent=!network && (['42501','23503','23514','PGRST116','23505'].includes((e as {code?:string})?.code||'') ||
            /changed|unavailable|original account|open StudyGram/i.test((e as Error)?.message||''));
          const failed=permanent || !network && attempts>=5 ? readonlyFailure:undefined;
          if(!failed)blocked.add(job.chat);
          // A cleared chat or sign-out must not recreate deleted pending work.
          if(!await readNote<Job>(owner,slot(job)) || !active())return;
          await writeNote(owner,slot(job),{...job,attempts,retryAt:Date.now()+Math.min(60000,2**Math.min(attempts,5)*2000),failed});
          changed();
          return;
        }
      } else if(document.hidden)return;
      await writeNote(owner,slot(job),null);
      if(active())done(job);
      changed();
    });
  }
}
