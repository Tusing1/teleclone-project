import { attachmentSource } from '@/lib/attachments';
import {fileLabel} from '@/lib/media';
import {useState,useRef,useEffect} from 'react';
import {Check, Download, Loader2, Pause, Play, Trash2} from 'lucide-react';
import {cn} from '@/lib/utils';
import {audioTime,recordingLength,speeds} from '@/lib/audioTime';
import {useFileCache} from '@/hooks/useFileCache';
import {useGlobalAudio,type AudioSource} from '@/hooks/useGlobalAudio';
import {useOfflineStatus} from '@/hooks/useOfflineStatus';
import {Button} from '@/components/ui/button';
import {Slider} from '@/components/ui/slider';
import {DropdownMenu,DropdownMenuContent,DropdownMenuTrigger,DropdownMenuItem,DropdownMenuSeparator} from '@/components/ui/dropdown-menu';
import {offlineSaveFeedback} from '@/lib/playbackFeedback';
import {toast} from 'sonner';

interface Props {
  url:string; title?:string; fileName?:string; channelName?:string; duration?:number;
  durationText?:string|null; className?:string; source?:AudioSource;
}

export function ChannelAudioPlayer({url,title,fileName,channelName,duration:hint,durationText,className,source}:Props){
  const {audioState,play,pause,seek,setSpeed,getSavedPosition}=useGlobalAudio();
  const current=audioState?.url===url?audioState:null;
  const {getCachedFile,downloadWithProgress,clearFileCache}=useFileCache();
  const savedOffline=useOfflineStatus(url);
  const [saving,setSaving]=useState<number>();
  const [measured,setMeasured]=useState<{url:string;seconds:number}>();
  const [desired,setDesired]=useState(1);
  const node=useRef<HTMLDivElement>(null);
  const position=current?.currentTime ?? getSavedPosition(url);
  const duration=current?.duration || (measured?.url===url && measured.seconds) || hint || recordingLength(durationText);
  const speed=current?.playbackSpeed ?? desired;
  const name=/^voice_\d+(\.(webm|m4a|ogg|mp4))?$/i.test(fileName||title||'')?'Voice message':fileLabel(title||fileName||'Voice message');
  const isCurrent=!!current;
  const running=!!current?.isPlaying;
  useEffect(()=>{
    if(!node.current || isCurrent || duration || savedOffline===undefined)return;
    const request=new AbortController();
    let active=true,blob:string|undefined,media:HTMLAudioElement|undefined;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      observer.disconnect();
      void getCachedFile(url).then(cached=>{
        if(!active||(!cached && (!navigator.onLine || savedOffline)))return;
        media=new Audio();
        media.preload='metadata';
        const remember=()=>{
          if(active && media && Number.isFinite(media.duration) && media.duration>0)setMeasured({url,seconds:media.duration});
        };
        media.onloadedmetadata=remember;media.ondurationchange=remember;
        if(cached)blob=URL.createObjectURL(cached.blob);
        if(blob)media.src=blob;
        else void attachmentSource(url,{signal:request.signal,metadata:true}).then(src=>{if(active && media)media.src=src;}).catch(()=>{});
      });
    });
    observer.observe(node.current);
    return ()=>{active=false;request.abort();observer.disconnect();media?.removeAttribute('src');if(blob)URL.revokeObjectURL(blob);};
  },[url,isCurrent,duration,getCachedFile,savedOffline]);
  const start=(at?:number)=>{
    play(url,name,channelName,at,source?{...source,duration}:undefined,desired);
  };
  const save=async()=>{
    if(saving!==undefined || savedOffline!==false)return;
    setSaving(0);
    try{
      const file=await downloadWithProgress(url,fileName||name,setSaving);
      if(!file)throw Error('Download did not complete.');
      toast.success('Saved offline in Downloaded');
    }catch(e){toast.error(offlineSaveFeedback(e));}
    finally{setSaving(undefined);}
  };
  return <div ref={node} className={cn('w-full min-w-0 rounded-2xl bg-secondary/80 px-2.5 py-2 text-foreground',className)}>
    <div className="flex items-center gap-2">
      <Button size="icon" aria-label={running?'Pause audio':'Play audio'} className="size-10 shrink-0 rounded-full" onClick={()=>running?pause():start()}>
        {running?<Pause className="size-4 fill-current"/>:<Play className="size-4 fill-current"/>}
      </Button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold" dir="auto">{name}</p>
        <div className="flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
          <span>{audioTime(position)}</span>{duration>0?<span>/ {audioTime(duration,true)}</span>:!running && <span>· Audio</span>}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-9 min-w-10 shrink-0 rounded-full bg-card/80 px-1.5 text-xs font-semibold tabular-nums text-primary" aria-label="Playback speed and offline options">{speed}×</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {speeds.map(rate=><DropdownMenuItem key={rate} onSelect={()=>{setDesired(rate);if(current)setSpeed(rate);}}>
            {rate===1?'Normal speed':rate+'×'}{speed===rate && <Check className="ml-auto size-4 text-primary"/>}
          </DropdownMenuItem>)}
          {savedOffline && !url.startsWith('blob:') && <>
            <DropdownMenuSeparator/><DropdownMenuItem onSelect={()=>void clearFileCache(url).then(()=>toast.success('Offline copy removed')).catch(()=>toast.error('Unable to remove copy.'))}>
              <Trash2 className="mr-2 size-4"/>Remove offline copy
            </DropdownMenuItem></>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <div className="mt-1 flex items-center gap-3">
      <Slider className="h-8 min-w-0 flex-1" aria-label="Audio position" min={0} max={duration||1} step={0.1}
        value={[duration?Math.min(position,duration):0]} disabled={!duration}
        onValueChange={([value])=>{if(current)seek(value);}}
        onValueCommit={([value])=>{if(!current)start(value);}}/>
      {savedOffline ? <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary"><Check className="size-4"/>Saved offline</span> :
        !savedOffline && savedOffline!==undefined ? <button type="button" aria-label="Save audio offline" disabled={saving!==undefined} onClick={save}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-1 text-[11px] font-semibold text-primary">
          {saving===undefined?<><Download className="size-4"/>Save offline</>:<><Loader2 className="size-4 animate-spin"/>{Math.round(saving)}%</>}
        </button> : <span className="size-5 animate-pulse rounded-full bg-muted"/>}
    </div>
  </div>;
}
