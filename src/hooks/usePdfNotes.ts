import type {StudyCard} from '@/lib/pdfCards';
import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {readNote,writeNote} from '@/lib/localNotes';
import {toast} from 'sonner';
export type Box={x:number;y:number;w:number;h:number};
type Annotation={saved?:boolean;note?:string;boxes?:Box[];cards?:StudyCard[]};
type Pages=Record<number,Annotation>;
export function rotateBox(b:Box,angle:number){
  let next=b;
  for(let i=0;i<(angle+360)%360;i+=90)next={x:100-next.y-next.h,y:next.x,w:next.h,h:next.w};
  return next;
}
export function usePdfNotes(url:string){
  const {user,offlineOwner}=useAuth();
  const owner=user?.id||offlineOwner;
  const [slot,setSlot]=useState('');
  const [pages,setPages]=useState<Pages>({});
  const latest=useRef<Pages>({});
  const [status,setStatus]=useState<'idle'|'saving'|'saved'|'error'>('idle');
  const revision=useRef(0);
  const [recentHighlight,setRecentHighlight]=useState<number>();
  const [drawing,draw]=useState(false);
  const [panel,toggle]=useState(false);
  useEffect(()=>{
    let active=true;
    const reset=()=>{active=false;revision.current++;};
    revision.current++;setStatus('idle');latest.current={};
    setRecentHighlight(undefined);setSlot('');setPages({});draw(false);toggle(false);
    if(!owner || !url || url.startsWith('blob:'))return;
    void (async()=>{
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
      const id='pdf:'+Array.from(new Uint8Array(hash)).join('-');
      const notes=await readNote<Pages>(owner,id)||{};
      if(active){latest.current=notes;setPages(notes);setSlot(id);}
    })().catch(()=>{if(active)toast.error('PDF notes are unavailable on this device.');});
    return reset;
  },[owner,url]);
  async function persist(next:Pages,verify=false,cardWrite=false) {
    if(!owner||!slot)return false;
    const id=++revision.current;
    setStatus('saving');
    try{
      await writeNote(owner,slot,next);
      if(verify){
        const saved=await readNote<Pages>(owner,slot);
        if(JSON.stringify(saved)!==JSON.stringify(next))throw Error('Could not verify PDF notes.');
      }
      if(revision.current!==id)return false;
      setStatus('saved');
      if(verify)toast.success('Highlights and notes saved on this device');
      return true;
    }catch{
      if(revision.current===id){
        setStatus(cardWrite && status!=='error'?'idle':'error');
        if(!cardWrite)toast.error('Could not save. Tap Save to retry before closing.',{id:'pdf-save'});
      }
      return false;
    }
  }
  function change(page:number,patch:Annotation){
    if(!owner||!slot)return;
    if(patch.boxes)setRecentHighlight(patch.boxes.length?page:undefined);
    const next={...latest.current,[page]:{...latest.current[page],...patch}};
    latest.current=next;
    setPages(next);
    void persist(next);
  }
  // Commit before updating the deck. A failed write should never show a completed review.
  async function saveCards(page:number,cards:StudyCard[]){
    if(!owner||!slot)return false;
    const next={...latest.current,[page]:{...latest.current[page],cards}};
    const saved=await persist(next,false,true);
    if(saved){latest.current=next;setPages(next);}
    return saved;
  }
  return {change,recentHighlight,saveCards,pages,status,save:()=>persist(latest.current,true),ready:!!slot,drawing,draw,panel,toggle};
}
export type Notes=ReturnType<typeof usePdfNotes>;
