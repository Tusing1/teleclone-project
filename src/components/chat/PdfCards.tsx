import {useEffect,useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {ArrowLeft, BookOpen, Check, Layers, Pencil, Plus, RotateCcw, Trash2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Textarea} from '@/components/ui/textarea';
import type {Box,Notes} from '@/hooks/usePdfNotes';
import {cropArea,deckFrom,gradeCard,type StudyCard,type PageCard} from '@/lib/pdfCards';

// Render the answer on demand, including scans and drawings. No text leaves the PDF.
function AnswerClip({doc,page,box}:{doc:PDFDocumentProxy;page:number;box:Box}){
  const container=useRef<HTMLDivElement>(null);
  const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');
  useEffect(()=>{
    const slot=container.current!;
    let active=true;
    let task:{cancel:()=>void}|undefined;
    setStatus('loading');
    void (async()=>{
      const source=await doc.getPage(page);
      if(!active)return;
      // Highlights are stored in the reader's unrotated coordinate system.
      const view=source.getViewport({scale:1,rotation:0});
      const area=cropArea(box,view.width,view.height);
      const canvas=document.createElement('canvas');
      canvas.width=area.width;canvas.height=area.height;
      canvas.className='mx-auto max-h-[28dvh] max-w-full object-contain';
      const context=canvas.getContext('2d');
      if(!context)throw Error('Canvas unavailable');
      const render=source.render({canvas,canvasContext:context,
        viewport:source.getViewport({scale:area.scale,rotation:0}),
        transform:[1,0,0,1,area.dx,area.dy]});
      task=render;
      await render.promise;
      if(active){slot.replaceChildren(canvas);setStatus('ready');}
    })().catch(()=>{if(active)setStatus('failed');});
    return ()=>{active=false;task?.cancel();slot.replaceChildren();};
  },[doc,page,box]);
  return <div className="rounded-xl border bg-white p-2 text-center text-sm text-slate-800">
    <div ref={container} role="img" aria-label={'Highlighted answer from page '+page}/>
    {status==='loading' && <span role="status">Opening highlight…</span>}
    {status==='failed' && <span role="alert">Couldn’t open this highlight. Check page {page} or add a written answer.</span>}
  </div>;
}

type Props={notes:Notes;doc:PDFDocumentProxy;page:number;close:()=>void;jump:(n:number)=>void};
type Session={ids:string[];total:number;missed:Set<string>};

export function PdfCards({notes,doc,page,close,jump}:Props){
  const deck=deckFrom(notes.pages);
  const now=Date.now();
  const due=deck.filter(c=>c.due<=now);
  const nextReview=deck[0] && !due.length ? new Date(deck[0].due).toLocaleDateString(undefined,{month:'short',day:'numeric'}) : '';
  const [draft,setDraft]=useState<PageCard>();
  const [confirm,setConfirm]=useState<'remove'|'discard'>();
  const [session,setSession]=useState<Session>();
  const [revealed,reveal]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const current=session && deck.find(c=>c.id===session.ids[0]);
  const boxes=notes.pages[page]?.boxes||[];
  const sources=Object.entries(notes.pages).flatMap(([n,row])=>
    (row.boxes||[]).map((box,index)=>({box,page:Number(n),index})));
  const existing=draft&&deck.find(c=>c.id===draft.id);
  const changed=draft && (draft.question!==(existing?.question||'')||draft.answer!==(existing?.answer||'')||(existing&&draft.highlight!==existing.highlight));
  const practice=(cards:PageCard[])=>{
    setSession({ids:cards.map(c=>c.id),total:cards.length,missed:new Set()});
    reveal(false);setNotice('');
  };
  const back=()=>{
    if(busy)return;
    if(confirm){setConfirm(undefined);return;}
    if(changed){setConfirm('discard');return;}
    if(draft || session){setSession(undefined);setDraft(undefined);setNotice('');return;}
    close();
  };
  async function commit(n:number,cards:StudyCard[]){
    setBusy(true);setNotice('');
    try {
      const ok=await notes.saveCards(n,cards);
      if(!ok)setNotice('Couldn’t save. Check your device storage and try again.');
      return ok;
    } finally {setBusy(false);}
  }
  async function save(remove=false){
    if(!draft||busy)return;
    const {page:n,...card}=draft;
    const rows=notes.pages[n]?.cards||[];
    const value={...card,question:card.question.trim(),answer:card.answer.trim()};
    const next=remove?rows.filter(c=>c.id!==card.id):existing?rows.map(c=>c.id===card.id?value:c):[...rows,value];
    if(await commit(n,next)){
      setDraft(undefined);setConfirm(undefined);
      setNotice(remove?'Card deleted. Your highlight is unchanged.':'Card saved on this device.');
    }
  }
  async function grade(known:boolean){
    if(!session||!current||busy)return;
    const {page:n,...card}=current;
    const next=gradeCard(card,known);
    if(!await commit(n,(notes.pages[n].cards||[]).map(c=>c.id===card.id?next:c)))return;
    const ids=session.ids.slice(1);
    const missed=new Set(session.missed);
    if(!known)missed.add(card.id);
    setSession({...session,missed,ids});reveal(false);
  }
  const isEditing=!!draft;
  return <Dialog open onOpenChange={open=>{if(!open)back();}}>
    <DialogContent overlayClassName={session?"bg-background dark:bg-background":undefined} className="max-w-md max-h-[90dvh] gap-3 overflow-auto overscroll-contain rounded-3xl p-5">
      <div className="flex items-center gap-2 pr-8">
        {(isEditing||session)&&<Button size="icon" variant="ghost" aria-label="Back to cards" onClick={back} disabled={busy}><ArrowLeft/></Button>}
        <DialogTitle className="text-xl">{draft?(existing?'Edit card':'New flashcard'):session?'Practice':'Flashcards'}</DialogTitle>
      </div>
      <DialogDescription>{draft?'Page '+draft.page+' · Only on this device':session?
        (current?'Card '+(session.total-session.ids.length+1)+' of '+session.total+' · Page '+current.page:'Round complete'):
        'Private to this PDF on this device.'}</DialogDescription>
      {notice && <p className="text-sm font-medium" role="status">{notice}</p>}
      {confirm?<div className="space-y-3">
        <p>{confirm==='remove'?'Delete this card? Your PDF and highlights will stay.':'Discard your unsaved changes?'}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={()=>setConfirm(undefined)}>Keep editing</Button>
          <Button variant="destructive" disabled={busy} onClick={()=>{
            if(confirm==='remove')void save(true);
            else{setConfirm(undefined);setDraft(undefined);}
          }}>{confirm==='remove'?'Delete card':'Discard'}</Button>
        </div>
      </div>:draft?<form className="grid gap-3" onSubmit={e=>{e.preventDefault();void save();}}>
        <label className="text-sm font-semibold">Question
          <Textarea autoFocus required maxLength={300} value={draft.question} placeholder="What do you want to remember?"
            className="mt-1 min-h-16 rounded-xl font-normal" disabled={busy} onChange={e=>setDraft({...draft,question:e.target.value})}/>
        </label>
        {draft.highlight&&<AnswerClip doc={doc} page={draft.page} box={draft.highlight}/>}
        {!existing && !!sources.length && <label className="text-sm font-semibold">Answer source
          <select className="mt-1 block w-full rounded-xl border bg-background p-2 text-sm font-normal"
            value={sources.findIndex(s=>s.box===draft.highlight)} disabled={busy}
            onChange={e=>{
              const source=sources[Number(e.target.value)];
              setDraft({...draft,page:source?.page??page,highlight:source?.box});
            }}>
            <option value={-1}>Written answer only</option>
            {sources.map((s,i)=><option key={i} value={i}>Page {s.page} · Highlight {s.index+1}</option>)}
          </select>
        </label>}
        <label className="text-sm font-semibold">{draft.highlight?'Explanation (optional)':'Answer'}
          <Textarea maxLength={2000} value={draft.answer} required={!draft.highlight}
            placeholder={draft.highlight?'Explain it in your words…':'Write the answer…'}
            className="mt-1 min-h-20 rounded-xl font-normal" disabled={busy} onChange={e=>setDraft({...draft,answer:e.target.value})}/>
        </label>
        <div className="flex items-center gap-2">
          {existing&&<Button type="button" size="icon" variant="ghost" aria-label="Delete card" disabled={busy} onClick={()=>setConfirm('remove')}><Trash2/></Button>}
          <Button className="flex-1 rounded-full" disabled={busy||!draft.question.trim()||(!draft.answer.trim()&&!draft.highlight)}>{busy?'Saving…':'Save card'}</Button>
        </div>
      </form>:session?current?<div className="grid gap-3">
        <div aria-live="polite" className="grid min-h-36 place-content-center rounded-3xl bg-gradient-to-br from-violet-100 to-indigo-200 p-5 text-center text-xl font-bold text-indigo-950 [overflow-wrap:anywhere]">{current.question}</div>
        {revealed?<>
          {current.highlight&&<AnswerClip doc={doc} page={current.page} box={current.highlight}/>}
          {current.answer&&<p className="whitespace-pre-wrap rounded-2xl bg-secondary p-4 [overflow-wrap:anywhere]">{current.answer}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={busy} variant="secondary" onClick={()=>void grade(false)}><RotateCcw/>Again</Button>
            <Button disabled={busy} onClick={()=>void grade(true)}><Check/>Got it</Button>
          </div>
          <p className="text-xs text-center text-muted-foreground">Again brings this card back at the end. Got it saves it for a later review.</p>
        </>:<Button onClick={()=>reveal(true)}>Show answer</Button>}
      </div>:<>
        <div className="rounded-3xl bg-primary/10 p-6 text-center">
          <p role="status" className="text-3xl font-bold">{session.total-session.missed.size} / {session.total}</p>
          <p className="mt-1 text-sm">{session.missed.size?'Remembered this round':'All remembered! Review again when due.'}</p>
        </div>
        {!!session.missed.size&&<Button onClick={()=>practice(deck.filter(c=>session.missed.has(c.id)))}>Retry missed ({session.missed.size})</Button>}
        <Button variant="secondary" onClick={back}>Back to deck</Button>
      </>:<>
        <div className="rounded-3xl bg-gradient-to-br from-violet-100 to-indigo-200 p-5 text-indigo-950">
          <Layers className="float-right size-10 text-indigo-800"/>
          <p className="text-2xl font-bold">{deck.length?due.length+' due':'Build your deck'}</p>
          <p className="mt-1 text-sm">{deck.length?deck.length+' saved · '+(nextReview?'Next review '+nextReview:'Review at your pace'):'Highlight a passage, then add a question. The highlight becomes your answer.'}</p>
          {!!deck.length&&<Button className="mt-4 w-full rounded-full bg-indigo-950 text-white hover:bg-indigo-900" onClick={()=>practice(due.length?due:deck)}>{due.length?'Study due cards':'Practice all'}</Button>}
        </div>
        <Button className="rounded-full" variant={deck.length?'secondary':'default'} onClick={()=>{
          setNotice('');setDraft({id:crypto.randomUUID(),page,question:'',answer:'',highlight:boxes[boxes.length-1],interval:0,due:0});
        }}><Plus/>{boxes.length?'Use a highlight':'Write a card'} · Page {page}</Button>
        {deck.map(c=><div key={c.id} className="flex min-w-0 items-center gap-2 border-t pt-2">
          <button className="min-w-0 flex-1 text-left" onClick={()=>practice([c])}>
            <span className="line-clamp-2 text-sm font-semibold [overflow-wrap:anywhere]">{c.question}</span>
            <span className="text-xs text-muted-foreground">Page {c.page} · {c.due<=Date.now()?'Due now':new Date(c.due).toLocaleDateString()}</span>
          </button>
          <Button size="icon" variant="ghost" aria-label={'Go to page '+c.page} onClick={()=>{close();jump(c.page);}}><BookOpen/></Button>
          <Button size="icon" variant="ghost" aria-label={'Edit '+c.question} onClick={()=>{setDraft(c);setNotice('');}}><Pencil/></Button>
        </div>)}
      </>}
    </DialogContent>
  </Dialog>;
}
