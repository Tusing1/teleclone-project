import type { ConversationWithDetails, Message, MessageWithSender } from '@/types/chat';

export type Seen = Record<string,string>;
export function readKey(uid?:string){return ['opened-messages',uid] as const;}

// An acknowledgement belongs to a specific inbox preview. A later delivery must
// never inherit it, even when the read RPC finishes after closing the thread.
export function applySeen(rows:ConversationWithDetails[],seen?:Seen){
  if(!seen)return rows;
  return rows.map(c=>c.unreadCount && c.lastMessage && seen[c.id]===c.lastMessage.id ? {...c,unreadCount:0} : c);
}
export function viewedPreview(chat:ConversationWithDetails|undefined, last:Message){
  const preview=chat?.lastMessage;
  if(!preview || preview.id===last.id)return last.id;
  return Date.parse(preview.created_at)<Date.parse(last.created_at) ? last.id : null;
}

export function needsReceipt(message: MessageWithSender, owner: string) {
  return message.sender_id !== owner && !message.is_read && message.message_type !== 'system'
    && (!message.is_encrypted || message.decrypted === true);
}

// A loaded history page, a sliver above the keyboard, or a chat covered by a
// modal must not send a read receipt. Long bubbles can be taller than the screen.
export function visibleBubble(bubble: Element, viewport: DOMRect) {
  const rect = bubble.getBoundingClientRect();
  const top = Math.max(rect.top, viewport.top, 0);
  const bottom = Math.min(rect.bottom, viewport.bottom, window.innerHeight);
  if (bottom <= top || bottom - top < Math.min(rect.height, viewport.height) / 2) return false;
  const hit = document.elementFromPoint(rect.left + rect.width / 2, (top + bottom) / 2);
  return !!hit && bubble.contains(hit);
}
