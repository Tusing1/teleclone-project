import type { ConversationWithDetails, Message } from '@/types/chat';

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
