import type { ConversationWithDetails } from '@/types/chat';

export function forwardTargets(chats: ConversationWithDetails[], me: string, search: string) {
  const query = search.trim().replace(/^@/, '').toLocaleLowerCase();
  return chats.flatMap(chat => {
    if (chat.isSavedMessages) return [];
    // A channel subscriber cannot publish a post, including a forwarded one.
    if (chat.type === 'channel' && !chat.participants.some(participant =>
      participant.user_id === me && ['owner', 'admin'].includes(participant.role))) return [];
    const type = chat.type === 'channel' ? 'channel' : chat.type === 'group' ? 'group' : 'user';
    const peer = type === 'user' ? chat.participants.find(participant => participant.user_id !== me)?.profile : null;
    const name = type === 'user'
      ? peer?.full_name?.trim() || peer?.username || chat.name || 'Unavailable contact'
      : chat.name || (type === 'group' ? 'Group' : 'Channel');
    if (query && !name.toLocaleLowerCase().includes(query) && !peer?.username?.toLocaleLowerCase().includes(query)) return [];
    const detail = type === 'channel' ? 'Channel' : type === 'group' ? 'Group'
      : peer?.username ? '@' + peer.username : 'Direct message';
    return [{ id: chat.id, type, name, detail, avatar: type === 'user' ? peer?.avatar_url : chat.avatar_url, peerId: peer?.user_id }] as const;
  });
}
