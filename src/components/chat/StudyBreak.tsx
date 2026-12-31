import {useEffect, useState} from 'react';
import {ArrowLeft, Brain, ChevronRight, Ear, Eye, Hand, Heart, Layers, RotateCcw, ScanEye} from 'lucide-react';
import {Dialog, DialogContent, DialogDescription, DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {cn} from '@/lib/utils';
import {checkPattern, newPattern, recallDeck, roots} from '@/lib/medicalMatch';
import MedicalMatch from './MedicalMatch';

const games = [
  {name:'Medical Match', icon:Layers, hint:'Flip cards to find six anatomy pairs.', tint:'bg-violet-200 text-violet-950'},
  {name:'Root Recall', icon:Brain, hint:'Match eight word parts to their meanings.', tint:'bg-teal-200 text-teal-950'},
  {name:'Pulse Pattern', icon:ScanEye, hint:'Repeat a growing sequence of symbols.', tint:'bg-orange-200 text-orange-950'},
];

function Cards(){
  return <svg viewBox="0 0 146 114" className="w-[42%] shrink-0" aria-hidden>
    <ellipse cx="79" cy="102" rx="61" ry="6" fill="#ad91eb"/>
    <g stroke="#291d4c" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round">
      <g transform="rotate(-15 49 62)">
        <rect x="19" y="23" width="61" height="73" rx="10" fill="#8565dd"/>
        <rect x="15" y="19" width="61" height="73" rx="10" fill="#fefffd"/>
        <path d="M28 32h19M28 39h11" stroke="#a786fa"/>
        <path d="M33 57v4m23-4v4m-17 6q6 7 12 0" fill="none"/>
        <path d="M28 67h4m25 0h4" stroke="#ff898f"/>
      </g>
      <g transform="rotate(12 96 66)">
        <rect x="71" y="30" width="56" height="68" rx="10" fill="#3caf9c"/>
        <rect x="67" y="26" width="56" height="68" rx="10" fill="#8ff0d4"/>
        <path d="M75 63h10l6-14 8 27 6-13h10" fill="none"/>
      </g>
      <path d="M82 4q2 13 13 14-11 2-13 13-2-11-13-13Q80 16 82 4Zm48 9q1 7 8 8-7 1-8 8-2-7-8-8 7-1 8-8Z" fill="#ffdf71"/>
    </g>
  </svg>;
}

export default function StudyBreak({close}:{close:()=>void}){
  const [game,setGame]=useState<number|null>(null);
  const back=()=>setGame(null);
  if(game===0)return <MedicalMatch close={close} back={back}/>;
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl p-5">
      {game===null ? <>
        <div className="flex items-center justify-between gap-1 rounded-2xl bg-gradient-to-br from-violet-100 to-violet-300 p-4 text-indigo-950 mt-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest">StudyGram</p>
            <DialogTitle className="mt-2 text-2xl font-bold tracking-tight">Study games</DialogTitle>
            <DialogDescription className="mt-2 text-indigo-950">Take a quick break. Play offline.</DialogDescription>
          </div>
          <Cards/>
        </div>
        <div className="grid gap-2">
          {games.map(({name,icon:Icon,hint,tint},i)=><button key={name} onClick={()=>setGame(i)}
            className="flex items-center gap-3 rounded-2xl border p-3 text-left hover:bg-secondary">
            <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl',tint)}><Icon/></span>
            <span className="flex-1"><span className="block font-semibold">{name}</span>
              <span className="mt-1 block text-sm leading-tight text-muted-foreground">{hint}</span></span>
            <ChevronRight className="size-4 shrink-0"/>
          </button>)}
        </div>
      </> : <>
        <button onClick={back} className="flex items-center gap-1 w-fit text-sm text-primary font-medium"><ArrowLeft size={16}/>All games</button>
        <DialogTitle className="text-2xl">{games[game].name}</DialogTitle>
        {game===1?<Recall/>:<Pulse/>}
      </>}
    </DialogContent>
  </Dialog>;
}

function Recall(){
  const [round,setRound]=useState(recallDeck);
  const [at,setAt]=useState(0);
  const [picks,setPicks]=useState<number[]>([]);
  const missed=round.filter((q,i)=>i<picks.length&&picks[i]!==q.answer);
  const score=picks.length-missed.length;
  const q=round[at];
  if (!q) return <>
    <DialogDescription>Round complete</DialogDescription>
    <div className="rounded-2xl bg-primary/10 p-5 text-center">
      <p className="text-4xl font-bold text-primary">{score} / {round.length}</p>
      <p className="mt-2 font-semibold">{missed.length?'Review these pairs':'Every pair correct!'}</p>
      {missed.map(({answer})=><p key={answer} className="mt-1">{roots[answer].join(' · ')}</p>)}
    </div>
    <Button onClick={()=>{setRound(recallDeck()); setPicks([]); setAt(0);}}><RotateCcw/>Play again</Button>
  </>;
  const chosen=picks[at];
  const answered=chosen!==undefined;
  return <>
    <DialogDescription>Question {at+1} of {round.length} · {score} correct</DialogDescription>
    <div className="rounded-2xl bg-primary/10 p-5 text-center" aria-live="polite">
      {q.reverse?'Which word part means':'What does this word part mean?'}
      <p className="mt-2 text-3xl font-bold text-primary">{roots[q.answer][q.reverse?1:0]}</p>
    </div>
    <div className="grid grid-cols-2 gap-2">
      {q.options.map(i=><button key={i} disabled={answered} onClick={()=>setPicks([...picks,i])}
        className={cn('min-h-14 break-words rounded-2xl border p-2 font-semibold enabled:hover:bg-secondary',
          answered && i===q.answer && 'border-emerald-500 bg-emerald-400/20',
          chosen===i && i!==q.answer && 'border-destructive bg-destructive/10')}>
        {roots[i][q.reverse?0:1]}
      </button>)}
    </div>
    <p role="status" className="text-center text-sm">{answered?(chosen===q.answer?'Correct! ':'Review · ')+roots[q.answer].join(' means '):'Choose an answer.'}</p>
    <Button disabled={!answered} onClick={()=>setAt(at+1)}>{at===round.length-1?'See results':'Next question'}</Button>
    <p className="text-xs text-center text-muted-foreground">Source · MedlinePlus, Word Parts and What They Mean</p>
  </>;
}

const pads=[
  {label:'Eye',icon:Eye,tint:'bg-violet-200'},
  {label:'Hand',icon:Hand,tint:'bg-amber-200'},
  {label:'Ear',icon:Ear,tint:'bg-teal-200'},
  {label:'Heart',icon:Heart,tint:'bg-rose-200'},
];

function Pulse(){
  const [pattern,setPattern]=useState(newPattern);
  const [length,setLength]=useState(3);
  const [step,setStep]=useState(-1);
  const [input,setInput]=useState<number[]>([]);
  const sequence=pattern.slice(0,length);
  const result=checkPattern(sequence,input);
  const showing=step>=0 && step<length*2;
  const active=showing && step%2===0 ? sequence[step/2] : -1;
  const ready=step===-1;
  const listening=!ready && !showing && result==='more';
  useEffect(()=>{
    if(!showing)return;
    const timer=setTimeout(()=>setStep(step+1),step%2===0?840:310);
    return ()=>clearTimeout(timer);
  },[showing,step]);
  function play(size:number){setInput([]);setLength(size);setStep(0);}
  return <>
    <DialogDescription>Watch the symbols, then tap them in order. Work up to seven.</DialogDescription>
    <div className="flex justify-center gap-2" aria-hidden>{sequence.map((v,i)=><span key={i}
      className={cn('h-1.5 flex-1 rounded-full',i<input.length?(input[i]===v?'bg-primary':'bg-destructive'):'bg-secondary')}/>)}</div>
    <p className="text-center font-semibold" role="status">{ready?'Start with three symbols':showing?
      'Watch · '+(Math.floor(step/2)+1)+' / '+length+' '+(pads[active]?.label||''):
      result==='miss'?'Try again · '+sequence.map(i=>pads[i].label).join(' · '):
      result==='complete'?(length===7?'All seven in order!':'Perfect! Add one more.'):'Your turn · '+input.length+' / '+length}</p>
    <div className="grid grid-cols-2 gap-3">
      {pads.map(({icon:Icon,label,tint},i)=><button key={label} disabled={!listening}
        onClick={()=>setInput([...input,i])}
        className={cn('grid min-h-20 justify-items-center gap-1 rounded-2xl py-4 text-sm font-bold enabled:active:scale-95',
          active===i?'bg-primary text-primary-foreground ring-4 ring-primary/40':showing?'bg-secondary text-muted-foreground':[tint,'text-indigo-950'])}>
        <Icon className="size-8"/>{label}
      </button>)}
    </div>
    {result==='complete'?<Button onClick={()=>{
      if(length===7){setPattern(newPattern());play(3);}else play(length+1);
    }}>{length===7?'Play again':'Next round'}</Button>:
    <Button disabled={showing} variant={listening?'secondary':'default'} onClick={()=>play(length)}>
      {ready?'Show pattern':showing?'Watch the pattern':'Replay pattern'}
    </Button>}
  </>;
}
