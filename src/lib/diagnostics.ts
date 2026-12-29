import { Capacitor,registerPlugin } from '@capacitor/core';

// Device-level opt in. Only enums ever reach storage or the network.
export const issueLabels={
  startup:'Startup interrupted',render:'Screen failed to open',script:'App error',promise:'Background task error',
  'android-crash':'Android crash','native-crash':'Native crash','android-anr':'App stopped responding',
} as const;
export type Issue=keyof typeof issueLabels;
const version='2.0.1';
const platform=Capacitor.getPlatform();
const enabled='studygram:reports-consent';
const recent='studygram:device-diagnostics';
const lastExit='studygram:last-exit';
const changed='studygram:diagnostics';
const keep=30*86400000;
type Entry={kind:Issue;time:number;version:string};
function valid(kind:string):kind is Issue {return Object.prototype.hasOwnProperty.call(issueLabels,kind);}
function read(key:string){try{return localStorage.getItem(key);}catch{return null;}}
function write(key:string,v:string){try{localStorage.setItem(key,v);return true;}catch{return false;}}
function consent(){return Number(read(enabled))||0;}
export function sharing(){return consent()>0;}
export function setSharing(yes:boolean){
  if(!yes)for(const c of pending)c.abort();
  return write(enabled,yes?String(Date.now()):'0');
}
export function diagnostics():Entry[]{
  try{
    const data=JSON.parse(read(recent) || '[]');
    return data.filter((v:Entry)=>v&&valid(v.kind)&&Number.isFinite(v.time)&&v.time<=Date.now()&&v.time>Date.now()-keep&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v.version))
      .slice(0,20).map((v:Entry)=>({kind:v.kind,time:v.time,version:v.version}));
  }catch{return [];}
}
export function clearReports(){write(recent,'[]');window.dispatchEvent(new Event(changed));}
export function listenReports(fn:()=>void){window.addEventListener(changed,fn);return ()=>window.removeEventListener(changed,fn);}
const pending=new Set<AbortController>();
const posted=new Set<Issue>();
async function share(kind:Issue){
  if(posted.size>=4||posted.has(kind)||!navigator.onLine||!sharing())return;
  posted.add(kind);
  const c=new AbortController();
  pending.add(c);
  const timer=setTimeout(()=>c.abort(),6000);
  try{
    await fetch('https://studygram-diagnostics.juliustusing1.workers.dev/count',{
      method:'POST',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,platform,version}),signal:c.signal,
    });
  }catch{ /* Delivery is optional. Do not retry or report this failure. */ }
  finally{pending.delete(c);clearTimeout(timer);}
}
export function reportIssue(kind:Issue,time=Date.now(),release=version){
  try{
    if(!valid(kind)||!Number.isFinite(time)||time<Date.now()-keep||time>Date.now())return;
    const entries=diagnostics();
    if(entries.some(e=>e.kind===kind&&Math.abs(e.time-time)<30000))return;
    const safeRelease=/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(release)?release:version;
    write(recent,JSON.stringify([{time,kind,version:safeRelease},...entries].slice(0,20)));
    window.dispatchEvent(new Event(changed));
    if(sharing() && time>=consent() && safeRelease===version)void share(kind).catch(()=>{});
  }catch{ /* Never interrupt startup, messages or calls. */ }
}
let started=false;
export function monitor(){
  if(started)return;
  started=true;
  window.addEventListener('error',e=>{if(e instanceof ErrorEvent)reportIssue('script');});
  window.addEventListener('unhandledrejection',()=>reportIssue('promise'));
  if(platform==='android'){
    const device=registerPlugin<{previousExit():Promise<{kind?:Issue;time?:number;release?:string}>}>('StudyHealth');
    void device.previousExit().then(({kind,time,release})=>{
      if(!kind||!time||!release||!valid(kind)||time<=Number(read(lastExit)))return;
      write(lastExit,String(time));reportIssue(kind,time,release);
    }).catch(()=>{});
  }
}
