import {registerPlugin,type PluginListenerHandle} from '@capacitor/core';
import {supabase} from '@/integrations/supabase/client';

type Status = {configured:boolean; allowed:boolean; owner:string; binding:string; installation:string};
export const apple = registerPlugin<{
  status():Promise<Status>;
  enroll(args:{prompt:boolean}):Promise<{token:string;environment:string}>;
  activate(args:{owner:string;binding:string}):Promise<void>;
  disable():Promise<void>;
  settings():Promise<void>;
  consume(args:{owner:string}):Promise<{chat?:string;call?:string}|undefined>;
  system(args:{owner:string;op:string;event?:string;ok?:boolean}):Promise<{ok?:boolean;known?:boolean;token?:string;owner?:string;chat?:string;event?:string;action?:string}>;
  dismiss(args:{owner:string;event:string;callEnded?:boolean}):Promise<void>;
  addListener(name:'open'|'renew'|'voip'|'systemCall',handler:()=>void):Promise<PluginListenerHandle>;
}>('StudyApple');

let pending:Promise<void> = Promise.resolve();
export function appleAlerts(owner:string|undefined, mode:'enable'|'disable'|'refresh') {
  const task = pending.then(async()=>{
    const s = await apple.status();
    if (s.owner && (s.owner!==owner || mode==='disable' || !s.allowed || !s.configured)) {
      // Stop local registration even when sign-out happens offline.
      await apple.disable();
      if (s.owner===owner) {
        await supabase.rpc('apple_disable',{installation:s.installation}).abortSignal(AbortSignal.timeout(5000));
      }
      if (mode!=='enable') return;
    }
    if(mode==='disable' || !owner || (mode==='refresh' && (!s.configured || !s.owner))) return;
    if(!s.configured) throw Error('Apple alerts need a signed StudyGram build.');
    const registration = await apple.enroll({prompt:mode==='enable'});
    const binding = s.owner===owner && s.allowed && s.binding || crypto.randomUUID();
    const {error} = await supabase.rpc('apple_register',{
      installation:s.installation, expected_owner:owner, account_binding:binding,
      device_token:registration.token, target_env:registration.environment
    }).abortSignal(AbortSignal.timeout(10000));
    if(error) throw Error('Unable to register Apple alerts. Check your connection and try again.');
    await apple.activate({owner,binding});
  });
  pending = task.catch(()=>{});
  return task;
}

export async function muteApple(owner:string,ids:string[],until:number) {
  const {installation}=await apple.status();
  const {error}=await supabase.rpc('apple_mute',{installation,expected_owner:owner,rooms:ids,until_ms:until})
    .abortSignal(AbortSignal.timeout(8000));
  if(error) throw Error('Could not update message alerts.');
}

// A push is a hint only. The authenticated user must still be allowed to see the chat.
export async function appleDestination(owner:string,notice:{chat?:string;call?:string}) {
  const chat=notice.chat;
  if(!chat) return null;
  const {data:member,error}=await supabase.from('conversation_participants').select('id')
    .eq('conversation_id',chat).eq('user_id',owner).maybeSingle();
  if(error || !member) throw Error('Unable to open this chat. Check your connection and membership.');
  const {data:room}=await supabase.from('conversations').select('type').eq('id',chat).maybeSingle();
  if(!room) throw Error('This conversation is unavailable.');
  if(!notice.call) return {chat};
  const {data}=await supabase.from('calls').select('id,started_at,started_by,conversation_id,call_type')
    .eq('id',notice.call).eq('conversation_id',chat).eq('is_active',true).maybeSingle();
  const age=data ? Date.now()-Date.parse(data.started_at) : NaN;
  if(!data || data.started_by===owner || !(age>=-5000 && age<45000)) return {chat,ended:true};
  if(room.type!=='direct' || data.call_type!=='voice') return {chat};
  const {data:profile}=await supabase.from('study_directory').select('username,full_name,avatar_url')
    .eq('user_id',data.started_by).maybeSingle();
  const {data:live}=await supabase.from('calls').select('id').eq('id',data.id).eq('is_active',true).maybeSingle();
  if(!live || Date.now()-Date.parse(data.started_at)>=45000) return {chat,ended:true};
  return {chat,call:{...data,call_type:'voice' as const,
    caller_profile:{username:profile?.username || 'StudyGram',full_name:profile?.full_name,avatar_url:profile?.avatar_url}}};
}
