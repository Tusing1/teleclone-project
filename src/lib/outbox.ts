import {supabase} from '@/integrations/supabase/client';
import {encryptForAccount} from './encryptionSession';
import {readNote,writeNote,noteIds} from './localNotes';
import {android,device} from './android';

export type Job={id:string;owner:string;chat:string;label:string;text:string;time:number;
  kind:'reminder'|'text';peer?:string;reply?:string;failed?:string;attempts?:number;retryAt?:number};
export const JOBS='studygram-outbox';
const slot=(j:Job)=>'job:'+j.chat+':'+j.id;
const changed=()=>window.dispatchEvent(new Event(JOBS));
const locked=async<T>(name:string,fn:()=>Promise<T>)=>navigator.locks?navigator.locks.request('studygram-job-'+name,fn):fn();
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
  return locked(job.id,async()=>{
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
  if(!room)throw new Error('Conversation unavailable.');
  if(room.type==='direct'){
    const {data:members,error}=await supabase.from('conversation_participants').select('user_id').eq('conversation_id',job.chat);
    if(error)throw error;
    const membersNow=members.map(m=>m.user_id);
    if(!membersNow.includes(job.owner) || (job.peer ? membersNow.length!==2 || !membersNow.includes(job.peer) : membersNow.length!==1))throw new Error('The chat members changed.');
  } else if(job.peer) throw new Error('The chat changed.');
  const encrypted=job.peer?await encryptForAccount(job.owner,job.peer,job.text):null;
  if((await supabase.auth.getSession()).data.session?.user.id!==job.owner)throw new Error('Account changed.');
  const {error}=await supabase.from('messages').insert({id:job.id,sender_id:job.owner,conversation_id:job.chat,
    message_type:'text',content:encrypted?encrypted.encryptedContent:job.text,is_encrypted:!!encrypted,
    encryption_metadata:encrypted?{...encrypted.metadata}:null,reply_to_channel_message_id:job.reply||null});
  if(error?.code==='23505'){
    const {data}=await supabase.from('messages').select('id').eq('id',job.id).eq('sender_id',job.owner).eq('conversation_id',job.chat).maybeSingle();
    if(data)return;
  }
  if(error)throw error;
}
export async function dispatch(owner:string,active:()=>boolean,done:(job:Job)=>void) {
  for(const saved of await jobs(owner)){
    if(!active())return;
    await locked(saved.id,async()=>{
      const job=await readNote<Job>(owner,slot(saved));
      if(!active() || !job || job.owner!==owner || job.time>Date.now() || job.failed || (job.retryAt||0)>Date.now())return;
      if(job.kind==='text'){
        if(!navigator.onLine)return;
        try {await deliver(job);}
        catch(e){
          if(!active())return;
          const attempts=(job.attempts||0)+1;
          const permanent=['42501','23503','PGRST116'].includes((e as {code?:string})?.code||'');
          await writeNote(owner,slot(job),{...job,attempts,retryAt:Date.now()+Math.min(60000,2**attempts*2000),
            failed:permanent || attempts>=5 ? 'Could not send. Check the chat and retry.':undefined});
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
