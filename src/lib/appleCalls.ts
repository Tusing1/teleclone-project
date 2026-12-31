import {apple,appleDestination} from './applePush';
import {supabase} from '@/integrations/supabase/client';
import {hasActiveCall} from './callActivity';

export type AppleCommand={owner:string;chat:string;event:string;action:string};
export const systemCommand=(owner:string,event:string,op:string,ok?:boolean)=>
  apple.system({op,owner,event,ok}).then(result=>!!result.ok).catch(()=>false);

export async function syncVoip(owner:string) {
  const s=await apple.status();
  if(!s.configured || !s.allowed || owner!==s.owner)return;
  const {known,token,ok}=await apple.system({op:'token',owner});
  if(!ok || !known || typeof token!=='string')return;
  const {error}=await supabase.rpc('apple_voip',{installation:s.installation,account_binding:s.binding,
    expected_owner:owner,voip_token:token}).abortSignal(AbortSignal.timeout(8000));
  if(error)throw Error('System calling could not register. Standard call alerts remain available.');
}

// The system may still be presenting its own UI. A timeout can restore
// the ordinary in-app prompt, but must never start audio or a second ringtone.
export async function recoverAppleInvitation(command:AppleCommand,current:()=>boolean) {
  const {owner,event,chat,action}=command;
  const available=()=>current() && !hasActiveCall() && document.visibilityState==='visible';
  if(action!=='recover' || !available())return null;
  const target=await appleDestination(owner,{chat,call:event});
  const call=target?.call;
  if(!call || call.id!==event || call.conversation_id!==chat || call.call_type!=='voice' ||
     !available() || !await systemCommand(owner,event,'recover') || !available())return null;
  const age=Date.now()-Date.parse(call.started_at);
  if(!(age>=-5000 && age<45000))return null;
  return {...call,quiet:true as const};
}

export async function handleAppleAction(command:AppleCommand,current:()=>boolean,
  answer:(chat:string,event:string)=>void,hide:(event:string)=>void){
  const {owner,event,chat,action}=command;
  if(!current())return;
  hide(event);
  if(action==='ring')return;
  if(['end','cancel','mute','unmute','interrupt'].includes(action)){
    window.dispatchEvent(new CustomEvent<AppleCommand>('studygram-apple-control',{detail:command}));
    if(action!=='end')return;
    // A local hang-up must release the mic even if the network is down.
    const {data:room}=await supabase.from('conversations').select('type').eq('id',chat).maybeSingle();
    if(!current() || room?.type!=='direct')return;
    await supabase.from('calls').update({is_active:false,ended_at:new Date().toISOString()})
      .eq('id',event).eq('conversation_id',chat).eq('is_active',true).neq('started_by',owner);
    return;
  }
  if(action!=='validate' && action!=='join')return;
  try {
    if(hasActiveCall())throw Error('Already in a session');
    const target=await appleDestination(owner,{chat,call:event});
    if(!current() || !target?.call || target.call.id!==event || target.call.call_type!=='voice' || hasActiveCall())
      throw Error('Call unavailable');
    if(action==='validate'){
      await systemCommand(owner,event,'ready');
      return;
    }
    if(!await systemCommand(owner,event,'permit') || !current() || hasActiveCall())throw Error('Answer cancelled');
    answer(chat,event);
  } catch { await systemCommand(owner,event,'failed'); }
}
