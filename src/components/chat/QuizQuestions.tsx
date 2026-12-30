import type {AnswerDraft} from '@/lib/quizDraft';
import {useState} from 'react';
import {Check,ArrowRight} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {bank} from '@/lib/connect';

export function QuizQuestions({ids,submit,busy,resume,onProgress}:{resume?:AnswerDraft;onProgress?:(d:AnswerDraft)=>void;ids:number[];submit:(answers:number[])=>void;busy:boolean}){
  const [step,setStep]=useState(resume?.step??0);
  const [answers,set]=useState<number[]>(resume?.answers??[]);
  function move(n:number){setStep(n);onProgress?.({ids,answers,step:n});}
  const [title,...options]=bank[ids[step]];
  const last=step===ids.length-1;
  return <div className="space-y-4">
    <div className="flex gap-1.5">{ids.map((id,i)=><i key={id} className={'h-1.5 flex-1 rounded-full '+(i<=step?'bg-primary':'bg-muted')}/>)}</div>
    <p className="text-sm font-medium text-primary">Question {step+1} of {ids.length}</p>
    <h2 aria-live="polite" className="text-2xl font-bold tracking-tight">{title}</h2>
    <div className="space-y-2">{options.map((text,i)=><button disabled={busy} key={text} className="rounded-2xl border w-full text-left p-4 flex items-center gap-3 font-medium bg-card aria-pressed:text-primary aria-pressed:border-primary aria-pressed:bg-accent" aria-pressed={answers[step]===i} onClick={()=>{const next=answers.slice();next[step]=i;set(next);onProgress?.({ids,answers:next,step})}}>
      <span className="border border-current size-5 rounded-full grid place-items-center">{answers[step]===i&&<Check size={15}/>}</span>{text}</button>)}</div>
    <div className="flex gap-2">{step>0&&<Button disabled={busy} variant="outline" className="min-h-12" onClick={()=>move(step-1)}>Back</Button>}
      <Button className="flex-1 min-h-12 rounded-2xl" disabled={busy||answers[step]===undefined} onClick={()=>last?submit(answers):move(step+1)}>{busy?'Checking…':last?'See result':'Next'}<ArrowRight/></Button>
    </div>
  </div>;
}
