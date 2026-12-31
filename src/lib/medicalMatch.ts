// MedlinePlus, Appendix A. Word parts only, no diagnostic or treatment advice.
export const roots=[
  ['arthro–','Joint'],['dermato–','Skin'],['hepato–','Liver'],['nephro–','Kidney'],
  ['neur–','Nerve'],['ophthalmo–','Eye'],['osteo–','Bone'],['rhino–','Nose'],
] as const;
function shuffle<T>(items:T[]){
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}
export function deal(){
  return shuffle(shuffle(roots.map((_,i)=>i)).slice(0,6).flatMap(i=>[i*2,i*2+1]));
}
export function cardText(card:number){return roots[Math.floor(card/2)][card%2]}
export function isPair(a:number,b:number){return a!==b && Math.floor(a/2)===Math.floor(b/2)}
