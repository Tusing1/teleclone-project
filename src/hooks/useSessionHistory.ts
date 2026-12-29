import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { sessionNotice } from '@/lib/sessionNotice';
import type { CallRecord } from '@/lib/callHistory';
import type { Message } from '@/types/chat';

const empty:CallRecord[]=[];
// One room-scoped lookup for visible announcements. No message edits, push events or extra posts.
export function useSessionHistory(uid: string | undefined, room: string | undefined, messages: Message[], active?: string, directIds?:string, cleared?:string|null) {
  const notices = room ? messages.filter(m => m.conversation_id === room && m.content?.startsWith('🔴 Live Stream Started') && sessionNotice(m)) : [];
  const times = notices.map(m => Date.parse(m.created_at)).filter(Number.isFinite);
  const since = directIds ? cleared || undefined : times.length ? new Date(Math.min(...times) - 60000).toISOString() : undefined;
  const { data } = useQuery({
    queryKey: ['audio-history', uid, room, since, notices[notices.length - 1]?.id, active, directIds],
    enabled: !!uid && !!room && (!!directIds || notices.length > 0),
    queryFn: async () => {
      if(directIds){
        let request=supabase.from('calls')
          .select('id,conversation_id,started_by,is_active,started_at,ended_at,livestream_title,call_participants(user_id,joined_at,left_at)')
          .in('conversation_id',directIds.split(',')).eq('is_active',false)
          .order('started_at',{ascending:false}).limit(200);
        if(since)request=request.gt('started_at',since);
        const {data,error}=await request;
        if(error)throw error;
        return data as CallRecord[];
      }
      let query = supabase.from('calls').select('id,conversation_id,started_by,is_active,started_at,ended_at,livestream_title')
        .eq('conversation_id', room!).eq('is_active', false).order('started_at', { ascending: false }).limit(500);
      if (since) query = query.gte('started_at', since);
      const { data, error } = await query;
      if (error) throw error;
      return data as CallRecord[];
    },
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
    retry: 1,
  });
  return data ?? empty;
}
