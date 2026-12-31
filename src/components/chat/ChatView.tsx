import { RenameRecording } from './RenameRecording';
import {useProtectedFiles} from './ContentProtection';
import {composeReply,replyTarget,findReply,excerpt} from '@/lib/replyContext';
import {useMessageFocus,type MessageFocus} from '@/hooks/useMessageFocus';
import { StudyArt } from '@/components/StudyArt';
import {fileLabel} from '@/lib/media';
import {scrollToLatest,centerMessage} from '@/lib/threadScroll';
import { useSessionHistory } from '@/hooks/useSessionHistory';
import { callTimeline } from '@/lib/callHistory';
import { sessionNotice } from '@/lib/sessionNotice';
import {useAutoFiles} from '@/hooks/useAutoFiles';
import { useDraft } from '@/hooks/useDraft';
import { submitText } from '@/lib/outbox';
import { ChatPlanner } from './Planner';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useRef, useEffect, useLayoutEffect, lazy, Suspense } from 'react';
import { ThreadSearch } from './ThreadTools';
import { dayLabel } from '@/lib/messageDate';
import { Bell, Radio, ArrowLeft, ChevronDown, Search, MoreVertical, Settings, Phone, User, Bookmark, X } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Composer } from './Composer';
import { Avatar } from './Avatar';
import { EditMessageDialog } from './EditMessageDialog';
import { MessageBubble } from './MessageBubble';
import { ChannelMessageBubble } from './ChannelMessageBubble';
import { SystemMessage } from './SystemMessage';
import { NowPlayingBar } from './NowPlayingBar';
import { useChannelPin } from '@/hooks/useChannelPin';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { studySummary } from '@/lib/studyDetails';
import { CallButton } from './CallButton';
const CallView = lazy(() => import('./CallView').then(module => ({ default: module.CallView })));
const LiveStreamPreview = lazy(() => import('./LiveStreamPreview').then(module => ({ default: module.LiveStreamPreview })));
const LiveStreamView = lazy(() => import('./LiveStreamView').then(module => ({ default: module.LiveStreamView })));
import { ChannelSettingsDialog } from './ChannelSettingsDialog';
import { GroupSettingsDialog } from './GroupSettingsDialog';
import { VoiceRecorder } from './VoiceRecorder';
import { ScheduleCallDialog } from './ScheduleCallDialog';
import { TypingIndicator } from './TypingIndicator';
import { useTypingIndicator } from '@/hooks/useTypingIndicator';
import { useMessages } from '@/hooks/useMessages';
import { useDirectReceipts } from '@/hooks/useDirectReceipts';
import { useAuth } from '@/hooks/useAuth';
import { usePresence } from '@/hooks/usePresence';
import { useCalls } from '@/hooks/useCalls';
import { useLiveStream } from '@/hooks/useLiveStream';
import { callErrorMessage } from '@/lib/callErrors';
import { useReactions } from '@/hooks/useReactions';
import { useVoiceMessage } from '@/hooks/useVoiceMessage';
import { ConversationWithDetails, MessageWithSender } from '@/types/chat';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

import { hasActiveCall } from '@/lib/callActivity';
import { useCallActivity } from '@/hooks/useCallActivity';
import {StudySpace} from './StudySpace';
import {Workspace} from '@/hooks/useStudyPage';
interface ChatViewProps {
  focus?:MessageFocus;
  onDownloads?:()=>void;onSaved?:()=>void;
  visible?: boolean;
  onLecture?: () => void;
  onSession?: (id:string, active:boolean) => void;
  conversation: ConversationWithDetails;
  onBack: () => void;
  onForwardMessage?: (message: MessageWithSender) => void;
  onNavigateToDiscussion?: (discussionId: string, replyToMessage?: MessageWithSender) => void;
  onRefreshConversations?: () => void;
  onOpenBrowser?: (url: string) => void;
}

export function ChatView({
  focus,
  visible = true, onSession, onLecture, onDownloads, onSaved,
  conversation,
  onBack,
  onForwardMessage,
  onNavigateToDiscussion,
  onRefreshConversations,
  onOpenBrowser
}: ChatViewProps) {
  const { user } = useAuth();
  const onlineUsers = usePresence();
  const queryClient = useQueryClient();
  const { messages, receiptsReady, loading, online, error: messagesError, sendMessage, uploadFile, updateMessage, renameRecording, refetch, loadOlder, hasOlder, loadingOlder } = useMessages(
    conversation.id,
    conversation.linked_discussion_id,
    conversation.type === 'direct' ? conversation.participants.find(p => p.user_id !== user?.id)?.user_id : undefined,
    null,
    conversation.type !== 'channel' || conversation.participants.some(p => p.user_id === user?.id && ['admin', 'owner'].includes(p.role)),
    conversation.historyIds, conversation.cleared_at, visible
  );
  useAutoFiles(messages,visible && online);
  const { reactions, fetchReactions, toggleReaction } = useReactions(conversation.id);
  const [messageText,setMessageText]=useDraft(user?.id,conversation.id);
  const [planner,setPlanner]=useState(false);
  const [sendError,setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showChannelSettings, setShowChannelSettings] = useState(false);
  const [showGroupSettings, setShowGroupSettings] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [messageToDelete, setMessageToDelete] = useState<MessageWithSender | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [clip, setClip] = useState<MessageWithSender | null>(null);
  const [messageToEdit, setMessageToEdit] = useState<MessageWithSender | null>(null);
  const [replyingTo, setReplyingTo] = useState<MessageWithSender | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [showLiveStreamPreview, setShowLiveStreamPreview] = useState(false);
  const [showScheduleCall, setShowScheduleCall] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [isStartingStream, setIsStartingStream] = useState(false);
  const [isJoiningCall, setIsJoiningCall] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);
  const inCall = useCallActivity();
  const [isStreamMinimized, setIsStreamMinimized] = useState(false);
  const [searching,setSearching] = useState(false);
  const [away,setAway] = useState(false);
  useEffect(()=>{
    if (!visible || !searching) return;
    const close = (event:Event) => {event.preventDefault();event.stopImmediatePropagation();setSearching(false);};
    window.addEventListener('studygram-back',close,true);
    return ()=>window.removeEventListener('studygram-back',close,true);
  },[visible,searching]);
  const scrollContainer = useRef<HTMLDivElement>(null);
  const historyScroll = useRef<number | null>(null);
  const lastMessageId = useRef<string | null>(null);
  const reading = useRef<{id:string;top:number} | null>(null);
  useLayoutEffect(() => { lastMessageId.current = null; historyScroll.current = null; reading.current=null; }, [conversation.id]);
  const showOlder = () => {
    historyScroll.current = scrollContainer.current?.scrollHeight || null;
    void loadOlder();
  };


  // Voice message hook
  const { sendVoiceMessage, isUploading: isUploadingVoice } = useVoiceMessage({
    quoteId: replyTarget(replyingTo),
    conversationId: conversation.id,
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

  const isGroup = conversation.type === 'group';
  const isChannel = conversation.type === 'channel';
  const isSavedMessages = !!conversation.isSavedMessages || (conversation.type === 'direct' && conversation.participants.length === 1 && conversation.participants[0].user_id === user?.id);
  const { pinned, available: pinsAvailable, busy: pinBusy, changePin } = useChannelPin(conversation.id, isChannel);
  const [showPinned, setShowPinned] = useState(false);
  useEffect(() => setShowPinned(false), [conversation.id]);
  const otherParticipant = conversation.participants.find(p => p.user_id !== user?.id);
  const otherProfile = otherParticipant?.profile;

  // Check if current user can send messages (owner/admin for channels, anyone for groups/direct)
  const currentUserParticipant = conversation.participants.find(p => p.user_id === user?.id);
  const canSendMessages = !isChannel || currentUserParticipant?.role === 'owner' || currentUserParticipant?.role === 'admin';
  const isAdminOrOwner = currentUserParticipant?.role === 'owner' || currentUserParticipant?.role === 'admin';

  // Calls for groups
  const {
    activeCall,
    participants: callParticipants,
    isInCall,
    localStream: useCallsLocalStream,
    remoteStreams: useCallsRemoteStreams,
    isRecording: isCallRecording,
    connectionStatus,
    isMuted,
    isVideoOff,
    isScreenSharing,
    startCall,
    joinCall,
    leaveCall,
    endCall,
    toggleMute,
    toggleVideo,
    toggleScreenShare,
    startRecording,
    stopRecording
  } = useCalls(isChannel || isGroup ? null : conversation.id); // Don't use for channels

  const location = useLocation();
  const navigate = useNavigate();

  // Live stream for channels
  const {
    activeStream,
    studyRoom, participants: streamParticipants,
    isInStream,
    localStream: useLiveStreamLocalStream,
    remoteStreams,
    isRecording: isStreamRecording,
    handRaised,
    noiseSuppression,
    isMuted: isStreamMuted,
    connectionStatus: streamConnectionStatus,
    startStream,
    joinStream,
    leaveStream,
    endStream,
    raiseHand,
    lowerHand,
    toggleMute: toggleStreamMute,
    unmuteParticipant,
    muteParticipant,
    toggleNoiseSuppression,
    updateStreamTitle,
    startRecording: startStreamRecording,
    stopRecording: stopStreamRecording
  } = useLiveStream(isChannel || isGroup ? conversation.id : null);
  const directHistory=conversation.type==='direct' && !isSavedMessages ? conversation.historyIds?.join(',') || conversation.id : undefined;
  const directPair = !!directHistory && conversation.participants.length === 2;
  useDirectReceipts(scrollContainer, messages, directPair && receiptsReady ? user?.id : undefined);
  const pastSessions=useSessionHistory(user?.id,isSavedMessages?undefined:conversation.id,messages,
    activeStream?.id || activeCall?.id,directHistory,conversation.cleared_at);
  const timeline=useMemo(()=>callTimeline(messages,pastSessions,user?.id||'',!!directHistory,!!hasOlder,conversation.cleared_at),
    [messages,pastSessions,user?.id,directHistory,hasOlder,conversation.cleared_at]);

  const acceptedCall = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { autoJoin?: boolean; callId?: string } | null;
    const room = isChannel || isGroup;
    const activeId = room ? activeStream?.id : activeCall?.id;
    if (!state?.autoJoin || !state.callId || activeId !== state.callId || acceptedCall.current === state.callId) return;
    if (hasActiveCall()) return;
    acceptedCall.current = state.callId;
    const joining = room ? joinStream(state.callId, true) : joinCall(state.callId, 'voice');
    void joining.catch(error => toast.error(error instanceof Error ? error.message : 'Could not join the call.'));
  }, [location.state, activeCall?.id, activeStream?.id, isChannel, isGroup, isAdminOrOwner, joinStream, joinCall]);

  useEffect(() => {
    onSession?.(conversation.id,isInCall || isInStream);
    if (!isInCall && !isInStream) setIsStreamMinimized(false);
  },[conversation.id,isInCall,isInStream,onSession]);

  // Typing indicator
  const { typingUsers, handleTyping } = useTypingIndicator(conversation.id);

  const handleStartCall = async () => {
    if (hasActiveCall()) { toast.error('Leave the current session before joining another.'); return; }
    if (isSavedMessages) return;
    if (isJoiningCall) return;
    setCallError(null);
    if (isChannel || isGroup) {
      // For rooms, show the live stream preview
      setShowLiveStreamPreview(true);
    } else {
      setIsJoiningCall(true);
      try {
        const callId = await startCall('voice');
        if (callId) toast.success('Voice call started');
      } catch (error) {
        setCallError(callErrorMessage(error));
        toast.error(callErrorMessage(error));
      } finally { setIsJoiningCall(false); }
    }
  };

  const handleStartLiveStream = async (title: string) => {
    if (hasActiveCall()) { toast.error('Leave the current session before joining another.'); return; }
    console.log('handleStartLiveStream called with title:', title);
    setShowLiveStreamPreview(false); // Close preview immediately
    setIsStartingStream(true);
    let streamId: string | null = null;
    try { streamId = await startStream(title); }
    catch (error) { setCallError(callErrorMessage(error)); toast.error(callErrorMessage(error)); }
    finally { setIsStartingStream(false); }
    console.log('startStream returned:', streamId);
    if (streamId) {
      toast.success('Live stream started');
    }
  };

  const handleJoinCall = async () => {
    if (hasActiveCall()) { toast.error('Leave the current session before joining another.'); return; }
    if (isJoiningCall) return;
    setCallError(null);
    setIsJoiningCall(true);
    try {
      if ((isChannel || isGroup) && activeStream) {
        await joinStream(activeStream.id, true);
      } else if (activeCall) {
        await joinCall(activeCall.id, activeCall.call_type);
      }
    } catch (error) {
      setCallError(callErrorMessage(error));
      console.error('Error in handleJoinCall:', error);
      toast.error(error instanceof Error ? error.message : 'Could not join the call. Check microphone permission and your connection.');
    } finally { setIsJoiningCall(false); }
  };

  const currentParticipant = callParticipants.find(p => p.user_id === user?.id);
  const participantMuted = currentParticipant?.is_muted ?? isMuted;
  const participantVideoOff = currentParticipant?.is_video_off ?? isVideoOff;

  useLayoutEffect(() => {
    const container = scrollContainer.current;
    if(!visible || !container?.clientHeight)return;
    if (historyScroll.current !== null && !loadingOlder && container) {
      container.scrollTop += container.scrollHeight - historyScroll.current;
      historyScroll.current = null;
    } else if (historyScroll.current === null) {
      const newestId = timeline[timeline.length - 1]?.id || null;
      if (container && reading.current && lastMessageId.current) {
        const target=document.getElementById(reading.current.id);
        if (target && container.contains(target)) container.scrollTop+=target.getBoundingClientRect().top-container.getBoundingClientRect().top-reading.current.top;
      } else if (newestId !== lastMessageId.current) scrollToLatest(container);
      lastMessageId.current = newestId;
    }
  }, [timeline, loadingOlder,visible]);

  const reactionIds = messages.map(m => m.id).join(',');
  useEffect(() => {
    if (online && reactionIds) void fetchReactions(reactionIds.split(','));
  }, [online,reactionIds,fetchReactions]);

  useProtectedFiles(messages,conversation.id);
  const {rows,jump}=useMessageFocus(scrollContainer,messages,focus,loading,hasOlder,loadingOlder,showOlder,online,refetch);
  const sendingNow = useRef(false);
  const handleSend = async (time?:number) => {
    if (!user || !canSendMessages || !messageText.trim() || sending || sendingNow.current) return false;
    sendingNow.current = true;
    setSendError(null);

    setSending(true);
    try {
      if(conversation.type==='direct' && !isSavedMessages && !otherParticipant)throw new Error('Contact unavailable.');
      const quote=replyTarget(replyingTo);
      const text=composeReply(messageText,replyingTo);
      const status=await submitText({owner:user.id,chat:conversation.id,label:displayName,text,roomType:conversation.type,
        peer:conversation.type==='direct'?otherParticipant?.user_id:undefined,quote},time,id=>sendMessage(text,'text',undefined,undefined,id,quote));
      setMessageText('');setReplyingTo(null);
      if(status!=='sent')toast.success(status==='scheduled'?'Message scheduled':'In outbox · Sends when StudyGram is open and connected.');
      return true;
    } catch (error) {
      setSendError(error instanceof Error ? error.message : 'Message was not sent. Check your connection.');
      return false;
    } finally { sendingNow.current = false; setSending(false); }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'file') => {
    if (!canSendMessages) return;
    const file = e.target.files?.[0];
    if (!file) return;

    setSending(true);
    try {
      const uploadedFile = await uploadFile(file);
      if (!uploadedFile || !await sendMessage('', type, uploadedFile,undefined,undefined,replyTarget(replyingTo))) throw new Error();
      setReplyingTo(null);
    } catch {
      toast.error('Attachment not sent. Check the file and connection, then retry.');
    } finally {
      setSending(false);
      e.target.value = '';
    }
  };

  // Handle message deletion
  const handleDeleteMessage = async () => {
    if (!messageToDelete) return;

    try {
      const { error, data } = await supabase.from('messages').delete()
        .eq('id', messageToDelete.id)
        .eq('conversation_id',messageToDelete.conversation_id)
        .select('id').single();

      if (error || !data) throw error || new Error('Message was not removed.');

      toast.success('Message deleted');
      refetch();
    } catch (error) {
      console.error('Error deleting message:', error);
      toast.error('Failed to delete message');
    } finally {
      setDeleteDialogOpen(false);
      setMessageToDelete(null);
    }
  };

  // Open delete confirmation
  const openDeleteDialog = (message: MessageWithSender) => {
    setMessageToDelete(message);
    setDeleteDialogOpen(true);
  };

  // Open edit dialog
  const openEditDialog = (message: MessageWithSender) => {
    setMessageToEdit(message);
    setEditDialogOpen(true);
  };

  // Handle reply
  const handleReply = (message: MessageWithSender) => {
    setReplyingTo(message);
  };

  // Display name and status for header
  const displayName = isSavedMessages ? 'Saved Messages' : isGroup || isChannel
    ? conversation.name || 'Unnamed'
    : (otherProfile?.full_name || otherProfile?.username || 'Unknown');

  const statusText = isSavedMessages ? 'Your private cloud notebook' : isGroup
    ? `${conversation.participants.length} member${conversation.participants.length===1?'':'s'}`
    : isChannel
      ? `${conversation.participants.length} subscriber${conversation.participants.length===1?'':'s'}`
      : (onlineUsers.has(otherProfile?.user_id || '')
        ? 'online'
        : otherProfile?.last_seen
          ? `last seen ${new Date(otherProfile.last_seen).toLocaleString()}`
          : 'offline');

  // Show connecting screen while starting stream
  if (isStartingStream && (isChannel || isGroup)) {
    return (
      <div className="sg-call-shell items-center justify-center" role="status">
        <div className="animate-pulse mb-4">
          <Radio className="h-16 w-16 text-primary" />
        </div>
        <h2 className="text-xl font-semibold text-white mb-2">Opening your audio room…</h2>
        <p className="text-gray-400">Please allow microphone access when prompted</p>
      </div>
    );
  }

  // Show live stream preview for channels
  if (showLiveStreamPreview && (isChannel || isGroup)) {
    return (
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center bg-background text-muted-foreground">Opening session…</div>}><LiveStreamPreview
        channelName={conversation.name || 'Channel'}
        channelAvatar={conversation.avatar_url || undefined}
        subscriberCount={conversation.participants.length}
        onStart={handleStartLiveStream}
        onSchedule={() => {
          setShowLiveStreamPreview(false);
          setShowScheduleCall(true);
        }}
        onClose={() => setShowLiveStreamPreview(false)}
      /></Suspense>
    );
  }

  return (
    <Workspace.Provider value={{room:isInStream?studyRoom:undefined,rail:true}}>
    <div className="sg-conversation">
    <div className={cn(
      "flex flex-col min-w-0 flex-1 h-full min-h-0 relative overflow-clip bg-chat-bg text-foreground"
    )}>
      {isInCall && activeCall && !isChannel && (
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center bg-background text-muted-foreground">Opening session…</div>}><CallView
        isMinimized={isStreamMinimized}
        onMinimize={() => setIsStreamMinimized(prev => !prev)}
        callType="voice"
        peerName={otherProfile?.full_name || otherProfile?.username || 'Voice call'}
        peerAvatar={otherProfile?.avatar_url || undefined}
        recordedBy={activeCall.recorded_by}
        startedAt={activeCall.started_at}
        participants={callParticipants}
        localStream={useCallsLocalStream}
        remoteStreams={useCallsRemoteStreams}
        isCallStarter={activeCall.started_by === user?.id}
        onLeave={leaveCall}
        onEnd={endCall}
        onToggleMute={toggleMute}
        isMuted={isMuted}
        isRecording={isCallRecording}
        onStartRecording={startRecording}
        onStopRecording={stopRecording}
        connectionStatus={connectionStatus}
      /></Suspense>
      )}
      {callError && !inCall && <div role="alert" className="absolute top-16 left-3 right-3 z-30 rounded-2xl border border-rose-400/20 bg-card p-4 shadow-xl">
        <p className="text-sm font-semibold">Couldn’t connect the call</p><p className="mt-1 text-xs text-muted-foreground">{callError}</p>
        <div className="mt-2 flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => { if (!hasActiveCall()) navigate('/install'); }}>Check microphone</Button>
          <Button variant="ghost" size="sm" onClick={() => setCallError(null)}>Dismiss</Button>
        </div>
      </div>}
      {/* One live-room instance stays mounted while minimizing; playback settings survive. */}
      {isInStream && activeStream && (isChannel || isGroup) && (
        <Suspense fallback={<div role="status" className="flex h-full items-center justify-center bg-background text-muted-foreground">Opening session…</div>}><LiveStreamView
          channelName={conversation.name || 'Channel'}
          channelAvatar={conversation.avatar_url || undefined}
          participants={streamParticipants}
          isAdmin={isAdminOrOwner}
          isMuted={isStreamMuted}
          isRecording={isStreamRecording}
          recordedBy={activeStream.recorded_by}
          startedAt={activeStream.started_at}
          connectionStatus={streamConnectionStatus}
          streamTitle={activeStream.livestream_title || 'Live Stream'}
          currentUserId={user?.id || ''}
          onToggleMute={toggleStreamMute}
          onLeave={leaveStream}
          onEnd={endStream}
          onStartRecording={startStreamRecording}
          onStopRecording={stopStreamRecording}
          onRaiseHand={raiseHand}
          onLowerHand={lowerHand}
          onUnmuteParticipant={unmuteParticipant}
          onMuteParticipant={muteParticipant}
          onUpdateTitle={updateStreamTitle}
          handRaised={handRaised}
          noiseSuppression={noiseSuppression}
          onToggleNoiseSuppression={toggleNoiseSuppression}
          onMinimize={() => setIsStreamMinimized(prev => !prev)}
          isMinimized={isStreamMinimized}
          remoteStreams={remoteStreams}
          localStream={useLiveStreamLocalStream}
          isStreamStarter={activeStream.started_by === user?.id}
        /></Suspense>
      )}
      <header className="flex min-h-[60px] items-center gap-0.5 border-b border-border bg-card px-1.5 py-1.5 md:px-4 shrink-0">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back to chats" className="shrink-0 rounded-full text-primary">
          <ArrowLeft className="size-[22px]" />
        </Button>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-0.5 text-left focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default"
          disabled={isSavedMessages || (isGroup && !isAdminOrOwner) || (!isGroup && !isChannel && !otherProfile)}
          onClick={() => {
            if (isGroup && isAdminOrOwner) setShowGroupSettings(true);
            else if (isChannel) setShowChannelSettings(true);
            else if (!isGroup && !isSavedMessages) setShowEditProfile(true);
          }}>
          {isSavedMessages ? <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Bookmark className="size-5"/></span> :
            <Avatar src={isGroup || isChannel ? conversation.avatar_url : otherProfile?.avatar_url} name={displayName}
              size="md" userId={isGroup || isChannel ? undefined : otherProfile?.user_id}
              type={isGroup ? 'group' : isChannel ? 'channel' : 'user'} />}
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold leading-5">{displayName}</span>
            <span className={cn('mt-0.5 block truncate text-[13px] leading-4', !isChannel && !isGroup && onlineUsers.has(otherProfile?.user_id || '') ? 'text-primary' : 'text-muted-foreground')}>{statusText}</span>
          </span>
        </button>
        <Button variant="ghost" size="icon" aria-label="Find messages" className="hidden rounded-full sm:inline-flex" onClick={()=>setSearching(v=>!v)}><Search className="size-5"/></Button>
        {/* Call button for direct messages */}
        {!isGroup && !isChannel && !isSavedMessages && (
          <CallButton
            pending={isJoiningCall}
            onStartCall={handleStartCall}
            canStartCall={true}
            hasActiveCall={!!activeCall && !isInCall}
            onJoinCall={handleJoinCall}
          />
        )}

        {/* Call button for groups and channels */}
        {(isGroup || isChannel) && (
          <CallButton
            pending={isJoiningCall}
            onStartCall={handleStartCall}
            canStartCall={isAdminOrOwner}
            hasActiveCall={isChannel || isGroup ? (!!activeStream && !isInStream) : (!!activeCall && !isInCall)}
            onJoinCall={handleJoinCall}
          />
        )}

        {/* Menu button */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Conversation actions" className="shrink-0 rounded-full text-muted-foreground"
            >
              <MoreVertical className="h-5 w-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={()=>setPlanner(true)}><Bell className="mr-2 size-4"/>Planner and outbox</DropdownMenuItem>
            <DropdownMenuItem onSelect={()=>setSearching(true)}><Search className="mr-2 size-4"/>Find messages</DropdownMenuItem>
            {(isGroup || isChannel) && <DropdownMenuItem onSelect={() => setShowScheduleCall(true)}><Phone className="mr-2 size-4" />Upcoming calls</DropdownMenuItem>}
            {(isGroup || isChannel) && onLecture && <DropdownMenuItem onSelect={()=>{
              if (hasActiveCall() || activeStream) { toast('Finish regular audio before opening the lecture pilot.'); return; }
              onLecture();
            }}><Radio className="mr-2 size-4" />Lecture pilot</DropdownMenuItem>}
            {/* Call options for direct chats */}
            {!isGroup && !isChannel && !isSavedMessages && (
              <>
                <DropdownMenuItem onClick={() => handleStartCall()}>
                  <Phone className="h-4 w-4 mr-2" />
                  Voice Call
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowEditProfile(true)}>
                  <User className="h-4 w-4 mr-2" />
                  View Profile
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {isGroup && isAdminOrOwner && (
              <DropdownMenuItem onClick={() => setShowGroupSettings(true)}>
                <Settings className="h-4 w-4 mr-2" />
                Group Settings
              </DropdownMenuItem>
            )}
            {isChannel && isAdminOrOwner && (
              <DropdownMenuItem onClick={() => setShowChannelSettings(true)}>
                <Settings className="h-4 w-4 mr-2" />
                Channel Settings
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {visible&&<StudySpace title={displayName} messages={messages} live={!!activeStream} inClass={isInStream}
        joining={isJoiningCall} action={()=>isInStream?setIsStreamMinimized(false):void handleJoinCall()}
        saved={onSaved} downloads={onDownloads} hasOlder={hasOlder} older={showOlder} loading={loadingOlder}/>}
      {(isChannel || isGroup) && activeStream && !isInStream && (
        <div className="flex shrink-0 items-center gap-3 border-b bg-primary/5 px-4 py-2">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-primary">Live audio</div>
            <div className="truncate text-sm">{activeStream.livestream_title || displayName}</div>
          </div>
          <Button size="sm" disabled={isJoiningCall} onClick={handleJoinCall} className="rounded-full">Join muted</Button>
        </div>
      )}
      {searching && <ThreadSearch messages={messages} onClose={()=>setSearching(false)}
        hasOlder={hasOlder} loadingOlder={loadingOlder} showOlder={showOlder}/>}

      {/* Group Settings Dialog */}
      {isGroup && (
        <GroupSettingsDialog
          open={showGroupSettings}
          onClose={() => setShowGroupSettings(false)}
          group={conversation}
          isOwner={currentUserParticipant?.role === 'owner'}
          isAdmin={currentUserParticipant?.role === 'admin'}
          onRefresh={onRefreshConversations || (() => { })}
        />
      )}

      {/* Channel Settings Dialog */}
      {isChannel && (
        <ChannelSettingsDialog
          open={showChannelSettings}
          onClose={() => setShowChannelSettings(false)}
          channel={conversation}
          isOwner={currentUserParticipant?.role === 'owner'}
          onRefresh={onRefreshConversations || (() => { })}
        />
      )}

      {/* A contact profile is read-only; editing your own profile belongs in Settings. */}
      {!isGroup && !isChannel && !isSavedMessages && otherProfile && <Dialog open={showEditProfile} onOpenChange={setShowEditProfile}>
        <DialogContent aria-describedby={undefined} className="rounded-3xl">
          <DialogTitle>{otherProfile.full_name || otherProfile.username}</DialogTitle>
          <div className="flex items-center gap-3"><Avatar name={displayName} src={otherProfile.avatar_url} userId={otherProfile.user_id} size="lg" /><span className="text-sm text-muted-foreground">@{otherProfile.username}</span></div>
          {otherProfile.bio && <p className="text-sm whitespace-pre-wrap">{otherProfile.bio}</p>}
          {otherProfile.study_details && <p className="text-sm text-muted-foreground">{studySummary(otherProfile.study_details)}</p>}
          <div className="flex flex-wrap gap-2">{otherProfile.interests?.map(interest => <span key={interest} className="rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">{interest}</span>)}</div>
        </DialogContent>
      </Dialog>}

      <NowPlayingBar onOpenSource={source => navigate('/', { state: { conversationId: source.conversationId } })} />
      {isChannel && pinned && <div className="flex items-center gap-2 border-b border-border bg-primary/10 px-4 py-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setShowPinned(true)}><span className="block text-xs font-semibold text-primary">Pinned message</span><span className="block truncate text-sm">{pinned.file_url?fileLabel(pinned.content || pinned.file_name || 'Attachment'):pinned.content}</span></button>
        {isAdminOrOwner && <Button variant="ghost" size="sm" disabled={pinBusy} onClick={() => void changePin(null)}>Unpin</Button>}
      </div>}
      {pinned && <Dialog open={showPinned} onOpenChange={setShowPinned}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl" aria-describedby={undefined}>
          <DialogTitle>Pinned channel post</DialogTitle>
          <ChannelMessageBubble message={pinned} reactions={reactions[pinned.id] || []} onToggleReaction={emoji => void toggleReaction(pinned.id, emoji)} sourceName={displayName} onOpenBrowser={onOpenBrowser} onOpenComments={conversation.linked_discussion_id ? () => { setShowPinned(false); onNavigateToDiscussion?.(conversation.linked_discussion_id!, pinned); } : undefined} />
          <Button variant="secondary" onClick={() => {
            const node = document.getElementById(`message-${pinned.id}`);
            if (node) { setShowPinned(false); centerMessage(node,'smooth'); }
            else toast.info('This post is older than the loaded history. Read it here, or load earlier messages to locate it.');
          }}>Locate in history</Button>
        </DialogContent>
      </Dialog>}
      {/* Messages */}
      <ChatPlanner chat={conversation.id} open={planner} close={()=>setPlanner(false)} onPlan={canSendMessages&&messageText.trim()?handleSend:undefined}/>
      <div className="sg-paper relative flex min-h-0 flex-1 flex-col overflow-clip">
      {(!online || (messagesError && messages.length>0)) && <button type="button" disabled={!online} onClick={()=>void refetch()} className="z-10 w-full bg-accent p-1.5 text-center text-xs text-foreground">
        {!online ? (messages.length ? 'Offline · Showing saved messages' : 'Offline') : 'Couldn’t refresh · Tap to retry'}
      </button>}
      <div ref={scrollContainer} data-thread-scroll className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain py-3" onScroll={event=>{
        const node=event.currentTarget;
        const distance=node.scrollHeight-node.scrollTop-node.clientHeight;
        setAway(distance>240);
        const top=node.getBoundingClientRect().top;
        const first=distance>160 && Array.from(node.querySelectorAll<HTMLElement>('.sg-thread-row')).find(el=>el.getBoundingClientRect().bottom>top);
        reading.current=first?{id:first.id,top:first.getBoundingClientRect().top-top}:null;
      }}>
        {online && hasOlder && <div className="text-center mb-3"><Button variant="secondary" size="sm" onClick={showOlder} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Earlier messages'}</Button></div>}
        {!online && !timeline.length && !loading ? (
          <div className="grid h-full place-items-center px-5"><p className="rounded-xl bg-card p-4 text-center text-sm">Reconnect to get messages for this chat.</p></div>
        ) : messagesError && messages.length === 0 ? (<div role="alert" className="p-8 text-center text-muted-foreground"><p>Could not load messages.</p><Button variant="secondary" onClick={() => refetch()} className="mt-3">Try again</Button></div>) : loading ? (
          <div role="status" aria-label="Opening conversation" className="mx-auto flex h-full max-w-3xl flex-col justify-end gap-3 p-4">
            <div className="h-14 w-2/3 animate-pulse rounded-2xl bg-card/80"/>
            <div className="ml-auto h-10 w-1/2 animate-pulse rounded-2xl bg-primary/15"/>
            <div className="h-12 w-3/4 animate-pulse rounded-2xl bg-card/80"/>
          </div>
        ) : timeline.length === 0 ? (
          <div className="grid h-full place-items-center px-5">
            <div className="flex max-w-xs flex-col items-center rounded-2xl bg-card/90 p-5 text-center shadow-sm">
              <StudyArt className="mb-2 w-32 max-h-[23dvh]" scene={isSavedMessages?'files':isChannel?'broadcast':'chats'}/>
              <p className="font-semibold">{isSavedMessages?'Your saved messages':isChannel?'No posts yet':'No messages yet'}</p>
              <p className="mt-1 text-sm text-muted-foreground">{isSavedMessages?'Keep notes, files and forwarded messages here.':isChannel?(canSendMessages?'Publish the first post.':'Posts will appear here.'):'Send a message to start the conversation.'}</p>
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl px-2 md:px-5">
            {timeline.map((message, index) => {
              const prev=timeline[index-1];
              const day=dayLabel(message.created_at,prev?.created_at);
              if('event' in message){
                const Icon=message.event==='end'?Radio:Phone;
                return <div key={message.id} id={'message-'+message.id} className="sg-thread-row my-3 text-center">
                  {day && <div className="mb-2 text-xs text-muted-foreground">{day}</div>}
                  <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl border bg-card px-3 py-2 text-xs shadow-sm">
                    <Icon className={cn('size-4',message.missed?'text-destructive':'text-primary')}/>
                    <span className={cn('font-medium',message.missed && 'text-destructive')}>{message.label}</span>
                    {message.detail && <span className="tabular-nums">{message.detail}</span>}
                    <time className="text-muted-foreground" dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}</time>
                  </div>
                </div>;
              }
              const showAvatar = !!day || !prev || 'event' in prev || prev?.sender_id!==message.sender_id || prev?.message_type==='system';
              const renderMessage = () => {
              const notice = (isChannel || isGroup) && message.message_type === 'text'
                ? sessionNotice(message, activeStream, pastSessions) : null;
              if (notice && (isChannel || notice.live || notice.endedId || conversation.participants.some(member =>
                member.user_id === message.sender_id && ['owner','admin'].includes(member.role)))) {
                return <div className="my-4 flex justify-center">
                  <div className="flex max-w-[94%] flex-wrap justify-center items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-sm shadow-sm">
                    <span className={cn('size-2 shrink-0 rounded-full', notice.live ? 'bg-emerald-500 motion-safe:animate-pulse' : 'bg-muted-foreground/50')}/>
                    <span className="shrink-0 font-medium">{notice.label}</span>
                    <span className="truncate text-muted-foreground">{notice.title}</span>
                    <time className="shrink-0 text-xs text-muted-foreground" dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}</time>
                    {notice.live && !isInStream && <Button size="sm" className="rounded-full" disabled={isJoiningCall} onClick={handleJoinCall}>Join</Button>}
                  </div>
                </div>;
              }
              // Render older system messages
              if (message.message_type === 'system') {
                const hasActiveCallOrStream = isChannel || isGroup ? activeStream?.id === message.id : activeCall?.id === message.id;
                const isNotInCallOrStream = isChannel || isGroup ? !isInStream : !isInCall;

                return (
                  <SystemMessage
                    key={message.id}
                    content={message.content || ''}
                    timestamp={message.created_at}
                    hasActiveCall={hasActiveCallOrStream && isNotInCallOrStream}
                    onJoinCall={handleJoinCall}
                    isChannel={isChannel}
                    isAdmin={isAdminOrOwner}
                    onDelete={() => openDeleteDialog(message)}
                  />
                );
              }

              // Use ChannelMessageBubble for channels
              if (isChannel) {
                return (
                  <div key={message.id}><ChannelMessageBubble original={findReply(message,rows)} jump={jump}
                    sourceName={displayName}
                    key={message.id}
                    message={message}
                    reactions={reactions[message.id] || []}
                    onToggleReaction={(emoji) => toggleReaction(message.id, emoji)}
                    onOpenComments={conversation.linked_discussion_id ? () => {
                      // Sync user to discussion group before navigating (for members)
                      if (!isAdminOrOwner && user?.id) {
                        try {
                          void supabase.functions.invoke('sync-discussion-members', {
                            body: { channelId: conversation.id, userId: user.id, action: 'add' }
                          }).then(result => {
                            if (result.error) throw result.error;
                            void queryClient.invalidateQueries({ queryKey: ['messages', user.id, conversation.linked_discussion_id] });
                          }).catch(() => toast.error('Unable to access comments. Please try again.'));
                        } catch (error) {
                          console.error('Failed to sync to discussion:', error);
                        }
                      }
                      onNavigateToDiscussion?.(conversation.linked_discussion_id!, message);
                    } : undefined}
                    onForward={onForwardMessage ? () => onForwardMessage(message) : undefined}
                    commentCount={message.commentCount || 0}
                    canForward={isAdminOrOwner}
                    onReply={isAdminOrOwner && !isRecordingVoice && !sending && !isUploadingVoice ?() => handleReply(message):undefined}

                    onEdit={() => openEditDialog(message)}
                    onDelete={() => openDeleteDialog(message)}
                    isAdmin={isAdminOrOwner}
                    onPin={isAdminOrOwner && pinsAvailable ? () => void changePin(message) : undefined}
                    onOpenBrowser={onOpenBrowser}
                  /></div>
                );
              }

              return (
                <MessageBubble original={findReply(message,rows)} jump={jump}
                  sourceName={displayName}
                  direct={directPair}
                  saved={isSavedMessages}
                  onRename={isSavedMessages ? setClip : undefined}
                  key={message.id}
                  message={message}
                  groupLinks={isGroup}
                  showAvatar={isGroup && showAvatar}
                  onForward={onForwardMessage ? (msg) => onForwardMessage(msg) : undefined}
                  isChannelMessage={false}
                  onReply={canSendMessages && !isRecordingVoice && !sending && !isUploadingVoice ? handleReply : undefined}
                  onEdit={(msg) => openEditDialog(msg)}
                  onDelete={(msg) => openDeleteDialog(msg)}

                  isAdmin={isAdminOrOwner}
                  onOpenBrowser={onOpenBrowser}
                />
              );
              };
              return <div key={message.id} id={'message-'+message.id} className={cn('sg-thread-row',showAvatar || isChannel?'mt-2.5':'mt-1')}>
                {day && <div className="mb-3 mt-4 flex justify-center"><time dateTime={message.created_at} className="rounded-full bg-card/90 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">{day}</time></div>}
                {renderMessage()}
              </div>;
            })}
          </div>
        )}
      </div>

      {away && <Button aria-label="Go to latest message" size="icon" variant="secondary"
        onClick={()=>scrollToLatest(scrollContainer.current)}
        className="absolute bottom-3 right-4 size-11 rounded-full border bg-card text-primary shadow-md"><ChevronDown className="size-6"/></Button>}
      </div>
      {/* Typing Indicator */}
      <TypingIndicator
        users={typingUsers}
        className="bg-card text-muted-foreground"
      />

      {/* Input */}
      {canSendMessages ? (
        <div className={cn(
          "shrink-0 px-2 py-2 border-t md:px-4",
          "bg-card border-border"
        )}>
          {sendError && <div role="alert" className="mb-2 flex items-center gap-3 rounded-xl bg-destructive/10 p-3 text-sm">
            <div className="flex-1"><strong>Not sent</strong><p>{sendError}</p></div>
            <Button variant="outline" disabled={sending || !messageText.trim()} onClick={()=>void handleSend()}>Retry</Button>
          </div>}
          {isRecordingVoice ? (
            <VoiceRecorder
              onRecordingComplete={sendVoiceMessage}
              onCancel={() => setIsRecordingVoice(false)}
            />
          ) : (
            <>
            {replyingTo && (
              <div className="mb-2 flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 px-3 py-2">
                <div className="h-8 w-1 rounded-full bg-primary" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-primary">Replying to {replyingTo.sender?.full_name || replyingTo.sender?.username || 'message'}</p>
                  <p className="truncate text-sm text-muted-foreground">{excerpt(replyingTo)}</p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setReplyingTo(null)} className="size-10 rounded-full text-muted-foreground" aria-label="Cancel reply">
                  <X className="size-4"/>
                </Button>
              </div>
            )}
            <Composer onPlan={()=>setPlanner(true)} value={messageText} onChange={value=>{setSendError(null);setMessageText(value);handleTyping();}}
              busy={sending || isUploadingVoice} replying={replyingTo?.id} onSend={()=>void handleSend()}
              placeholder={isSavedMessages?'Save a note':isChannel?'Write a post':'Message'}
              onVoice={()=>setIsRecordingVoice(true)} onFile={handleFileUpload}/>
            </>
          )}
        </div>
      ) : isChannel && conversation.linked_discussion_id ? (
        <div className="p-4 bg-card border-t border-border text-center text-sm text-muted-foreground">Tap Comments below a post to join its conversation.</div>
      ) : isChannel ? (
        <div className="p-3 bg-card border-t border-border text-center text-sm text-muted-foreground">
          Only admins can post to this channel
        </div>
      ) : null}

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Message</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this message? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteMessage} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {clip && isSavedMessages && clip.conversation_id === conversation.id && <RenameRecording
        clip={clip} close={()=>setClip(null)} save={async name=>{
          await renameRecording(clip,name);
          toast.success('Recording renamed');
        }}/>}
      {editDialogOpen && messageToEdit && <EditMessageDialog key={messageToEdit.id} message={messageToEdit} onClose={() => { setEditDialogOpen(false); setMessageToEdit(null); }} onSave={updateMessage} />}

      {/* Schedule Call Dialog */}
      {(isGroup || isChannel) && (
        <ScheduleCallDialog
          canManage={isAdminOrOwner}
          open={showScheduleCall}
          onClose={() => setShowScheduleCall(false)}
          conversationId={conversation.id}
        />
      )}
    </div></div>
    </Workspace.Provider>
  );
}
