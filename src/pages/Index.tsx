import {RoomShield,protectedFor} from '@/components/chat/ContentProtection';
import { LaunchScreen } from '@/components/LaunchScreen';
import '@/thread.css';
import { lastScreen, rememberScreen } from '@/lib/recentChats';
import { useRecentEnabled } from '@/hooks/useRecent';
import { isNative } from '@/lib/mobile';
import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useConversations } from '@/hooks/useConversations';
import {useRequestUpdates} from '@/hooks/useRequestUpdates';
import { useFriendRequests } from '@/hooks/useFriendRequests';
import { useNotificationSound } from '@/hooks/useNotificationSound';
import { ConversationList } from '@/components/chat/ConversationList';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { DiscussionView } from '@/components/chat/DiscussionView';
import { EmptyState } from '@/components/chat/EmptyState';
import { ChatView } from '@/components/chat/ChatView';
const MedicalMatch=lazy(()=>import('@/components/chat/MedicalMatch'));
const NewChatDialog = lazy(() => import('@/components/chat/NewChatDialog').then(module => ({ default: module.NewChatDialog })));
import { Sidebar } from '@/components/chat/Sidebar';
const ConnectHub = lazy(() => import('@/components/chat/ConnectHub').then(m=>({default:m.ConnectHub})));
const ProfileLinksDialog = lazy(() => import('@/components/chat/ProfileLinksDialog').then(module => ({ default: module.ProfileLinksDialog })));
const CreateGroupDialog = lazy(() => import('@/components/chat/CreateGroupDialog').then(module => ({ default: module.CreateGroupDialog })));
const CreateChannelDialog = lazy(() => import('@/components/chat/CreateChannelDialog').then(module => ({ default: module.CreateChannelDialog })));
const ForwardMessageDialog = lazy(() => import('@/components/chat/ForwardMessageDialog').then(module => ({ default: module.ForwardMessageDialog })));
const EditProfileDialog = lazy(() => import('@/components/chat/EditProfileDialog').then(module => ({ default: module.EditProfileDialog })));
const LecturePilot = lazy(() => import('@/components/chat/LecturePilot'));
const CallsInboxDialog = lazy(() => import('@/components/chat/CallsInboxDialog').then(module => ({ default: module.CallsInboxDialog })));
const InviteJoinDialog = lazy(() => import('@/components/chat/InviteJoinDialog').then(module => ({ default: module.InviteJoinDialog })));
const FriendRequestsDialog = lazy(() => import('@/components/chat/FriendRequestsDialog').then(module => ({ default: module.FriendRequestsDialog })));
const SettingsDialog = lazy(() => import('@/components/chat/SettingsDialog').then(module => ({ default: module.SettingsDialog })));
const InAppBrowser = lazy(() => import('@/components/chat/InAppBrowser').then(module => ({ default: module.InAppBrowser })));
import { InterestsOnboarding } from '@/components/chat/InterestsOnboarding';
const DownloadedFilesDialog = lazy(() => import('@/components/chat/DownloadedFilesDialog').then(module => ({ default: module.DownloadedFilesDialog })));
const RecordingsView = lazy(() => import('@/components/chat/RecordingsView').then(module => ({ default: module.RecordingsView })));
import { EncryptionInitializer } from '@/components/chat/EncryptionInitializer';
import { PWAUpdatePrompt } from '@/components/chat/PWAUpdatePrompt';
import { ConversationWithDetails, MessageWithSender } from '@/types/chat';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Phone, Radio, Bell } from 'lucide-react';
import { internalAppPath } from '@/lib/linkPolicy';
import { handlePageDuringCall } from '@/lib/callNavigation';

export default function Index() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Initialize notification sound listener
  useNotificationSound();



  const {
    conversations,
    archivedConversations, inboxError, allConversations, online, inboxSynced,
    loading: convLoading,
    createConversation,
    createGroup,
    createChannel,
    archiveConversation,
    unarchiveConversation,
    deleteConversation,
    getUserRole,
    getOrCreateSavedMessages,
    forwardToConversation,
    fetchConversations: refetchConversations
  } = useConversations();

  const { pendingCount: friendRequestsCount, getRequestStatus } = useFriendRequests();

  const [clearId,setClearId] = useState<string | null>(null);
  const [sessionId,setSessionId] = useState<string | null>(null);
  const onSession = useCallback((id:string, active:boolean) => {
    setSessionId(current => active ? id : current === id ? null : current);
  },[]);
  const cacheEnabled = useRecentEnabled(user?.id);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(()=>lastScreen(user?.id));
  const [showNewChat, setShowNewChat] = useState(false);
  const [studyBreak,setStudyBreak]=useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [connectOpen,setConnectOpen]=useState(false);
  const [showInviteFriends, setShowInviteFriends] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [pilot, setPilot] = useState<{room:string;name:string}>();
  const [showCallsInbox, setShowCallsInbox] = useState(false);
  const [showFriendRequests, setShowFriendRequests] = useState(false);
  useRequestUpdates(user?.id,connectOpen||showFriendRequests);
  useEffect(()=>{
    const id=user?.id;
    if(id)void import('@/lib/resumeDownload').then(m=>m.pruneParts(id)).catch(()=>{});
  },[user?.id]);
  const [showSettings, setShowSettings] = useState(false);
  const [showDownloaded, setShowDownloaded] = useState(false);
  const [showRecordings, setShowRecordings] = useState(false);
  const [browserUrl, setBrowserUrl] = useState<string | null>(null);
  const handleOpenLink = useCallback(async (url: string) => {
    const internal = internalAppPath(url, window.location.origin);
    if (internal !== null) {
      if (handlePageDuringCall(internal)) return;
      // Home links keep the current conversation and audio intact.
      if (internal !== '/') navigate(internal);
      else toast.info('You’re already in StudyGram. Your conversation stays open.');
      return;
    }
    try {
      const { openNativeLink } = await import('@/lib/openNativeLink');
      if (await openNativeLink(url)) return;
    }
    catch { toast.error('The native browser could not open. Try the link viewer.'); }
    setBrowserUrl(url);
  }, [navigate]);
  const [isMobile, setIsMobile] = useState(()=>window.innerWidth < 768);
  const [forwardDialogMessage, setForwardDialogMessage] = useState<MessageWithSender | null>(null);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(null);
  const [showInterestsOnboarding, setShowInterestsOnboarding] = useState(false);
  const { profile, refreshProfile } = useAuth();
  const [reviewOutbox,setReviewOutbox]=useState(false);

  const [focus,setFocus]=useState<{chat:string;id:string;key:string}>();
  useEffect(()=>{if(focus && focus.chat!==selectedConversationId)setFocus(undefined)},[selectedConversationId,focus]);
  // Discussion group navigation state
  const [discussionContext, setDiscussionContext] = useState<{
    discussionId: string;
    parentChannel: ConversationWithDetails | null;
    replyToMessage: MessageWithSender | null;
  } | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/auth');
    }
  }, [user, authLoading, navigate]);

  // Handle invite code from navigation state
  useEffect(() => {
    const state = location.state as { inviteCode?: string; conversationId?: string; connect?:string; messageId?:string; discussion?:typeof discussionContext } | null;
    if(state?.connect){
      if(state.connect==='requests')setShowFriendRequests(true);
      if(state.connect==='contacts')setShowNewChat(true);
      if(state.connect==='hub')setConnectOpen(true);
      window.history.replaceState({}, document.title);
    }
    if (state?.inviteCode) {
      setPendingInviteCode(state.inviteCode);
      // Clear the state
      window.history.replaceState({}, document.title);
    }
    if (state?.conversationId) {
      setDiscussionContext(state.discussion || null);
      setFocus(state.messageId?{chat:state.conversationId,id:state.messageId,key:location.key}:undefined);
      setShowRecordings(false);
      setShowSettings(false);
      setStudyBreak(false);
      setConnectOpen(false);
      setShowSidebar(false);
      setShowDownloaded(false);
      setSelectedConversationId(state.conversationId);
      void refetchConversations();
      window.history.replaceState({}, document.title);
    }
  }, [location.state,refetchConversations]);

  useEffect(() => {
    const open = (data: { conversationId?: string; type?: string }) => {
      if (data?.conversationId && /^[0-9a-f-]{36}$/i.test(data.conversationId)) {
        setSelectedConversationId(data.conversationId);
        setDiscussionContext(null); setShowRecordings(false);
      } else if (data?.type === 'match') setShowNewChat(true);
    };
    open({ conversationId: new URLSearchParams(location.search).get('conversation') || undefined });
    const listener = (event: MessageEvent) => { if (event.data?.type === 'NOTIFICATION_CLICK') open(event.data.payload); };
    navigator.serviceWorker?.addEventListener('message', listener);
    return () => navigator.serviceWorker?.removeEventListener('message', listener);
  }, [location.search]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const handleSelectUser = async (userId: string) => {
    const conversationId = await createConversation(userId, () => {
      const status=getRequestStatus(userId);
      if (status==='pending_received') { setShowFriendRequests(true); return; }
      if (status==='pending_sent') { toast.info('Your request is pending.'); return; }
      toast.info('Connect before starting a new chat.', {action:{label:'Share profile',onClick:()=>setShowInviteFriends(true)}});
    });
    if (conversationId) {
      setSelectedConversationId(conversationId);
    }
  };

  const handleOpenSavedMessages = async () => {
    const local=allConversations.find(chat=>chat.isSelfChat || chat.isSavedMessages);
    if (local && !local.hidden) {setSelectedConversationId(local.id);return;}
    if (!online) {toast.info('Reconnect to open Saved Messages for the first time.');return;}
    const savedId = await getOrCreateSavedMessages();
    if (savedId) {
      await refetchConversations();
      setSelectedConversationId(savedId);
    }
  };

  // Forwarding opens the destination picker, like Telegram.
  const handleForwardMessage = (message: MessageWithSender) => {
    setForwardDialogMessage(message);
  };

  const handleForwardToConversation = async (message: MessageWithSender, conversationId: string): Promise<boolean> => {
    const success = await forwardToConversation(message, conversationId);
    if (success) {
      toast.success('Message forwarded');
    } else {
      toast.error('Failed to forward message');
    }
    return success;
  };

  const handleCreateGroup = async (name: string, description: string, memberIds: string[]) => {
    const conversationId = await createGroup(name, description, memberIds);
    if (conversationId) {
      setSelectedConversationId(conversationId);
      toast.success('Group created');
    } else {
      toast.error('Failed to create group');
    }
    return conversationId;
  };

  const handleCreateChannel = async (name: string, description: string, enableDiscussion: boolean) => {
    const conversationId = await createChannel(name, description, enableDiscussion);
    if (conversationId) {
      setSelectedConversationId(conversationId);
      toast.success('Channel created');
    } else {
      toast.error('Failed to create channel');
    }
    return conversationId;
  };

  const handleArchiveConversation = async (conversationId: string) => {
    const success = await archiveConversation(conversationId);
    if (success) {
      toast.success('Chat archived');
      if (selectedConversation?.id === conversationId) {
        setSelectedConversationId(null);
      }
    } else {
      toast.error('Failed to archive chat');
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    const success = await deleteConversation(conversationId);
    if (success) {
      toast.success('Chat cleared for you');
      if (selectedConversation?.id === conversationId) {
        setSelectedConversationId(null);
      }
    } else {
      toast.error('Failed to delete');
    }
  };

  const handleUnarchiveConversation = async (conversationId: string) => {
    const success = await unarchiveConversation(conversationId);
    if (success) toast.success('Chat unarchived');
    else toast.error('Could not unarchive this chat.');
    return success;
  };

  const handleNavigateToDiscussion = async (discussionId: string, parentChannel?: ConversationWithDetails, replyToMessage?: MessageWithSender) => {
    setDiscussionContext({ discussionId, parentChannel: parentChannel || null, replyToMessage: replyToMessage || null });
    setSelectedConversationId(discussionId);
    // Keep navigation synchronous; membership refresh runs behind the comments screen.
    void refetchConversations();
  };

  const handleInviteJoined = (conversationId: string) => {
    refetchConversations();
    setSelectedConversationId(conversationId);
    setPendingInviteCode(null);
  };

  const selectedConversation = useMemo(()=>allConversations.find(
    c => c.id === selectedConversationId || (selectedConversationId && c.historyIds?.includes(selectedConversationId))
  ) || (discussionContext?.parentChannel && discussionContext.discussionId === selectedConversationId ? {
    ...discussionContext.parentChannel, id: discussionContext.discussionId, type: 'group' as const, participants: [],
  } : undefined),[allConversations,selectedConversationId,discussionContext]);

  // Check if current conversation is a discussion group (has a parent channel linking to it)
  const isDiscussionGroup = selectedConversation && (discussionContext?.discussionId===selectedConversation.id || allConversations.some(
    c => c.type === 'channel' && c.linked_discussion_id === selectedConversation.id
  ));

  // Get parent channel if in discussion
  const parentChannel = isDiscussionGroup ? allConversations.find(
    c => c.type === 'channel' && c.linked_discussion_id === selectedConversation?.id
  ) || discussionContext?.parentChannel : undefined;

  useEffect(() => {
    if (!isNative) return;
    const goBack = (event: Event) => {
      if (browserUrl) setBrowserUrl(null);
      else if (showSidebar) setShowSidebar(false);
      else if (showDownloaded) setShowDownloaded(false);
      else if (selectedConversationId) {
        setSelectedConversationId(isDiscussionGroup ? parentChannel?.id ?? null : null);
        setDiscussionContext(null);
      } else if (showRecordings) setShowRecordings(false);
      else return;
      event.preventDefault();
    };
    window.addEventListener('studygram-back', goBack);
    return () => window.removeEventListener('studygram-back', goBack);
  }, [browserUrl, showSidebar, showDownloaded, selectedConversationId, isDiscussionGroup, parentChannel, showRecordings]);

  useEffect(()=>{
    if (!user || !cacheEnabled || showRecordings) return;
    if (!selectedConversationId) rememberScreen(user.id,null);
    else if (selectedConversation && !selectedConversation.hidden) {
      rememberScreen(user.id,isDiscussionGroup ? parentChannel?.id || null : selectedConversation.id);
    } else if (inboxSynced && !discussionContext) rememberScreen(user.id,null);
  },[user,cacheEnabled,selectedConversationId,selectedConversation,showRecordings,isDiscussionGroup,parentChannel?.id,inboxSynced,discussionContext]);

  if (authLoading || !user) return <LaunchScreen/>;

  const discussions = new Set(allConversations.filter(c=>c.type === 'channel').map(c=>c.linked_discussion_id));
  const displayChat=!!selectedConversation && !selectedConversation.hidden;
  const showChatList = !isMobile || (!displayChat && !showRecordings);
  const showChat = !isMobile || displayChat || showRecordings;

  return (
    <div className="flex h-full h-[100dvh] overflow-hidden bg-background relative safe-top safe-bottom">
      {pilot && user && <Suspense fallback={null}>
        <LecturePilot key={user.id+pilot.room} uid={user.id} {...pilot} onClose={()=>setPilot(undefined)}/>
      </Suspense>}
      {/* E2EE Encryption Initializer */}
      <EncryptionInitializer />
      {/* PWA Update Prompt */}
      {!isNative && <PWAUpdatePrompt />}
      {/* Main app shell */}
      <div className="study-workspace flex w-full h-full relative z-10">
        {showDownloaded && <Suspense fallback={null}><DownloadedFilesDialog onClose={() => setShowDownloaded(false)} /></Suspense>}
        {studyBreak && <Suspense fallback={null}><MedicalMatch close={()=>setStudyBreak(false)}/></Suspense>}
        {/* Sidebar menu */}
        <Sidebar onStudyBreak={()=>setStudyBreak(true)}
          open={showSidebar}
          onClose={() => setShowSidebar(false)}
          onReviewOutbox={()=>{setReviewOutbox(true);setShowSettings(true)}}
          onOpenContacts={() => setShowNewChat(true)}
          onOpenCreateGroup={() => setShowCreateGroup(true)}
          onOpenCreateChannel={() => setShowCreateChannel(true)}
          onOpenInviteFriends={() => setShowInviteFriends(true)}
          onOpenCallsInbox={() => setShowCallsInbox(true)}
          onOpenFriendRequests={() => setShowFriendRequests(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenDownloaded={() => setShowDownloaded(true)}
          onOpenRecordings={() => {
            setSelectedConversationId(null);
            setShowRecordings(true);
          }}
        />

        {/* Conversation list */}
        <div
          className={cn(
            'sg-inbox relative flex min-h-0 flex-col w-full md:border-r border-border flex-shrink-0 bg-card',
            !showChatList && 'hidden md:flex'
          )}
        >
          {!online && <div role="status" className="flex items-center justify-between bg-accent px-4 py-2 text-xs text-foreground">
            <span>{allConversations.length ? 'Offline · Showing saved chats' : 'Offline · Connect to sync chats'}</span>
            <button className="p-1 font-semibold text-primary" onClick={()=>setShowDownloaded(true)}>Downloads</button>
          </div>}
          {online && inboxError && <button className="p-3 w-full bg-destructive/10" onClick={() => void refetchConversations()}>Couldn’t load chats. Tap to retry.</button>}
          <ConversationList onStudyBreak={()=>setStudyBreak(true)}
            conversations={conversations.filter(c => !discussions.has(c.id))}
            selectedId={selectedConversationId}
            onSelect={(id) => {
              setDiscussionContext(null);
              setSelectedConversationId(id);
              setShowRecordings(false);
            }}
            onNewChat={() => setShowNewChat(true)}
            onMenuClick={() => setShowSidebar(true)}
            onDeleteConversation={setClearId}
            archived={archivedConversations.filter(c => !discussions.has(c.id))}
            onArchive={handleArchiveConversation}
            onUnarchive={handleUnarchiveConversation}
            getUserRole={getUserRole}
            onRefresh={refetchConversations}
            onOpenFindFriends={() => setConnectOpen(true)}
            onOpenSavedMessages={handleOpenSavedMessages}
            onOpenMessageFriends={() => setShowNewChat(true)}
            onOpenEditProfile={() => setShowEditProfile(true)}
            onOpenSettings={() => setShowSettings(true)}
            onOpenGlobalSearch={() => setShowNewChat(true)}
            pendingLikesCount={friendRequestsCount}
            loading={convLoading}
          />
        </div>

        {/* Chat view */}
        <div
          className={cn(
            'flex-1 min-w-0 md:p-0',
            !showChat && 'hidden md:block'
          )}
        >
          {allConversations.filter(chat => chat.id === sessionId || (displayChat && !isDiscussionGroup && chat.id === selectedConversation?.id)).map(chat => (
            <div key={chat.id} className={chat.id === selectedConversation?.id ? 'h-full' : 'hidden'}>
              <Suspense fallback={null}>
                <RoomShield enabled={chat.id===selectedConversation?.id && protectedFor(chat,user.id)}>
                <ChatView focus={focus?.chat===chat.id?focus:undefined} onDownloads={()=>setShowDownloaded(true)} onSaved={handleOpenSavedMessages} onLecture={() => setPilot({room:chat.id,name:chat.name || 'Lecture'})} conversation={chat} visible={chat.id === selectedConversation?.id} onSession={onSession}
                  onBack={() => setSelectedConversationId(null)}
                  onForwardMessage={handleForwardMessage}
                  onNavigateToDiscussion={(id,msg) => handleNavigateToDiscussion(id,chat,msg)}
                  onRefreshConversations={refetchConversations} onOpenBrowser={handleOpenLink}/>
                </RoomShield>
              </Suspense>
            </div>
          ))}
          {selectedConversation ? (
            isDiscussionGroup ? (
              <RoomShield enabled={protectedFor(parentChannel,user.id)||protectedFor(selectedConversation,user.id)}>
              <DiscussionView focus={focus?.chat===selectedConversation.id?focus:undefined}
                key={discussionContext?.replyToMessage?.id || selectedConversation.id}
                conversation={selectedConversation}
                parentChannel={parentChannel}
                replyToMessage={discussionContext?.replyToMessage}
                onBack={() => {
                  // Go back to parent channel if available
                  if (parentChannel) {
                    setSelectedConversationId(parentChannel.id);
                  } else {
                    setSelectedConversationId(null);
                  }
                  setDiscussionContext(null);
                }}
                onRefreshConversations={refetchConversations}
                onOpenBrowser={handleOpenLink}
              /></RoomShield>
            ) : null
          ) : showRecordings ? (
            <Suspense fallback={<div role="status" className="p-6 text-muted-foreground">Opening recordings…</div>}><RecordingsView onBack={() => setShowRecordings(false)} /></Suspense>
          ) : (
            <EmptyState onNew={()=>setShowNewChat(true)} onShare={()=>setShowInviteFriends(true)} />
          )}
        </div>

        <Suspense fallback={<div role="status" className="fixed inset-0 z-[100] bg-background/80 flex items-center justify-center"><span className="text-primary animate-pulse">Opening…</span></div>}>
        <AlertDialog open={!!clearId} onOpenChange={open => { if (!open) setClearId(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this chat for you?</AlertDialogTitle>
              <AlertDialogDescription>Past messages will disappear from your chat view on all your devices. Other members keep their history. New messages will bring the chat back. Local drafts and pending messages for this chat will be cleared. Files saved on this device stay in Downloads.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => clearId && void handleDeleteConversation(clearId)}>Delete for me</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {/* Dialogs */}
        {showNewChat && (<NewChatDialog
          open={showNewChat}
          onClose={() => setShowNewChat(false)}
          onSelectUser={handleSelectUser}
        />)}


        {connectOpen&&<ConnectHub close={()=>setConnectOpen(false)}
          profile={()=>{setConnectOpen(false);setShowInviteFriends(true)}}
          requests={()=>{setConnectOpen(false);setShowFriendRequests(true)}}
          interests={()=>{setConnectOpen(false);setShowInterestsOnboarding(true)}}/>}
        {showInviteFriends && (<ProfileLinksDialog
          open={showInviteFriends}
          onClose={() => setShowInviteFriends(false)}
        />)}

        {showCreateGroup && (<CreateGroupDialog
          open={showCreateGroup}
          onClose={() => setShowCreateGroup(false)}
          onCreateGroup={handleCreateGroup}
        />)}

        {showCreateChannel && (<CreateChannelDialog
          open={showCreateChannel}
          onClose={() => setShowCreateChannel(false)}
          onCreateChannel={handleCreateChannel}
        />)}

        {forwardDialogMessage && (<ForwardMessageDialog
          open={!!forwardDialogMessage}
          onClose={() => setForwardDialogMessage(null)}
          message={forwardDialogMessage}
          conversations={conversations}
          onForward={handleForwardToConversation}
        />)}

        {showEditProfile && (<EditProfileDialog
          open={showEditProfile}
          onClose={() => setShowEditProfile(false)}
        />)}


        {showCallsInbox && (<CallsInboxDialog
          conversations={allConversations}
          open={showCallsInbox}
          onClose={() => setShowCallsInbox(false)}
          onOpenConversation={(conversationId) => {
            setSelectedConversationId(conversationId);
          }}
        />)}

        {/* Invite join dialog */}
        {pendingInviteCode && (<InviteJoinDialog
          open={!!pendingInviteCode}
          onClose={() => setPendingInviteCode(null)}
          inviteCode={pendingInviteCode || ''}
          onJoined={handleInviteJoined}
        />)}


        {showFriendRequests && (<FriendRequestsDialog
          open={showFriendRequests}
          onClose={() => setShowFriendRequests(false)}
          onOpenConversation={(conversationId) => {
            refetchConversations();
            setSelectedConversationId(conversationId);
            setShowFriendRequests(false);
          }}
        />)}

        {showSettings && (<SettingsDialog
          open={showSettings}
          startPlanner={reviewOutbox}
          onClose={() => {setReviewOutbox(false);setShowSettings(false)}}
          onEditProfile={() => { setReviewOutbox(false); setShowSettings(false); setShowEditProfile(true); }}
          onOpenDownloads={() => { setReviewOutbox(false); setShowSettings(false); setShowDownloaded(true); }}
        />)}

        {browserUrl && (<InAppBrowser
          open={!!browserUrl}
          url={browserUrl || ''}
          onClose={() => setBrowserUrl(null)}
        />)}
        </Suspense>
        {/* Optional interests from Connect */}
        {user && showInterestsOnboarding && (
          <InterestsOnboarding initial={profile?.interests||[]}
            open={showInterestsOnboarding} onSkip={()=>setShowInterestsOnboarding(false)}
            onComplete={() => {
              setShowInterestsOnboarding(false);
              void refreshProfile();
            }}
            userId={user.id}
          />
        )}
      </div>
    </div>
  );
}
