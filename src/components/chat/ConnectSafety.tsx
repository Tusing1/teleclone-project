import {useRef,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {Ban,Flag} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {connect,connectError,requestKey} from '@/lib/connect';
import {useAuth} from '@/hooks/useAuth';
import {toast} from 'sonner';

type Props={source:'profile'|'quiz'|'request';token:string;onBlocked?:()=>void};
export function ConnectSafety({source,token,onBlocked}:Props){
  const [mode,setMode]=useState<'block'|'report'>();
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const {user}=useAuth();
  const client=useQueryClient();
  const block=mode==='block';
  async function submit(){
    if(!mode||!user||lock.current)return;
    lock.current=true;setBusy(true);
    try{
      const done=await connect<{ok:boolean}|null>(mode,{source,[source==='request'?'request':'code']:token,reason});
      if(!done?.ok)throw Error('Unavailable');
      setMode(undefined);setReason('');
      toast.success(block?'Direct contact blocked.':'Report saved for review.');
      if(block){
        const queryKey=requestKey(user.id);
        await client.cancelQueries({queryKey});
        client.resetQueries({queryKey});
        onBlocked?.();
      }
    }catch{toast.error(connectError()+' For help, email support@studdybuddyapp.com.');}
    finally{lock.current=false;setBusy(false);}
  }
  return <div className="flex justify-center gap-3">
    <Button variant="ghost" className="text-destructive" onClick={()=>setMode('block')}><Ban/>Block</Button>
    <Button variant="ghost" onClick={()=>setMode('report')}><Flag/>Report</Button>
    <Dialog open={!!mode} onOpenChange={v=>{if(!busy&&!v){setMode(undefined);setReason('')}}}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogTitle>{block?'Block direct contact?':'Report this '+source}</DialogTitle>
        <DialogDescription>{block?'Pending requests will close. This stops new direct messages and calls in both directions. Shared groups stay visible.':'Choose a reason. Reviewers receive both account IDs and the reason. You do not need to accept a request.'}</DialogDescription>
        {!block&&<select aria-label="Reason" className="sg-field" value={reason} onChange={e=>setReason(e.target.value)}>
          <option value="">Select a reason</option><option value="spam">Spam</option><option value="harassment">Harassment</option><option value="profile">Inappropriate profile</option><option value="safety">Other safety concern</option>
        </select>}
        <Button disabled={busy||(!block&&!reason)} onClick={submit}>{block?'Confirm block':'Send report'}</Button>
      </DialogContent>
    </Dialog>
  </div>
}
