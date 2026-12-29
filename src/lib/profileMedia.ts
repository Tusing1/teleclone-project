import { supabase } from '@/integrations/supabase/client';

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

export async function removeReplacedAvatar(previousUrl: string | null | undefined, nextUrl: string | null | undefined, userId: string): Promise<boolean> {
  const path = replacedAvatarPath(previousUrl, nextUrl, userId);
  if (!path) return false;
  const { error } = await supabase.storage.from('chat-media').remove([path]);
  if (error) throw error;
  return true;
}
