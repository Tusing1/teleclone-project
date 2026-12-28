type Post = { id: string; sender_id: string; conversation_id: string; content: string | null };
type Room = { id: string; started_by: string; conversation_id: string; is_active: boolean };

// The inbox may be cached. Only a matching, live server session can offer Join.
export function sessionNotice(post: Post, room?: Room | null) {
  const match = /^(🔴 Live Stream Started|⚫ Live Stream Ended): "(.+)"$/u.exec(post.content ?? '');
  if (!match) return null;
  const live = match[1] === '🔴 Live Stream Started' && !!room?.is_active &&
    room.id === post.id && room.started_by === post.sender_id && room.conversation_id === post.conversation_id;
  const label = live ? 'Live now' : match[1] === '⚫ Live Stream Ended' ? 'Session ended' : 'Audio session';
  return { live, label, title: match[2] };
}
