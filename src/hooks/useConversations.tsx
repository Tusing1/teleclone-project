import type {TablesInsert} from '@/integrations/supabase/types';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { ConversationWithDetails, Message } from '@/types/chat';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSavedMessages } from '@/lib/savedMessages';

import { useOnline, useRecent, useRecentEnabled } from './useRecent';
import { inboxKey, saveInbox, forgetRoom } from '@/lib/recentChats';
import {applySeen,readKey,type Seen} from '@/lib/readReceipt';
import { prepareInbox } from '@/lib/inbox';
import { encryptForAccount } from '@/lib/encryptionSession';

export function useConversations() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [savedMessagesId, setSavedMessagesId] = useState<string | null>(null);

  const online=useOnline();
  const cacheEnabled=useRecentEnabled(user?.id);
  const { data: live, isPending, error: inboxError, dataUpdatedAt } = useQuery({
    queryKey: ['conversations', user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase.rpc('study_inbox');
      if (error) throw error;
      return prepareInbox((data ?? []) as unknown as ConversationWithDetails[], user.id);
    },
    enabled: !!user,
    staleTime: 30000,
    // The directory is private. Pick up contact picture changes on return to the app.
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const cached=useRecent<ConversationWithDetails[]>(live ? undefined : user?.id,inboxKey);
  const {data:seen}=useQuery<Seen>({queryKey:readKey(user?.id),enabled:false,queryFn:()=>({})});
  const conversationsData=useMemo(()=>applySeen(live ?? cached.value ?? [],seen),[live,cached.value,seen]);
  const loading=!live && !cached.value && (cached.pending || (isPending && online));
  useEffect(()=>{
    if (user && live && cacheEnabled && dataUpdatedAt) void saveInbox(user.id,conversationsData);
  },[user,live,cacheEnabled,dataUpdatedAt,conversationsData]);

  const { active, archived } = useMemo(() => {
    const active = conversationsData.filter(c => !c.hidden && !c.isSelfChat && !c.is_archived);
    const archived = conversationsData.filter(c => !c.hidden && !c.isSelfChat && c.is_archived);

    const sortFn = (a: ConversationWithDetails, b: ConversationWithDetails) => {
      const aTime = a.lastMessage?.created_at || a.updated_at;
      const bTime = b.lastMessage?.created_at || b.updated_at;
      return new Date(bTime).getTime() - new Date(aTime).getTime();
    };

    active.sort(sortFn);
    archived.sort(sortFn);

    return { active, archived };
  }, [conversationsData]);

  useEffect(() => {
    const selfChatConv = [...conversationsData].filter(c => c.isSelfChat || c.isSavedMessages).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0];
    setSavedMessagesId(selfChatConv?.id || null);
  }, [conversationsData, user?.id]);

  const fetchConversations = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['conversations', user?.id] });
  }, [queryClient, user?.id]);

  // Subscribe to new messages to update conversation list
  useEffect(() => {
    if (!user) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; void fetchConversations(); }, 250);
    };
    const channel = supabase.channel('inbox-' + crypto.randomUUID())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_participants', filter:'user_id=eq.'+user.id }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, refresh)
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [user, fetchConversations]);

  const createConversation = async (otherUserId: string, onForbidden?:()=>void) => {
    if (!user) return null;

    const {data, error} = await supabase.rpc('study_direct_chat', {peer:otherUserId});
    if (error || !data) {
      if (error?.code === '42501') onForbidden?.();
      return null;
    }
    await fetchConversations();
    return data;
  };

  const createGroup = async (name: string, description: string, memberIds: string[]): Promise<string | null> => {
    if (!user) return null;

    try {
      const { data, error } = await supabase.functions.invoke('create-conversation', {
        body: { type: 'group', name, description, memberIds }
      });

      if (error) {
        console.error('Group creation error:', error);
        return null;
      }

      await fetchConversations();
      return data?.id || null;
    } catch (err) {
      console.error('Group creation failed:', err);
      return null;
    }
  };

  const createChannel = async (name: string, description: string, enableDiscussion: boolean = true): Promise<string | null> => {
    if (!user) return null;

    try {
      const { data, error } = await supabase.functions.invoke('create-conversation', {
        body: { type: 'channel', name, description, memberIds: [], enableDiscussion }
      });

      if (error) {
        console.error('Channel creation error:', error);
        return null;
      }

      await fetchConversations();
      return data?.id || null;
    } catch (err) {
      console.error('Channel creation failed:', err);
      return null;
    }
  };

  async function changeInbox(id:string, operation:'archive'|'unarchive'|'clear') {
    if (!user) return false;
    const chats = conversationsData.find(c => c.id === id)?.historyIds || [id];
    const {error} = await supabase.rpc('study_inbox_change', {chats,operation});
    if (error) return false;
    if (operation === 'clear') {
      await queryClient.cancelQueries({queryKey:['conversations',user.id]});
      queryClient.setQueryData<ConversationWithDetails[]>(['conversations',user.id],old=>old?.filter(c=>c.id!==id));
      void forgetRoom(user.id,id);
      await import('@/lib/outbox').then(async({jobs,manage})=>{
        const related=(await jobs(user.id)).filter(j=>chats.includes(j.chat));
        await Promise.all(related.map(j=>manage(j,'cancel')));
      }).catch(()=>{});
      const {forgetPending}=await import('@/lib/localNotes');
      await Promise.all(chats.map(chat=>forgetPending(user.id,chat))).catch(()=>{});
      for (const chat of chats) queryClient.removeQueries({queryKey:['messages',user.id,chat]});
    }
    await fetchConversations();
    return true;
  }
  const archiveConversation = (id:string) => changeInbox(id,'archive');
  const unarchiveConversation = (id:string) => changeInbox(id,'unarchive');
  const deleteConversation = (id:string) => changeInbox(id,'clear');

  const getOrCreateSavedMessages = async (): Promise<string | null> => {
    if (!user) return null;

    try {
      const id = await getSavedMessages(user.id);
      setSavedMessagesId(id);
      await fetchConversations();
      return id;
    } catch (err) {
      console.error('Failed to create Saved Messages:', err);
      return null;
    }
  };

  const forwardToSavedMessages = async (message: Message): Promise<boolean> => {
    if (!user) {
      console.error('forwardToSavedMessages: No user');
      return false;
    }

    const savedId = await getOrCreateSavedMessages();
    if (!savedId) {
      console.error('forwardToSavedMessages: Could not get or create Saved Messages');
      return false;
    }

    const source=conversationsData.find(c=>c.id===message.conversation_id || c.historyIds?.includes(message.conversation_id));
    if(!source || conversationsData.some(c=>(c.id===source.id || c.linked_discussion_id===source.id) &&
      c.protect_content && !c.participants.some(p=>p.user_id===user.id && ['admin','owner'].includes(p.role))))return false;
    const forwardedContent = message.content
      ? `📤 Forwarded:\n${message.content}`
      : '📤 Forwarded message';

    const messageData: TablesInsert<'messages'> = {
      conversation_id: savedId,
      sender_id: user.id,
      content: forwardedContent,
      message_type: message.message_type,
    };

    if (message.file_url) {
      messageData.file_url = message.file_url;
      messageData.file_name = message.file_name;
      messageData.file_size = message.file_size;
    }

    const { error } = await supabase
      .from('messages')
      .insert(messageData);

    if (error) {
      console.error('forwardToSavedMessages: Error inserting message:', error);
      return false;
    }

    // Update conversation timestamp
    await supabase
      .from('conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', savedId);

    return true;
  };

  const forwardToConversation = async (message: Message, conversationId: string): Promise<boolean> => {
    if (!user) {
      console.error('forwardToConversation: No user');
      return false;
    }

    const forwardedContent = message.content
      ? `📤 Forwarded:\n${message.content}`
      : '📤 Forwarded message';

    const messageData: TablesInsert<'messages'> = {
      conversation_id: conversationId,
      sender_id: user.id,
      content: forwardedContent,
      message_type: message.message_type,
    };

    const target = conversationsData.find(c => c.id === conversationId);
    if (!target) return false;
    if (target.type === 'direct' && !target.isSelfChat && message.message_type === 'text') {
      const peer = target.participants.find(p => p.user_id !== user.id);
      if (!peer) return false;
      try {
        const encrypted = await encryptForAccount(user.id,peer.user_id,forwardedContent);
        messageData.content = encrypted.encryptedContent;
        messageData.is_encrypted = true;
        messageData.encryption_metadata = {...encrypted.metadata};
      } catch { return false; }
    }

    if (message.file_url) {
      messageData.file_url = message.file_url;
      messageData.file_name = message.file_name;
      messageData.file_size = message.file_size;
    }

    const { error } = await supabase
      .from('messages')
      .insert(messageData);

    if (error) {
      console.error('forwardToConversation: Error inserting message:', error);
      return false;
    }

    // Update conversation timestamp
    await supabase
      .from('conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', conversationId);

    return true;
  };

  const getUserRole = (conversationId: string): string | null => {
    if (!user) return null;
    const conv = [...active, ...archived].find(c => c.id === conversationId);
    if (!conv) return null;
    const participant = conv.participants.find(p => p.user_id === user.id);
    return participant?.role || null;
  };

  return {
    allConversations: conversationsData, inboxError, online, inboxSynced:!!live,
    conversations: active,
    archivedConversations: archived,
    savedMessagesId,
    loading,
    fetchConversations,
    createConversation,
    createGroup,
    createChannel,
    archiveConversation,
    unarchiveConversation,
    getOrCreateSavedMessages,
    forwardToSavedMessages,
    forwardToConversation,
    deleteConversation,
    getUserRole
  };
}
