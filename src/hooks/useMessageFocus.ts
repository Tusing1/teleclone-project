import {useState,useRef,useEffect,useMemo,type RefObject} from 'react';
import {toast} from 'sonner';
import {centerMessage} from '@/lib/threadScroll';
import type {MessageWithSender} from '@/types/chat';

export type MessageFocus={id:string;key:string};
export function useMessageFocus(container:RefObject<HTMLDivElement>,messages:MessageWithSender[],focus:MessageFocus|undefined,
  loading:boolean,hasOlder:boolean,loadingOlder:boolean,older:()=>void,online:boolean,refresh:()=>Promise<unknown>){
  const [requested,setRequested]=useState<string>();
  const pages=useRef(0);
  const rows=useMemo(()=>new Map(messages.map(m=>[m.id,m])),[messages]);
  function jump(id:string){pages.current=0;setRequested(id)}
  useEffect(()=>{
    if(!focus)return;
    let current=true;
    // A push may beat Realtime or arrive inside the 30-second cache window.
    if(!rows.has(focus.id) && online){
      void refresh().then(()=>{if(current)jump(focus.id)}).catch(()=>{if(current)toast.error('Reconnect to open this message.')});
    }else jump(focus.id);
    return ()=>{current=false};
  },[focus?.key,focus?.id]);
  useEffect(()=>{
    if(!requested || loading || loadingOlder || !container.current)return;
    const item=document.getElementById('message-'+requested);
    if(item && container.current.contains(item)){
      centerMessage(item);
      item.animate?.([{background:'hsl(var(--primary) / .26)'},{background:'transparent'}],{duration:2600});
      setRequested(undefined);
      return;
    }
    if(online && hasOlder && pages.current++<8){older();return}
    toast.info(!online?'Reconnect to load the original message.':hasOlder?'Load earlier messages to go further back.':'This message is no longer available.');
    setRequested(undefined);
  },[requested,loading,loadingOlder,messages,online,hasOlder,container]);
  return {rows,jump};
}
