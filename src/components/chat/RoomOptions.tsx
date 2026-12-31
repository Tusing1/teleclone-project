import {useState,useEffect} from 'react';
import {toast} from 'sonner';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {useChatTools} from '@/hooks/useChatTools';
import {apple} from '@/lib/applePush';
import {android,ios} from '@/lib/android';
import type {ConversationWithDetails} from '@/types/chat';

export function RoomOptions({room,title,close}:{room:ConversationWithDetails;title:string;close:()=>void}){
  const [canMute,setCanMute]=useState(android);
  useEffect(()=>{if(ios) void apple.status().then(s=>setCanMute(s.configured && !!s.owner)).catch(()=>{});},[]);
  const {prefs,change}=useChatTools();
  const options=prefs.rooms[room.id]||{};
  const folders=Array.from(new Set(Object.values(prefs.rooms).map(x=>x.folder).filter(Boolean)));
  const [folder,setFolder]=useState(options.folder||'');
  const [mute,setMute]=useState((options.mute||0)>Date.now()?'keep':'0');
  const [pending,setPending]=useState(false);
  return <Dialog open onOpenChange={v=>{if(!v)close();}}><DialogContent className="max-h-[88dvh] overflow-y-auto rounded-2xl sm:max-w-sm">
    <DialogTitle className="truncate pr-8">{title}</DialogTitle>
    <DialogDescription>Chat settings on this device</DialogDescription>
    <label className="space-y-2 text-sm font-medium">Folder
      <input className="sg-field mt-2" value={folder} maxLength={32} placeholder="e.g. Anatomy" onChange={e=>setFolder(e.target.value)}/>
    </label>
    <div className="flex flex-wrap gap-1.5">
      <button className="rounded-full bg-secondary px-3 py-2 text-xs" onClick={()=>setFolder('')}>No folder</button>
      {folders.map(f=><button key={f} className="max-w-full truncate rounded-full bg-accent px-3 py-2 text-xs" onClick={()=>setFolder(f!)}>{f}</button>)}
    </div>
    {canMute && <><label className="text-sm font-medium">Message alerts
      <select value={mute} className="sg-field mt-2" onChange={e=>setMute(e.target.value)}>
        {(options.mute||0)>Date.now() && <option value="keep">Keep muted</option>}
        <option value="0">Allow notifications</option><option value="1">Mute for 1 hour</option>
        <option value="8">Mute for 8 hours</option><option value="168">Mute for 1 week</option>
        <option value="always">Mute until I turn alerts on</option>
      </select></label>
      <p className="text-xs text-muted-foreground">Voice call invitations are separate. Global notification settings still apply.</p></>}
    <Button disabled={pending} onClick={async()=>{
      setPending(true);
      try{
        const until=mute==='always'?8640000000000000:mute==='0'?0:Date.now()+Number(mute)*3600000;
        await change(room.id,{folder:folder.trim(),...(canMute&&mute!=='keep'?{mute:until}:{})},room.historyIds);
        close();
      }catch{toast.error('Could not save chat settings.');}finally{setPending(false);}
    }}>Save</Button>
  </DialogContent></Dialog>;
}
