import {fileLabel} from '@/lib/media';
import type { ConversationWithDetails, MessageWithSender } from '@/types/chat';
import { ForwardPicker } from './ForwardPicker';
import { displayMessage } from './messagePresentation';

interface ForwardMessageDialogProps {
  open: boolean;
  onClose: () => void;
  message: MessageWithSender | null;
  conversations: ConversationWithDetails[];
  onForward: (message: MessageWithSender, conversationId: string) => Promise<boolean>;
}

export function ForwardMessageDialog({
  open,
  onClose,
  message,
  conversations,
  onForward,
}: ForwardMessageDialogProps) {
  if (!open || !message) return null;
  const { text, voice, kind } = displayMessage(message);
  const preview = voice ? 'Voice message' : text || message.file_name || (kind === 'image' ? 'Photo' : kind === 'video' ? 'Video' : 'Attachment');

  return <ForwardPicker title="Forward message" preview={kind==="audio"?fileLabel(preview):preview}
    conversations={conversations} onClose={onClose}
    onSend={conversationId => onForward(message, conversationId)} />;
}
