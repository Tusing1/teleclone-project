import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { Profile } from '@/types/chat';

export function useUsers(acceptedOnly = false) {
  const { user } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let active=true;
    const fetchUsers = async () => {
      if (!user) return;

      const { data, error } = await supabase
        .from('study_directory')
        .select('*')
        .neq('user_id', user.id)
        .order('username');

      const allowed = acceptedOnly ? new Set(((await supabase.rpc('study_group_contacts')).data ?? []).map(p=>p.user_id)) : null;
      if(!active)return;
      if (!error && data) setUsers((allowed ? data.filter(p=>allowed.has(p.user_id)) : data) as Profile[]);
      setLoading(false);
    };

    fetchUsers();

    // Subscribe to profile updates for online status
    const channel = supabase
      .channel(`profiles-updates-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles' },
        (payload) => {
          setUsers(prev => 
            prev.map(u => 
              u.user_id === (payload.new as any).user_id 
                ? { ...u, ...(payload.new as any) } 
                : u
            )
          );
        }
      )
      .subscribe();

    return () => {
      active=false;
      supabase.removeChannel(channel);
    };
  }, [user, acceptedOnly]);

  const searchUsers = async (query: string): Promise<Profile[]> => {
    if (!user || !query.trim()) return [];

    const term=query.trim().replace(/^@/,'').toLowerCase();
    return users.filter(person => [person.username,person.full_name].some(
      value=>value?.toLowerCase().includes(term))).slice(0,10);
  };

  return { users, loading, searchUsers };
}
