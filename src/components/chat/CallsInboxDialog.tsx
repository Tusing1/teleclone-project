import { StudyArt } from '@/components/StudyArt';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Avatar } from './Avatar';
import { PhoneIncoming, PhoneOutgoing, Radio } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {directLog} from '@/lib/callHistory';
import { elapsedLabel } from '@/lib/sessionNotice';
import type { ConversationWithDetails } from '@/types/chat';

interface Props {
  open: boolean;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
  conversations: ConversationWithDetails[];
}

export function CallsInboxDialog({ open, onClose, onOpenConversation, conversations }: Props) {
  const { user } = useAuth();
  const directIds=conversations.filter(c=>c.type==='direct' && !c.isSavedMessages && !c.isSelfChat).flatMap(c=>c.historyIds||[c.id]);
  const { data: calls, isPending, isError, refetch } = useQuery({
    queryKey: ['recent-calls', user?.id, directIds.join(',')], refetchOnMount:'always', enabled: open && !!user,
    queryFn: async () => {
      const { data: attendance, error } = await supabase.from('call_participants').select('call_id,joined_at,left_at')
        .eq('user_id', user!.id).order('joined_at', { ascending: false }).limit(50);
      if (error) throw error;
      // Attendance alone misses an incoming call when the recipient never picked up.
      const batches:string[][]=[];
      for(let i=0;i<directIds.length;i+=70)batches.push(directIds.slice(i,i+70));
      const history=await Promise.all(batches.map(async ids=>{
        const {data,error}=await supabase.from('calls')
          .select('id,started_by,conversation_id,started_at,ended_at,is_active,livestream_title,call_participants(user_id,joined_at,left_at)')
          .in('conversation_id',ids).order('started_at',{ascending:false}).limit(50);
        if(error)throw error;
        return data.map(call=>{
          const entry=directLog(call,user!.id);
          return {...call,duration:entry.detail,description:entry.label};
        });
      }));
      const sessions=attendance.length ? await supabase.from('calls')
        .select('id,started_by,conversation_id,started_at,ended_at,is_active,livestream_title')
        .in('id', attendance.map(a => a.call_id)).order('started_at', { ascending: false }) : {data:[],error:null};
      if(sessions.error)throw sessions.error;
      const rooms=sessions.data.filter(call=>!directIds.includes(call.conversation_id)).map(call=>{
        const visit=attendance.find(a=>a.call_id===call.id)!;
        const end=visit.left_at && (!call.ended_at || Date.parse(visit.left_at)<Date.parse(call.ended_at)) ? visit.left_at : call.ended_at;
        return {...call,duration:elapsedLabel(visit.joined_at,end),description:call.livestream_title || 'Audio session'};
      });
      return [...history.flat(),...rooms].sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at)).slice(0,50);
    },
  });
  return <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
    <DialogContent className="max-w-md gap-3">
      <DialogHeader>
        <DialogTitle>Recent calls</DialogTitle>
        <DialogDescription>Voice calls, missed calls and sessions you joined.</DialogDescription>
      </DialogHeader>
      <div className="max-h-[65dvh] overflow-y-auto">
        {isError ? <Button variant="ghost" onClick={() => void refetch()}>Couldn’t load calls. Retry</Button> :
          isPending ? <p role="status">Checking recent calls…</p> : !calls.length ?
            <div className="px-4 py-6 text-center"><StudyArt scene="calls" className="mb-3 max-h-[22dvh]"/><p className="font-semibold">No calls yet</p><p className="mt-1 text-sm text-muted-foreground">Start a call from a chat to see it here.</p></div> :
          calls.map(call => {
            const chat = conversations.find(c => c.id === call.conversation_id || c.historyIds?.includes(call.conversation_id));
            const direct = chat?.type === 'direct';
            const peer = direct ? chat.participants.find(p => p.user_id !== user?.id)?.profile : null;
            const name = !chat ? 'Unavailable conversation' : direct ? peer?.full_name || peer?.username || 'Private call' : chat.name || 'Audio session';
            const outgoing = call.started_by === user?.id;
            const Icon = !direct ? Radio : outgoing ? PhoneOutgoing : PhoneIncoming;
            const detail = call.description;
            return <button key={call.id} disabled={!chat} onClick={() => { if (chat) { onClose(); onOpenConversation(chat.id); } }}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-muted disabled:opacity-60">
              <Avatar name={name} src={(direct ? peer?.avatar_url : chat?.avatar_url) || undefined} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{name}</div>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Icon className="size-4 shrink-0 text-primary"/><span className="truncate">{detail}</span>
                  {call.duration && <span className="shrink-0">· {call.duration}</span>}
                </div>
              </div>
              <time className="text-xs text-muted-foreground" dateTime={call.started_at}>
                {new Date(call.started_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </time>
            </button>;
          })}
      </div>
    </DialogContent>
  </Dialog>;
}
