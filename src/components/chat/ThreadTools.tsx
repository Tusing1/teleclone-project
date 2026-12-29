import {centerMessage} from '@/lib/threadScroll';
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { MessageWithSender } from '@/types/chat';

export function ThreadSearch({messages,onClose,hasOlder,loadingOlder,showOlder}:{
  messages:MessageWithSender[];onClose:()=>void;hasOlder?:boolean;loadingOlder:boolean;showOlder:()=>void;
}) {
  const [query,setQuery]=useState('');
  const [offset,setOffset]=useState(0);
  const term=query.trim().toLocaleLowerCase();
  const matches=useMemo(()=>term?messages.filter(m=>[m.content,m.file_name].some(v=>v?.toLocaleLowerCase().includes(term))).reverse():[],[term,messages]);
  const count=matches.length;
  const current=count ? ((offset%count)+count)%count : 0;
  const id=matches[current]?.id;
  useEffect(()=>{
    if(!id) return;
    const el=document.getElementById('message-'+id);
    if(!el) return;
    centerMessage(el);
    el.classList.add('sg-found');
    return ()=>el.classList.remove('sg-found');
  },[id]);
  return <div role="search" className="shrink-0 border-b bg-card px-2 py-1.5">
    <div className="mx-auto flex max-w-3xl items-center">
      <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-secondary px-3">
        <Search className="size-4 shrink-0 text-muted-foreground"/>
        <input autoFocus placeholder="Find in chat" aria-label="Find in loaded messages" className="min-w-0 flex-1 bg-transparent text-base outline-none"
          value={query} onChange={e=>{setOffset(0);setQuery(e.target.value);}}
          onKeyDown={e=>{if(e.key==='Escape')onClose(); if(e.key==='Enter')setOffset(n=>n+(e.shiftKey?-1:1));}}/>
        <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{term && (count ? (current+1)+'/'+count : '0')}</span>
      </label>
      <Button variant="ghost" size="icon" disabled={count<2} onClick={()=>setOffset(n=>n+1)} aria-label="Older result"><ChevronUp className="size-5"/></Button>
      <Button variant="ghost" size="icon" disabled={count<2} onClick={()=>setOffset(n=>n-1)} aria-label="Newer result"><ChevronDown className="size-5"/></Button>
      <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close search"><X className="size-5"/></Button>
    </div>
    {hasOlder && <button onClick={showOlder} disabled={loadingOlder} className="mx-auto block py-2 text-xs font-medium text-primary">{loadingOlder?'Loading…':'Load earlier messages to search further'}</button>}
  </div>;
}
