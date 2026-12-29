import {fileLabel} from '@/lib/media';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import type {ConversationWithDetails, MessageWithSender} from '@/types/chat';
import {inboxKey, threadKey, lastScreen, rememberScreen} from '@/lib/recentChats';
import {useRecent} from '@/hooks/useRecent';
import {Avatar} from './Avatar';
import {compactMessage} from '@/lib/linkLabels';
import {messageCards} from '@/lib/messageLinks';
import {LinkPreview} from './LinkPreview';
import {DeliveryTicks} from './DeliveryTicks';

function OfflineMessage({message}: {message: MessageWithSender}) {
  const {text,urls}=message.file_url
    ? {text:fileLabel(message.content || message.file_name || 'Attachment'),urls:[]}
    : messageCards(message.content || '',false);
  return <>
    {text && <div className="whitespace-pre-wrap break-words">{message.file_url?text:compactMessage(text)}</div>}
    {urls.map(url=><LinkPreview key={url} url={url} encrypted={message.is_encrypted} readOnly/>)}
  </>;
}

import {useDraft} from '@/hooks/useDraft';
import {schedule,manage} from '@/lib/outbox';
import {useJobs} from './Planner';
import {toast} from 'sonner';

// A cached owner ID cannot authorize a send. Leave these messages pending for
// explicit confirmation from the signed-in account in Planner after reconnect.
function OfflineDraft({owner,room,label}:{owner:string;room:ConversationWithDetails;label:string}){
  const [text,set]=useDraft(owner,room.id);
  const [busy,setBusy]=useState(false);
  const items=useJobs(owner).filter(j=>j.chat===room.id&&j.kind==='text');
  const mine=room.participants.find(p=>p.user_id===owner);
  const peer=room.participants.find(p=>p.user_id!==owner)?.user_id;
  if(!mine || (room.type==='channel'&&!['admin','owner'].includes(mine.role)) ||
    (room.type==='direct' && !peer&&!room.isSelfChat&&!room.isSavedMessages))return null;
  async function save(){
    if(!text.trim()||busy)return;
    setBusy(true);
    try{
      await schedule({owner,chat:room.id,label,text:text.trim(),kind:'text',roomType:room.type,time:Date.now(),
        peer:room.type==='direct'?peer:undefined,failed:'Confirm this offline message after signing in.'});
      set('');toast.success('Saved. Confirm in Planner and outbox when signed in.');
    }catch{toast.error('Could not queue this message. Check device storage.');}
    finally{setBusy(false);}
  }
  return <div className="border-t bg-card p-3">
    {items.length>0&&<div className="mb-2 max-h-24 space-y-1 overflow-auto">{items.map(j=><div key={j.id} className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-1 text-xs">
      <span className="min-w-0 flex-1 truncate">{j.text}</span>
      <button className="p-2 text-primary" onClick={()=>void manage(j,'cancel').catch(()=>toast.error('Could not cancel.'))}>Cancel</button>
    </div>)}</div>}
    <div className="flex items-end gap-2"><textarea rows={1} disabled={busy} value={text} onChange={e=>set(e.target.value)} placeholder="Write offline" aria-label="Write offline" className="sg-field flex-1"/>
      <button className="rounded-full bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50" disabled={busy||!text.trim()} onClick={()=>void save()}>Queue</button></div>
    <p className="mt-1 text-xs text-muted-foreground">Confirm in Planner and outbox after signing in.</p>
  </div>;
}
export function OfflineReader({owner,openFiles}:{owner:string;openFiles:()=>void}) {
  const {value:chats=[],pending}=useRecent<ConversationWithDetails[]>(owner,inboxKey);
  const [selected,select]=useState(()=>lastScreen(owner));
  const current=chats.find(c=>c.id===selected && !c.hidden);
  const {value:rows=[],pending:opening}=useRecent<MessageWithSender[]>(owner,current && threadKey(current.id,current.cleared_at));
  const list=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if(rows.length && list.current)list.current.scrollTop=list.current.scrollHeight;},[rows.length,current?.id]);
  useEffect(()=>{
    if(!current) return;
    const back=(event:Event)=>{event.preventDefault();select(null);rememberScreen(owner,null);};
    window.addEventListener('studygram-back',back);
    return ()=>window.removeEventListener('studygram-back',back);
  },[current,owner]);
  const name=(chat:ConversationWithDetails)=>{
    const p=chat.participants.find(member=>member.user_id!==owner)?.profile;
    return chat.isSelfChat?'Saved Messages':chat.name || p?.full_name || p?.username || 'Chat';
  };
  return <main className="safe-top safe-bottom flex h-dvh flex-col bg-card text-foreground">
    <header className="flex items-center gap-3 border-b px-4 py-3">
      {current && <button className="p-2" aria-label="Back to chats" onClick={()=>{select(null);rememberScreen(owner,null);}}><ArrowLeft/></button>}
      <div className="min-w-0 flex-1"><h1 className="truncate font-semibold">{current?name(current):'StudyGram'}</h1>
        <p className="text-xs text-muted-foreground">Offline · Saved on this device</p></div>
      <button className="flex items-center gap-1 py-2 text-sm text-primary" onClick={openFiles}><Download size={16}/>Downloads</button>
    </header>
    {current ? <div ref={list} className="sg-paper relative min-h-0 flex-1 overflow-y-auto p-3">
      {rows.map(m=><div key={m.id} className={'my-2 w-fit max-w-[88%] rounded-2xl px-3 py-2 '+(m.sender_id===owner?'ml-auto bg-primary text-primary-foreground':'bg-card')}>
        {m.sender_id!==owner && current.type==='group' && <strong className="text-xs text-primary">{m.sender?.full_name || m.sender?.username}</strong>}
        <OfflineMessage message={m}/>
        <time className="flex items-center justify-end gap-1 text-xs">
          <span className="opacity-75">{new Date(m.created_at).toLocaleString()}</span>
          {m.sender_id===owner && current.type==='direct' && current.participants.length===2 && !current.isSelfChat && !current.isSavedMessages && m.message_type!=='system' &&
            <DeliveryTicks read={m.is_read===true}/>}
        </time>
      </div>)}
      {!opening && !rows.length && <p className="rounded-xl bg-card p-4">Reconnect to get messages for this chat.</p>}
    </div> : <div className="min-h-0 overflow-y-auto">
      {!pending && !chats.length && <p className="p-6 text-center text-muted-foreground">Reconnect to sync chats. Saved files are available in Downloads.</p>}
      {[...chats].sort((a,b)=>(b.lastMessage?.created_at||b.updated_at).localeCompare(a.lastMessage?.created_at||a.updated_at)).map(c=>
        <button key={c.id} className="flex w-full items-center gap-3 border-b p-3 text-left" onClick={()=>{select(c.id);rememberScreen(owner,c.id);}}>
          <Avatar name={name(c)}/><div className="min-w-0 flex-1"><strong className="block truncate">{name(c)}</strong>
          <span className="block truncate text-sm text-muted-foreground">{c.lastMessage?.file_url?fileLabel(c.lastMessage.content || c.lastMessage.file_name || 'Attachment'):c.lastMessage?.content}</span></div>
        </button>)}
    </div>}
    {current && <OfflineDraft key={current.id} owner={owner} room={current} label={name(current)}/>}
  </main>;
}
