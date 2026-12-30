import {quizSlot,rememberQuiz,resumeQuiz,validProgress,type AnswerDraft} from '@/lib/quizDraft';
import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useLocation,useNavigate} from 'react-router-dom';
import {useAuth} from '@/hooks/useAuth';
import {Button} from '@/components/ui/button';
import {ConnectSafety} from '@/components/chat/ConnectSafety';
import { StudyArt } from '@/components/StudyArt';
import {Pair} from '@/components/chat/StudyPair';
import {QuizQuestions} from '@/components/chat/QuizQuestions';
import {connect,connectError,requestKey,type Result} from '@/lib/connect';
import {invitationCode,validCode} from '@/lib/profileLinks';
import {toast} from 'sonner';
import {ShieldCheck,LockKeyhole} from 'lucide-react';

export default function StudyQuiz(){
  const {user,loading}=useAuth();
  const {pathname,hash}=useLocation();
  const code=invitationCode('quiz',pathname,hash);
  const nav=useNavigate();
  return <main className="h-dvh overflow-y-auto bg-background text-foreground px-4 py-12">
    <section className="mx-auto max-w-sm space-y-4">
      <h1 className="font-bold text-xl">Study quiz</h1>
      {!validCode(code)?<p>Invalid quiz link. Ask for a new one.</p>:loading?<p role="status">Checking sign-in…</p>:!user?<><p>Sign in to view this quiz. Opening it won’t send a request.</p>
        <Button onClick={()=>{sessionStorage.removeItem('pendingProfile');sessionStorage.removeItem('pendingInviteCode');sessionStorage.setItem('pendingQuiz',code);nav('/auth',{replace:true})}}>Sign in or create account</Button></>:<Guest key={user.id+code} uid={user.id} code={code}/>}
      <Button className="w-full" variant="ghost" onClick={()=>nav(user?'/':'/auth',{replace:true})}>Back to StudyGram</Button>
    </section>
  </main>;
}
function Guest({uid,code}:{uid:string;code:string}){
  const [playing,play]=useState(false);
  const [busy,work]=useState(false);
  const lock=useRef(false);
  const key=['study-guest',uid,code];
  const q=useQuery({queryKey:key,queryFn:({signal})=>connect<Result|null>('view',{code},signal),retry:1,gcTime:0});
  const client=useQueryClient();
  const nav=useNavigate();
  const [slot,setSlot]=useState('');
  const [progress,setProgress]=useState<AnswerDraft>();
  const [ready,setReady]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    void quizSlot(code).then(async id=>{
      const d=await resumeQuiz<AnswerDraft>(uid,id);
      if(active){setSlot(id);setProgress(d)}
    }).catch(()=>{if(active)setFailed(true)}).finally(()=>{if(active)setReady(true)});
    return ()=>{active=false};
  },[uid,code]);
  function remember(d?:AnswerDraft){
    setProgress(d);
    if(slot)void rememberQuiz(uid,slot,d??null).catch(()=>setFailed(true));
  }
  useEffect(()=>{
    if(!slot||!progress||!q.isSuccess)return;
    if(q.data?.state!=='ready'||!validProgress(progress,q.data.questions??[])){
      setProgress(undefined);
      void rememberQuiz(uid,slot,null).catch(()=>setFailed(true));
    }
  },[slot,uid,q.isSuccess,q.data,progress]);
  async function submit(op:'score'|'send',answers?:number[]){
    if(lock.current)return;
    lock.current=true;work(true);
    try{
      await client.cancelQueries({queryKey:key});
      const data=await connect<Result|null>(op,{code,answers});
      await client.cancelQueries({queryKey:key});
      client.setQueryData(key,data);
      if(op==='send')void client.invalidateQueries({queryKey:requestKey(uid)});
    }catch{toast.error(connectError());void q.refetch()}
    finally{lock.current=false;work(false)}
  }
  if(q.isError||q.isPaused)return <Button variant="outline" onClick={()=>void q.refetch()}>{navigator.onLine?'Refresh quiz':'Offline · Check again'}</Button>;
  if(q.isLoading||!ready)return <p role="status">Checking link…</p>;
  const data=q.data;
  if(!data)return <p>This quiz is unavailable. Ask for a new link.</p>;
  const {state}=data;
  const draft=progress&&validProgress(progress,data.questions??[])?progress:undefined;
  const home=(connect:string)=>nav('/',{state:{connect},replace:true});
  if(state==='self')return <><p>This is your quiz. Try it privately in Connect.</p><Button onClick={()=>home('hub')}>Open Connect</Button></>;
  return <>
    <p className="text-muted-foreground text-sm break-all">From @{data.username}</p>
    {state==='ready'&&<p className="text-xs text-muted-foreground">{failed?'Progress could not be saved on this device.':'Unfinished answers stay on this device for up to 24 hours. Reopen this link to continue.'}</p>}
    {state==='ready'&&(playing?<QuizQuestions resume={draft} onProgress={remember} ids={data.questions!} submit={answers=>submit('score',answers)} busy={busy}/>:<>
      <div className="relative isolate bg-gradient-to-br from-[#e6dfff] to-[#b9a1ff] text-[#251b43] p-5 rounded-3xl min-h-40 grid items-center"><Pair/><h2 className="text-2xl font-bold leading-tight">Would we<br/>study well<br/>together?</h2></div>
      <p>{data.questions?.length} questions · One try every 24 hours. The creator won’t see your individual answers. A pass lets you ask to connect.</p>
      <Button className="w-full rounded-xl h-12" onClick={()=>play(true)}>{draft?'Resume at question '+(draft.step+1):'Start quiz'}</Button>
      {draft&&<Button variant="ghost" onClick={()=>{remember();play(true)}}>Start over</Button>}</>)}
    {state==='pass'&&<><StudyArt scene="clear" className="max-h-[23dvh]"/><h2 className="text-2xl font-semibold">Your study styles fit!</h2><p>Send your name, username, photo and passing result? You can chat once your request is accepted.</p>
      <Button disabled={busy} className="w-full" onClick={()=>submit('send')}>Send friend request</Button></>}
    {state==='miss'&&<><h2 className="text-xl font-semibold">Different study routines</h2><p>The creator won’t be notified. You can try again after 24 hours if the link is still active.</p><Button onClick={()=>home('hub')}>Create my own quiz</Button></>}
    {state==='pending'&&<p><ShieldCheck className="inline"/> Request sent. You can chat when they accept.</p>}
    {state==='incoming'&&<Button onClick={()=>home('requests')}>Review their request</Button>}
    {state==='accepted'&&<div className="text-center space-y-3">
      <StudyArt scene="clear" className="w-40 max-h-[26dvh]"/>
      <h2 className="text-xl font-bold">You’re already connected</h2>
      <p className="text-sm text-muted-foreground">This quiz is for new connections. You can already chat with @{data.username}.</p>
      <Button className="w-full min-h-11" onClick={()=>home('contacts')}>Open contacts</Button>
    </div>}
    {['ready','pass','miss'].includes(state)&&<p className="text-sm text-muted-foreground"><LockKeyhole className="inline" size={15}/> Your answers are checked privately. StudyGram keeps the result and attempt time.</p>}
    <ConnectSafety source="quiz" token={code} onBlocked={()=>nav('/',{replace:true})}/>
  </>;
}
