import type {Box} from '@/hooks/usePdfNotes';

export type StudyCard = {
  id: string;
  question: string;
  answer: string;
  highlight?: Box;
  interval: number;
  due: number;
};
export type PageCard = StudyCard & {page: number};

export function deckFrom(pages:Record<number,{cards?:StudyCard[]}>):PageCard[] {
  return Object.entries(pages).flatMap(([page,notes])=>
    (notes.cards || []).map(card=>({...card,page:Number(page)}))
  ).sort((a,b)=>a.due-b.due || a.page-b.page);
}

export function gradeCard(card:StudyCard, known:boolean, now=Date.now()):StudyCard {
  if(!known)return {...card,interval:0,due:now};
  if(card.due>now)return card; // Early practice must not postpone a scheduled review.
  const interval=card.interval ? Math.min(30,card.interval*2) : 1;
  return {...card,interval,due:now + interval * 86400000};
}

// Draw the selected area from the open PDF. Never store a screenshot or a second file.
export function cropArea(box:Box, width:number, height:number) {
  const x=Math.max(0,box.x-0.6), y=Math.max(0,box.y-0.45);
  const w=(Math.min(100,box.x+box.w+0.6)-x)*width/100;
  const h=(Math.min(100,box.y+box.h+0.45)-y)*height/100;
  if(!Number.isFinite(w+h) || w<=0 || h<=0)throw Error('Invalid highlight');
  const scale=Math.min(3,1200/w,1000/h);
  return {scale, width:Math.ceil(w*scale), height:Math.ceil(h*scale),
    dx:-x/100*width*scale, dy:-y/100*height*scale};
}

export function pickSourcePage(current:number, recent:number|undefined,
  pages:Record<number,{boxes?:Box[]}>, visible:(page:number)=>boolean){
  if(recent && pages[recent]?.boxes?.length && visible(recent))return recent;
  if(pages[current]?.boxes?.length)return current;
  return Object.keys(pages).map(Number).find(n=>pages[n]?.boxes?.length && visible(n)) ?? current;
}
