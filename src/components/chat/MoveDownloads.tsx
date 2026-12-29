import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {useFileCache} from '@/hooks/useFileCache';
import {supabase} from '@/integrations/supabase/client';
import {Button} from '@/components/ui/button';
import {fileLabel} from '@/lib/media';
import {ArrowRightLeft,Check} from 'lucide-react';
import {toast} from 'sonner';

type FileRow={id:string;url:string;name:string|null;size:number|null};
type Plan={files?:FileRow[];expires?:string;count?:number;unavailable?:boolean};
export function MoveDownloads(){
  const {user}=useAuth();
  const [open,toggle]=useState(false);
  const [busy,setBusy]=useState(false);
  const [state,setState]=useState<Plan>({});
  const [saved,setSaved]=useState<string[]>([]);
  const [error,failed]=useState(false);
  const [summary,setSummary]=useState('');
  const start=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const frame=requestAnimationFrame(()=>start.current?.scrollIntoView({block:'nearest'}));
    return ()=>cancelAnimationFrame(frame);
  },[open]);
  const active=useRef(true);
  const lock=useRef(false);
  const {saveOffline,getDownloadedFiles,getFileInfo}=useFileCache();
  useEffect(()=>{active.current=true;return ()=>{active.current=false}},[]);
  async function act(op:'prepare'|'list'|'clear'|'download',id?:string){
    if(!user||lock.current)return;
    lock.current=true;setBusy(true);failed(false);setSummary('');
    try{
      const local=await getDownloadedFiles();
      setSaved(local.map(f=>f.url));
      if(!navigator.onLine)throw Error();
      if(op==='prepare'&&(!local.length||local.length>500)){
        setSummary(local.length?'Up to 500 items are supported. Keep the preview installed.':'No saved downloads on this device.');return;
      }
      if(op==='prepare'&&state.expires&&!window.confirm('Replace your current checklist? Saved files stay on both devices.'))return;
      const {data,error}=await supabase.rpc('study_move_files',{op:op==='download'?'list':op,originals:op==='prepare'?local.map(f=>f.url):[]});
      if(error||!data)throw Error();
      if(!active.current)return;
      const next=data as Plan;
      if(next.unavailable){setSummary('No accessible original posts were found. Keep these saved copies. Your previous checklist is unchanged.');return;}
      setState(next);
      if(op==='prepare')setSummary((next.files?.length??0)+' of '+local.length+' saved files added. Keep the preview for anything missing.');
      if(op==='clear')setSummary('Checklist removed. All local files kept.');
      if(op==='download'){
        const file=next.files?.find(f=>f.id===id);
        if(!file){setSummary('That post is no longer available. Your original copy stays on the other app.');return;}
        const original=import.meta.env.VITE_SUPABASE_URL+'/storage/v1/object/';
        if(![original+'authenticated/study-files/',original+'public/chat-media/'].some(base=>file.url.startsWith(base))||new URL(file.url).href!==file.url)throw Error();
        if(!local.some(f=>f.url===file.url))await saveOffline(file.url,file.name||'Study file');
        if(!(await getFileInfo(file.url))?.savedOffline)throw Error();
        setSaved(old=>[...old,file.url]);toast.success('Saved offline on this device');
      }
    }catch{failed(true);}
    finally{lock.current=false;setBusy(false);}
  }
  if(!user)return null;
  return <div className="space-y-2">
    <Button variant="secondary" className="w-full" onClick={()=>{toggle(!open);if(!open)void act('list')}} disabled={busy} aria-expanded={open}><ArrowRightLeft/>Move my downloads</Button>
    {open&&<section className="space-y-3 rounded-xl bg-card p-3 text-sm">
      <p>Keep the preview installed. Create a checklist here, then sign in to the Play app with the same account and open this setting. Choose files to save again using data or Wi-Fi.</p>
      <p className="text-muted-foreground">The private list keeps message IDs for 7 days. It excludes automatic copies. PDF notes, drafts and files without an accessible post stay in the original app.</p>
      <div ref={start} className="scroll-my-4"><Button className="w-full min-h-11 h-auto whitespace-normal" onClick={()=>act('prepare')} disabled={busy}>{state.expires?'Replace':'Create'} checklist from saved files</Button></div>
      {busy&&<p role="status">Checking saved files…</p>}
      {error&&<p role="alert">{navigator.onLine?'Couldn’t complete this step. Check access and free space.':'You’re offline. Reconnect to check the list.'}</p>}
      {summary&&<p role="status">{summary}</p>}
      {state.expires&&<>
        <p>{state.files?.length} of {state.count} accessible · Expires {new Date(state.expires).toLocaleDateString()}</p>
        {state.files?.map(f=><div key={f.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-all">{fileLabel(f.name||'Study file')}{!!f.size&&<small className="block">{(f.size/1048576).toFixed(1)} MB</small>}</span>
          {saved.includes(f.url)?<span className="flex items-center gap-1"><Check size={16}/>Saved</span>:<Button disabled={busy} onClick={()=>act('download',f.id)}>Save offline</Button>}</div>)}
        <Button variant="outline" disabled={busy} onClick={()=>{if(window.confirm('Remove just the checklist? No saved files will be deleted.'))void act('clear')}}>Remove checklist</Button>
      </>}
      <Button variant="ghost" disabled={busy} onClick={()=>act('list')}>Refresh checklist</Button>
    </section>}
  </div>
}
