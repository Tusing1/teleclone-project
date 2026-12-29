import type { MessageWithSender } from '@/types/chat';
import {elapsedLabel, sessionNotice, type PastSession} from './sessionNotice';

type Visit={user_id:string;joined_at:string;left_at:string|null};
export type CallRecord=PastSession & {call_participants?:Visit[]};
export type LogEntry={id:string;created_at:string;event:'call'|'end';label:string;detail:string;missed?:boolean};

export function directLog(call:CallRecord,uid:string): LogEntry {
  const own=call.call_participants?.find(v=>v.user_id===uid);
  const other=call.call_participants?.find(v=>v.user_id!==uid);
  const outgoing=call.started_by===uid;
  const start=Math.max(Date.parse(own?.joined_at||''),Date.parse(other?.joined_at||''));
  const end=Math.min(...[own?.left_at,other?.left_at,call.ended_at].filter(Boolean).map(v=>Date.parse(v!)));
  const duration=Number.isFinite(start) && Number.isFinite(end) && end>=start ?
    elapsedLabel(new Date(start).toISOString(),new Date(end).toISOString()):'';
  const missed=!outgoing&&!own&&!call.is_active;
  const label=missed?'Missed call':outgoing && !other && !call.is_active?'Unanswered call':outgoing?'Outgoing call':'Incoming call';
  return {id:'call-'+call.id,created_at:call.started_at,event:'call',label,missed,detail:call.is_active?'In progress':duration};
}

// Build history from authorized call records, without writing plaintext system
// messages into private chats or sending a second notification to a class.
export function callTimeline(messages:MessageWithSender[],calls:CallRecord[],uid:string,direct:boolean,older:boolean,cleared?:string|null) {
  const after=cleared?Date.parse(cleared):-Infinity;
  const since=older && messages.length?Date.parse(messages[0].created_at):-Infinity;
  const entries:LogEntry[]=[];
  const starts=new Set<string>();
  if(!direct)for(const m of messages){
    if(m.content?.startsWith('🔴 Live Stream Started') && m.message_type==='text'){
      const s=sessionNotice(m,null,calls);
      if(s?.endedId)starts.add(s.endedId);
    }
  }
  for(const call of calls){
    if(call.is_active || !call.ended_at || !(Date.parse(call.started_at)>after))continue;
    if(direct){
      if(Date.parse(call.started_at)>=since)entries.push(directLog(call,uid));
      continue;
    }
    if(!starts.has(call.id) || messages.some(m=>m.conversation_id===call.conversation_id &&
      m.content==='⚫ Live Stream Ended: "'+call.livestream_title+'"' &&
      Math.abs(Date.parse(m.created_at)-Date.parse(call.ended_at!))<30000))continue;
    entries.push({id:'end-'+call.id,created_at:call.ended_at,event:'end',label:'Livestream ended',
      detail:elapsedLabel(call.started_at,call.ended_at)});
  }
  return [...messages,...entries].sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
}
