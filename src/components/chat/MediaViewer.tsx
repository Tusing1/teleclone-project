import {useSavedShield} from './ContentProtection';
import { attachmentSource } from '@/lib/attachments';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { FileHeader } from './FileHeader';
import { Button } from '@/components/ui/button';
import { FileText, Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import {usePinchZoom} from '@/hooks/usePinchZoom';
import { AudioPlayer } from './AudioPlayer';
import { mediaKind } from '@/lib/media';
import { useFileCache } from '@/hooks/useFileCache';
import { useMediaDownload } from '@/hooks/useMediaDownload';
import { useOnline } from '@/hooks/useRecent';
import { useOfflineStatus } from '@/hooks/useOfflineStatus';

const PDFViewer = lazy(() => import('./PDFViewer').then(m => ({ default: m.PDFViewer })));

export function MediaViewer({ open, onClose, url, fileName, visualKind }: { visualKind?:"image"|"video"; open: boolean; onClose: () => void; url: string; fileName: string }) {
  const safeToShow=useSavedShield(open,url);
  const kind = visualKind ?? mediaKind(fileName, url);
  const savedOffline = useOfflineStatus(url);
  const [zoom, setZoom] = useState(1);
  const [surface,setSurface]=useState<HTMLDivElement|null>(null);
  usePinchZoom(surface,zoom,setZoom);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { download, downloading } = useMediaDownload(url, fileName);
  const { getCachedFile } = useFileCache();
  const online = useOnline();
  const [displayUrl, setDisplayUrl] = useState<string>();
  useEffect(() => {
    let active = true; let objectUrl: string | undefined;
    setDisplayUrl(undefined);
    setZoom(1); setControlsVisible(true); setText(null); setError(false);
    if(!open || !['image','video','text'].includes(kind))return;
    const request=new AbortController();
    void getCachedFile(url).then(async cached => {
      if (!active) return;
      if (cached) {
        objectUrl = URL.createObjectURL(cached.blob);
        setDisplayUrl(objectUrl);
      } else if (!navigator.onLine && !url.startsWith('blob:')) {
        setError(true);
      } else {
        const src = await attachmentSource(url,{signal:request.signal});
        if (active) setDisplayUrl(src);
      }
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; request.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url, getCachedFile, open, kind, attempt]);
  useEffect(() => {
    if (!error || !open || displayUrl?.startsWith('blob:')) return;
    const reconnect = () => setAttempt(value => value + 1);
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [open, error, displayUrl]);
  useEffect(() => {
    if (!displayUrl || !open || kind !== 'text') return;
    const controller = new AbortController();
    fetch(displayUrl, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Unable to open file');
      const blob = await response.blob();
      if (blob.size > 2 * 1024 * 1024) throw new Error('Text file too large for preview');
      setText(await blob.text());
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [open, displayUrl, kind]);
  const missingOffline = !online && !displayUrl?.startsWith('blob:');
  const problem = error && <div role="alert" className="m-auto max-w-sm space-y-3 px-6 text-center text-sm text-muted-foreground">
    <p>{missingOffline
      ? 'No internet. Reconnect to open this file or select a saved copy in Downloaded. (I01)'
      : kind === 'image' ? 'Unable to display this image. (I02)' : 'Preview unavailable. (I02)'}</p>
    {!missingOffline && <Button variant="outline" onClick={event => { event.stopPropagation(); setAttempt(value => value + 1); }}>Try again</Button>}
  </div>;
  if (!open || !safeToShow) return null;
  if (kind === 'pdf') return <Suspense fallback={<div role="status" className="fixed inset-0 z-[100] bg-background flex items-center justify-center"><Loader2 className="animate-spin text-primary" /></div>}><PDFViewer open onClose={onClose} url={url} fileName={fileName} /></Suspense>;
  if (kind === 'image') return <Dialog open onOpenChange={onClose}>
    <DialogContent aria-describedby={undefined} className="sg-pdf-reader flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-background p-0">
      <FileHeader name={fileName} kind="image" saved={savedOffline} download={download} busy={downloading}/>
      <div ref={setSurface} className="flex min-h-0 flex-1 overflow-auto overscroll-contain bg-muted/60" style={{touchAction:'pan-x pan-y'}} onClick={() => setControlsVisible(v => !v)}>
        {problem || (displayUrl ? <img src={displayUrl} alt={fileName} draggable={false} onError={() => setError(true)} className="m-auto select-none object-contain" style={{ width: zoom > 1 ? `${zoom * 100}%` : '100%', maxWidth: zoom > 1 ? 'none' : '100%', maxHeight: zoom === 1 ? '100%' : 'none', flexShrink: 0 }} /> : <Loader2 aria-label="Opening image" className="m-auto animate-spin text-primary"/>)}
      </div>
      {!error && displayUrl && <div className={`absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-full border bg-card/95 shadow-lg backdrop-blur-xl p-1 transition-opacity ${controlsVisible || zoom>1 ? 'opacity-100' : 'opacity-0 invisible pointer-events-none'}`}>
        <Button variant="ghost" size="icon" aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(z => Math.max(1, z - .5))}><ZoomOut className="h-5 w-5" /></Button><span className="text-xs tabular-nums">{Math.round(zoom * 100)}%</span><Button variant="ghost" size="icon" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(z => Math.min(4, z + .5))}><ZoomIn className="h-5 w-5" /></Button>
      </div>}
    </DialogContent>
  </Dialog>;
  return <Dialog open onOpenChange={onClose}>
    <DialogContent aria-describedby={undefined} className="sg-pdf-reader w-screen max-w-none h-[100dvh] max-h-[100dvh] rounded-none p-0 gap-0 flex flex-col bg-background">
      <FileHeader name={fileName} kind={kind} saved={savedOffline} download={download} busy={downloading}/>
      <div className="flex-1 min-h-0 overflow-auto scrollbar-thin flex items-center justify-center p-4">
        {problem || (kind === 'video' ? displayUrl ? <video src={displayUrl} controls controlsList="nodownload" playsInline onError={() => setError(true)} className="max-h-full max-w-full rounded-2xl" /> : <Loader2 className="animate-spin" /> : kind === 'audio' ? <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6"><div className="mb-6 h-24 rounded-2xl bg-primary/15 flex items-center justify-center text-primary text-4xl">♫</div><AudioPlayer url={url} fileName={fileName} /></div> : kind === 'text' ? text === null ? <Loader2 className="animate-spin" /> : <pre className="self-start w-full whitespace-pre-wrap break-words text-sm font-mono">{text}</pre> : <div className="text-center space-y-4"><FileText className="h-16 w-16 text-primary mx-auto" /><p>This format doesn’t support an in-app preview yet.</p>{savedOffline!==undefined && !savedOffline && !url.startsWith('blob:') && <Button onClick={download} disabled={downloading}>Save offline</Button>}{savedOffline && <p className="text-xs text-primary">Saved on this device</p>}</div>)}
      </div>
    </DialogContent>
  </Dialog>;
}
