import {useRef,useState,type PointerEvent} from 'react';
import {Bookmark,Highlighter,NotebookPen,Undo2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {rotateBox,type Notes,type Box} from '@/hooks/usePdfNotes';
export function HighlightLayer({page,rotation,notes}:{page:number;rotation:number;notes:Notes}){
  const start=useRef<{x:number;y:number}>();
  const [box,setBox]=useState<Box>();
  const position=(e:PointerEvent<HTMLDivElement>)=>{
    const r=e.currentTarget.getBoundingClientRect();
    const percent=(v:number)=>Math.min(100,Math.max(0,v*100));
    return {x:percent((e.clientX-r.left)/r.width),y:percent((e.clientY-r.top)/r.height)};
  };
  const current=notes.pages[page]?.boxes||[];
  const rectangles=current.map(b=>rotateBox(b,rotation));
  if(box)rectangles.push(box);
  return <div className={'absolute inset-0 z-[5] '+(notes.drawing?'cursor-crosshair touch-none select-none':'pointer-events-none')}
    onPointerDown={e=>{if(!e.isPrimary || !notes.drawing)return;e.currentTarget.setPointerCapture(e.pointerId);start.current=position(e);}}
    onPointerMove={e=>{
      if(!start.current||!e.isPrimary)return;
      const a=start.current,b=position(e);
      setBox({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)});
    }}
    onPointerCancel={()=>{start.current=undefined;setBox(undefined);}}
    onPointerUp={e=>{
      if(!e.isPrimary)return;
      if(start.current && box && box.w>0.4 && box.h>0.12){
        notes.change(page,{boxes:[...current,rotateBox(box,-rotation)]});
        notes.draw(false);
      }
      start.current=undefined;setBox(undefined);
    }}>
    {rectangles.map((b,i)=><div key={i} className="absolute rounded-sm bg-yellow-300/45 mix-blend-multiply" style={{left:b.x+'%',top:b.y+'%',width:b.w+'%',height:b.h+'%'}}/>)}
  </div>;
}
export function PdfToolbar({notes,page,root}:{notes:Notes;page:number;root:HTMLElement|null}){
  if(!notes.ready)return null;
  const here=notes.pages[page]||{};
  const marked=Object.entries(notes.pages).filter(([,p])=>p.saved||p.note||p.boxes?.length);
  return <section className="shrink-0 border-t bg-card">
    <div className="flex items-center justify-center gap-2">
      <Button variant="ghost" aria-label="Bookmark page" aria-pressed={!!here.saved} onClick={()=>notes.change(page,{saved:!here.saved})}><Bookmark className={here.saved?'fill-primary text-primary':''} size={18}/></Button>
      <Button variant={notes.drawing?'default':'ghost'} aria-pressed={notes.drawing} aria-label="Highlight area" onClick={()=>{notes.toggle(false);notes.draw(!notes.drawing);}}><Highlighter size={18}/></Button>
      <Button variant="ghost" aria-label="Undo last highlight" disabled={!here.boxes?.length} onClick={()=>notes.change(page,{boxes:here.boxes?.slice(0,-1)})}><Undo2 size={18}/></Button>
      <Button variant="ghost" aria-expanded={notes.panel} onClick={()=>{notes.draw(false);notes.toggle(!notes.panel);}}><NotebookPen size={18}/>Notes</Button>
    </div>
    {notes.drawing && <p className="pb-1 text-center text-xs">Drag across an area to highlight it.</p>}
    {notes.panel && <div className="mx-auto max-h-[32dvh] max-w-xl space-y-2 overflow-y-auto px-4 pb-3">
      <label className="text-xs">Page {page} · Notes stay on this device
        <textarea className="sg-field" value={here.note||''} placeholder="Write a revision note…" maxLength={6000} onChange={e=>notes.change(page,{note:e.target.value})}/>
      </label>
      {marked.map(([num,p])=><button key={num} className="block w-full truncate rounded-lg bg-secondary px-3 py-2 text-left text-sm" onClick={()=>{
        notes.toggle(false);
        requestAnimationFrame(()=>root?.querySelector('[data-page-id="'+num+'"]')?.scrollIntoView({block:'start'}));
      }}>Page {num} · {p.note|| (p.saved?'Bookmark':'Highlights')}</button>)}
    </div>}
  </section>;
}
