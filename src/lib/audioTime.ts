export function recordingLength(text?:string|null){
  const m=/^🎤 Voice message \((\d+):([0-5]\d)\)$/.exec(text?.trim().replace(/^(?:📤 Forwarded:\r?\n)+/u,'')||'');
  return m ? Number(m[1])*60+Number(m[2]) : 0;
}
export function audioTime(seconds:number, total=false){
  if(!Number.isFinite(seconds) || seconds<0 || (total && seconds===0))return '–:––';
  const t=total?Math.max(1,Math.floor(seconds)):Math.floor(seconds);
  const pad=(v:number)=>String(v).padStart(2,'0');
  return (t>=3600?Math.floor(t/3600)+':'+pad(Math.floor(t/60)%60):Math.floor(t/60))+':'+pad(t%60);
}
export const speeds=[0.75,1,1.25,1.5,1.75,2];
