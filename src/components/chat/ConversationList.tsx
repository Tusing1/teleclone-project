import { compactMessage } from '@/lib/linkLabels';
import { StudyArt } from '@/components/StudyArt';
import {fileLabel} from '@/lib/media';
import { BellOff, Folder, Pin, PinOff } from 'lucide-react';
import { sessionNotice } from '@/lib/sessionNotice';
import { RoomOptions } from './RoomOptions';
import { useChatTools } from '@/hooks/useChatTools';
import { android } from '@/lib/android';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  Archive, ArchiveRestore, ArrowLeft, Bookmark, CheckCheck, Image as ImageIcon,
  LockKeyhole, Menu, MessageCircle, MoreVertical, Paperclip, PenLine, Radio, RefreshCw,
  Search, Settings, Trash2, UserRoundPlus, Users, X,
} from 'lucide-react';
import { useLongPress } from '@/hooks/useLongPress';
import { BrandMark } from '@/components/BrandMark';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Avatar } from './Avatar';
import { NowPlayingBar } from './NowPlayingBar';
import { StudyTermReminder } from './StudyTermReminder';
import { useAuth } from '@/hooks/useAuth';
import { ConversationWithDetails } from '@/types/chat';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface ConversationListProps {
  conversations: ConversationWithDetails[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onMenuClick: () => void;
  archived: ConversationWithDetails[];
  onArchive: (id:string) => void;
  onUnarchive: (id:string) => void;
  onDeleteConversation?: (conversationId: string) => void;
  getUserRole?: (conversationId: string) => string | null;
  onRefresh?: () => Promise<void>;
  onOpenFindFriends?: () => void;
  onOpenSavedMessages?: () => void;
  onOpenMessageFriends?: () => void;
  onOpenEditProfile?: () => void;
  onOpenSettings?: () => void;
  onStudyBreak?:()=>void;
  onOpenGlobalSearch?: () => void;
  pendingLikesCount?: number;
  loading?: boolean;
}

const filters = [
  { id: 'all', label: 'All', empty: 'No chats yet', icon: MessageCircle },
  { id: 'unread', label: 'Unread', empty: 'All caught up', icon: CheckCheck },
  { id: 'group', label: 'Groups', empty: 'No group chats yet', icon: Users },
  { id: 'channel', label: 'Channels', empty: 'No channels yet', icon: Radio },
  { id: 'archived', label: 'Archived', empty: 'No archived chats', icon: Archive },
] as const;

type Filter = (typeof filters)[number]['id'];

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const calendar = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  if (date.toDateString() === new Date().toDateString()) return clock.format(date);
  return (Date.now() - date.getTime() < 604800000 ? weekday : calendar).format(date);
}

function describe(chat: ConversationWithDetails, me?: string) {
  const direct = chat.type === 'direct';
  const peer = direct ? chat.participants.find(p => p.user_id !== me)?.profile : null;
  const title = direct ? peer?.full_name?.trim() || peer?.username || 'Unavailable contact' :
    chat.name?.trim() || (chat.type === 'channel' ? 'Channel' : 'Group');
  return { chat, peer, title, key: title.toLocaleLowerCase() };
}

function Preview({chat, me}: {chat: ConversationWithDetails; me?: string}) {
  const message = chat.lastMessage;
  if (!message) {
    if (chat.type === 'direct') return <>No messages yet</>;
    const count = chat.participants.length;
    return <>{count} {chat.type === 'channel' ? 'subscriber' : 'member'}{count !== 1 && 's'}</>;
  }
  const notice = chat.type !== 'direct' && !message.is_encrypted && message.message_type === 'text' ? sessionNotice(message) : null;
  if (notice) return <bdi className="truncate">{notice.label} · {notice.title}</bdi>;
  const attachment = message.message_type === 'image' ? 'Photo' : message.message_type === 'file' ? 'File' : null;
  const Icon = message.is_encrypted ? LockKeyhole : attachment === 'Photo' ? ImageIcon : attachment === 'File' ? Paperclip : null;
  return <>
    {message.sender_id === me && <span className="font-medium text-primary">You</span>}
    {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
    <bdi className="truncate">{message.is_encrypted ? 'Encrypted message' : attachment || (message.file_url?fileLabel(message.content || message.file_name || 'Attachment'):compactMessage(message.content || '')) || 'Message'}</bdi>
  </>;
}

type RowProps = Pick<ConversationListProps, 'onSelect' | 'onArchive' | 'onUnarchive' | 'onDeleteConversation'> & {
  item: ReturnType<typeof describe>;
  configure:(item:ReturnType<typeof describe>)=>void;
  me?: string;
  selected: boolean;
  showUsername: boolean;
};

const ConversationRow = memo(function ConversationRow({
  item, configure, me, selected, showUsername, onSelect, onArchive, onUnarchive, onDeleteConversation,
}: RowProps) {
  const {chat, peer, title} = item;
  const {prefs,change}=useChatTools();
  const options=prefs.rooms[chat.id]||{};
  const [open, setOpen] = useState(false);
  const bind = useLongPress();
  const isGroup = chat.type === 'group';
  const isChannel = chat.type === 'channel';
  const badge = chat.unreadCount || 0;
  const timestamp = chat.lastMessage?.created_at || chat.updated_at;
  return (
    <li className={cn('sg-chat-row', (selected || open) && 'bg-accent')}>
      <div
        {...bind(() => setOpen(true))}
        role="button" tabIndex={0}
        aria-current={selected ? 'true' : undefined}
        className="sg-open-chat flex min-w-0 flex-1 cursor-pointer select-none items-center gap-3 py-2.5 pl-3.5 focus-visible:-outline-offset-2"
        onClick={() => onSelect(chat.id)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) onSelect(chat.id);
          }
        }}
      >
        <span aria-hidden className="flex">
          <Avatar
            name={title} userId={peer?.user_id}
            src={chat.type === 'direct' ? peer?.avatar_url : chat.avatar_url}
            type={isGroup ? 'group' : isChannel ? 'channel' : 'user'}
            className="h-[3.25rem] w-[3.25rem]"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {isGroup && <Users aria-label="Group" className="size-4 shrink-0 text-muted-foreground" />}
            {isChannel && <Radio aria-label="Channel" className="size-4 shrink-0 text-muted-foreground" />}
            <bdi className="truncate text-[0.975rem] font-semibold leading-5">{title}</bdi>
            {options.pin ? <Pin aria-label="Pinned" className="size-3.5 shrink-0 text-primary"/>:null}
            {(options.mute||0)>Date.now() && <BellOff aria-label="Muted" className="size-3.5 shrink-0 text-muted-foreground"/>}
            <time dateTime={timestamp} className={cn('ml-auto shrink-0 whitespace-nowrap text-xs tabular-nums',
              badge ? 'font-semibold text-primary' : 'text-muted-foreground')}>{formatTime(timestamp)}</time>
          </span>
          <span className="mt-1 flex h-5 items-center gap-1.5">
            <span className={cn('flex min-w-0 flex-1 items-center gap-1 text-sm',
              badge ? 'text-foreground' : 'text-muted-foreground')}>
              {showUsername && peer?.username ?
                <bdi className="truncate">@{peer.username}</bdi> : <Preview chat={chat} me={me} />}
            </span>
            {badge > 0 && <span className="sg-count" aria-label={badge + ' unread messages'}>{badge > 99 ? '99+' : badge}</span>}
          </span>
        </span>
      </div>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button type="button" className="sg-icon-button sg-hold-options text-muted-foreground" aria-label={'Chat options for ' + title}>
            <MoreVertical aria-hidden className="size-[18px]" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={10}>
          <DropdownMenuItem onSelect={()=>void change(chat.id,{pin:options.pin?0:Date.now()})}>
            {options.pin?<PinOff className="mr-3 size-[18px]"/>:<Pin className="mr-3 size-[18px]"/>}{options.pin?'Unpin chat':'Pin chat'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={()=>configure(item)}><Folder className="mr-3 size-[18px]"/>{android?'Folder and alerts':'Change folder'}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (chat.is_archived ? onUnarchive : onArchive)(chat.id)}>
            {chat.is_archived ? <ArchiveRestore className="mr-3 size-[18px]" /> : <Archive className="mr-3 size-[18px]" />}
            {chat.is_archived ? 'Unarchive' : 'Archive'}
          </DropdownMenuItem>
          {onDeleteConversation && (
            <DropdownMenuItem className="text-destructive focus:bg-destructive/10 focus:text-destructive" onSelect={() => onDeleteConversation(chat.id)}>
              <Trash2 className="mr-3 size-[18px]" />Delete for me
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
});

function InboxSkeleton() {
  return (
    <div role="status" aria-label="Loading chats">
      {Array.from({length:6},(_,i) => (
        <div key={i} aria-hidden className="flex items-center gap-3 px-3.5 py-2.5">
          <Skeleton className="size-[3.25rem] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className={cn('h-3.5',i%2 ? 'w-1/2' : 'w-1/3')} />
            <Skeleton className={cn('h-3',i%3 ? 'w-2/3' : 'w-4/5')} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ConversationList({
  conversations,
  selectedId,
  onSelect,
  onNewChat,
  onMenuClick,
  onDeleteConversation, archived, onArchive, onUnarchive,
  onRefresh,
  onOpenFindFriends,
  onOpenSavedMessages,
  onOpenMessageFriends,
  onOpenEditProfile,
  onOpenSettings,
  onStudyBreak,
  onOpenGlobalSearch,
  pendingLikesCount = 0,
  loading = false
}: ConversationListProps) {
  const { user } = useAuth();

  // Pull to refresh state
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const threshold = 80;

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (isRefreshing) return;
    const container = containerRef.current;
    if (!container || container.scrollTop > 0) return;
    startY.current = e.touches[0].clientY;
    setIsPulling(true);
  }, [isRefreshing]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isPulling || isRefreshing) return;
    const container = containerRef.current;
    if (!container || container.scrollTop > 0) {
      setIsPulling(false);
      setPullDistance(0);
      return;
    }
    const currentY = e.touches[0].clientY;
    const distance = Math.max(0, currentY - startY.current);
    const adjustedDistance = Math.min(distance * 0.5, threshold * 1.5);
    setPullDistance(adjustedDistance);
  }, [isPulling, isRefreshing, threshold]);

  const handleTouchEnd = useCallback(async () => {
    if (!isPulling) return;
    setIsPulling(false);

    if (pullDistance >= threshold && !isRefreshing && onRefresh) {
      setIsRefreshing(true);
      setPullDistance(threshold);
      try {
        await onRefresh();
      } finally {
        setIsRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  }, [isPulling, pullDistance, threshold, isRefreshing, onRefresh]);

  const progress = Math.min(pullDistance / threshold, 1);

  const {prefs}=useChatTools();
  const [currentFolder,chooseFolder]=useState('');
  const [configure,setConfigure]=useState<ReturnType<typeof describe>>();
  const folders=Array.from(new Set(conversations.map(c=>prefs.rooms[c.id]?.folder).filter(Boolean)));
  const folder=folders.includes(currentFolder)?currentFolder:'';
  const [filter, setFilter] = useState<Filter>('all');
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const searchButton = useRef<HTMLButtonElement>(null);
  const source = filter === 'archived' ? archived : conversations;
  const {items, titles, unread} = useMemo(() => {
    const items = source.map(chat => describe(chat, user?.id));
    const titles = new Map<string, number>();
    for (const {key} of items) titles.set(key, (titles.get(key) || 0) + 1);
    const unread = conversations.filter(chat => !!chat.unreadCount).length;
    return {items, titles, unread};
  },[source,user?.id,conversations]);
  const needle = query.trim().toLocaleLowerCase().replace(/^@/, '');
  const visible = items.filter(({chat,key,peer}) =>
    (!folder || filter==='archived' || prefs.rooms[chat.id]?.folder===folder) &&
    (filter === 'all' || filter === 'archived' || (filter === 'unread' ? !!chat.unreadCount : chat.type === filter)) &&
    (!needle || key.includes(needle) || peer?.username?.toLocaleLowerCase().includes(needle))
  ).sort((a,b)=>(prefs.rooms[b.chat.id]?.pin||0)-(prefs.rooms[a.chat.id]?.pin||0));
  const active = filters.find(item => item.id === filter)!;
  const scene = needle ? 'search' : filter==='channel' ? 'broadcast' : filter==='archived' ? 'files' : filter==='unread' ? 'clear' : filter==='group' ? 'requests' : 'chats';
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    requestAnimationFrame(() => searchButton.current?.focus({preventScroll:true}));
  };
  const choose = (next: Filter) => {
    setFilter(next);
    if (containerRef.current) containerRef.current.scrollTop = 0;
  };

  return (
    <div className="sg-inbox relative flex h-full min-h-0 flex-1 flex-col bg-card text-card-foreground">
      <header className="shrink-0 border-b border-border">
        {searching ? (
          <div role="search" className="flex min-h-14 items-center gap-1 px-1.5">
            <button type="button" className="sg-icon-button" onClick={closeSearch} aria-label="Close search">
              <ArrowLeft aria-hidden className="size-[22px]" />
            </button>
            <input
              autoFocus aria-label="Search chats" placeholder="Search chats or usernames"
              className="h-10 min-w-0 flex-1 rounded-xl bg-secondary px-3 text-base placeholder:text-muted-foreground focus-visible:outline-ring"
              value={query} onChange={e => setQuery(e.currentTarget.value)}
              onKeyDown={e => { if (e.key === 'Escape') closeSearch(); }}
            />
            {query && <button type="button" className="sg-icon-button" aria-label="Clear search" onClick={() => setQuery('')}>
              <X aria-hidden className="size-5" />
            </button>}
          </div>
        ) : (
          <div className="flex min-h-14 items-center gap-2 px-1.5">
            <button type="button" onClick={onMenuClick} aria-label="Open StudyGram menu" className="sg-icon-button">
              <Menu aria-hidden className="size-[23px]" />
            </button>
            <span aria-hidden><BrandMark className="size-7" /></span>
            <h1 className="min-w-0 flex-1 truncate text-xl font-bold tracking-tight">StudyGram</h1>
            <button type="button" ref={searchButton} onClick={() => setSearching(true)} aria-label="Search StudyGram" className="sg-icon-button">
              <Search aria-hidden className="size-[22px]" />
            </button>
          </div>
        )}
        <div role="group" className="sg-filters" aria-label="Filter conversations">
          {filters.map(tab => (
            <button type="button" key={tab.id} aria-pressed={filter === tab.id}
              aria-label={tab.id === 'archived' ? 'Archived chats' : undefined}
              title={tab.id === 'archived' ? 'Archived chats' : undefined}
              onClick={() => choose(tab.id)}
            >
              {tab.id === 'archived' ? <Archive aria-hidden className="size-[18px]" /> : <><tab.icon aria-hidden className="sg-filter-icon size-[18px]" /><span className="sg-filter-label">{tab.label}</span></>}
              {tab.id === 'unread' && unread > 0 &&
                <span className="sg-count" aria-label={unread + ' unread chats'}>{unread > 99 ? '99+' : unread}</span>}
            </button>
          ))}
        </div>
        {folders.length>0 && filter!=='archived' && <label className="flex items-center gap-2 border-t px-4 text-sm font-medium text-primary"><Folder size={16}/>
          <select aria-label="Chat folder" value={folder} onChange={e=>chooseFolder(e.target.value)} className="h-11 min-w-0 flex-1 bg-card">
            <option value="">All folders</option>{folders.map(f=><option value={f} key={f}>{f}</option>)}
          </select>
        </label>}
      </header>
      {configure && <RoomOptions room={configure.chat} title={configure.title} close={()=>setConfigure(undefined)}/>}
      <div
        ref={containerRef}
        className="scrollbar-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {setPullDistance(0); setIsPulling(false);}}
      >
        {(pullDistance > 10 || isRefreshing) && (
          <div role="status" aria-label={isRefreshing ? 'Refreshing chats' : 'Pull to refresh'}
            className="pointer-events-none absolute inset-x-0 z-10 flex justify-center"
            style={{top:Math.min(pullDistance - 44, threshold - 30),opacity:progress}}>
            <span className="grid size-10 place-items-center rounded-full border bg-card text-primary shadow-sm">
              <RefreshCw className={cn('size-5',isRefreshing && 'animate-spin')}
                style={{transform:isRefreshing ? undefined : 'rotate(' + progress * 360 + 'deg)'}} />
            </span>
          </div>
        )}
        <div className="flex min-h-full flex-col" style={pullDistance ? {transform:'translateY(' + pullDistance + 'px)'} : undefined}>
          <div className="sg-inbox-extras">
            <NowPlayingBar onOpenSource={source => onSelect(source.conversationId)} />
            <StudyTermReminder onReview={() => onOpenEditProfile?.()} />
          </div>
          {searching && onOpenGlobalSearch && (
            <button className="flex min-h-12 items-center gap-3 border-b px-4 text-sm font-medium text-primary hover:bg-accent"
              onClick={() => {setSearching(false);setQuery('');onOpenGlobalSearch();}}>
              <Users className="size-5" aria-hidden />Search my connections
            </button>
          )}
          {loading ? <InboxSkeleton /> : visible.length === 0 ? (
            <section className="my-auto flex flex-col items-center gap-2 px-5 py-8 text-center">
              <StudyArt scene={scene} className="w-44 max-h-[25dvh]" />
              <h2 role="status" className="text-lg font-semibold tracking-tight">{needle ? 'No matching chats' : active.empty}</h2>
              <p className="max-w-[16rem] text-sm leading-5 text-muted-foreground">
                {needle ? 'Try another name or change the filter.' :
                  filter === 'all' ? 'Message a connection or share your profile to get started.' :
                  filter === 'archived' ? 'Hold a chat and choose Archive to move it here.' :
                  filter === 'unread' ? 'New unread messages will appear here.' :
                  filter === 'group' ? 'Create a study group from the menu.' : 'Create a channel or open an invite link.'}
              </p>
              {filter === 'all' && !needle ? (
                <div className="mt-3 grid w-full max-w-xs gap-3">
                  {onStudyBreak && <button onClick={onStudyBreak} className="rounded-2xl bg-gradient-to-br from-violet-200 to-indigo-200 p-4 text-left text-indigo-950">
                    <span className="text-[11px] font-bold uppercase tracking-widest">Study break · Works offline</span>
                    <span className="mt-1 block text-xl font-bold tracking-tight">Study games →</span>
                    <span className="text-sm">Try a quick memory game or anatomy quiz.</span>
                  </button>}
                  <Button className="rounded-full" onClick={onOpenFindFriends||onNewChat}>Connect with classmates</Button>
                  <Button variant="ghost" onClick={onNewChat}><PenLine aria-hidden/>New message</Button>
                </div>
              ) : (
                <Button variant="link" onClick={() => {choose('all'); chooseFolder(''); setQuery('');}}>Show all chats</Button>
              )}
            </section>
          ) : (
            <ul aria-label={active.label + ' chats'} className="pb-3">
              {visible.map(item => (
                <ConversationRow configure={setConfigure} key={item.chat.id} item={item} me={user?.id}
                  showUsername={(titles.get(item.key) ?? 0) > 1}
                  selected={item.chat.id === selectedId || (!!selectedId && !!item.chat.historyIds?.includes(selectedId))}
                  onSelect={onSelect} onArchive={onArchive} onUnarchive={onUnarchive} onDeleteConversation={onDeleteConversation}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      <nav className="sg-dock" aria-label="StudyGram navigation">
        <button type="button" aria-current="page" onClick={() => {choose('all');setSearching(false);setQuery('');}}>
          <MessageCircle aria-hidden className="fill-primary/15" /><span className="sg-dock-label">Chats</span>
        </button>
        <button type="button" onClick={onOpenFindFriends} aria-label={pendingLikesCount ? 'Connect, '+pendingLikesCount+' requests' : 'Connect'}>
          <span className="relative">
            <UserRoundPlus aria-hidden />
            {pendingLikesCount > 0 && <span className="sg-count absolute -right-3 -top-1.5 ring-2 ring-card">{pendingLikesCount > 99 ? '99+' : pendingLikesCount}</span>}
          </span>
          <span className="sg-dock-label">Connect</span>
        </button>
        <button type="button" onClick={onOpenMessageFriends || onNewChat} className="sg-compose" aria-label="New message">
          <PenLine aria-hidden />
        </button>
        <button type="button" onClick={onOpenSavedMessages} aria-label="Saved messages">
          <Bookmark aria-hidden /><span className="sg-dock-label">Saved</span>
        </button>
        <button type="button" onClick={onOpenSettings} aria-label="Open settings">
          <Settings aria-hidden /><span className="sg-dock-label">Settings</span>
        </button>
      </nav>
    </div>
  );
}
