import { StudyArt } from '@/components/StudyArt';
import {fileLabel} from '@/lib/media';
import { useEffect, useState } from 'react';
import { HardDrive, Loader2, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { FilePreview } from './FilePreview';
import { FileInfo, FILES_CHANGED, useFileCache } from '@/hooks/useFileCache';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { toast } from 'sonner';

export function DownloadedFilesDialog({ onClose }: { onClose: () => void }) {
  const { getDownloadedFiles, clearFileCache, automaticFiles, clearAutomatic,saveOffline } = useFileCache();
  const [removing, setRemoving] = useState<FileInfo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [auto,setAuto]=useState(false);
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState('recent');
  const [confirm,setConfirm]=useState(false);
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const refresh = () => { void (auto?automaticFiles():getDownloadedFiles()).then(rows => { if (active) { setFiles(rows); setError(false); } }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); }); };
    refresh(); window.addEventListener(FILES_CHANGED, refresh);
    return () => { active = false; window.removeEventListener(FILES_CHANGED, refresh); };
  }, [getDownloadedFiles,auto,automaticFiles]);
  const shown=files.filter(f=>f.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .sort((a,b)=>sort==='size'?b.size-a.size:sort==='name'?a.name.localeCompare(b.name):b.cachedAt-a.cachedAt);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="rounded-3xl max-h-[90dvh] flex flex-col">
    <DialogTitle className="flex items-center gap-2"><HardDrive className="h-5 w-5 text-primary" />Downloaded</DialogTitle>
    <DialogDescription>Files saved inside StudyGram on this device, not in your gallery. Clearing app/browser data removes these copies.</DialogDescription>
    <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
      {['Saved','Automatic'].map((label,i)=><button key={label} aria-pressed={auto===!!i} className="rounded-lg py-2 text-sm aria-pressed:bg-card aria-pressed:text-primary" onClick={()=>{if(auto===!!i)return;setFiles([]);setQuery('');setAuto(!!i);setConfirm(false);}}>{label}</button>)}
    </div>
    <div className="flex gap-2">
      <input className="sg-field flex-1" type="search" placeholder="Find a file" aria-label="Find a file" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="sg-field !w-auto" value={sort} aria-label="Sort downloads" onChange={e=>setSort(e.target.value)}><option value="recent">Recent</option><option value="size">Largest</option><option value="name">A–Z</option></select>
    </div>
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{shown.length} files · {(shown.reduce((s,f)=>s+f.size,0)/1048576).toFixed(1)} MB</span>
    {auto && files.length>0 && <button className="py-1 text-destructive" onClick={()=>setConfirm(true)}>Clear automatic copies</button>}</div>
    {confirm && <div className="rounded-xl bg-secondary p-3 text-sm">Remove all automatic copies? Saved downloads will stay.
      <div className="mt-2 flex gap-2"><Button onClick={()=>setConfirm(false)} variant="outline">Keep</Button>
      <Button onClick={async()=>{try{await clearAutomatic();setConfirm(false);}catch{toast.error('Could not clear automatic copies.');}}}>Clear automatic</Button></div></div>}
    <div className="overflow-y-auto min-h-0 space-y-2">{loading ? <Loader2 className="animate-spin mx-auto my-8" /> : error ? <p className="text-sm text-destructive p-6">Could not read device storage. Reopen StudyGram or check available space.</p> : shown.length ? shown.map(file => <div key={file.url} className="flex items-center gap-2"><div className="flex-1 min-w-0"><DownloadedFile file={file} /></div>
        {auto && <Button size="sm" variant="secondary" onClick={()=>void saveOffline(file.url,file.name).then(()=>toast.success('Saved offline')).catch(()=>toast.error('Unable to keep file.'))}>Keep</Button>}
        <Button variant="ghost" size="icon" aria-label={`Remove offline copy of ${fileLabel(file.name)}`} onClick={() => setRemoving(file)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button></div>) : <div className="text-sm text-muted-foreground p-5 text-center"><StudyArt scene={query?'search':'files'} className="mb-3 w-32 max-h-[22dvh]"/>{query?'No files match your search.':auto?'No automatic copies.':'Choose Save offline on a file to keep it here.'}</div>}</div>
    <AlertDialog open={!!removing} onOpenChange={open => { if (!open && !deleting) setRemoving(null); }}><AlertDialogContent><AlertDialogTitle>Remove device copy?</AlertDialogTitle><AlertDialogDescription>{removing && fileLabel(removing.name)} will need downloading again. The original message and cloud file stay intact.</AlertDialogDescription><AlertDialogFooter><AlertDialogCancel disabled={deleting}>Keep file</AlertDialogCancel><AlertDialogAction disabled={deleting} onClick={async event => {
      event.preventDefault(); if (!removing) return;
      setDeleting(true);
      try { await clearFileCache(removing.url); setRemoving(null); toast.success('Device copy removed. Original message unchanged.'); }
      catch { toast.error('Could not remove this device copy.'); }
      finally { setDeleting(false); }
    }}>{deleting ? 'Removing…' : 'Remove device copy'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </DialogContent></Dialog>;
}
function DownloadedFile({ file }: { file: FileInfo }) {
  return <FilePreview url={file.url} fileName={file.name} fileSize={file.size} variant="compact" />;
}
