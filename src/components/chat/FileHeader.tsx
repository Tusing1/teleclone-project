import {fileLabel} from '@/lib/media';
import {Check,Download,FileText,Loader2} from 'lucide-react';
import {DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';

export function FileHeader({name,kind,saved,download,busy}:{name:string;kind:string;saved?:boolean;download:()=>void;busy:boolean}){
  return <header className="flex min-h-16 shrink-0 items-center gap-2 border-b border-border bg-card pl-3 pr-14 text-foreground">
    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileText size={18}/></span>
    <div className="min-w-0 flex-1">
      <DialogTitle className="truncate text-sm font-semibold leading-5 tracking-normal">{fileLabel(name)}</DialogTitle>
      <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
        {kind}{saved && <span className="inline-flex items-center gap-1 text-primary">· <Check size={13}/>Saved offline</span>}
      </p>
    </div>
    {saved===false && <Button className="size-10 shrink-0 rounded-full text-primary" variant="ghost" size="icon" aria-label={'Save '+kind+' offline'} onClick={download} disabled={busy}>
      {busy?<Loader2 className="size-5 animate-spin"/>:<Download size={19}/>}
    </Button>}
  </header>;
}
