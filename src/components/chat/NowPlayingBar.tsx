import {useState} from 'react';
import {AudioLines,Check,Download,Pause,Play,RotateCcw,RotateCw,MessagesSquare,X} from 'lucide-react';
import {useGlobalAudio,type AudioSource} from '@/hooks/useGlobalAudio';
import {audioTime,speeds} from '@/lib/audioTime';
import {useOfflineStatus} from '@/hooks/useOfflineStatus';
import {useFileCache} from '@/hooks/useFileCache';
import {Button} from '@/components/ui/button';
import {Dialog,DialogTitle,DialogContent} from '@/components/ui/dialog';
import {Slider} from '@/components/ui/slider';
import {toast} from 'sonner';

export function NowPlayingBar({onOpenSource}:{onOpenSource:(source:AudioSource)=>void}){
  const {audioState,pause,resume,stop,seek,setSpeed}=useGlobalAudio();
  const [expanded,expand]=useState(false);
  const [pending,setPending]=useState(false);
  const saved=useOfflineStatus(audioState?.url||'');
  const {saveOffline}=useFileCache();
  if(!audioState)return null;
  const {url,title='Audio',duration,currentTime,isPlaying,source,playbackSpeed}=audioState;
  const label=source?.label || audioState.channelName || 'Audio player';
  const time=audioTime(currentTime)+(duration?' / '+audioTime(duration,true):'');
  const toggle=isPlaying?pause:resume;
  const Icon=isPlaying?Pause:Play;
  const save=async()=>{
    setPending(true);
    try{
      const ext=url.split('?')[0].match(/\.(webm|ogg|opus|m4a|mp3|wav|aac)$/i)?.[0]||'.webm';
      await saveOffline(url,title.toLowerCase().endsWith(ext.toLowerCase())?title:title+ext);
      toast.success('Audio saved in Downloaded');
    }catch{toast.error('Could not save audio. Check your connection and storage.');}
    finally{setPending(false);}
  };
  return <>
    <div className="mx-3 mb-2 flex items-center gap-1 rounded-2xl border border-primary/15 bg-card p-1.5 shadow-sm" aria-label="Now playing">
      <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-full bg-primary/10 text-primary" aria-label={isPlaying?'Pause audio':'Resume audio'} onClick={toggle}><Icon className="size-4 fill-current"/></Button>
      <button type="button" onClick={()=>expand(true)} className="min-w-0 flex-1 px-1.5 text-left" aria-label="Open player controls">
        <p className="truncate text-[13px] font-semibold">{title}</p>
        <p className="truncate text-[11px] tabular-nums text-muted-foreground">{time} · {label}</p>
      </button>
      <Button variant="ghost" size="icon" className="size-10 rounded-full" aria-label="Close audio player" onClick={()=>{expand(false);stop();}}><X size={17}/></Button>
    </div>
    <Dialog open={expanded} onOpenChange={expand}>
      <DialogContent aria-describedby={undefined} className="max-w-sm gap-5 rounded-3xl px-5 pb-5 pt-6">
        <div className="pr-9">
          <p className="mb-1 flex items-center gap-2 truncate text-xs font-medium text-primary"><AudioLines size={17}/><span className="truncate">{label}</span></p>
          <DialogTitle className="line-clamp-2 break-words text-base leading-snug">{title}</DialogTitle>
        </div>
        <div>
          <Slider aria-label="Seek audio" className="h-7" value={[duration?Math.min(currentTime,duration):0]} max={duration||1} step={0.1} disabled={!duration} onValueChange={([v])=>seek(v)}/>
          <div className="flex justify-between text-xs tabular-nums text-muted-foreground"><span>{audioTime(currentTime)}</span><span>{duration?audioTime(duration,true):'Length unavailable'}</span></div>
        </div>
        <div className="flex items-center justify-evenly">
          <Button variant="ghost" aria-label="Back 15 seconds" onClick={()=>seek(currentTime-15)}><RotateCcw size={19}/>15</Button>
          <Button size="icon" className="size-14 rounded-full" aria-label={isPlaying?'Pause':'Resume'} onClick={toggle}><Icon className="size-6 fill-current"/></Button>
          <Button variant="ghost" aria-label="Forward 15 seconds" onClick={()=>seek(currentTime+15)}>15<RotateCw size={19}/></Button>
        </div>
        <div aria-label="Playback speed" className="grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1">
          {speeds.map(rate=><Button size="sm" className="rounded-xl" key={rate} variant={playbackSpeed===rate?'default':'ghost'} aria-pressed={playbackSpeed===rate} onClick={()=>setSpeed(rate)}>{rate}×</Button>)}
        </div>
        <div className="border-t pt-2">
          {source && <Button className="w-full justify-start" variant="ghost" onClick={()=>{expand(false);if(audioState.source)onOpenSource(audioState.source);}}><MessagesSquare size={17}/>Open conversation</Button>}
          {saved?<p className="flex items-center gap-2 px-4 py-3 text-sm font-medium text-primary"><Check size={17}/>Saved offline</p>:
            saved===false && <Button className="w-full justify-start" variant="ghost" disabled={pending} onClick={save}><Download size={17}/>{pending?'Saving…':'Save offline'}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
