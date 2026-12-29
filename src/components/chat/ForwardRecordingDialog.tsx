import {fileLabel} from '@/lib/media';
import type { ConversationWithDetails } from '@/types/chat';
import type { Recording } from '@/hooks/useRecordings';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { ForwardPicker } from './ForwardPicker';

interface ForwardRecordingDialogProps {
  open: boolean;
  onClose: () => void;
  recording: Recording | null;
  conversations: ConversationWithDetails[];
}

export function ForwardRecordingDialog({
  open,
  onClose,
  recording,
  conversations,
}: ForwardRecordingDialogProps) {
  const { user } = useAuth();
  if (!open || !recording || !user) return null;
  const preview = fileLabel(recording.recording_title || recording.livestream_title || 'Recording');

  const handleForward = async (conversationId: string) => {
    const { error } = await supabase.from('messages').insert({
      conversation_id: conversationId,
      sender_id: user.id,
      message_type: 'audio',
      content: `🎙️ ${preview}`,
      file_url: recording.recording_url,
      file_name: `${recording.recording_title || 'recording'}.webm`,
    });

    if (error) {
      toast.error('Failed to forward recording');
      return false;
    }
    toast.success('Recording forwarded');
    return true;
  };

  return <ForwardPicker title="Forward recording" preview={preview}
    conversations={conversations} onClose={onClose} onSend={handleForward} />;
}
