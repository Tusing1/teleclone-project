import {useEffect, useState, useSyncExternalStore} from 'react';
import {readRecent, recentEnabled, RECENT_CHANGE} from '@/lib/recentChats';

function subscribe(listener:()=>void) {
  const events=['online','offline','storage',RECENT_CHANGE];
  for (const name of events) window.addEventListener(name,listener);
  return ()=>{ for (const name of events) window.removeEventListener(name,listener); };
}
export function useOnline() {
  return useSyncExternalStore(subscribe,()=>navigator.onLine);
}
export function useRecentEnabled(owner?:string) {
  return useSyncExternalStore(subscribe,()=>recentEnabled(owner));
}
export function useRecent<T>(owner?:string,slot?:string) {
  const enabled=useRecentEnabled(owner);
  const [cached,setCached]=useState<{owner:string;slot:string;value?:T}>();
  useEffect(()=>{
    let active=true;
    if (owner && slot && enabled) {
      void readRecent<T>(owner,slot).then(value=>{if(active) setCached({owner,slot,value});});
    } else setCached(undefined);
    return ()=>{active=false;};
  },[owner,slot,enabled]);
  const match=enabled && cached && cached.owner===owner && cached.slot===slot;
  return {value:match?cached.value:undefined,pending:!!(owner && slot && enabled && !match)};
}
