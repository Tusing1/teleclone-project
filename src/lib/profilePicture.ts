import { supabase } from '@/integrations/supabase/client';

const formats: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/avif': 'avif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/bmp': 'bmp',
};

export function pictureError(file: File) {
  if (!Object.prototype.hasOwnProperty.call(formats, file.type) || !file.size) return 'Choose a photo such as a JPG or PNG.';
  if (file.size > 5 * 1024 * 1024) return 'Choose a photo up to 5 MB.';
  return null;
}

export async function uploadProfilePicture(owner: string, file: File) {
  const invalid = pictureError(file);
  if (invalid) throw new Error(invalid);
  // Each photo gets a fresh URL, even if a browser cached an earlier version.
  const path = `${owner}/avatars/${crypto.randomUUID()}.${formats[file.type]}`;
  const bucket = supabase.storage.from('chat-media');
  const { error } = await bucket.upload(path, file);
  if (error) throw new Error('Could not upload the picture. Check your connection and save again.');
  return bucket.getPublicUrl(path).data.publicUrl;
}
