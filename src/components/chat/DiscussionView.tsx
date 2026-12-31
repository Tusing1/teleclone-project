import {useProtectedFiles} from './ContentProtection';
import {composeReply,replyTarget,findReply,excerpt} from '@/lib/replyContext';
import {useMessageFocus,type MessageFocus} from '@/hooks/useMessageFocus';
import {scrollToLatest} from '@/lib/threadScroll';
import { useDraft } from '@/hooks/useDraft';
import { submitText } from '@/lib/outbox';
import { ChatPlanner } from './Planner';
import { useState, useRef, useEffect } from 'react';
import { ArrowLeft, MessageCircle, Smile, Paperclip, Send, Image as ImageIcon, Radio, Ban, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Composer } from './Composer';
import { Avatar } from './Avatar';
import { EditMessageDialog } from './EditMessageDialog';
import { FilePreview } from './FilePreview';
import { MessageBubble } from './MessageBubble';
import { VoiceRecorder } from './VoiceRecorder';
import { useMessages } from '@/hooks/useMessages';
import { useAuth } from '@/hooks/useAuth';
import { useReactions } from '@/hooks/useReactions';
import { useVoiceMessage } from '@/hooks/useVoiceMessage';
import { ConversationWithDetails, MessageWithSender } from '@/types/chat';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

interface DiscussionViewProps {
  focus?:MessageFocus;
  conversation: ConversationWithDetails;
  parentChannel?: ConversationWithDetails | null;
  replyToMessage?: MessageWithSender | null;
  onBack: () => void;
  onRefreshConversations?: () => void;
  onOpenBrowser?: (url: string) => void;
}

export function DiscussionView({
  focus,
  conversation,
  parentChannel,
  replyToMessage,
  onBack,
  onRefreshConversations,
  onOpenBrowser
}: DiscussionViewProps) {
  const { user } = useAuth();
  const { messages, loading, online, error: messagesError, sendMessage, uploadFile, updateMessage, refetch, loadOlder, hasOlder, loadingOlder } = useMessages(conversation.id, null, null, replyToMessage?.id);
  const { reactions, fetchReactions, toggleReaction } = useReactions(conversation.id);
  const [messageText,setMessageText]=useDraft(user?.id,conversation.id,replyToMessage?.id);
  const [planner,setPlanner]=useState(false);
  const [sending, setSending] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [replyingTo, setReplyingTo] = useState<MessageWithSender | null>(null);
  const [editingMessage, setEditingMessage] = useState<MessageWithSender | null>(null);
  const [deleteMessage, setDeleteMessage] = useState<MessageWithSender | null>(null);
  const [restrictMember, setRestrictMember] = useState<{ userId: string; username: string } | null>(null);
  const [restrictReason, setRestrictReason] = useState('');
  const [isRestricted, setIsRestricted] = useState(false);
  const scrollContainer = useRef<HTMLDivElement>(null);
  const historyScroll = useRef<number | null>(null);
  const lastMessageId = useRef<string | null>(null);
  useEffect(() => { lastMessageId.current = null; historyScroll.current = null; }, [conversation.id]);
  const showOlder = () => {
    historyScroll.current = scrollContainer.current?.scrollHeight || null;
    void loadOlder();
  };


  // Get user's role in discussion
  const currentUserParticipant = conversation.participants.find(p => p.user_id === user?.id);
  const isAdminOrOwner = currentUserParticipant?.role === 'owner' || currentUserParticipant?.role === 'admin';
  const isMember = currentUserParticipant?.role === 'member';

  // Voice message hook
  const { sendVoiceMessage, isUploading: isUploadingVoice } = useVoiceMessage({
    quoteId: replyTarget(replyingTo),
    conversationId: conversation.id,
    replyToChannelMessageId: replyToMessage?.id,
    onSuccess: () => {
      setReplyingTo(null);
      setIsRecordingVoice(false);
      refetch();
    },
    onError: (error) => {
      toast.error(error.message);
      setIsRecordingVoice(false);
    },
  });

  // Check if current user is restricted
  useEffect(() => {
    const checkRestriction = async () => {
      if (!user?.id || !conversation.id) return;

      const { data } = await supabase
        .from('discussion_restricted_members')
        .select('*')
        .eq('conversation_id', conversation.id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (data) {
        // Check if restriction has expired
        if (data.restricted_until && new Date(data.restricted_until) < new Date()) {
          // Remove expired restriction
          await supabase
            .from('discussion_restricted_members')
            .delete()
            .eq('id', data.id);
          setIsRestricted(false);
        } else {
          setIsRestricted(true);
        }
      } else {
        setIsRestricted(false);
      }
    };

    checkRestriction();
  }, [user?.id, conversation.id]);

  useEffect(() => {
    const container = scrollContainer.current;
    if (historyScroll.current !== null && !loadingOlder && container) {
      container.scrollTop += container.scrollHeight - historyScroll.current;
      historyScroll.current = null;
    } else if (historyScroll.current === null) {
      const newestId = messages[messages.length - 1]?.id || null;
      const nearBottom = !container || container.scrollHeight - container.scrollTop - container.clientHeight < 160;
      if (newestId !== lastMessageId.current && (nearBottom || !lastMessageId.current)) scrollToLatest(container);
      lastMessageId.current = newestId;
    }
  }, [messages, loadingOlder]);

  useProtectedFiles(messages,conversation.id);
  const {rows,jump}=useMessageFocus(scrollContainer,messages,focus,loading,hasOlder,loadingOlder,showOlder,online,refetch);
  const reactionIds = messages.map(m=>m.id).join(',');
  useEffect(() => {
    if (online && reactionIds) void fetchReactions(reactionIds.split(','));
  }, [online,reactionIds,fetchReactions]);

  const sendingNow=useRef(false);
  const handleSend = async (time?:number) => {
    if (!user || !messageText.trim() || sending || sendingNow.current || isRestricted || !replyToMessage) return false;
    sendingNow.current=true;setSending(true);
    try {
      const reply=replyToMessage.id;
      const quote=replyTarget(replyingTo);
      const text=composeReply(messageText,replyingTo);
      const status=await submitText({owner:user.id,chat:conversation.id,label:conversation.name||'Comment',text,roomType:conversation.type,reply,quote},
        time,id=>sendMessage(text,'text',undefined,reply,id,quote));
      setMessageText('');setReplyingTo(null);
      if(status!=='sent')toast.success(status==='scheduled'?'Comment scheduled':'Comment queued · Sends when open and connected.');
      return true;
    } catch { toast.error('Comment not sent. Check access and device storage.');return false; }
    finally{sendingNow.current=false;setSending(false);}
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'file') => {
    const file = e.target.files?.[0];
    if (!file || isRestricted || !replyToMessage) return;

    setSending(true);
    try {
      const uploadedFile = await uploadFile(file);
      if (!uploadedFile || !await sendMessage('',type,uploadedFile,replyToMessage.id,undefined,replyTarget(replyingTo))) throw new Error();
      setReplyingTo(null);
    } catch { toast.error('Attachment not sent. Please retry.'); }
    finally { setSending(false); e.target.value=''; }
  };

  const handleReply = (message: MessageWithSender) => {
    setReplyingTo(message);
  };

  const handleDeleteMessage = async () => {
    if (!deleteMessage) return;

    const { error } = await supabase
      .from('messages')
      .delete()
      .eq('id', deleteMessage.id);

    if (error) {
      toast.error('Failed to delete message');
    } else {
      toast.success('Message deleted');
      refetch();
    }
    setDeleteMessage(null);
  };

  const handleRestrictMember = async () => {
    if (!restrictMember || !user?.id) return;

    // Set restriction for 24 hours
    const restrictedUntil = new Date();
    restrictedUntil.setHours(restrictedUntil.getHours() + 24);

    const { error } = await supabase
      .from('discussion_restricted_members')
      .upsert({
        conversation_id: conversation.id,
        user_id: restrictMember.userId,
        restricted_by: user.id,
        reason: restrictReason || 'Too many messages',
        restricted_until: restrictedUntil.toISOString(),
      });

    if (error) {
      toast.error('Failed to restrict member');
    } else {
      toast.success(`${restrictMember.username} has been restricted for 24 hours`);
    }
    setRestrictMember(null);
    setRestrictReason('');
  };

  // Get comment count - messages replying to the channel message
  const commentCount = loading ? replyToMessage?.commentCount || 0 : messages.filter(m => m.reply_to_channel_message_id === replyToMessage?.id).length;

  // Filter messages for this discussion
  const discussionMessages = replyToMessage ? messages.filter(m => m.reply_to_channel_message_id === replyToMessage.id) : [];

  return (
    <div className="flex flex-col h-full bg-chat-bg">
      {/* Header */}
      <div className="flex min-h-[60px] shrink-0 items-center gap-2 px-2 bg-card border-b border-border">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to channel" onClick={onBack}
          className="shrink-0 text-muted-foreground hover:text-foreground hover:bg-secondary"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>

        <div className="flex-1 min-w-0">
          <h2 className="font-semibold text-foreground flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-primary" />
            {hasOlder ? 'Comments' : `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`}
          </h2>
          {parentChannel && (
            <p className="text-xs text-muted-foreground truncate">
              Post in {parentChannel.name}
            </p>
          )}
        </div>
      </div>

      {/* Parent Message Context */}
      {replyToMessage && (
        <div className="p-3 bg-card border-b border-border">
          <div className="flex items-start gap-3">
            {parentChannel && (
              <Avatar name={parentChannel.name || 'Channel'} src={parentChannel.avatar_url} type="channel" size="sm" />
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-semibold text-primary text-sm">
                  {parentChannel?.name || 'Channel'}
                </span>
                <span className="text-xs text-muted-foreground">channel</span>
              </div>

              {/* Message content preview */}
              {replyToMessage.file_url ? <FilePreview url={replyToMessage.file_url} fileName={replyToMessage.file_name || (replyToMessage.message_type === 'image' ? 'Image.jpg' : 'Attachment')} fileSize={replyToMessage.file_size || undefined} variant="compact" /> : <p className="text-sm text-foreground line-clamp-2">{replyToMessage.content}</p>}

              {/* Message stats */}
              <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                {replyToMessage.view_count !== undefined && (
                  <span className="flex items-center gap-1">
                    👁 {replyToMessage.view_count?.toLocaleString() || 0}
                  </span>
                )}
                <span>
                  {format(new Date(replyToMessage.created_at), 'h:mm a')}
                </span>
              </div>
            </div>
          </div>

          {/* Replies to this post indicator */}
          <div className="flex items-center justify-center my-3">
            <span className="px-3 py-1 text-xs text-muted-foreground bg-secondary rounded-full">
              Replies to this post
            </span>
          </div>
        </div>
      )}

      {/* Messages */}
      {(!online || (messagesError && messages.length>0)) && <button type="button" disabled={!online} onClick={()=>void refetch()} className="z-10 w-full bg-accent p-1.5 text-center text-xs text-foreground">
        {!online ? (messages.length ? 'Offline · Showing saved messages' : 'Offline') : 'Couldn’t refresh · Tap to retry'}
      </button>}
      <ChatPlanner chat={conversation.id} open={planner} close={()=>setPlanner(false)} onPlan={messageText.trim()?handleSend:undefined}/>
      <div ref={scrollContainer} data-thread-scroll className="relative sg-paper min-h-0 flex-1 overflow-y-auto overscroll-contain py-3">
        {online && hasOlder && <div className="text-center mb-3"><Button variant="secondary" size="sm" onClick={showOlder} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Earlier comments'}</Button></div>}
        {!online && !messages.length && !loading ? (
          <div className="grid h-full place-items-center px-5"><p className="rounded-xl bg-card p-4 text-center text-sm">Reconnect to get messages for this chat.</p></div>
        ) : messagesError && messages.length === 0 ? (<div role="alert" className="p-8 text-center text-muted-foreground"><p>Could not load comments.</p><Button variant="secondary" onClick={() => refetch()} className="mt-3">Try again</Button></div>) : loading ? (
          <div role="status" aria-label="Opening conversation" className="mx-auto flex h-full max-w-3xl flex-col justify-end gap-3 p-4">
            <div className="h-14 w-2/3 animate-pulse rounded-2xl bg-card/80"/>
            <div className="ml-auto h-10 w-1/2 animate-pulse rounded-2xl bg-primary/15"/>
            <div className="h-12 w-3/4 animate-pulse rounded-2xl bg-card/80"/>
          </div>
        ) : discussionMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
            <MessageCircle className="w-16 h-16 mb-4 text-muted-foreground" />
            <p className="font-medium">No comments yet</p>
            <p className="text-sm text-center max-w-xs mt-1">
              Be the first to comment on this post
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl px-2 space-y-1">
            {discussionMessages.map((message, index, arr) => {
              const showAvatar = index === 0 || arr[index - 1].sender_id !== message.sender_id;
              const isOwnMessage = message.sender_id === user?.id;
              const canDelete = isOwnMessage || isAdminOrOwner;
              const canReply = !!replyToMessage && !isRestricted && !isRecordingVoice && !sending && !isUploadingVoice; // Replies remain in the selected channel post.

              return (
                <div key={message.id} id={'message-'+message.id} className="group relative scroll-mt-16" >
                  <MessageBubble original={findReply(message,rows)} jump={jump}
                    sourceConversationId={parentChannel?.id}
                    sourceName={parentChannel?.name ? `${parentChannel.name} comments` : conversation.name || 'Comments'}
                    message={message}
                    showAvatar={showAvatar}
                    isChannelMessage={false}
                    isAdmin={isAdminOrOwner}
                    onEdit={isOwnMessage ? setEditingMessage : undefined}
                    onReply={canReply ? handleReply : undefined}
                    onDelete={canDelete ? () => setDeleteMessage(message) : undefined}
                    discussionMode
                    onOpenBrowser={onOpenBrowser}
                  />

                  {/* Admin: Restrict member option */}
                  {isAdminOrOwner && !isOwnMessage && message.sender && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="absolute -right-2 top-0 opacity-0 group-hover:opacity-100 transition-opacity text-amber-500 hover:text-amber-400 hover:bg-secondary"
                      onClick={() => setRestrictMember({
                        userId: message.sender_id,
                        username: message.sender.username || 'User'
                      })}
                    >
                      <Ban className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reply preview */}
      {replyingTo && (
        <div className="px-3 py-2 bg-secondary border-t border-border flex items-center gap-2">
          <div className="w-1 h-8 bg-primary rounded-full" />
          <div className="flex-1 min-w-0">
            <p className="text-xs text-primary font-medium">
              Replying to {replyingTo.sender?.username || 'message'}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              {excerpt(replyingTo)}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-foreground"
            onClick={() => setReplyingTo(null)}
          >
            ✕
          </Button>
        </div>
      )}

      {!replyToMessage && <div className="p-6 text-center border-t border-border bg-card"><MessageCircle className="h-8 w-8 mx-auto mb-3 text-primary" /><p className="font-semibold">Comments belong to channel posts.</p><p className="text-sm text-muted-foreground mt-2">Open a post in {parentChannel?.name || 'the channel'} and tap its comments.</p><Button onClick={onBack} className="mt-4">Back to channel</Button></div>}
      {/* Restriction notice */}
      {isRestricted && (
        <div className="px-3 py-2 bg-red-900/30 border-t border-red-800/50 flex items-center gap-2">
          <Ban className="h-4 w-4 text-red-400" />
          <p className="text-sm text-red-300">
            You are restricted from sending messages in this discussion.
          </p>
        </div>
      )}

      {/* Input - everyone can comment in discussion (unless restricted) */}
      {!isRestricted && replyToMessage && (
        <div className="px-2 py-2 bg-card border-t border-border">
          {isRecordingVoice ? (
            <VoiceRecorder
              onRecordingComplete={sendVoiceMessage}
              onCancel={() => setIsRecordingVoice(false)}
            />
          ) : (
            <Composer onPlan={()=>setPlanner(true)} value={messageText} onChange={setMessageText} busy={sending || isUploadingVoice}
              placeholder={replyingTo?'Write a reply':'Add a comment'} replying={replyingTo?.id}
              onSend={()=>void handleSend()} onVoice={()=>setIsRecordingVoice(true)} onFile={handleFileUpload}/>
          )}
        </div>
      )}

      {editingMessage && <EditMessageDialog key={editingMessage.id} message={editingMessage} onClose={() => setEditingMessage(null)} onSave={updateMessage} />}
      {/* Delete confirmation dialog */}
      <AlertDialog open={!!deleteMessage} onOpenChange={() => setDeleteMessage(null)}>
        <AlertDialogContent className="bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete Message</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to delete this message? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-secondary text-foreground border-border hover:bg-slate-600">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteMessage}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Restrict member dialog */}
      <Dialog open={!!restrictMember} onOpenChange={() => setRestrictMember(null)}>
        <DialogContent className="bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-foreground">Restrict Member</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Restrict {restrictMember?.username} from sending messages for 24 hours.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="reason" className="text-foreground">Reason (optional)</Label>
              <Textarea
                id="reason"
                placeholder="Too many messages, spam, etc."
                value={restrictReason}
                onChange={(e) => setRestrictReason(e.target.value)}
                className="mt-1.5 bg-secondary border-border text-foreground placeholder:text-muted-foreground"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRestrictMember(null)}
              className="border-border text-foreground hover:bg-secondary"
            >
              Cancel
            </Button>
            <Button
              onClick={handleRestrictMember}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              <Ban className="h-4 w-4 mr-2" />
              Restrict
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
