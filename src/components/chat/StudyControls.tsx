import {pickSourcePage} from '@/lib/pdfCards';
import {PdfCards} from './PdfCards';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {BookOpen,Layers,ChevronDown,ChevronUp,Radio,Search,X} from 'lucide-react';
import {useStudyPage} from '@/hooks/useStudyPage';
import {documentId} from '@/lib/studyRoom';
import {findPages,type PageHit} from '@/lib/pdfFind';
import type {Notes} from '@/hooks/usePdfNotes';
import {Button} from '@/components/ui/button';

type Props={doc?:PDFDocumentProxy;url:string;page:number;notes:Notes;root:HTMLElement|null;study:boolean;change:(on:boolean)=>void};
export function StudyControls({doc,url,page,notes,root,study,change}:Props){
  const {room,state}=useStudyPage();
  const [cardPage,setCardPage]=useState<number>();
  const [file,identify]=useState('');
  const [follow,setFollow]=useState(false);
  const [sharing,share]=useState(false);
  useEffect(()=>{if(!study){share(false);setFollow(false);setCardPage(undefined)}},[study]);
  useEffect(()=>{if(notes.drawing)setFollow(false)},[notes.drawing]);
  useEffect(()=>{const pause=(e:Event)=>{if(e.target instanceof HTMLTextAreaElement)setFollow(false)};document.addEventListener('focusin',pause);return ()=>document.removeEventListener('focusin',pause)},[]);
  const [search,show]=useState(false);
  const [query,ask]=useState('');
  const [hits,results]=useState<PageHit[]>([]);
  const [cursor,choose]=useState(-1);
  const [info,report]=useState('');
  const field=useRef<HTMLInputElement>(null);
  const host=room?.teaching;
  const same=!!file&&state?.file===file;
  const target=same&&state&&doc&&state.page<=doc.numPages?state.page:null;
  const jump=useCallback((n:number)=>{
    const el=root?.querySelector<HTMLElement>('[data-page-id="'+n+'"]');
    if(el&&root)root.scrollTop+=el.getBoundingClientRect().top-root.getBoundingClientRect().top-8;
  },[root]);
  useEffect(()=>{
    let current=true;
    identify('');setFollow(false);share(false);
    if(room)void documentId(url).then(id=>{if(current)identify(id)}).catch(()=>{});
    return ()=>{current=false};
  },[room,url]);
  useEffect(()=>{
    if(!study||!sharing||!file||!host||!room)return;
    return ()=>{if(room.read()?.file===file)room.share(null)};
  },[file,study,room,sharing,host]);
  useEffect(()=>{
    if(!sharing||!study||!room||!host||!doc||!file)return;
    const id=setTimeout(()=>room.share({file,page}),220);
    return ()=>clearTimeout(id);
  },[study,sharing,room,doc,host,file,page]);
  useEffect(()=>{
    if(!target||!follow||host||!study||notes.drawing)return;
    const id=requestAnimationFrame(()=>jump(target));
    return ()=>cancelAnimationFrame(id);
  },[target,follow,host,study,jump,notes.drawing]);
  useEffect(()=>{if(!same)setFollow(false)},[same]);
  useEffect(()=>{
    if(!search||!doc)return;
    results([]);choose(-1);report('');
    if(!query.trim())return;
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      report('Searching…');
      void findPages(doc,query,controller.signal,(next,n)=>{
        results(next);report(n===doc.numPages?(next.length?'':'No matches'):'Searching '+n+' of '+doc.numPages);
      }).then(readable=>{if(readable===false&&!controller.signal.aborted)report('Scanned PDF · No searchable text')})
        .catch(()=>{if(!controller.signal.aborted)report('Could not read this PDF’s text')});
    },260);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[doc,search,query]);
  useEffect(()=>{
    function find(e:KeyboardEvent){
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
        e.preventDefault();show(true);requestAnimationFrame(()=>field.current?.focus());
      }
    }
    window.addEventListener('keydown',find);
    return ()=>window.removeEventListener('keydown',find);
  },[]);
  function move(delta:number){
    if(!hits.length)return;
    const i=cursor===-1?(delta===1?0:hits.length-1):(cursor+delta+hits.length)%hits.length;
    setFollow(false);choose(i);jump(hits[i].page);
  }
  return <div className="shrink-0 border-b bg-card text-sm">
    <div className="flex gap-1 items-center justify-between px-2 py-1 [&_button]:text-xs [&_button]:rounded-full">
      <Button size="sm" aria-pressed={study} variant={study?'default':'secondary'} onClick={()=>{
        if(study){share(false);setFollow(false);notes.draw(false)}
        notes.toggle(!study&&notes.ready&&innerWidth>=1000);change(!study);
      }}><BookOpen size={16}/>Study Mode</Button>
      {room&&doc&&file&&<Button variant={sharing||follow?'default':'secondary'} size="sm"
        disabled={!host&&!target} aria-pressed={host?sharing:follow} onClick={()=>{
          change(true);if(host)share(!sharing);else setFollow(!follow);
        }}><Radio size={15}/>{host?(sharing?'Stop sharing':'Share page'):follow?'Following':target?'Follow p. '+target:'Waiting for host'}</Button>}
      <Button variant="ghost" className="px-2" size="sm" aria-label="Search PDF" aria-expanded={search} onClick={()=>show(!search)}><Search size={17}/></Button>
    </div>
    {study&&<div className="flex items-center gap-2 px-3 pb-1">
      <p className="flex-1 text-[11px] text-muted-foreground" role="status">{sharing?'Sharing page '+page+' only · Notes stay private':follow?'Following the teacher · Tap Following to pause':notes.ready?'Highlight a passage or make a card.':'Page notes unavailable for this copy'}</p>
      {notes.ready && doc && <Button size="sm" variant="secondary" className="rounded-full text-xs text-primary" onClick={()=>{
        const bounds=root?.getBoundingClientRect();
        const source=pickSourcePage(page,notes.recentHighlight,notes.pages,n=>{
          const rect=root?.querySelector('[data-page-id="'+n+'"]')?.getBoundingClientRect();
          return !!(bounds && rect && rect.bottom>bounds.top && rect.top<bounds.bottom);
        });
        setFollow(false);notes.draw(false);setCardPage(source);
      }}><Layers size={15}/>Flashcards</Button>}
    </div>}
    {study && notes.ready && doc && cardPage!==undefined && <PdfCards notes={notes} doc={doc} page={cardPage}
      close={()=>setCardPage(undefined)} jump={jump}/>}
    {search&&<div className="px-2 pb-2">
      <div className="flex items-center gap-1">
        <input ref={field} autoFocus className="flex-1 min-w-0 rounded-xl bg-muted px-3 py-2 text-base" aria-label="Find text in PDF" placeholder="Find text in PDF" value={query} maxLength={120} onChange={e=>ask(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();move(e.shiftKey?-1:1)}}}/>
        <span className="text-xs tabular-nums">{hits.length?(cursor<0?hits.length+' found':(cursor+1)+' / '+hits.length):''}</span>
        <Button size="icon" variant="ghost" aria-label="Previous matching page" disabled={!hits.length} onClick={()=>move(-1)}><ChevronUp/></Button>
        <Button size="icon" variant="ghost" aria-label="Next matching page" disabled={!hits.length} onClick={()=>move(1)}><ChevronDown/></Button>
        <Button size="icon" variant="ghost" aria-label="Close search" onClick={()=>show(false)}><X/></Button>
      </div>
      <div aria-live="polite" className="text-xs text-muted-foreground truncate">{info}</div>
      {hits.length>0&&<button className="block w-full truncate pt-1 text-left text-xs text-primary" onClick={()=>cursor<0?move(1):move(0)}>Page {hits[Math.max(0,cursor)].page} · {hits[Math.max(0,cursor)].excerpt}</button>}
    </div>}
  </div>
}
