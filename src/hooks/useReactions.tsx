import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export interface Reaction {
  emoji: string;
  count: number;
  userReacted: boolean;
}

export interface MessageReactions {
  [messageId: string]: Reaction[];
}

export function useReactions(conversationId: string | null) {
  const { user } = useAuth();
  const [reactions, setReactions] = useState<MessageReactions>({});

  const fetchReactions = useCallback(async (messageIds: string[]) => {
    if (!messageIds.length || !user) return;

    const grouped: MessageReactions = {};
    for (let i=0; i<messageIds.length; i+=500) {
      const ids=messageIds.slice(i,i+500);
      const {data,error}=await supabase.rpc('study_reaction_totals',{ids});
      if(error || !data)return;
      for(const id of ids)grouped[id]=[];
      for(const row of data) {
        grouped[row.message_id]?.push({emoji:row.emoji,count:Number(row.total),userReacted:row.mine});
      }
    }
    setReactions(prev=>({...prev,...grouped}));
  },[user]);

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;

    const currentReactions = reactions[messageId] || [];
    const existingReaction = currentReactions.find(r => r.emoji === emoji && r.userReacted);

    if (existingReaction) {
      // Remove reaction
      await supabase
        .from('message_reactions')
        .delete()
        .eq('message_id', messageId)
        .eq('user_id', user.id)
        .eq('emoji', emoji);
      
      setReactions(prev => ({
        ...prev,
        [messageId]: prev[messageId]?.map(r => 
          r.emoji === emoji 
            ? { ...r, count: r.count - 1, userReacted: false }
            : r
        ).filter(r => r.count > 0) || []
      }));
    } else {
      // Check if user already has ANY reaction on this message (limit to one reaction per post)
      const currentReactions = reactions[messageId] || [];
      const userHasReaction = currentReactions.some(r => r.userReacted);
      
      if (userHasReaction) {
        // Remove existing reaction first, then add new one
        const existingUserReaction = currentReactions.find(r => r.userReacted);
        if (existingUserReaction) {
          await supabase
            .from('message_reactions')
            .delete()
            .eq('message_id', messageId)
            .eq('user_id', user.id);
          
          // Update local state to remove old reaction
          setReactions(prev => ({
            ...prev,
            [messageId]: prev[messageId]?.map(r => 
              r.userReacted 
                ? { ...r, count: r.count - 1, userReacted: false }
                : r
            ).filter(r => r.count > 0) || []
          }));
        }
      }
      
      // Add new reaction
      await supabase
        .from('message_reactions')
        .insert({
          message_id: messageId,
          user_id: user.id,
          emoji
        });
      
      setReactions(prev => {
        const current = prev[messageId] || [];
        // First remove any existing user reaction
        const withoutUserReaction = current.map(r => 
          r.userReacted ? { ...r, count: r.count - 1, userReacted: false } : r
        ).filter(r => r.count > 0);
        
        const existing = withoutUserReaction.find(r => r.emoji === emoji);
        
        if (existing) {
          return {
            ...prev,
            [messageId]: withoutUserReaction.map(r =>
              r.emoji === emoji
                ? { ...r, count: r.count + 1, userReacted: true }
                : r
            )
          };
        } else {
          return {
            ...prev,
            [messageId]: [...withoutUserReaction, { emoji, count: 1, userReacted: true }]
          };
        }
      });
    }
  };

  const current = useRef(reactions);
  current.current = reactions;
  // Other people's identities stay private. Refresh only aggregate counts
  // while this thread is visible and keep live events for our own device.
  useEffect(()=>{
    if(!conversationId || !user)return;
    setReactions({});
    const refresh=()=>{
      if(document.visibilityState==='visible' && navigator.onLine)void fetchReactions(Object.keys(current.current));
    };
    const id=window.setInterval(refresh,45000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(id);document.removeEventListener('visibilitychange',refresh);};
  },[conversationId,fetchReactions,user]);
  // Subscribe to realtime updates
  useEffect(() => {
    if (!conversationId) return;

    const channel = supabase
      .channel(`reactions-${conversationId}-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'message_reactions'
        },
        payload => {
          const id = 'message_id' in payload.new ? payload.new.message_id :
            'message_id' in payload.old ? payload.old.message_id : null;
          if (typeof id === 'string') {
            if (Object.prototype.hasOwnProperty.call(current.current,id)) void fetchReactions([id]);
          } else if (payload.eventType === 'DELETE') {
            void fetchReactions(Object.keys(current.current));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId,fetchReactions]);

  return { reactions, fetchReactions, toggleReaction };
}
