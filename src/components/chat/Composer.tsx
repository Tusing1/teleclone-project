import { useLayoutEffect, useRef, type ChangeEvent } from 'react';
import { Clock3, ImagePlus, Paperclip, Send, Mic, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCallActivity } from '@/hooks/useCallActivity';
import { hasActiveCall } from '@/lib/callActivity';

interface ComposerProps {
  value:string;
  placeholder:string;
  busy:boolean;
  replying?:string;
  onChange:(s:string)=>void;
  onSend:()=>void;
  onPlan?:()=>void;
  onVoice:()=>void;
  onFile:(e:ChangeEvent<HTMLInputElement>,type:'image'|'file')=>void;
}

export function Composer({ value, placeholder, busy, replying, onChange, onSend, onPlan, onVoice, onFile }:ComposerProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const ready = value.trim().length>0;
  const inCall = useCallActivity();
  const voiceBlocked = !ready && inCall;
  const voiceHint = 'Voice messages are available after your call or lecture ends.';
  useLayoutEffect(()=>{
    const el=input.current;
    if(!el) return;
    el.style.height='auto';
    el.style.height=Math.min(132,el.scrollHeight)+'px';
  },[value]);
  useLayoutEffect(()=>{ if(replying) input.current?.focus(); },[replying]);

  return <div className="mx-auto flex max-w-3xl items-end gap-2">
    <input ref={photo} type="file" className="hidden" accept="image/*" onChange={e=>onFile(e,'image')}/>
    <input ref={file} type="file" className="hidden" onChange={e=>onFile(e,'file')}/>
    <div className="flex flex-1 min-w-0 items-end rounded-[23px] bg-secondary px-0.5 text-muted-foreground focus-within:ring-2 focus-within:ring-primary/30">
      <Button variant="ghost" size="icon" aria-label="Attach file" disabled={busy} className="size-11 shrink-0 rounded-full hover:text-primary" onClick={()=>file.current?.click()}>
        <Paperclip className="size-5"/>
      </Button>
      <textarea ref={input} rows={1} readOnly={busy} value={value} placeholder={placeholder} aria-label={placeholder}
        className="min-h-11 min-w-0 flex-1 resize-none bg-transparent py-[11px] text-base leading-[22px] text-foreground outline-none placeholder:text-muted-foreground"
        onChange={event=>onChange(event.target.value)}
        onKeyDown={event=>{
          if(event.key!=='Enter'||event.nativeEvent.isComposing||event.shiftKey) return;
          if(window.matchMedia('(pointer: coarse)').matches && !event.ctrlKey && !event.metaKey) return;
          event.preventDefault();
          if(!busy && ready) onSend();
        }}/>
      {ready && onPlan ? <Button variant="ghost" size="icon" aria-label="Schedule message" disabled={busy} onClick={onPlan} className="size-11 shrink-0 rounded-full hover:text-primary"><Clock3 className="size-5"/></Button> :
      <Button variant="ghost" size="icon" aria-label="Add photo" disabled={busy} className="size-11 shrink-0 rounded-full hover:text-primary" onClick={()=>photo.current?.click()}>
        <ImagePlus className="size-5"/>
      </Button>}
    </div>
    <Button disabled={busy || voiceBlocked} size="icon" className="size-11 shrink-0 rounded-full bg-primary text-primary-foreground shadow-sm"
      aria-label={busy?'Sending':ready?'Send message':voiceBlocked?voiceHint:'Record voice message'}
      title={voiceBlocked ? voiceHint : undefined}
      onMouseDown={event=>{if(ready) event.preventDefault();}} onClick={ready ? onSend : () => { if (!hasActiveCall()) onVoice(); }}>
      {busy?<Loader2 className="size-5 animate-spin"/>:ready?<Send className="size-5"/>:<Mic className="size-5"/>}
    </Button>
  </div>;
}
