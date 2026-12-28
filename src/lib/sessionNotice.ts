type Post = { id: string; sender_id: string; conversation_id: string; content: string | null; created_at?: string };
type Room = { id: string; started_by: string; conversation_id: string; is_active: boolean };

export type PastSession = Room & { started_at: string; ended_at: string | null; livestream_title: string | null };

export function elapsedLabel(start: string, end: string | null) {
  if (!end) return '';
  const seconds = Math.floor((Date.parse(end) - Date.parse(start)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 60) return seconds + 's';
  const pad = (n: number) => String(n).padStart(2, '0');
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm ' + pad(seconds % 60) + 's';
  return Math.floor(seconds / 3600) + 'h ' + pad(Math.floor(seconds / 60) % 60) + 'm';
}

// The inbox may be cached. Only a matching, live server session can offer Join.
export function sessionNotice(post: Post, room?: Room | null, history: PastSession[] = []) {
  const match = /^(🔴 Live Stream Started|⚫ Live Stream Ended): "(.+)"$/u.exec(post.content ?? '');
  if (!match) return null;
  const closed = history.filter(s => !s.is_active && s.started_by === post.sender_id && s.conversation_id === post.conversation_id);
  const exact = closed.find(s => s.id === post.id);
  // Before 1.7 the announcement used a random ID. Never offer Join based on time/title.
  const legacy = !exact && room?.id !== post.id && post.created_at ? closed.filter(s => {
    const ms = Date.parse(post.created_at!) - Date.parse(s.started_at);
    return s.livestream_title === match[2] && ms >= 0 && ms <= 30000 && !!s.ended_at &&
      Date.parse(post.created_at!) <= Date.parse(s.ended_at);
  }) : [];
  const ended = exact ?? (legacy.length === 1 ? legacy[0] : undefined);
  if (ended && match[1] === '🔴 Live Stream Started') {
    const duration = elapsedLabel(ended.started_at, ended.ended_at);
    return { live: false, label: duration ? 'Ended · ' + duration : 'Ended', title: match[2] };
  }
  const live = match[1] === '🔴 Live Stream Started' && !!room?.is_active &&
    room.id === post.id && room.started_by === post.sender_id && room.conversation_id === post.conversation_id;
  const label = live ? 'Live now' : match[1] === '⚫ Live Stream Ended' ? 'Session ended' : 'Audio session';
  return { live, label, title: match[2] };
}
