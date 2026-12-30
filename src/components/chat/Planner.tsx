import {useEffect,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {toast} from 'sonner';
import {Clock3,AlarmClock,Send,Trash2} from 'lucide-react';
import {useAuth} from '@/hooks/useAuth';
import {dispatch,jobs,JOBS,manage,schedule,type Job} from '@/lib/outbox';
import {nativeDevice,device} from '@/lib/android';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';

export function useJobs(owner?:string){
  const [all,set]=useState<Job[]>([]);
  useEffect(()=>{
    if(!owner)return;
    let version=0;
    const load=()=>{const id=++version;void jobs(owner).then(list=>{if(version===id)set(list);}).catch(()=>{});};
    load();window.addEventListener(JOBS,load);
    return ()=>{version++;window.removeEventListener(JOBS,load);};
  },[owner]);
  return all.filter(j=>j.owner===owner);
}
export function OutboxRunner(){
  const {user}=useAuth();
  const owner=user?.id;
  const client=useQueryClient();
  useEffect(()=>{
    if(!owner)return;
    let active=true,running=false;
    let rerun=false,reconnected=false;
    const tick=async(event?:Event)=>{
      if(!active||document.hidden)return;
      if(event?.type==='online')reconnected=true;
      if(running){rerun=true;return;}
      const force=reconnected;
      reconnected=false;
      running=true;
      try{
        await dispatch(owner,()=>active,j=>{
          if(j.kind==='reminder')toast(j.text,{duration:15000});
          else {
            void client.invalidateQueries({queryKey:['messages',owner,j.chat]});
            void client.invalidateQueries({queryKey:['conversations',owner]});
            toast.success('Outbox message sent',{id:'studygram-outbox-sent'});
          }
        },force);
      }catch{ /* Private storage may be unavailable. Never fall back to plaintext. */ }
      finally{running=false;if(rerun && active){rerun=false;void tick();}}
    };
    if(nativeDevice)void jobs(owner).then(list=>{
      for(const item of list){
        if(active && item.kind==='reminder' && item.time>Date.now()){
          void device.reminder({owner,id:item.id,time:item.time}).catch(()=>{});
        }
      }
    }).catch(()=>{});
    const events=['online','focus',JOBS];
    for(const e of events)window.addEventListener(e,tick);
    document.addEventListener('visibilitychange',tick);
    const timer=setInterval(tick,15000);
    void tick();
    return ()=>{active=false;clearInterval(timer);for(const e of events)window.removeEventListener(e,tick);document.removeEventListener('visibilitychange',tick);};
  },[owner,client]);
  return null;
}
function nextHour(){
  const d=new Date(Date.now()+3600000);
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
export function Agenda({chat}:{chat?:string}){
  const {user}=useAuth();
  const list=useJobs(user?.id).filter(j=>!chat || chat===j.chat);
  const [text,setText]=useState('');
  const [at,setAt]=useState(nextHour);
  const [busy,setBusy]=useState(false);
  async function add(){
    const time=new Date(at).getTime();
    if(!text.trim() || !user || !at || !(time>Date.now()))return toast.error('Add a reminder and choose a future time.');
    setBusy(true);
    try{
      const alarm=await schedule({owner:user.id,chat:chat||'personal',kind:'reminder',text:text.trim(),label:'Study reminder',time});
      setText('');
      toast.success(alarm?'Reminder saved':'Saved in StudyGram. Enable notifications for background reminders.');
    }catch{toast.error('Could not save this reminder.');}finally{setBusy(false);}
  }
  return <section className="space-y-3">
    <h3 className="flex items-center gap-2 font-semibold"><AlarmClock size={17}/>Study reminder</h3>
    <input className="sg-field" placeholder="What do you want to study?" aria-label="Reminder" maxLength={240} value={text} onChange={e=>setText(e.target.value)}/>
    <input type="datetime-local" aria-label="Reminder time" className="sg-field" value={at} onChange={e=>setAt(e.target.value)}/>
    <Button className="w-full" disabled={busy||!text.trim()} onClick={add}>Add reminder</Button>
    <p className="text-xs text-muted-foreground">{nativeDevice?'Allow notifications for study reminders. Battery saving may delay alerts.':'Reminders appear while this tab is open.'} Messages send on this device when StudyGram is open and online. Signing out clears drafts and pending items.</p>
    <h3 className="border-t pt-4 font-semibold">Pending · {list.length}</h3>
    {list.map(j=><div key={j.id} className="rounded-2xl bg-secondary p-3 text-sm">
      <div className="flex items-center gap-2 text-primary">{j.kind==='text'?<Send size={16}/>:<AlarmClock size={16}/>}<strong className="truncate">{j.label}</strong>
        <button className="ml-auto p-2 text-muted-foreground" aria-label="Cancel pending item" onClick={()=>void manage(j,'cancel').catch(()=>toast.error('Unable to cancel.'))}><Trash2 size={17}/></button></div>
      <p className="line-clamp-3 break-words whitespace-pre-wrap">{j.text}</p>
      <time className="text-xs text-muted-foreground">{new Date(j.time).toLocaleString()}</time>
      {j.kind==='text'&&!j.failed&&j.time<=Date.now()&&<div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><Clock3 size={13}/>Waiting to send
        {!!j.attempts&&<button className="ml-auto text-primary" onClick={()=>void manage(j,'retry').catch(()=>toast.error('Unable to retry.'))}>Retry now</button>}</div>}
      {j.failed && <p className="mt-2 text-destructive">{j.failed} <button className="underline" onClick={()=>void manage(j,'retry')}>{j.failed.startsWith('Confirm')?'Confirm send':'Retry'}</button></p>}
    </div>)}
  </section>;
}
export function ChatPlanner({chat,open,close,onPlan}:{chat:string;open:boolean;close:()=>void;onPlan?:(time:number)=>Promise<boolean>}){
  const {user}=useAuth();
  const pending=useJobs(user?.id).filter(j=>j.chat===chat);
  const [time,setTime]=useState(nextHour);
  const [busy,setBusy]=useState(false);
  const [show,toggle]=useState(false);
  const dismiss=()=>{toggle(false);close();};
  return <>
    {pending.length>0 && <button className="flex w-full items-center justify-center gap-1.5 bg-accent p-2 text-xs font-medium" onClick={()=>toggle(true)}><Clock3 size={15}/>{pending.some(j=>j.failed)?'Review unsent messages':pending.length+' pending · View outbox'}</button>}
    <Dialog open={open||show} onOpenChange={v=>{if(!v)dismiss();}}><DialogContent className="max-h-[88dvh] overflow-y-auto rounded-2xl sm:max-w-md">
      <DialogTitle>Planner and outbox</DialogTitle>
      <DialogDescription>For this chat on this device</DialogDescription>
      {onPlan && <div className="space-y-3 rounded-xl bg-secondary p-3">
        <h3 className="text-sm font-semibold">Schedule the current draft</h3>
        <input className="sg-field" aria-label="Send at" type="datetime-local" value={time} onChange={e=>setTime(e.target.value)}/>
        <Button className="w-full" disabled={busy} onClick={async()=>{
          const due=new Date(time).getTime();
          if(!(due>Date.now()))return toast.error('Choose a future time.');
          setBusy(true);
          try{if(await onPlan(due))dismiss();}finally{setBusy(false);}
        }}>Schedule message</Button>
      </div>}
      <Agenda chat={chat}/>
    </DialogContent></Dialog>
  </>;
}
