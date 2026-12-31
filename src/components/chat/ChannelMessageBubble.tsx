import {ReplyQuote,presentedReply,type QuoteProps} from './ReplyQuote';
import { useState } from 'react';
import { ChevronRight, Eye, Forward, MessageCircle, SmilePlus } from 'lucide-react';
import type { MessageWithSender, Profile } from '@/types/chat';
import type { Reaction } from '@/hooks/useReactions';
import { Reply } from 'lucide-react';
import { useLongPress } from '@/hooks/useLongPress';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Avatar } from './Avatar';
import { BubbleActions } from './BubbleActions';
import { BubbleContent } from './BubbleContent';
import { ChannelAudioPlayer } from './ChannelAudioPlayer';
import { displayMessage } from './messagePresentation';

interface ChannelMessageBubbleProps extends QuoteProps {
  message: MessageWithSender;
  reactions: Reaction[];
  onToggleReaction: (emoji: string) => void;
  onOpenComments?: () => void;
  onForward?: () => void;
  commentCount?: number;
  commentAvatars?: Profile[];
  canForward?: boolean;
  onReply?: () => void;
  onPin?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  isAdmin?: boolean;
  onOpenBrowser?: (url: string) => void;
  sourceName?: string;
}

const EMOJI_LIST = ['❤️', '👍', '😂', '😮', '🔥', '🎉'];

export function ChannelMessageBubble({
  original,jump,
  message,
  reactions,
  onToggleReaction,
  onOpenComments,
  onForward,
  commentCount = 0,
  commentAvatars = [],
  canForward = false,
  onReply,
  onPin,
  onEdit,
  onDelete,
  isAdmin = false,
  onOpenBrowser,
  sourceName
}: ChannelMessageBubbleProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const bind = useLongPress();
  const display = displayMessage(presentedReply(message).row);
  const forward = isAdmin && canForward ? onForward : undefined;
  const views = message.view_count || 0;
  const visual = display.kind === 'image' || display.kind === 'video';

  return (
    <div className={cn(
      'sg-message sg-in max-w-full overflow-hidden bg-message-in text-message-in-foreground',
      visual ? 'w-80' : display.kind ? 'w-[22rem]' : 'w-fit min-w-[min(100%,15rem)] max-w-[min(100%,31rem)]',
    )} {...bind(() => setMenuOpen(true), onReply)}>
      {onReply && <Reply className="sg-swipe-reply" aria-hidden />}
        <ReplyQuote message={message} original={original} jump={jump} />
        <BubbleContent message={message} display={display} post groupLinks onOpenBrowser={onOpenBrowser}
        audio={display.kind === 'audio' && message.file_url && (
          <ChannelAudioPlayer
            url={message.file_url} durationText={message.content} fileName={message.file_name || undefined}
            title={message.file_name?.replace(/\.[^/.]+$/, '') || display.text || 'Audio recording'}
            channelName={sourceName}
            source={{ conversationId: message.conversation_id, messageId: message.id, label: sourceName || 'Channel' }}
          />
        )}
      />

      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 px-1.5 py-0.5">
        {reactions.map(reaction => (
          <button key={reaction.emoji} type="button" aria-pressed={reaction.userReacted}
            onClick={() => onToggleReaction(reaction.emoji)}
            className={cn('inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-sm tabular-nums transition-colors',
              reaction.userReacted ? 'bg-primary/15 text-primary ring-1 ring-inset ring-primary/25' : 'bg-secondary hover:bg-accent')}>
            {reaction.emoji}<span className="text-xs font-semibold">{reaction.count}</span>
          </button>
        ))}
        <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Add reaction" title="Add reaction"
              className="size-9 text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-primary">
              <SmilePlus aria-hidden className="size-[18px]" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" collisionPadding={8} className="w-fit max-w-[calc(100vw-1rem)] p-1.5">
            <div className="flex flex-wrap">
              {EMOJI_LIST.map(emoji => (
                <Button key={emoji} type="button" variant="ghost" size="icon" className="size-11 text-xl"
                  aria-pressed={reactions.some(reaction => reaction.emoji === emoji && reaction.userReacted)}
                  onClick={() => { onToggleReaction(emoji); setShowEmojiPicker(false); }}>
                  {emoji}
                </Button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex flex-wrap items-center justify-end text-muted-foreground">
          <span className="mx-1 inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-4 tabular-nums">
            <Eye className="size-3.5" aria-hidden />
            <span aria-label={views+" views"}>{views >= 1000 ? (views / 1000).toFixed(1) + 'K' : views}</span>
            <time dateTime={message.created_at} className="ml-1">
              {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </time>
          </span>
          {forward && (
            <Button type="button" variant="ghost" size="icon" className="size-9" aria-label="Forward post" title="Forward post" onClick={forward}>
              <Forward className="size-[18px]" aria-hidden />
            </Button>
          )}
          <BubbleActions post open={menuOpen} onOpenChange={setMenuOpen}
            text={display.text} attachment={message.file_url}
            onReply={onReply} onForward={forward} onPin={isAdmin ? onPin : undefined}
            onEdit={isAdmin ? onEdit : undefined} onDelete={isAdmin ? onDelete : undefined} />
        </div>
      </div>

      {onOpenComments && (
        <button type="button" onClick={onOpenComments}
          className="flex min-h-11 w-full items-center gap-2 border-t border-border/70 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
          {commentAvatars.length ? (
            <span className="flex -space-x-1.5" aria-hidden>
              {commentAvatars.slice(0, 3).map(profile => (
                <Avatar key={profile.user_id} size="sm" name={profile.full_name || profile.username} src={profile.avatar_url}
                  className="size-6 rounded-full text-[10px] ring-2 ring-message-in" />
              ))}
            </span>
          ) : <MessageCircle className="size-[18px]" aria-hidden />}
          {commentCount > 0 ? `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}` : 'Leave a comment'}
          <ChevronRight className="ml-auto size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
