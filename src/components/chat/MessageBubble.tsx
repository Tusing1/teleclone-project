import {recordingTitle} from '@/lib/recordingName';
import {ReplyQuote,presentedReply,type QuoteProps} from './ReplyQuote';
import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { DeliveryTicks } from './DeliveryTicks';
import { Reply } from 'lucide-react';
import { useLongPress } from '@/hooks/useLongPress';
import { useAuth } from '@/hooks/useAuth';
import type { MessageWithSender } from '@/types/chat';
import { cn } from '@/lib/utils';
import { SafetyActions } from './Safety';
import { AudioPlayer } from './AudioPlayer';
import { BubbleActions } from './BubbleActions';
import { BubbleContent } from './BubbleContent';
import { displayMessage } from './messagePresentation';

interface MessageBubbleProps extends QuoteProps {
  message: MessageWithSender;
  direct?: boolean;
  saved?: boolean;
  showAvatar?: boolean;
  onForward?: (message: MessageWithSender) => void;
  isChannelMessage?: boolean;
  groupLinks?: boolean;
  onOpenComments?: (messageId: string) => void;
  onReply?: (message: MessageWithSender) => void;
  onRename?: (message: MessageWithSender) => void;
  onEdit?: (message: MessageWithSender) => void;
  onDelete?: (message: MessageWithSender) => void;
  onPin?: (message: MessageWithSender) => void;
  isAdmin?: boolean;
  discussionMode?: boolean;
  onOpenBrowser?: (url: string) => void;
  sourceName?: string;
  sourceConversationId?: string;
}

export function MessageBubble({
  original,jump,
  message,
  direct = false,
  saved = false,
  showAvatar,
  onForward,
  isChannelMessage, groupLinks = false,
  onOpenComments,
  onReply,
  onRename,
  onEdit,
  onDelete,
  onPin,
  isAdmin = false,
  onOpenBrowser, sourceName, sourceConversationId
}: MessageBubbleProps) {
  const { user } = useAuth();
  const bind = useLongPress();
  const own = message.sender_id === user?.id;
  const display = displayMessage(presentedReply(message).row);
  const [menuOpen, setMenuOpen] = useState(false);
  const stamp = (
    <time dateTime={message.created_at} className={cn('sg-message-stamp tabular-nums', !own && 'text-muted-foreground')}>
      {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      {own && !saved && <DeliveryTicks read={direct && message.is_read === true} />}
    </time>
  );

  return (
    <div className={cn('sg-message-row flex items-center gap-1', own && 'flex-row-reverse')}>
      <div {...bind(() => setMenuOpen(true), onReply && (() => onReply(message)))}
        className={cn(
          'sg-message min-w-0 max-w-[min(calc(100%-2.5rem),84%,31rem)] overflow-hidden',
          own ? 'sg-out bg-message-out text-message-out-foreground' : 'sg-in bg-message-in text-message-in-foreground',
          display.kind && (display.kind === 'image' || display.kind === 'video' ? 'w-72' : 'w-80'),
        )}>
        {onReply && <Reply className="sg-swipe-reply" aria-hidden />}
        <ReplyQuote message={message} original={original} jump={jump} own={own}/>
        <BubbleContent message={message} display={display} own={own} stamp={stamp}
          sender={!own && showAvatar && message.sender ? message.sender.full_name || message.sender.username : undefined}
          groupLinks={groupLinks} onOpenBrowser={onOpenBrowser}
          audio={display.kind === 'audio' && message.file_url && (
            <AudioPlayer url={message.file_url} durationText={message.content}
              fileName={message.file_name || undefined} fileSize={message.file_size || undefined} variant="compact"
              source={{ conversationId: sourceConversationId || message.conversation_id, messageId: message.id, label: sourceName || 'Conversation' }}
            />
          )}
        />
        {isChannelMessage && onOpenComments && (
          <button type="button" onClick={() => onOpenComments(message.id)}
            className={cn('flex min-h-10 w-full items-center gap-2 border-t px-3 text-sm font-medium',
              own ? 'border-message-out-foreground/20 hover:bg-white/10' : 'border-border text-primary hover:bg-accent')}>
            <MessageCircle aria-hidden className="size-4" />
            {message.commentCount ? `${message.commentCount} comment${message.commentCount !== 1 ? 's' : ''}` : 'Leave a comment'}
          </button>
        )}
      </div>
      <BubbleActions open={menuOpen} onOpenChange={setMenuOpen} own={own}
        text={display.text} attachment={message.file_url}
        onReply={onReply && (() => onReply(message))}
        onForward={onForward && (() => onForward(message))}
        onPin={isAdmin && onPin ? () => onPin(message) : undefined}
        onRename={saved && own && onRename && recordingTitle(message) ? () => onRename(message) : undefined}
        onEdit={own && onEdit ? () => onEdit(message) : undefined}
        onDelete={(own || isAdmin) && onDelete ? () => onDelete(message) : undefined}
        safety={!own && user && <SafetyActions owner={user.id} sender={message.sender_id} message={message.id} />}
      />
    </div>
  );
}
