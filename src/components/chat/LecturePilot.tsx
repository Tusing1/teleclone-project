import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Content as LecturePanel, Portal as LecturePortal } from '@radix-ui/react-dialog';
import { ChevronDown, Mic, MicOff, Radio, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { android, device } from '@/lib/android';
import { useReaderSlot } from '@/lib/readerSlot';
import { checkLecture, LectureSession, type LectureState, type PilotStatus } from '@/lib/lecture';
import { RemoteAudioPlayer } from './RemoteAudioPlayer';

interface Props { room: string; name: string; uid: string; onClose: () => void }

export default function LecturePilot({ room, uid, name, onClose }: Props) {
  const [status,setStatus] = useState<PilotStatus>();
  const [failed,setFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [state,setState] = useState<LectureState>();
  const [small,setSmall] = useState(false);
  const [text,setText] = useState('');
  const [confirm,setConfirm] = useState(false);
  const session = useRef<LectureSession>();
  const openButton = useRef<HTMLButtonElement>(null);
  const loadingStatus = useRef(false);
  const reader = useReaderSlot();
  const connected = !!state;
  const host = !!state && state.seat === state.teacher;
  const invited = state?.people.find(p=>p.seat===state.seat)?.invited;
  const refresh = useCallback(() => {
    if (loadingStatus.current) return;
    loadingStatus.current = true;
    setFailed(false);
    setStatus(undefined);
    void checkLecture(uid,room).then(setStatus).catch(()=>setFailed(true)).finally(()=>{
      loadingStatus.current = false;
    });
  },[uid,room]);
  useEffect(() => {
    refresh();
    return () => session.current?.close(undefined,true);
  },[refresh]);
  useEffect(() => {
    if (!connected) return;
    const minimize = (event:Event) => {
      if (!confirm && small) return;
      event.preventDefault();
      if (confirm) setConfirm(false);
      else setSmall(true);
    };
    if (small) document.body.classList.add('session-minimized');
    window.addEventListener('studygram-minimize', minimize);
    const sub = android && device.addListener('callControl',e => {
      if (e.action === 'mute') session.current?.toggle(true);
      if (e.action === 'leave') session.current?.close();
    });
    return () => {
      if (sub) void sub.then(h=>h.remove());
      document.body.classList.remove('session-minimized');
      window.removeEventListener('studygram-minimize',minimize);
    };
  },[small,confirm,connected]);

  const enter = async (asHost:boolean) => {
    if (busy || session.current) return;
    setBusy(true);
    const next = new LectureSession(uid, room, setState, message=>{
      if (message) toast(message);
      onClose();
    }, message=>toast(message));
    session.current = next;
    try { await next.enter(asHost); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not connect.'); onClose(); }
    finally { setBusy(false); }
  };

  if (!state) return <Dialog open onOpenChange={open=>{ if (!open) onClose(); }}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Radio className="size-5 text-primary"/>Lecture pilot</DialogTitle>
        <DialogDescription className="break-words">{name}</DialogDescription>
      </DialogHeader>
      {busy ? <p role="status">Connecting audio…</p> : !status ?
        (failed ? <p role="alert">Couldn’t check this lecture. Your regular calls still work separately.</p> : <p role="status">Checking for a lecture…</p>) :
        <>
          <p className="text-sm font-medium">{status.live ? 'A lecture is live' : 'No lecture is live here'}</p>
          <p className="text-sm text-muted-foreground">Private pilot · {status.limit} people · {status.minutes} minutes. Cloudflare relays lecture audio. Participants see your username and questions. Questions clear when the lecture ends. No built-in recording.</p>
          {status.live ? <>
            <p className="text-sm">You’ll listen without a microphone. Only accept a speaking invitation when you’re ready to be heard.</p>
            <Button onClick={()=>void enter(false)}>Join as listener</Button>
          </> : status.host && status.available ? <>
            <p className="text-sm">Your mic starts on. Tell members to open this menu to join. No group alert is sent. Up to four starts per day.</p>
            <Button onClick={()=>void enter(true)}>Start pilot with mic on</Button>
          </> : <p className="text-sm">Ask the host to start a pilot, then check again.</p>}
        </>}
      {!busy && (failed || (status && !status.live)) && <Button variant="outline" onClick={refresh}>Check again</Button>}
    </DialogContent>
  </Dialog>;

  const mic = state.microphone && <Button size="icon" className="rounded-full bg-white/10 text-white hover:bg-white/20"
    aria-label={state.muted ? 'Unmute' : 'Mute'} onClick={()=>session.current?.toggle()}>{state.muted ? <MicOff/> : <Mic/>}</Button>;
  const leave = <Button variant="destructive" className="rounded-full" onClick={()=>host ? setConfirm(true) : session.current?.close()}>
    {host ? 'End' : 'Leave'}</Button>;
  const mini = <div className="flex w-full items-center gap-2">
    <Button ref={openButton} variant="ghost" className="min-w-0 flex-1 justify-start truncate" onClick={()=>setSmall(false)}>
      <Radio className="mr-1 size-4 shrink-0 text-emerald-400"/>{state.microphone ? state.muted ? 'Mic off' : 'Mic on' : invited ? 'Invited to speak' : 'Listening'} · Open
    </Button>
    {mic}{leave}
  </div>;
  return <>
    <div className="fixed bottom-20 left-4 z-[60] pointer-events-auto">
      {Array.from(state.streams, ([seat,stream])=><RemoteAudioPlayer key={seat} stream={stream}/>)}
    </div>
    {/* Keep the toolbar in the reader to preserve page geometry. The expanded
        panel is a second modal above it. Never move or remount the audio elements. */}
    {reader ? createPortal(<div className="bg-slate-950 p-2 text-white">{mini}</div>, reader) :
      small && <section className="sg-call-shell sg-call-mini" aria-label="Lecture controls">
        <header className="sg-call-header">{mini}</header>
      </section>}
    <Dialog open={!small} onOpenChange={open=>{ if (!open) setSmall(true); }}>
      <LecturePortal>
        <LecturePanel className="sg-call-shell sg-lecture-panel" aria-describedby={undefined}
          onCloseAutoFocus={event=>{
            event.preventDefault();
            openButton.current?.focus({preventScroll:true});
          }}>
          <header className="sg-call-header">
            <button aria-label="Minimize lecture" className="sg-call-icon shrink-0" onClick={()=>setSmall(true)}><ChevronDown/></button>
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-base font-semibold">{name}</DialogTitle>
              <p className="text-xs text-white/75">Pilot · {state.total ?? state.people.length} here · Ends {new Date(state.until).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</p>
            </div>
            {mic}{leave}
          </header>
          <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto p-4">
            {invited && !state.microphone && <div className="mb-4 rounded-2xl bg-white/10 p-4">
              <p className="mb-3 text-sm">You’re invited to speak. You can keep listening without turning on your mic.</p>
              <Button onClick={()=>void session.current?.action('speak')}>Turn on microphone</Button>
            </div>}
            {state.people.map(p=><div key={p.seat} className="flex min-h-12 items-center gap-3 border-b border-white/10 py-2 text-sm">
              {p.track ? <Radio className="size-4 shrink-0 text-emerald-400"/> : <MicOff className="size-4 shrink-0 text-white/60"/>}
              <span className="flex-1 truncate">{p.name}{p.seat===state.seat ? ' (you)' : ''}</span>
              <span className="text-xs text-white/70">{p.seat===state.teacher?'Teacher':p.track?'Speaker':p.invited?'Invited':'Listener'}</span>
              {host && p.seat!==state.seat && <Button size="sm" className="rounded-full bg-white/10 text-white hover:bg-white/20"
                onClick={()=>void session.current?.action(p.invited?'demote':'invite',p.seat)}>{p.invited?'Revoke':'Invite'}</Button>}
            </div>)}
            <h3 className="mb-2 mt-6 font-semibold">Class questions</h3>
            <p className="text-xs text-white/70">Everyone here can read the last 25 posts.</p>
            <div aria-live="polite">
              {state.questions.slice().reverse().map(q=><div className="mt-3 rounded-2xl bg-white/10 px-4 py-3" key={q.id}>
                {host && <button className="float-right p-2" aria-label="Remove question" onClick={()=>void session.current?.action('remove',q.id)}><X size={18}/></button>}
                <div className="text-xs text-violet-200">{q.name}</div><p className="break-words text-sm">{q.text}</p>
              </div>)}
            </div>
          </div>
          <form className="safe-bottom mx-auto flex w-full max-w-xl items-center gap-2 p-4" onSubmit={e=>{
            e.preventDefault();
            if (!text.trim()) return;
            const draft = text;
            setText('');
            void session.current?.action('ask',draft).then(ok => {
              if (!ok) setText(current => current || draft);
            });
          }}>
            <input className="h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-base placeholder:text-white/70" maxLength={300}
              aria-label="Class question" value={text} onChange={e=>setText(e.target.value)} placeholder={host?'Reply to the class':'Ask a question'}/>
            <Button type="submit" disabled={!text.trim()} aria-label="Send to class" className="size-11 rounded-full"><Send/></Button>
          </form>
        </LecturePanel>
      </LecturePortal>
    </Dialog>
    <Dialog open={confirm} onOpenChange={setConfirm}><DialogContent>
      <DialogHeader><DialogTitle>End lecture for everyone?</DialogTitle>
        <DialogDescription>Audio stops and the class questions are cleared.</DialogDescription></DialogHeader>
      <Button variant="destructive" onClick={()=>session.current?.close()}>End lecture</Button>
      <Button variant="outline" onClick={()=>setConfirm(false)}>Keep teaching</Button>
    </DialogContent></Dialog>
  </>;
}
