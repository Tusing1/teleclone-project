import {renamePatch} from '@/lib/recordingName';
import { android, device } from '@/lib/android';
import { uploadAttachment } from '@/lib/attachments';
import { readKey, viewedPreview,applySeen,type Seen } from '@/lib/readReceipt';
import type { ConversationWithDetails } from '@/types/chat';
import type {Tables, TablesInsert, TablesUpdate} from '@/integrations/supabase/types';
import { useEffect, useCallback, useMemo } from 'react';
import { useInfiniteQuery, useQueryClient, InfiniteData } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { MessageWithSender, Profile } from '@/types/chat';
import { saveRoom, threadKey } from '@/lib/recentChats';
import { useOnline, useRecent, useRecentEnabled } from './useRecent';
import { useEncryption } from './useEncryption';
import { EncryptionMetadata } from '@/lib/encryption';

type MessageCursor = { createdAt: string; id: string };
type MessagePage = { rows: MessageWithSender[]; nextCursor: MessageCursor | null };
const PAGE_SIZE = 80;

export function useMessages(
  conversationId: string | null, 
  linkedDiscussionId?: string | null,
  recipientUserId?: string | null, // For direct messages to enable E2EE
  threadId?: string | null,
  canPublish = true,
  historyIds?: string[], clearedAt?: string | null, visible = true
) {
  const { user, profile: ownProfile } = useAuth();
  const queryClient = useQueryClient();
  const { canDecrypt: encryptionReady, isLoading: encryptionLoading, error: encryptionError, encryptForUser, decryptMessage: decryptContent } = useEncryption();
  const history = historyIds?.join(',') || conversationId || '';
  const filter = history.includes(',') ? 'conversation_id=in.(' + history + ')' : 'conversation_id=eq.' + history;
  const keyStatus = recipientUserId ? (encryptionReady ? 'ready' : encryptionError || 'waiting') : null;
  const queryKey = useMemo(() => ['messages',user?.id,conversationId,threadId || null,history,clearedAt,keyStatus],
    [user?.id,conversationId,threadId,history,clearedAt,keyStatus]);
  const setMessages = useCallback((update: (previous: MessageWithSender[]) => MessageWithSender[]) => {
    queryClient.setQueryData<InfiniteData<MessagePage>>(queryKey, previous => {
      if (!previous) return previous;
      const allRows = previous.pages.flatMap(page => page.rows);
      const updated = update(allRows);
      const byId = new Map(updated.map(message => [message.id, message]));
      const oldIds = new Set(allRows.map(message => message.id));
      const added = updated.filter(message => !oldIds.has(message.id));
      return { ...previous, pages: previous.pages.map((page, index) => ({
        ...page,
        rows: [...page.rows.filter(message => byId.has(message.id)).map(message => byId.get(message.id)!), ...(index === 0 ? added : [])]
          .sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)),
      })) };
    });
  },[queryKey,queryClient]);
  const lockedContent = encryptionLoading ? 'Opening message…' : 'Earlier message unavailable on this device';

  const fetchCommentCounts = useCallback(async (messageIds: string[]) => {
    if (!linkedDiscussionId || messageIds.length === 0) return {};

    const { data } = await supabase
      .from('messages')
      .select('reply_to_channel_message_id')
      .eq('conversation_id', linkedDiscussionId)
      .in('reply_to_channel_message_id', messageIds);

    const counts: Record<string, number> = {};
    data?.forEach(msg => {
      if (msg.reply_to_channel_message_id) {
        counts[msg.reply_to_channel_message_id] = (counts[msg.reply_to_channel_message_id] || 0) + 1;
      }
    });
    return counts;
  }, [linkedDiscussionId]);

  const fetchMessages = useCallback(async ({ pageParam }: { pageParam: MessageCursor | null }): Promise<MessagePage> => {
    if (!conversationId) {
      return { rows: [], nextCursor: null };
    }

    let request = supabase.from('messages').select('*').in('conversation_id', history.split(',')).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE_SIZE);
    if (clearedAt) request = request.gt('created_at',clearedAt);
    if (threadId) request = request.eq('reply_to_channel_message_id', threadId);
    if (pageParam) request = request.or(`created_at.lt.${pageParam.createdAt},and(created_at.eq.${pageParam.createdAt},id.lt.${pageParam.id})`);
    const { data: messagesData, error } = await request;

    if (error) throw error;
    if (!messagesData) return { rows: [], nextCursor: null };

    // Get sender profiles
    const senderIds = [...new Set(messagesData.map(m => m.sender_id))];
    const [{ data: profiles }, commentCounts] = await Promise.all([
      senderIds.length ? supabase.from('study_directory').select('*').in('user_id', senderIds) : Promise.resolve({ data: [] }),
      fetchCommentCounts(messagesData.map(m => m.id))
    ]);

    // Decrypt encrypted messages
    const decryptedMessages = await Promise.all(
      messagesData.map(async (msg) => {
        let content = msg.is_encrypted ? lockedContent : msg.content;
        
        // Check if message is encrypted and we can decrypt it
        if (msg.is_encrypted && msg.encryption_metadata && encryptionReady) {
          try {
            const metadata = msg.encryption_metadata as unknown as EncryptionMetadata;
            const decrypted = await decryptContent(msg.content || '', metadata, msg.sender_id === user?.id, recipientUserId);
            if (decrypted) {
              content = decrypted;
            } else {
              content = lockedContent;
            }
          } catch (err) {
            console.error('Failed to decrypt message:', err);
            content = lockedContent;
          }
        }
        
        return {
          ...msg,
          content,
          decrypted: !!msg.is_encrypted && content !== lockedContent,
          message_type: msg.message_type as 'text' | 'image' | 'file' | 'system',
          sender: profiles?.find(p => p.user_id === msg.sender_id) as Profile,
          commentCount: commentCounts[msg.id] || 0
        };
      })
    );

    // Cached reads render immediately; refreshes keep the current messages visible.

    // Limit concurrent view updates so they do not crowd out the next chat on slow links.
    if (linkedDiscussionId && user?.id) {
      const queue=messagesData.filter(m=>m.sender_id!==user.id);
      const record=async()=>{
        while (queue.length && navigator.onLine) {
          const msg=queue.shift();
          if (msg) await supabase.rpc('record_message_view',{p_message_id:msg.id,p_user_id:user.id});
        }
      };
      void Promise.allSettled([record(),record()]);
    }
    const oldest = messagesData[messagesData.length - 1];
    return { rows: decryptedMessages.reverse(), nextCursor: messagesData.length === PAGE_SIZE && oldest ? { createdAt: oldest.created_at, id: oldest.id } : null };
  }, [conversationId, threadId, fetchCommentCounts, user?.id, encryptionReady, decryptContent, linkedDiscussionId, recipientUserId, lockedContent, history, clearedAt]);

  const { data, isPending, error, refetch, fetchNextPage: loadOlder, hasNextPage: hasOlder, isFetchingNextPage: loadingOlder } = useInfiniteQuery({
    queryKey,
    queryFn: fetchMessages,
    initialPageParam: null as MessageCursor | null,
    getNextPageParam: (page: MessagePage) => page.nextCursor || undefined,
    enabled: !!conversationId && !!user,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    // Catch a read receipt that arrived while the direct thread was unmounted or asleep.
    refetchOnMount: recipientUserId ? 'always' : true,
    refetchOnWindowFocus: recipientUserId ? 'always' : true,
    refetchOnReconnect: 'always',
  });
  const live = useMemo(() => data?.pages.flatMap(page => page.rows).sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)), [data]);
  const online=useOnline();
  const slot=conversationId ? threadKey(conversationId,clearedAt,threadId):undefined;
  const owner=user?.id;
  const cacheEnabled=useRecentEnabled(owner);
  const waitingForKey=!!recipientUserId && !encryptionReady && !!live?.some(row=>row.is_encrypted);
  const cached=useRecent<MessageWithSender[]>(!live || waitingForKey ? owner:undefined,slot);
  const messages=useMemo(()=>{
    if (!live) return cached.value || [];
    if (!waitingForKey || !cached.value) return live;
    const byId=new Map(cached.value.map(row=>[row.id,row]));
    return live.map(row=>{
      const prior=byId.get(row.id);
      return row.is_encrypted && prior?.updated_at===row.updated_at && prior ? prior : row;
    });
  },[cached.value,live,waitingForKey]);
  useEffect(()=>{
    if(owner && slot && live && cacheEnabled && !waitingForKey) void saveRoom(owner,slot,live);
  },[owner,slot,live,cacheEnabled,waitingForKey]);
  const loading=!live && !cached.value && (cached.pending || (isPending && online));
  const latest = messages[messages.length - 1];
  useEffect(() => {
    if (!visible || !latest || !owner || !history || !conversationId || threadId || waitingForKey) return;
    const read = () => {
      if (document.visibilityState !== 'visible') return;
      const key=['conversations',owner];
      const chats=queryClient.getQueryData<ConversationWithDetails[]>(key);
      const chat=chats?.find(c=>c.id===conversationId);
      const id=viewedPreview(chat,latest);
      if(!id)return;
      const marker={[conversationId]:id};
      queryClient.setQueryData<Seen>(readKey(owner),v=>({...v,...marker}));
      queryClient.setQueryData<ConversationWithDetails[]>(key,rows=>rows && applySeen(rows,marker));
      // Server time is the read boundary. Never advance it based on an old offline page.
      if (!online || !live || latest.id!==live[live.length - 1]?.id) return;
      void supabase.rpc('study_inbox_change',{chats:history.split(','),operation:'read'}).then(({error}) => {
        if(queryClient.getQueryData<Seen>(readKey(owner))?.[conversationId]!==id)return;
        if (error) return;
        if (android && document.visibilityState==='visible' && (!latest.is_encrypted || latest.decrypted)) {
          void device.dismissRead({owner,chat:latest.conversation_id,event:latest.id}).catch(()=>{});
        }
        void queryClient.invalidateQueries({ queryKey:key });
      });
    };
    read();
    document.addEventListener('visibilitychange',read);
    return () => document.removeEventListener('visibilitychange',read);
  },[latest,history,conversationId,threadId,owner,visible,queryClient,online,live,waitingForKey]);

  useEffect(() => {
    if (!linkedDiscussionId) return;
    const channel = supabase.channel(`comment-counts-${linkedDiscussionId}-${crypto.randomUUID()}`).on('postgres_changes', {
      event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${linkedDiscussionId}`,
    }, () => { void queryClient.invalidateQueries({ queryKey }); }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [conversationId, linkedDiscussionId, user?.id,queryClient,queryKey]);

  // Subscribe to new messages
  useEffect(() => {
    if (!conversationId) return;

    let receiptRefresh: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`messages-${conversationId}-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter
        },
        async (payload) => {
          const newMessage = payload.new as Tables<'messages'>;
          if (clearedAt && newMessage.created_at <= clearedAt) return;
          if (threadId && newMessage.reply_to_channel_message_id !== threadId) return;
          
          // Get sender profile
          const { data: profile } = await supabase
            .from('study_directory')
            .select('*')
            .eq('user_id', newMessage.sender_id)
            .single();

          // Decrypt if encrypted
          let content = newMessage.is_encrypted ? lockedContent : newMessage.content;
          if (newMessage.is_encrypted && newMessage.encryption_metadata && encryptionReady) {
            try {
              const decrypted = await decryptContent(newMessage.content, newMessage.encryption_metadata as unknown as EncryptionMetadata, newMessage.sender_id === user?.id, recipientUserId);
              if (decrypted) {
                content = decrypted;
              } else {
                content = lockedContent;
              }
            } catch (err) {
              console.error('Failed to decrypt realtime message:', err);
              content = lockedContent;
            }
          }

          const messageWithSender: MessageWithSender = {
            ...newMessage,
            content,
            decrypted: !!newMessage.is_encrypted && content !== lockedContent,
            message_type: newMessage.message_type as 'text' | 'image' | 'file' | 'system',
            sender: profile as Profile,
            commentCount: 0
          };

          setMessages(prev => prev.some(m => m.id === messageWithSender.id) ? prev : [...prev, messageWithSender].sort((a,b) => a.created_at.localeCompare(b.created_at)));

          if (linkedDiscussionId && newMessage.sender_id !== user?.id) {
            // Record view for this message
            try {
              await supabase.rpc('record_message_view', { 
                p_message_id: newMessage.id, 
                p_user_id: user?.id 
              });
            } catch (err) {
              console.error('Failed to record view:', err);
            }
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter
        },
        (payload) => {
          // A visible batch produces one UPDATE per message. Fetch once, including
          // concurrent edits, instead of re-decrypting every page for every tick.
          if (!recipientUserId || !payload.new.is_read) {
            void refetch();
            return;
          }
          if (payload.new.sender_id === user?.id) {
            setMessages(rows => rows.map(row => row.id === payload.new.id && !row.is_read
              ? { ...row, is_read: true } : row));
          }
          if (!receiptRefresh) {
            receiptRefresh = setTimeout(() => {
              receiptRefresh = undefined;
              void refetch();
            }, 200);
          }
        }
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages', filter }, payload => {
        setMessages(previous => previous.filter(message => message.id !== payload.old.id));
      })
      .subscribe();

    return () => {
      clearTimeout(receiptRefresh);
      supabase.removeChannel(channel);
    };
  }, [conversationId, threadId, user?.id, encryptionReady, decryptContent, recipientUserId, lockedContent, history, clearedAt, filter,linkedDiscussionId,refetch,setMessages]);

  const sendMessage = async (
    content: string, 
    type: 'text' | 'image' | 'file' | 'system' = 'text', 
    fileData?: { url: string; name: string; size: number },
    replyToChannelMessageId?: string,
    clientId?: string,
    quoteId?: string
  ) => {
    if (!user || !conversationId || !canPublish) return null;
    if (!navigator.onLine) throw new Error('Offline. Your message is still here. Reconnect to send.');
    if (threadId && replyToChannelMessageId !== threadId) throw new Error('Comments must reply to the channel post.');

    let finalContent = type === 'text' || type === 'system' ? content : null;
    let isEncrypted = false;
    let encryptionMetadata: EncryptionMetadata | null = null;

    // Encryption failures must never silently send a private text in plaintext.
    if (recipientUserId && type === 'text' && finalContent) {
      const encrypted = await encryptForUser(finalContent, recipientUserId);
      finalContent = encrypted.encryptedContent;
      encryptionMetadata = encrypted.metadata;
      isEncrypted = true;
    }

    if (clientId && (await supabase.auth.getSession()).data.session?.user.id!==user.id) throw Error('Sign in again.');
    const messageData: TablesInsert<'messages'> = {
      ...(clientId ? {id:clientId}:{}),
      conversation_id: conversationId,
      sender_id: user.id,
      content: finalContent,
      message_type: type,
      is_encrypted: isEncrypted,
      encryption_metadata: encryptionMetadata ? {...encryptionMetadata} : null,
    };

    if (quoteId) messageData.reply_to_message_id=quoteId;
    if (fileData) {
      messageData.file_url = fileData.url;
      messageData.file_name = fileData.name;
      messageData.file_size = fileData.size;
    }

    if (replyToChannelMessageId) {
      messageData.reply_to_channel_message_id = replyToChannelMessageId;
    }

    const insertion = supabase.from('messages').insert(messageData).select();
    const {data,error,status} = await (clientId ? insertion.abortSignal(AbortSignal.timeout(15000)) : insertion).single();
    if(error && clientId)throw Object.assign(new Error(status===403?'This chat no longer accepts your messages.':'Could not send. Your draft is still here.'),{status,code:error.code});

    if (error) return null;
    if (recipientUserId && !encryptionReady) {
      void queryClient.invalidateQueries({queryKey:['messages',user.id,conversationId]});
    }
    setMessages(previous => previous.some(message => message.id === data.id) ? previous : [...previous, {
      ...data, content, sender: ownProfile || { user_id: user.id } as Profile, commentCount: 0,
      message_type: data.message_type as MessageWithSender['message_type'],
    }]);

    // Refresh the list without blocking the composer on a second round trip.
    void queryClient.invalidateQueries({queryKey:['conversations', user.id]});
    void supabase
      .from('conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', conversationId).then(() => {});

    return data;
  };

  const uploadFile = async (file: File): Promise<{ url: string; name: string; size: number } | null> => {
    if (!user) return null;

    // Define allowed MIME types and their valid extensions
    const ALLOWED_TYPES: Record<string, string[]> = {
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/gif': ['.gif'],
      'image/webp': ['.webp'],
      'application/pdf': ['.pdf'],
      'audio/mpeg': ['.mp3'],
      'audio/webm': ['.webm'],
      'audio/ogg': ['.ogg'],
      'audio/wav': ['.wav'],
      'video/mp4': ['.mp4'],
      'video/webm': ['.webm'],
      'text/plain': ['.txt'],
      'application/msword': ['.doc'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    };

    const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB general limit
    const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10MB for images

    // Validate MIME type
    if (!ALLOWED_TYPES[file.type]) {
      console.error('File type not allowed:', file.type);
      return null;
    }

    // Validate extension matches MIME type
    const fileExt = `.${file.name.split('.').pop()?.toLowerCase()}`;
    if (!ALLOWED_TYPES[file.type].includes(fileExt)) {
      console.error('File extension does not match MIME type:', fileExt, file.type);
      return null;
    }

    // Validate file size based on type
    const maxSize = file.type.startsWith('image/') ? MAX_IMAGE_SIZE : MAX_FILE_SIZE;
    if (file.size > maxSize) {
      console.error('File too large:', file.size, 'max:', maxSize);
      return null;
    }

    const ref = await uploadAttachment(user.id, file, fileExt);
    return {
      url: ref,
      name: file.name,
      size: file.size
    };
  };

  const renameRecording = async (message: MessageWithSender, name: string) => {
    if (!user || !conversationId || message.conversation_id !== conversationId ||
        recipientUserId || !canPublish || message.sender_id !== user.id || !message.file_url || !message.file_name)
      throw Error('Choose your own recording in Saved Messages.');
    if (!online) throw Error('Connect to the internet to rename this recording.');
    const patch = renamePatch(message, name);
    let query = supabase.from('messages').update(patch)
      .eq('id', message.id).eq('conversation_id', conversationId).eq('sender_id', user.id)
      .eq('file_url', message.file_url).eq('file_name', message.file_name);
    if (patch.content !== undefined && message.content !== null) query = query.eq('content',message.content);
    const {data, error} = await query.select('id').single();
    if (error || !data) {
      void refetch();
      throw Error('Couldn’t rename this recording. Check your connection and the latest name.');
    }
    setMessages(previous => previous.map(row => row.id === message.id ? {...row,...patch} : row));
    void refetch();
  };

  const updateMessage = async (message: MessageWithSender, content: string, replacement?: File) => {
    if (!canPublish) throw new Error('Only admins can share or edit channel posts.');
    if (!user || !history.split(',').includes(message.conversation_id)) throw new Error('Conversation unavailable.');
    let finalContent = content.trim() || null;
    let metadata: EncryptionMetadata | null = null;
    if (message.is_encrypted) {
      if (!recipientUserId || !finalContent) throw new Error('Unlock encryption before editing this message.');
      const encrypted = await encryptForUser(finalContent, recipientUserId);
      if (!encrypted) throw new Error('Unable to encrypt the edited message.');
      finalContent = encrypted.encryptedContent;
      metadata = encrypted.metadata;
    }
    const patch: TablesUpdate<'messages'> = { content: finalContent, is_encrypted: !!metadata, encryption_metadata: metadata ? {...metadata} : null };
    if (replacement) {
      const uploaded = await uploadFile(replacement);
      if (!uploaded) throw new Error('Upload failed. Use a supported file (images up to 10 MB, other files up to 25 MB).');
      Object.assign(patch, { file_url: uploaded.url, file_name: uploaded.name, file_size: uploaded.size, message_type: replacement.type.startsWith('image/') ? 'image' : 'file' });
    }
    const { data, error } = await supabase.from('messages').update(patch).eq('id', message.id).eq('conversation_id', message.conversation_id).select('id').single();
    if (error || !data) throw error || new Error('Message could not be updated.');
    setMessages(previous => previous.map(row => row.id === message.id ? { ...row, ...patch, content: content.trim() || null } as MessageWithSender : row));
    void refetch();
  };

  const receiptsReady = visible && online && !!recipientUserId && !!live && !error && !waitingForKey;
  return { messages, receiptsReady, loading, online, error, encryptionError, sendMessage, uploadFile, updateMessage, renameRecording, refetch, loadOlder, hasOlder, loadingOlder };
}
