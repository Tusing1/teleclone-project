import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { sessionNotice, type PastSession } from '@/lib/sessionNotice';
import type { Message } from '@/types/chat';

// One room-scoped lookup for visible announcements. No message edits, push events or extra posts.
export function useSessionHistory(uid: string | undefined, room: string | undefined, messages: Message[], active?: string) {
  const notices = room ? messages.filter(m => m.conversation_id === room && m.content?.startsWith('🔴 Live Stream Started') && sessionNotice(m)) : [];
  const times = notices.map(m => Date.parse(m.created_at)).filter(Number.isFinite);
  const since = times.length ? new Date(Math.min(...times) - 60000).toISOString() : undefined;
  const { data } = useQuery({
    queryKey: ['audio-history', uid, room, since, notices.at(-1)?.id, active],
    enabled: !!uid && !!room && notices.length > 0,
    queryFn: async () => {
      let query = supabase.from('calls').select('id,conversation_id,started_by,is_active,started_at,ended_at,livestream_title')
        .eq('conversation_id', room!).eq('is_active', false).order('started_at', { ascending: false }).limit(500);
      if (since) query = query.gte('started_at', since);
      const { data, error } = await query;
      if (error) throw error;
      return data as PastSession[];
    },
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
    retry: 1,
  });
  return data ?? [];
}
