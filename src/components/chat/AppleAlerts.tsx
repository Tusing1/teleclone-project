import {useEffect,useState} from 'react';
import {Bell,ChevronRight} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {apple,appleAlerts} from '@/lib/applePush';

export function AppleAlerts({owner}:{owner:string}) {
  const [status,setStatus]=useState<Awaited<ReturnType<typeof apple.status>>>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let live=true;
    const read=()=>void apple.status().then(s=>{if(live){setStatus(s);setFailed(false);}})
      .catch(()=>{if(live)setFailed(true);});
    read();
    document.addEventListener('visibilitychange',read);
    return ()=>{live=false;document.removeEventListener('visibilitychange',read);};
  },[owner]);
  const enabled=status?.owner===owner && status.allowed;
  async function toggle(){
    setBusy(true);
    try {
      await appleAlerts(owner,enabled?'disable':'enable');
      setStatus(await apple.status());
    } catch(err) { toast.error(err instanceof Error?err.message:'Could not update notifications.'); }
    finally { setBusy(false); }
  }
  return <section className="space-y-4">
    <div className="flex items-center gap-3">
      <span className="rounded-2xl bg-primary/10 p-3 text-primary"><Bell size={20}/></span>
      <div><h3 className="font-semibold">Messages and calls</h3>
        <p className="text-sm text-muted-foreground">{failed?'Status unavailable':!status?'Checking permissions…':enabled?'Alerts are on':status.configured?'Alerts are off':'Preview build'}</p>
      </div>
    </div>
    {status?.configured ? <>
      <p className="text-sm text-muted-foreground">Messages use a chime. Private calls can use the system call screen. Answer to join with your microphone. Class alerts open StudyGram first. Focus and sound settings apply.</p>
      <p className="text-xs leading-relaxed text-muted-foreground">StudyGram, Cloudflare and Apple process device tokens and delivery IDs. Alerts leave out names, message text and file details.</p>
      <Button disabled={busy} variant={enabled?'outline':'default'} onClick={toggle}>{enabled?'Turn off on this device':'Enable on this device'}</Button>
    </> : status && <p className="text-sm text-muted-foreground">Study reminders work on this device. Message and call alerts outside StudyGram need an Apple push-enabled build.</p>}
    <Button variant="ghost" className="w-full justify-between" onClick={()=>void apple.settings().catch(()=>toast.error('Open Settings and choose StudyGram.'))}>Open Apple settings<ChevronRight size={16}/></Button>
  </section>;
}
