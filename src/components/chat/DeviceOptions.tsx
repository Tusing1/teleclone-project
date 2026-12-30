import {useState,useEffect} from 'react';
import {Switch} from '@/components/ui/switch';
import {toast} from 'sonner';
import {device,ios,nativeDevice} from '@/lib/android';
import {useChatTools} from '@/hooks/useChatTools';

export function PhoneLock(){
  const [status,setStatus]=useState<{enabled:boolean;available:boolean}>();
  const [busy,setBusy]=useState(false);
  useEffect(()=>{if(nativeDevice)void device.appLock({}).then(setStatus).catch(()=>{});},[]);
  if(!nativeDevice)return null;
  return <div className="sg-pref-row">
    <label className="flex-1" htmlFor="app-lock">App lock
      <span className="block text-xs text-muted-foreground">{ios ? (status?.available?'Use Face ID, Touch ID or your device passcode to unlock StudyGram.':'Set up a device passcode in Settings first.') : status?.available?'Use your phone’s fingerprint or screen lock when returning to StudyGram.':'Set up a secure screen lock in Android Settings first.'}</span>
    </label>
    <Switch id="app-lock" disabled={busy || !status?.available} checked={!!status?.enabled} onCheckedChange={async enabled=>{
      setBusy(true);
      try{setStatus(await device.appLock({enabled}));}
      catch{toast.error('App lock was not changed.');}finally{setBusy(false);}
    }}/>
  </div>;
}
export function DataOptions(){
  const {prefs,save}=useChatTools();
  return <>
    <div className="flex items-center gap-3"><label className="flex-1" htmlFor="data-saver">Data saver</label>
      <Switch id="data-saver" checked={!!prefs.saver} onCheckedChange={saver=>save({saver})}/></div>
    <p className="text-xs text-muted-foreground">Skip network previews for attachments and links. Tap an attachment to open it. Saved previews stay available.</p>
    {nativeDevice&&<><div className="flex items-center gap-3"><label className="flex-1" htmlFor="auto-download">Auto-download on unmetered Wi-Fi</label>
      <Switch id="auto-download" disabled={prefs.saver} checked={!!prefs.automatic&&!prefs.saver} onCheckedChange={automatic=>save({automatic})}/></div>
    <p className="text-xs text-muted-foreground">Cache small study files and photos up to 5 MB each in open chats. Data saver pauses this. Use Save offline for permanent copies.</p></>}
  </>;
}
