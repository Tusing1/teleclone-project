import { deviceSource,offlineSaveFeedback } from '@/lib/playbackFeedback';
import { useOnline } from '@/hooks/useRecent';
import { attachmentFile } from '@/lib/attachments';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { registerReader } from '@/lib/readerSlot';
import {StudyControls} from './StudyControls';
import {useStudyPage,useWideView} from '@/hooks/useStudyPage';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import { usePdfNotes } from '@/hooks/usePdfNotes';
import { HighlightLayer, PdfToolbar } from './PdfNotes';
import { Document, Page, pdfjs } from 'react-pdf';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { FileHeader } from './FileHeader';
import { Button } from '@/components/ui/button';
import { Loader2, RotateCw, ZoomIn, ZoomOut, Maximize,Minimize,SlidersHorizontal } from 'lucide-react';
import { useFileCache } from '@/hooks/useFileCache';
import { useOfflineStatus } from '@/hooks/useOfflineStatus';
import { usePinchZoom } from '@/hooks/usePinchZoom';
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

function ScrollPage({ number, width, rotation, root, notes }: { notes:ReturnType<typeof usePdfNotes>; number: number; width: number; rotation: number; root: HTMLElement | null; }) {
  const ref = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(number === 1);
  const [ratio, setRatio] = useState(1.414);
  useEffect(() => {
    if (!root || !ref.current) return;
    const preload = new IntersectionObserver(([entry]) => setNearby(entry.isIntersecting), { root, rootMargin: '800px 0px' });
    preload.observe(ref.current);
    return () => preload.disconnect();
  }, [root, number]);
  const height = width * (rotation % 180 ? 1 / ratio : ratio);
  return <div ref={ref} data-page-id={number} aria-label={`Page ${number}`} className="relative mx-auto mb-4 bg-white shadow-xl" style={{ width, minHeight: height }}>
    {nearby ? <Page pageNumber={number} width={width} rotate={rotation} onLoadSuccess={page => { const viewport = page.getViewport({ scale: 1 }); setRatio(viewport.height / viewport.width); }} loading={<div style={{ height }} className="flex items-center justify-center"><Loader2 className="animate-spin text-primary" /></div>} /> : <div style={{ height }} />}
    {nearby && <HighlightLayer page={number} rotation={rotation} notes={notes}/>}
  </div>;
}

export function PDFViewer({ open, onClose, url, fileName }: { open: boolean; onClose: () => void; url: string; fileName: string }) {
  const notes=usePdfNotes(url);
  const wide=useWideView();
  const {space}=useStudyPage();
  const docked=!!space&&wide;
  // Switching Radix dialog variants during rotation remounts the document
  // and discards the student's follow choice. Only resize the layout.
  const [modal]=useState(()=>!docked);
  const [doc,setDoc]=useState<PDFDocumentProxy>();
  const [study,setStudy]=useState(false);
  const [showTools,reveal]=useState(false);
  const [expanded,expand]=useState(false);
  const tap=useRef<number>();
  const [failed,setFailed]=useState(false);
  const full=!!doc&&!failed&&!showTools&&!study;
  useEffect(()=>()=>clearTimeout(tap.current),[]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f')reveal(true);
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  function toggleTools(){
    clearTimeout(tap.current);
    if(!full){setStudy(false);notes.draw(false);notes.toggle(false)}
    reveal(full);
  }
  const [exitPrompt,setExitPrompt]=useState(false);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [width, setWidth] = useState(340);
  const [file, setFile] = useState<string | Blob | null>(null);
  const [retry, setRetry] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const online=useOnline();
  const anchor=useRef({index:0, fraction:0});
  useLayoutEffect(()=>{
    anchor.current={index:0, fraction:0};
  },[doc]);
  useLayoutEffect(()=>{
    if(!container||!numPages)return;
    const pages=container.querySelectorAll<HTMLElement>('[data-page-id]');
    if(!pages.length)return;
    const offset=(el:HTMLElement)=>el.getBoundingClientRect().top-container.getBoundingClientRect().top;
    // Preserve the point being read when the pane changes size or rotates.
    const previous=pages[anchor.current.index];
    if(previous)container.scrollTop+=offset(previous)+previous.offsetHeight*anchor.current.fraction-8;
    function track(){
      if(!container||container.clientHeight===0)return;
      // A single deterministic page, even if two pages are visible at once.
      let index=0, last=pages.length-1;
      const marker=container.clientHeight*.25;
      while(index<last){
        const mid=Math.ceil((index+last)/2);
        if(offset(pages[mid])<=marker)index=mid;
        else last=mid-1;
      }
      if(container.scrollTop>0&&container.scrollTop+container.clientHeight>=container.scrollHeight-1)index=pages.length-1;
      const el=pages[index];
      anchor.current={index,fraction:Math.max(0,(8-offset(el))/Math.max(1,el.offsetHeight))};
      setPage(index+1);
    }
    track();
    container.addEventListener('scroll',track,{passive:true});
    return ()=>container.removeEventListener('scroll',track);
  },[container,numPages,width,rotation,zoom,doc]);

  useEffect(()=>{
    if(!failed)return;
    const reconnect=()=>setRetry(r=>r+1);
    window.addEventListener('online',reconnect);
    return ()=>window.removeEventListener('online',reconnect);
  },[failed]);
  const { getCachedFile, saveOffline,cacheFile } = useFileCache();
  const savedOffline = useOfflineStatus(url);
  usePinchZoom(container, zoom, setZoom);
  useEffect(()=>{clearTimeout(tap.current)},[zoom]);
  useEffect(() => {
    let active = true;
    setFailed(false); setFile(null); setDoc(undefined); setPage(1); setNumPages(0); setZoom(1); setRotation(0);
    // Choose one source before mounting; switching a loaded source destroys
    // its worker while newly visible pages may still request that document.
    const request=new AbortController();
    void getCachedFile(url).then(async cached => {
      if (!active) return;
      if (!cached && !deviceSource(url) && navigator.onLine===false) {setFailed(true);return;}
      const source = cached?.blob || await attachmentFile(url,{signal:request.signal});
      if (active) setFile(source);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; request.abort(); };
  }, [url, getCachedFile, retry]);
  useEffect(() => {
    if (!container) return;
    const observer = new ResizeObserver(entries => setWidth(Math.max(200, Math.min(900, entries[0].contentRect.width - 32))));
    observer.observe(container);
    return () => observer.disconnect();
  }, [open, container]);
  const download = async () => {
    if (url.startsWith('blob:')) { toast.info('This PDF is already opened from device storage.'); return; }
    setDownloading(true);
    try {
      if(file instanceof Blob)await cacheFile(url,file,fileName,true);
      else await saveOffline(url, fileName);
      toast.success('Saved offline in StudyGram · Downloaded');
    } catch (error) { toast.error(offlineSaveFeedback(error)); }
    finally { setDownloading(false); }
  };
  const controls = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && controls.current) return registerReader(controls.current);
  }, [open, container]);
  return <Dialog modal={modal} open={open} onOpenChange={v=>{
    if(v)return;
    if(notes.status==='error'){setExitPrompt(true);return;}
    onClose();
  }}>
    <DialogContent data-clean={full||undefined} data-docked={docked&&!expanded||undefined} data-study={study||undefined} aria-describedby={undefined}
      onInteractOutside={event => {
        // Call controls are portaled from the persistent session. Radix otherwise
        // classifies these taps as outside the dialog even though they are inside it.
        if (event.target instanceof Node && controls.current?.contains(event.target)) event.preventDefault();
      }} className="w-screen max-w-none h-[100dvh] max-h-[100dvh] rounded-none p-0 gap-0 flex flex-col bg-background sg-pdf-reader">
      <FileHeader name={fileName} kind={'PDF'} saved={savedOffline} download={download} busy={downloading}/>
      <div className="sg-reader-call shrink-0" ref={controls} />
      {doc&&<div hidden={full}><StudyControls key={url} doc={doc} url={url} notes={notes} page={page} root={container} study={study} change={setStudy}/></div>}
      <div ref={setContainer} onClick={e=>{
        if(!doc||study||failed||(e.target as Element).closest('button,a,input,textarea,[data-highlighting]')||window.getSelection()?.toString())return;
        clearTimeout(tap.current);
        if(e.detail<2)tap.current=window.setTimeout(toggleTools,370);
      }} onDoubleClick={()=>clearTimeout(tap.current)} className="flex-1 min-h-0 overflow-auto overscroll-contain scrollbar-thin bg-muted/60 p-4" style={{touchAction:"pan-x pan-y",overflowAnchor:"none"}}>
        {failed ? <div role="alert" className="text-center p-6 space-y-3">
          {file instanceof Blob || deviceSource(url) ? <p>This device couldn’t open the local PDF. Your file was kept. (P03)</p>
            : !online ? <p>No internet. This PDF isn’t available offline. It will reopen when you reconnect. (P01)</p>
            : <p>Can’t open this PDF. Check your connection and access to the file. (P02)</p>}
          {online && <Button variant="secondary" onClick={()=>setRetry(r=>r+1)}>Open again</Button>}
        </div> : file ? <Document onLoadError={()=>setFailed(true)} key={retry} file={file} onLoadSuccess={loaded=>{setDoc(loaded);setNumPages(loaded.numPages)}} loading={<div role="status" className="flex justify-center p-10"><Loader2 className="animate-spin text-primary" /></div>} error={null}>
          {Array.from({ length: numPages }, (_, index) => <ScrollPage notes={notes} key={index + 1} number={index + 1} width={width * zoom} rotation={rotation} root={container} />)}
        </Document> : <div role="status" className="flex justify-center p-10"><Loader2 className="animate-spin text-primary" /></div>}
      </div>
      <AlertDialog open={exitPrompt} onOpenChange={setExitPrompt}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Unsaved PDF changes</AlertDialogTitle>
            <AlertDialogDescription>StudyGram could not save your last change. Stay in the reader to retry.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep reading</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>Close without saving</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {study&&<PdfToolbar page={page} notes={notes} root={container}/>}
      {full&&<button type="button" className="sg-reader-tools" aria-label="Show PDF controls" onClick={toggleTools}>
        <SlidersHorizontal size={15}/>{page} / {numPages}<span>Tools</span>
      </button>}
      {!full&&<footer className="flex shrink-0 items-center justify-center gap-0.5 border-t border-border/60 bg-card px-1 py-1 [&_button]:size-10 [&_button]:rounded-full">
        <Button variant="ghost" aria-label="Hide PDF controls" onClick={toggleTools}><Maximize size={17}/></Button>
        <span className="min-w-14 text-center text-sm">{numPages ? `${page} / ${numPages}` : 'Loading…'}</span>
        <span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
        <Button className="inline-flex" variant="ghost" size="icon" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(1, z - .25))}><ZoomOut className="h-5 w-5" /></Button>
        <Button className="inline-flex" variant="ghost" size="icon" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(4, z + .25))}><ZoomIn className="h-5 w-5" /></Button>
        <Button variant="ghost" size="icon" aria-label="Rotate PDF" onClick={() => setRotation(r => (r + 90) % 360)}><RotateCw className="h-5 w-5" /></Button>
        {docked&&<Button variant="ghost" aria-label={expanded?'Dock reader':'Expand reader'} onClick={()=>expand(!expanded)}>{expanded?<Minimize/>:<span className="text-xs">Full</span>}</Button>}
      </footer>}
    </DialogContent>
  </Dialog>;
}
