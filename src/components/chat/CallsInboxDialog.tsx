import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Avatar } from './Avatar';
import { PhoneIncoming, PhoneOutgoing, Radio } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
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
  const { data: calls, isPending, isError, refetch } = useQuery({
    queryKey: ['recent-calls', user?.id], enabled: open && !!user,
    queryFn: async () => {
      const { data: attendance, error } = await supabase.from('call_participants').select('call_id,joined_at,left_at')
        .eq('user_id', user!.id).order('joined_at', { ascending: false }).limit(50);
      if (error) throw error;
      if (!attendance.length) return [];
      const { data, error: failure } = await supabase.from('calls')
        .select('id,started_by,conversation_id,started_at,ended_at,is_active,livestream_title')
        .in('id', attendance.map(a => a.call_id)).order('started_at', { ascending: false });
      if (failure) throw failure;
      return data.map(call => {
        const visit = attendance.find(a => a.call_id === call.id)!;
        const end = visit.left_at && (!call.ended_at || Date.parse(visit.left_at) < Date.parse(call.ended_at))
          ? visit.left_at : call.ended_at;
        return { ...call, duration: elapsedLabel(visit.joined_at, end) };
      });
    },
  });
  return <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
    <DialogContent className="max-w-md gap-3">
      <DialogHeader>
        <DialogTitle>Recent calls</DialogTitle>
        <DialogDescription>Calls you joined. Tap a conversation to open it.</DialogDescription>
      </DialogHeader>
      <div className="max-h-[65dvh] overflow-y-auto">
        {isError ? <Button variant="ghost" onClick={() => void refetch()}>Couldn’t load calls. Retry</Button> :
          isPending ? <p role="status">Checking recent calls…</p> : !calls.length ?
            <p className="p-6 text-center text-muted-foreground">No calls yet</p> :
          calls.map(call => {
            const chat = conversations.find(c => c.id === call.conversation_id || c.historyIds?.includes(call.conversation_id));
            const direct = chat?.type === 'direct';
            const peer = direct ? chat.participants.find(p => p.user_id !== user?.id)?.profile : null;
            const name = !chat ? 'Unavailable conversation' : direct ? peer?.full_name || peer?.username || 'Private call' : chat.name || 'Audio session';
            const outgoing = call.started_by === user?.id;
            const Icon = !direct ? Radio : outgoing ? PhoneOutgoing : PhoneIncoming;
            const detail = direct ? (outgoing ? 'Outgoing' : 'Incoming') : call.livestream_title || 'Audio session';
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
