import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {readNote,writeNote} from '@/lib/localNotes';
import {toast} from 'sonner';
export type Box={x:number;y:number;w:number;h:number};
type Annotation={saved?:boolean;note?:string;boxes?:Box[]};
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
  const [drawing,draw]=useState(false);
  const [panel,toggle]=useState(false);
  useEffect(()=>{
    let active=true;
    setSlot('');setPages({});draw(false);toggle(false);
    if(!owner || !url || url.startsWith('blob:'))return;
    void (async()=>{
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
      const id='pdf:'+Array.from(new Uint8Array(hash)).join('-');
      const notes=await readNote<Pages>(owner,id)||{};
      if(active){latest.current=notes;setPages(notes);setSlot(id);}
    })().catch(()=>{if(active)toast.error('PDF notes are unavailable on this device.');});
    return ()=>{active=false;};
  },[owner,url]);
  function change(page:number,patch:Annotation){
    if(!owner||!slot)return;
    const next={...latest.current,[page]:{...latest.current[page],...patch}};
    latest.current=next;
    setPages(next);
    void writeNote(owner,slot,next).catch(()=>toast.error('Could not save PDF notes.',{id:'pdf-save'}));
  }
  return {change,pages,ready:!!slot,drawing,draw,panel,toggle};
}
export type Notes=ReturnType<typeof usePdfNotes>;
