import {useState,useEffect} from 'react';
import {BookOpenCheck,Check,RotateCcw} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {cn} from '@/lib/utils';
import {cardText,deal,isPair,roots} from '@/lib/medicalMatch';

export default function MedicalMatch({close,back}:{close:()=>void;back?:()=>void}){
  const [cards,setCards]=useState(deal);
  const [open,setOpen]=useState<number[]>([]);
  const [matched,setMatched]=useState<number[]>([]);
  const [turns,setTurns]=useState(0);
  const complete=matched.length===cards.length;
  useEffect(()=>{
    if(open.length!==2)return;
    const timer=setTimeout(()=>setOpen([]),1550);
    return ()=>clearTimeout(timer);
  },[open]);
  function flip(card:number){
    if(matched.includes(card)||open.includes(card)||open.length===2)return;
    if(!open.length){setOpen([card]);return}
    setTurns(n=>n+1);
    if(isPair(open[0],card)){setMatched([...matched,open[0],card]);setOpen([])}
    else setOpen([open[0],card]);
  }
  function restart(){setCards(deal());setOpen([]);setTurns(0);setMatched([])}
  return <Dialog open onOpenChange={v=>{if(!v)close()}}>
    <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl p-5">
      <div className="flex items-center gap-2 text-primary text-sm font-semibold"><BookOpenCheck size={18}/>{back ? <button onClick={back}>All games</button> : "Study break"} · Anatomy</div>
      <DialogTitle className="text-2xl tracking-tight">Medical Match</DialogTitle>
      <DialogDescription>Flip two cards. Match each word part with its meaning, like osteo– and bone.</DialogDescription>
      <div className="flex justify-between text-sm font-medium"><span>{matched.length/2} of 6 pairs</span><span>{turns} {turns === 1 ? 'turn' : 'turns'}</span></div>
      <div className="flex gap-1" aria-hidden>{[0,1,2,3,4,5].map(i=><span key={i} className={cn('h-1 flex-1 rounded-full',i<matched.length/2?'bg-primary':'bg-secondary')}/>)}</div>
      <div className="grid grid-cols-3 gap-2">
        {cards.map((card,i)=>{
          const done=matched.includes(card),visible=done||open.includes(card);
          return <button key={card} disabled={done} type="button" onClick={()=>flip(card)}
            aria-label={'Card '+(i+1)+(visible?', '+cardText(card):', face down')+(done?', matched':'')}
            className={cn('relative min-h-16 rounded-2xl border px-1 py-3 text-xs font-bold [overflow-wrap:anywhere] sm:text-sm',
              done?'border-emerald-500/20 bg-emerald-400/15 text-emerald-800 dark:text-emerald-200':
              visible?'bg-primary text-primary-foreground':'border-primary/15 bg-primary/10 text-primary hover:bg-primary/20')}>
            {done && <Check className="absolute right-1.5 top-1.5 size-3"/>}
            {visible?cardText(card):<span className="text-xl">?</span>}
          </button>
        })}
      </div>
      <div role="status" className="text-sm text-center font-medium">{complete?'All six matched in '+turns+' turns!':
        open.length===2?'Try again · '+open.map(cardText).join(' / '):
        open.length===1?'Find the match for '+cardText(open[0]):
        matched.length?'Correct! '+roots[Math.floor(matched[matched.length-1]/2)].join(' means '):'Pick any card to begin.'}</div>
      <Button variant={complete?'default':'secondary'} onClick={restart}><RotateCcw/>{complete?'Play again':'Shuffle and restart'}</Button>
      <p className="text-xs text-center text-muted-foreground">Source · MedlinePlus, Word Parts and What They Mean</p>
    </DialogContent>
  </Dialog>
}
