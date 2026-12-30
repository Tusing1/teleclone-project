import {useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {Copy,Link2,Share2} from 'lucide-react';
import {android,ios,device} from '@/lib/android';
import {toast} from 'sonner';
import {supabase} from '@/integrations/supabase/client';
import {shortLink,profileCode} from '@/lib/profileLinks';
import {handlePageDuringCall} from '@/lib/callNavigation';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog,DialogHeader,DialogTitle,DialogContent,DialogDescription} from '@/components/ui/dialog';

export function ProfileLinksDialog({open,onClose}:{open:boolean;onClose:()=>void}) {
  const [code,setCode]=useState<string|null>(null);
  const [busy,setBusy]=useState(true);
  const [failed,setFailed]=useState(false);
  const [received,setReceived]=useState('');
  const navigate=useNavigate();
  const url=code?shortLink('profile',code):'';
  async function manage(action:'read'|'create'|'rotate'|'revoke'){
    if((action==='rotate'||action==='revoke')&&!window.confirm('The current link will stop working immediately. Existing connections and requests will stay. Continue?'))return;
    setBusy(true);
    try {
      const {data,error}=await supabase.rpc('manage_profile_link',{action});
      if(error)throw error;
      setFailed(false);setCode(data);
      if(action==='revoke')toast.success('Your link is off.');
      if(action==='rotate')toast.success('Your previous link has expired.');
    }catch{setFailed(true);setCode(null);}
    finally{setBusy(false);}
  }
  useEffect(()=>{if(open)void manage('read')},[open]);
  async function share(copy:boolean){
    try{
      if(android){await device.shareProfile({code:code!,copy});if(copy)toast.success('Profile link copied')}
      else if(ios){await device.shareLink({url,copy});if(copy)toast.success('Profile link copied')}
      else if(!copy && navigator.share)await navigator.share({title:'Connect on StudyGram',url});
      else {await navigator.clipboard.writeText(url);toast.success('Profile link copied');}
    }catch(e){if((e as Error).name!=='AbortError')toast.error('Select the link to copy it manually.');}
  }
  return <Dialog open={open} onOpenChange={v=>{if(!v)onClose()}}>
    <DialogContent className="max-w-md rounded-3xl max-h-[90dvh] overflow-y-auto">
      <DialogHeader><DialogTitle className="flex items-center gap-2"><Link2 className="text-primary"/>Share my profile</DialogTitle>
      <DialogDescription>Anyone with your link can sign in to see your name, username and photo. You decide whether to accept each request.</DialogDescription></DialogHeader>
      {busy?<p role="status">Checking link…</p>:failed?<Button variant="secondary" onClick={()=>manage('read')}>Unable to load link. Retry</Button>:url?<div className="space-y-3">
        <Input readOnly className="select-text font-mono text-sm" aria-label="Your profile link" onFocus={e=>e.target.select()} onClick={e=>e.currentTarget.select()} value={url}/>
        <p className="text-xs text-muted-foreground">Tap the link to select it for manual copying.</p>
        <div className="flex gap-2"><Button className="flex-1" onClick={()=>share(true)}><Copy/>Copy link</Button>
        {(android||ios||typeof navigator.share==='function')&&<Button variant="secondary" onClick={()=>share(false)}><Share2/>Share</Button>}</div>
        <div className="flex justify-between"><Button variant="ghost" onClick={()=>manage('rotate')}>Replace link</Button>
        <Button variant="ghost" className="text-destructive" onClick={()=>manage('revoke')}>Turn off link</Button></div>
      </div>:<Button onClick={()=>manage('create')}>Create my link</Button>}
      <div className="border-t pt-4 space-y-3"><label htmlFor="shared-profile" className="text-sm font-medium">Received a StudyGram profile link?</label>
      <Input id="shared-profile" placeholder="Paste a profile link" value={received} onChange={e=>setReceived(e.target.value)}/>
      <Button variant="secondary" className="w-full" disabled={!received.trim()} onClick={()=>{
        const token=profileCode(received);
        if(!token){toast.error('Paste the full link from studdybuddyapp.com.');return;}
        if(handlePageDuringCall('/profile'))return;
        onClose();navigate('/profile#'+token);
      }}>View profile</Button></div>
    </DialogContent>
  </Dialog>;
}
