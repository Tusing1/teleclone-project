// Recognize pre-existing public profile links for disclosure only. Never delete on replacement.
const publicAvatarPrefix = '/storage/v1/object/public/chat-media/';

export function replacedAvatarPath(previousUrl: string | null | undefined, nextUrl: string | null | undefined, userId: string): string | null {
  if (!previousUrl) return null;
  try {
    const previous = new URL(previousUrl);
    const base = new URL(import.meta.env.VITE_SUPABASE_URL);
    if (previous.origin !== base.origin || !previous.pathname.startsWith(publicAvatarPrefix)) return null;
    if (nextUrl) {
      const next = new URL(nextUrl);
      if (next.origin === previous.origin && next.pathname === previous.pathname) return null;
    }
    const path = previous.pathname.slice(publicAvatarPrefix.length);
    const prefix = `${userId}/avatars/`;
    if (!path.startsWith(prefix) || path.length === prefix.length || path.slice(prefix.length).includes('/')) return null;
    return path;
  } catch {
    return null;
  }
}
