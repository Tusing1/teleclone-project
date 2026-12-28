import {useState,useEffect} from 'react';
import {Button} from '@/components/ui/button';
import {toast} from 'sonner';
import {backupKey,restoreKey} from '@/lib/chatKeyBackup';

export function ChatKeyTransfer({owner}:{owner:string}){
  const [mode,setMode]=useState<'idle'|'export'|'restore'>('idle');
  const [backup,setBackup]=useState('');
  const [code,setCode]=useState('');
  const [busy,setBusy]=useState(false);
  const [reveal,setReveal]=useState(false);
  function clear(){
    setCode('');setBackup('');setMode('idle');setReveal(false);
  }
  useEffect(()=>{
    if(mode==='idle')return;
    const timer=window.setTimeout(clear,300000);
    const hide=()=>setReveal(false);
    document.addEventListener('visibilitychange',hide);
    return ()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',hide);};
  },[mode]);
  async function make(){
    setBusy(true);
    try{
      const data=await backupKey(owner);
      setCode(data.code);setBackup(data.backup);setMode('export');
    }catch{toast.error('Use the original device with your matching chat key and an internet connection.');}
    finally{setBusy(false);}
  }
  async function restore(){
    setBusy(true);
    try{
      await restoreKey(owner,backup,code);
      clear();toast.success('Chat key restored. Reopen private chats to refresh them.');
    }catch{toast.error('Check the account, connection and backup. Existing keys cannot be replaced.');}
    finally{setBusy(false);}
  }
  const exporting=mode==='export';
  return <section className="space-y-2 text-sm">
    <h3 className="text-base font-medium">Private chat key</h3>
    <p className="text-muted-foreground">Before switching devices or uninstalling, save an encrypted copy of your chat key and keep the recovery code separately. Anyone with both can read your encrypted messages. Never share them with support.</p>
    {mode==='idle'?<div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={busy} onClick={make}>Create backup</Button>
      <Button variant="outline" disabled={busy} onClick={()=>setMode('restore')}>Restore key</Button>
    </div>:<>
      <p>{exporting?'Save both items separately now. They clear from this screen in five minutes.':'Enter both items for this account. This will only work if this device has no key.'}</p>
      <label className="block">Encrypted backup
        <textarea className="mt-1 w-full rounded-lg border bg-background p-2 font-mono text-xs" maxLength={2048} rows={4} spellCheck={false} autoComplete="off" readOnly={exporting} value={backup} onChange={e=>setBackup(e.target.value)} onFocus={e=>{if(exporting)e.target.select();}}/>
      </label>
      <label className="block">Recovery code
        <input className="mt-1 w-full rounded-lg border bg-background p-2 font-mono" autoComplete="new-password" spellCheck={false} type={reveal?'text':'password'} readOnly={exporting} maxLength={48} value={code} onChange={e=>setCode(e.target.value)} onFocus={e=>{if(exporting)e.target.select();}}/>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={()=>setReveal(!reveal)}>{reveal?'Hide':'Show'} code</Button>
        {!exporting && <Button disabled={busy||!backup||!code} onClick={restore}>Restore</Button>}
        <Button variant="ghost" onClick={clear} disabled={busy}>Close</Button>
      </div>
    </>}
  </section>;
}
