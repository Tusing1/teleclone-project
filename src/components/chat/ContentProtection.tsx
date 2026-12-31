import {useAuth} from '@/hooks/useAuth';
import {readNote,writeNote} from '@/lib/localNotes';
import {createContext,useContext,useLayoutEffect,useState,useEffect,type ReactNode} from 'react';
import {ShieldCheck} from 'lucide-react';
import {Switch} from '@/components/ui/switch';
import {toast} from 'sonner';
import {android,device} from '@/lib/android';
import {supabase} from '@/integrations/supabase/client';
import type {ConversationWithDetails} from '@/types/chat';

export function protectedFor(room:ConversationWithDetails|undefined|null,owner?:string){
  return !!room?.protect_content && !room.participants.some(p=>p.user_id===owner && ['admin','owner'].includes(p.role));
}

export const ProtectedContent=createContext(false);
let shields=0;
const block=(event:Event)=>{
  if((event.target as Element)?.closest?.('input,textarea,[contenteditable="true"]'))return;
  event.preventDefault();
};
export function useCaptureShield(enabled:boolean){
  const [secured,setSecured]=useState(false);
  useLayoutEffect(()=>{
    if(!enabled){setSecured(false);return}
    let mounted=true;
    shields++;
    for(const type of ['copy','cut','dragstart','contextmenu'])document.addEventListener(type,block,true);
    if(android)void device.shield({enabled:true}).then(()=>{if(mounted)setSecured(true)}).catch(()=>{
      if(mounted)toast.error('Update StudyGram to open protected content.');
    });
    return ()=>{
      mounted=false;
      if(--shields===0){
        for(const type of ['copy','cut','dragstart','contextmenu'])document.removeEventListener(type,block,true);
        if(android)void device.shield({enabled:false}).catch(()=>{});
      }
    }
  },[enabled]);
  return !enabled || !android || secured;
}
export function RoomShield({enabled,children}:{enabled:boolean;children:ReactNode}){
  const ready=useCaptureShield(enabled);
  return <ProtectedContent.Provider value={enabled}>
    <div className={ready?'contents':'invisible h-full'}>{children}</div>
    {!ready && <p className="pointer-events-none absolute inset-x-4 top-24 text-center text-sm">Securing this view…</p>}
  </ProtectedContent.Provider>;
}

// Remember the origin separately from the downloaded bytes. Opening a saved
// file from Downloads should apply the same Android window policy.
async function fileScope(url:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
  return 'protected-file:'+Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
}
export function useProtectedFiles(rows:Array<{file_url:string|null}>,room:string){
  const enabled=useContext(ProtectedContent);
  const {user}=useAuth();
  useEffect(()=>{
    if(!enabled || !user)return;
    for(const url of new Set(rows.map(m=>m.file_url).filter(Boolean))){
      void fileScope(url!).then(async key=>{
        if(await readNote<string>(user.id,key)!==room)await writeNote(user.id,key,room);
      }).catch(()=>{});
    }
  },[enabled,user?.id,rows,room]);
}
export function useSavedShield(open:boolean,url:string){
  const {user,offlineOwner}=useAuth();
  const owner=user?.id||offlineOwner;
  const inside=useContext(ProtectedContent);
  const [checked,setChecked]=useState<{owner:string;url:string;secure:boolean}>();
  useLayoutEffect(()=>{
    if(!open || !owner || inside)return;
    let active=true;
    void fileScope(url).then(key=>readNote<string>(owner,key)).then(room=>{
      if(active)setChecked({owner,url,secure:!!room});
    }).catch(()=>{if(active)setChecked({owner,url,secure:true})});
    return ()=>{active=false};
  },[open,owner,url,inside]);
  const pending=!!owner && (checked?.owner!==owner || checked?.url!==url);
  const ready=useCaptureShield(open && !inside && !pending && !!checked?.secure);
  return inside || (!pending && ready);
}

export function ProtectionSetting({room,refresh}:{room:ConversationWithDetails;refresh:()=>void}){
  const [busy,setBusy]=useState(false);
  if(typeof room.protect_content!=='boolean')return null;
  async function change(value:boolean){
    setBusy(true);
    try{
      const {error}=await supabase.from('conversations').update({protect_content:value}).eq('id',room.id).select('id').single();
      if(error) throw error;
      await refresh();
      toast.success(value?'Content protection enabled':'Content protection disabled');
    }catch{toast.error('Could not change protection. Check your owner access and connection.')}
    finally{setBusy(false)}
  }
  return <section className="rounded-2xl border p-4">
    <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary"/><span className="flex-1 font-semibold">Protect content</span>
    <Switch aria-label="Protect content" checked={room.protect_content} disabled={busy} onCheckedChange={change}/></div>
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Members can study offline. Updated apps limit copying and forwarding. Android also blocks screenshots in this room where supported. Owners and admins are exempt. Older apps, browsers, existing copies and external cameras can still capture content.</p>
  </section>;
}
