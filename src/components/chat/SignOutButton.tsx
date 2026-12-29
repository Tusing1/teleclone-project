import {useRef,useState} from 'react';
import {LogOut} from 'lucide-react';
import {toast} from 'sonner';
import {useAuth} from '@/hooks/useAuth';
import {noteIds} from '@/lib/localNotes';
import {Button} from '@/components/ui/button';
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogCancel} from '@/components/ui/alert-dialog';

export function SignOutButton({close,review}:{close:()=>void;review:()=>void}) {
  const {user,signOut}=useAuth();
  const [warning,setWarning]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  async function exit(confirmed=false){
    if(!user || lock.current)return;
    lock.current=true;setBusy(true);
    try{
      if(!confirmed){
        try{
          const [drafts,pending]=await Promise.all([noteIds(user.id,'draft:'),noteIds(user.id,'job:')]);
          if(drafts.length+pending.length){
            setWarning('On this device you have '+drafts.length+' draft(s) and '+pending.length+' pending item(s), including any scheduled texts and reminders.');return;
          }
        }catch{setWarning('StudyGram couldn’t check for drafts, unsent texts or reminders on this device.');return;}
      }
      await signOut();close();
    }catch{toast.error('Sign-out failed. Please check your connection.');}
    finally{lock.current=false;setBusy(false);}
  }
  return <>
    <button type="button" disabled={busy} className="sg-sidebar-row text-destructive hover:bg-destructive/10" onClick={()=>exit()}><LogOut aria-hidden/>Sign out</button>
    <AlertDialog open={!!warning} onOpenChange={v=>{if(!v&&!busy)setWarning('')}}>
      <AlertDialogContent className="max-w-sm rounded-2xl">
        <AlertDialogTitle>Keep your unsent work?</AlertDialogTitle>
        <AlertDialogDescription>{warning} Signing out clears drafts and pending items. Saved downloads stay on this device.</AlertDialogDescription>
        <Button disabled={busy} onClick={()=>{setWarning('');close();review()}}>Review outbox</Button>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <Button variant="ghost" className="text-destructive" disabled={busy} onClick={()=>exit(true)}>Discard and sign out</Button>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
