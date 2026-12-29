import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Flag, Ban } from 'lucide-react';

type Target = {sender:string;message:string;owner:string};
export function SafetyActions(target:Target) {
  const open = (mode:'report'|'block') => window.dispatchEvent(new CustomEvent('study-safety',{detail:{...target,mode}}));
  return <>
    <DropdownMenuItem onSelect={()=>open('report')}><Flag className="mr-2 h-4 w-4"/>Report message or sender</DropdownMenuItem>
    <DropdownMenuItem onSelect={()=>open('block')}><Ban className="mr-2 h-4 w-4"/>Block direct contact</DropdownMenuItem>
  </>;
}

export function SafetyDialog({owner}:{owner?:string}) {
  const [item,setItem]=useState<Target & {mode:'report'|'block'}>();
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    setItem(undefined);
    const show=(e:Event)=>{
      const detail=(e as CustomEvent).detail;
      if(owner && detail?.owner===owner && detail.sender!==owner){setText('');setItem(detail);}
    };
    window.addEventListener('study-safety',show);
    return ()=>window.removeEventListener('study-safety',show);
  },[owner]);
  if(!item || !owner || item.owner!==owner) return null;
  const block=item.mode==='block';
  async function submit(){
    if(!owner || !item || busy) return;
    setBusy(true);
    try {
      const {error}=block
        ? await supabase.from('study_blocks').insert({user_id:owner,blocked_id:item.sender})
        : await supabase.from('study_reports').insert({user_id:owner,reported_id:item.sender,message_id:item.message,reason:text.trim()});
      if(error && error.code!=='23505') throw error;
      toast.success(block?'Direct contact blocked.':'Report recorded for review.');
      setItem(undefined);
      setText('');
    } catch {toast.error('Could not save. Try again or email support@studdybuddyapp.com.');}
    finally {setBusy(false);}
  }
  return <Dialog open onOpenChange={v=>{if(!v&&!busy)setItem(undefined);}}>
    <DialogContent className="max-w-sm rounded-2xl">
      <DialogHeader>
        <DialogTitle>{block?'Block this person?':'Report message or sender'}</DialogTitle>
        <DialogDescription>{block?'This stops new direct messages and calls in both directions. Previous messages and shared groups stay visible. You can unblock in Settings.':'StudyGram reviewers receive your account ID, the sender and message IDs and your explanation. Do not include passwords or explicit material.'}</DialogDescription>
      </DialogHeader>
      {!block && <textarea className="rounded-xl border bg-background p-3" rows={4} maxLength={500} aria-label="Report reason" placeholder="Describe spam, abuse or a safety concern" value={text} onChange={e=>setText(e.target.value)}/>}
      <Button disabled={busy||(!block&&!text.trim())} onClick={submit}>{block?'Block direct contact':'Send report'}</Button>
    </DialogContent>
  </Dialog>;
}

export function Deletion({owner}:{owner:string}) {
  const [receipt,setReceipt]=useState<string>();
  const [state,setState]=useState<'idle'|'confirm'|'saving'|'sent'|'checking'>('checking');
  useEffect(()=>{
    let active=true;
    void supabase.from('study_deletion_requests').select('user_id,created_at').eq('user_id',owner).maybeSingle()
      .then(({data})=>{if(active){setReceipt(data?.created_at);setState(data?'sent':'idle');}});
    return ()=>{active=false;};
  },[owner]);
  async function request(){
    setState('saving');
    const {data,error}=await supabase.from('study_deletion_requests').insert({user_id:owner}).select('created_at').single();
    if(error && error.code!=='23505'){
      toast.error('Could not submit. Email support@studdybuddyapp.com from your account address.');
      setState('idle');
    }else {setReceipt(data?.created_at);setState('sent');}
  }
  if(state==='sent')return <p role="status">Account deletion requested{receipt?' on '+new Date(receipt).toLocaleDateString():''}. Support will review it. Your account is still active. <a className="text-primary" href="mailto:support@studdybuddyapp.com?subject=StudyGram%20deletion%20status">Check status with support</a></p>;
  return state==='confirm' ? <div className="space-y-2">
    <p>Ask support to permanently delete your account and associated data, including your profile, messages and uploads? You may need to verify ownership. Copies saved by others may remain.</p>
    <Button variant="destructive" onClick={request}>Confirm deletion request</Button>
    <Button variant="ghost" onClick={()=>setState('idle')}>Cancel</Button>
  </div>:<Button variant="outline" className="text-destructive" disabled={state!=='idle'} onClick={()=>setState('confirm')}>Request account deletion</Button>;
}

export function SafetySettings({owner}:{owner:string}) {
  const [list,setList]=useState<{id:string;label:string}[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    void (async()=>{
      const {data,error}=await supabase.from('study_blocks').select('blocked_id').eq('user_id',owner);
      if(!active) return;
      if(error){setFailed(true);return;}
      const ids=data.map(b=>b.blocked_id);
      if(!ids.length){setList([]);return;}
      const {data:names}=await supabase.from('study_directory').select('user_id,username').in('user_id',ids);
      if(active)setList(ids.map(id=>({id,label:names?.find(p=>p.user_id===id)?.username||id.slice(0,8)})));
    })();
    return ()=>{active=false;};
  },[owner]);
  async function unblock(id:string){
    const {error}=await supabase.from('study_blocks').delete().eq('user_id',owner).eq('blocked_id',id);
    if(error)toast.error('Unable to unblock. Try again.');
    else setList(prev=>prev.filter(p=>p.id!==id));
  }
  return <section className="space-y-3 text-sm">
    <h3 className="font-medium text-base">Safety and account</h3>
    <p className="text-muted-foreground">Use the menu beside a message to report abuse or block direct contact. For child safety concerns, email support@studdybuddyapp.com. Never forward explicit material.</p>
    {failed && <p>Unable to load blocked accounts.</p>}
    {list.map(p=><div key={p.id} className="flex items-center justify-between gap-2"><span className="truncate">@{p.label}</span><Button size="sm" variant="outline" onClick={()=>unblock(p.id)}>Unblock</Button></div>)}
    <Deletion owner={owner}/>
  </section>;
}
