import {resumeQuiz,rememberQuiz} from '@/lib/quizDraft';
import {useState,useRef} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {ArrowLeft,ArrowRight,BookOpen,Check,ChevronDown,ChevronRight,Clipboard,Copy,Eye,Link2,LockKeyhole,PenLine,Plus,Share2,Sparkles,UserRoundPlus} from 'lucide-react';
import {useNavigate} from 'react-router-dom';
import {useAuth} from '@/hooks/useAuth';
import {useFriendRequests} from '@/hooks/useFriendRequests';
import {android,ios,device} from '@/lib/android';
import {handlePageDuringCall} from '@/lib/callNavigation';
import {bank,defaults,connect,connectError,quizKey,type Quiz,type Config} from '@/lib/connect';
import {shortLink,studyLink} from '@/lib/profileLinks';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog,DialogTitle,DialogContent,DialogDescription} from '@/components/ui/dialog';
import {toast} from 'sonner';
import {useWideView} from '@/hooks/useStudyPage';
import {Pair} from './StudyPair';
import {Avatar} from './Avatar';
import {QuizQuestions} from './QuizQuestions';

type Page='home'|'edit'|'open'|'share'|'sample';
type Props={close:()=>void;profile:()=>void;requests:()=>void;interests:()=>void};
export function ConnectHub({close,profile,requests,interests}:Props){
  const wide=useWideView();
  const {user}=useAuth();
  const key=quizKey(user?.id);
  const client=useQueryClient();
  const navigate=useNavigate();
  const {pendingCount,incomingRequests,loading,error,refetch}=useFriendRequests();
  const [screen,setScreen]=useState<Page>('home');
  const [link,setLink]=useState('');
  const [draft,setDraft]=useState<Config>(defaults);
  const [version,setVersion]=useState<string>();
  const [expand,setExpand]=useState<number>();
  const [busy,setBusy]=useState(false);
  const [sample,setSample]=useState<boolean>();
  const lock=useRef(false);
  const mine=useQuery({queryKey:key,queryFn:({signal})=>connect<Quiz>('mine',{},signal),enabled:!!user,retry:1,staleTime:30000});
  const quiz=mine.data?.code?mine.data:null;
  const active=!!quiz&&Date.parse(quiz.expires)>Date.now();
  const [loadingDraft,loadingEdit]=useState(false);
  function revise(next:Config){
    setDraft(next);
    if(user)void rememberQuiz(user.id,'quiz-editor',{version,draft:next}).catch(()=>toast.error('Could not save your quiz draft.',{id:'editor-draft'}));
  }
  async function edit(){
    if(!user||loadingDraft)return;
    loadingEdit(true);
    const saved=await resumeQuiz<{version?:string;draft:Config}>(user.id,'quiz-editor').catch(()=>undefined);
    loadingEdit(false);
    setVersion(quiz?.code);
    setDraft(quiz?{items:quiz.items,cut:quiz.cut}:defaults);
    if(saved&&saved.version===quiz?.code){
      setDraft(saved.draft);toast.info('Resumed your draft on this device.');
    }
    setExpand(undefined);setScreen('edit');
  }
  async function update(off=false){
    if(lock.current)return;
    if((off||version)&&!confirm(off?'Turn off your quiz link? Existing requests and friendships stay.':'The old quiz link and unused results will expire. Continue?'))return;
    lock.current=true;setBusy(true);
    try{
      await client.cancelQueries({queryKey:key});
      const next=await connect<Quiz>(off?'off':'save',off?{previous:quiz?.code}:{...draft,previous:version});
      if(user)void rememberQuiz(user.id,'quiz-editor',null).catch(()=>{});
      client.setQueryData(key,next);setScreen(off?'home':'share');
      toast.success(off?'Quiz link turned off':'Your link is ready');
    }catch{toast.error(connectError());void mine.refetch()}
    finally{setBusy(false);lock.current=false}
  }
  async function share(copy:boolean){
    if(!quiz||Date.parse(quiz.expires)<=Date.now()){toast.error('Renew your quiz link first.');return}
    const url=shortLink('quiz',quiz.code);
    try{
      if(android){await device.shareProfile({code:quiz.code,quiz:true,copy});if(copy)toast.success('Quiz link copied')}
      else if(ios){await device.shareLink({url,copy});if(copy)toast.success('Quiz link copied')}
      else if(!copy&&navigator.share)await navigator.share({title:'Would we study well together?',url});
      else{await navigator.clipboard.writeText(url);toast.success('Quiz link copied')}
    }catch(e){if((e as Error).name!=='AbortError')toast.error('Select and copy the link manually.')}
  }
  function toggle(id:number){
    const exists=draft.items.some(x=>x.id===id);
    if(exists&&draft.items.length===3){toast.info('Keep at least three questions.');return}
    if(!exists&&draft.items.length===6){toast.info('Remove a question to add another.');return}
    const items=exists?draft.items.filter(x=>x.id!==id):[...draft.items,{id,choices:[0]}].sort((a,b)=>a.id-b.id);
    revise({items,cut:Math.min(draft.cut,items.length)});setExpand(exists?undefined:id);
  }
  function choice(id:number,i:number){
    const list=draft.items.find(x=>x.id===id)!.choices;
    const next=list.includes(i)?list.filter(n=>n!==i):[...list,i];
    if(!next.length||next.length>3){toast.info('Choose one to three acceptable answers.');return}
    revise({...draft,items:draft.items.map(x=>x.id===id?{id,choices:next}:x)});
  }
  function back(){
    if(busy)return;
    if(screen==='home')close();
    else setScreen('home');
  }
  const name={home:'Connect',edit:'Create a study quiz',share:'Your quiz link',open:'Open a link',sample:'Try the quiz'}[screen];
  const template=quiz||defaults;
  return <Dialog modal={!wide} open onOpenChange={v=>{if(!v)back()}}>
    <DialogContent className="sg-connect w-[calc(100%-1rem)] max-w-md max-h-[94dvh] overflow-hidden p-0 rounded-3xl gap-0 flex flex-col">
      <header className="flex items-center gap-2 px-5 min-h-16 pr-12">
        {screen!=='home'&&<button aria-label="Back" className="p-2 -ml-3" onClick={back}><ArrowLeft/></button>}
        <DialogTitle className="text-xl font-bold">{name}</DialogTitle>
        <DialogDescription className="sr-only">Share a profile, meet a study partner or review friend requests.</DialogDescription>
      </header>
      <div key={screen} className="space-y-3 overflow-y-auto overscroll-contain px-4 pb-5">
      {screen==='home'&&<>
        <section className="relative isolate rounded-3xl overflow-hidden p-4 bg-gradient-to-br from-[#e6dfff] to-[#b9a1ff] text-[#251b43]">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/50 px-2 py-1 text-xs font-semibold"><BookOpen size={15}/>Study quiz</span>
          <Pair/>
          <h3 className="relative my-3 text-[clamp(21px,6vw,27px)] leading-[1.04] tracking-tight font-bold">{active?<>Your quiz<br/>is ready.<br/>{quiz?.items.length} questions</>:<>Would we<br/>study well<br/>together?</>}</h3>
          <p className="relative text-[13px] mb-3">{active?quiz?.cut+' matches required · 7-day link':quiz?'Your link expired. Renew it anytime.':'Choose your questions and share a link.'}</p>
          <Button className="w-full rounded-2xl bg-[#291c50] text-white hover:bg-[#392674] h-11" disabled={mine.isLoading||mine.isPaused} onClick={()=>mine.isError?void mine.refetch():active?setScreen('share'):edit()}>{mine.isError?'Refresh quiz':mine.isPaused?'Connect to load quiz':mine.isLoading?'Checking quiz…':active?'View my quiz link':quiz?'Renew quiz':'Create my quiz'}<ArrowRight/></Button>
        </section>
        <Button className="w-full text-primary" variant="ghost" onClick={()=>{setSample(undefined);setScreen('sample')}}><Eye/>{quiz?'Try my quiz':'Try a sample quiz'}</Button>
        <div className="flex items-center justify-between"><h3 className="font-semibold">Friend requests {pendingCount||''}</h3>
          <Button variant="ghost" className="text-primary" onClick={()=>{void refetch({cancelRefetch:false});requests()}}>View all</Button></div>
        <div className="rounded-2xl bg-card border divide-y overflow-hidden">
          {error&&<button className="sg-sidebar-row" onClick={()=>void refetch()}>Requests may be out of date. Refresh</button>}
          {!error&&!pendingCount&&<p className="text-muted-foreground p-4 text-sm">{loading?'Checking requests…':'No pending requests'}</p>}
          {incomingRequests.slice(0,2).map(r=><button key={r.id} className="sg-sidebar-row w-full" onClick={requests}>
            <Avatar name={r.sender_profile?.full_name||r.sender_profile?.username||'?'} src={r.sender_profile?.avatar_url} size="md"/>
            <span className="flex-1 text-left truncate">{r.sender_profile?.full_name||r.sender_profile?.username}<small className="text-muted-foreground block">{r.quiz?'Passed your study quiz':'Friend request'}</small></span><ChevronRight size={17}/>
          </button>)}
        </div>
        <h3 className="font-semibold pt-2">Other ways to connect</h3>
        <div className="rounded-2xl bg-card border divide-y">
          <button className="sg-sidebar-row w-full" onClick={profile}><Link2/><span className="grow text-left">Share my profile<small className="text-muted-foreground block">Connect without a quiz</small></span><ChevronRight/></button>
          <button className="sg-sidebar-row w-full" onClick={()=>setScreen('open')}><Clipboard/>Open a link</button>
          <button className="sg-sidebar-row w-full" onClick={interests}><Sparkles/>My study interests</button>
        </div>
      </>}
      {screen==='edit'&&<>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">Draft on this device · 24 hours
          <Button size="sm" variant="ghost" onClick={()=>{if(user)void rememberQuiz(user.id,'quiz-editor',null).catch(()=>toast.error('Could not clear draft'));setDraft(quiz?{items:quiz.items,cut:quiz.cut}:defaults);setExpand(undefined)}}>Reset draft</Button>
        </div>
        <p className="text-sm text-muted-foreground">Choose 3 to 6 questions. Tap a question to pick the answers you’d accept.</p>
        <div className="divide-y rounded-2xl bg-card border">{bank.map(([text,...opts],id)=>{
          const item=draft.items.find(i=>i.id===id);
          return <div key={id}>
            <div className="flex items-center py-1 pr-3 gap-1">
              <button className="size-11 shrink-0 grid place-items-center text-primary" aria-label={(item?'Remove ':'Add ')+text} onClick={()=>toggle(id)}>{item?<Check size={19}/>:<Plus size={19}/>}</button>
              <button className="flex items-center min-h-12 grow text-left text-sm font-medium" aria-expanded={expand===id} onClick={()=>item?setExpand(expand===id?undefined:id):toggle(id)}>
                <span className="flex-1">{text}{item&&<small className="block text-primary">{item.choices.map(i=>opts[i]).join(' · ')}</small>}</span>{item&&<ChevronDown size={17}/>}
              </button>
            </div>
            {item&&expand===id&&<div className="flex flex-wrap p-3 gap-2">{opts.map((opt,i)=><button className="border rounded-xl px-3 text-sm min-h-11 aria-pressed:border-primary aria-pressed:text-primary aria-pressed:bg-accent" key={opt} aria-pressed={item.choices.includes(i)} onClick={()=>choice(id,i)}>{opt}</button>)}</div>}
          </div>
        })}</div>
        <h3 className="font-semibold">Minimum matches · {draft.cut} of {draft.items.length}</h3>
        <div className="flex gap-1">{draft.items.map((_,i)=><button key={i} className="rounded-xl flex-1 min-h-11 border aria-pressed:bg-primary aria-pressed:text-primary-foreground" aria-pressed={draft.cut===i+1} onClick={()=>revise({...draft,cut:i+1})}>{i+1}</button>)}</div>
        <p className="text-muted-foreground text-sm"><LockKeyhole className="inline" size={15}/> Only you see your answer key. A pass allows a request. You still choose who can chat.</p>
        <p className="text-sm text-muted-foreground">Only new contacts can take your quiz. Friends keep their existing connection.</p>
      </>}
      {screen==='share'&&quiz&&<>
        <p>Signed-in guests with this link can see your username. Only new contacts can take the quiz. It expires {new Date(quiz.expires).toLocaleString()}.</p>
        <Input readOnly className="select-text font-mono text-sm" value={shortLink('quiz',quiz.code)} aria-label="Quiz link" onClick={e=>e.currentTarget.select()} onFocus={e=>e.target.select()}/>
        <p className="text-xs text-muted-foreground">Tap the link to select it for manual copying.</p>
        <div className="flex gap-2"><Button className="flex-1" onClick={()=>share(true)}><Copy/>Copy link</Button>{(android||ios||typeof navigator.share==='function')&&<Button onClick={()=>share(false)}><Share2/>Share</Button>}</div>
        <Button className="w-full" variant="outline" onClick={edit}><PenLine/>Edit quiz</Button>
        <Button className="w-full text-destructive" variant="ghost" disabled={busy} onClick={()=>update(true)}>Turn off link</Button>
      </>}
      {screen==='open'&&<>
        <Input placeholder="Paste a profile or quiz link" aria-label="StudyGram link" value={link} onChange={e=>setLink(e.target.value)}/>
        <Button className="w-full" disabled={!link.trim()} onClick={()=>{
          const parsed=studyLink(link);
          if(!parsed)return toast.error('Paste a full StudyGram profile or quiz link.');
          if(handlePageDuringCall('/'+parsed.kind))return;
          close();navigate('/'+parsed.kind+'#'+parsed.code);
        }}>Open link</Button>
      </>}
      {screen==='sample'&&<>
        <p className="text-sm text-muted-foreground">Practice only. No answers are submitted or requests sent.</p>
        {sample===undefined?<QuizQuestions ids={template.items.map(i=>i.id)} submit={a=>setSample(template.items.filter((q,i)=>q.choices.includes(a[i])).length>=template.cut)} busy={false}/>:<>
          <h3 className="font-semibold text-xl">{sample?'Your study styles fit!':'Different study routines'}</h3>
          <Button className="w-full" onClick={edit}><UserRoundPlus/>{quiz?'Edit quiz':'Create my quiz'}</Button>
        </>}
      </>}
      </div>
      {screen==='edit'&&<footer className="shrink-0 border-t bg-background px-4 py-3">
        <Button className="w-full h-12 rounded-xl" disabled={busy} onClick={()=>update()}>{busy?'Creating link…':version?'Replace quiz link':'Create 7-day link'}<ArrowRight/></Button>
      </footer>}
    </DialogContent>
  </Dialog>
}
