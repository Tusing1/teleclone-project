import type { ConversationWithDetails } from '@/types/chat';

// Keep the same canonical thread on both devices. Older duplicates stay readable.
export function prepareInbox(rows: ConversationWithDetails[], me: string) {
  const groups = new Map<string, ConversationWithDetails>();
  for (const row of [...rows].sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    const direct = row.type === 'direct';
    const self = direct && row.participants.length === 1 && row.participants[0].user_id === me;
    const peer = direct && row.participants.length === 2 && row.participants.find(p => p.user_id !== me);
    const key = peer ? 'peer-' + peer.user_id : row.id;
    const last = row.lastMessage?.is_encrypted ? { ...row.lastMessage, content: '🔒 Encrypted message' } : row.lastMessage;
    const chat = groups.get(key);
    if (!chat) {
      groups.set(key, { ...row, lastMessage:last, isSavedMessages:self, isSelfChat:self, historyIds:[row.id] });
    } else {
      chat.historyIds!.push(row.id);
      chat.hidden = !!chat.hidden && !!row.hidden;
      chat.unreadCount = (chat.unreadCount || 0) + (row.unreadCount || 0);
      if (last && (!chat.lastMessage || last.created_at > chat.lastMessage.created_at)) chat.lastMessage = last;
      if (row.cleared_at && (!chat.cleared_at || row.cleared_at > chat.cleared_at)) chat.cleared_at = row.cleared_at;
    }
  }
  return [...groups.values()];
}
