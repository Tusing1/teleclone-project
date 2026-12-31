import type { Message } from '@/types/chat';
import { fileLabel,mediaKind } from '@/lib/media';

// Historical forwards have a text prefix, including a placeholder on uncaptioned files.
// Strip only the exact transport markers for display. Keep the stored text untouched.
export function displayMessage(message: Message) {
  const original = message.content ?? '';
  const body = original.replace(/^(?:📤 Forwarded:\r?\n)+/u, '');
  const placeholder = !!message.file_url && body === '📤 Forwarded message';
  const forwarded = placeholder || body !== original;
  const kind = attachmentType(message.message_type, message.file_url, message.file_name);
  const title = message.file_name?.replace(/\.[^/.]+$/, '');
  const voice = kind === 'audio' && /^voice_\d+\.(webm|m4a|ogg)$/i.test(message.file_name || '') &&
    /^🎤 Voice message \(\d+:\d{2}\)$/u.test(body);
  const duplicateTitle = kind === 'audio' && !!title &&
    (body === title || body === '🎙️ ' + title || (forwarded && body === 'Recording: ' + title));

  return { forwarded, voice, text: placeholder || voice || duplicateTitle ? '' : kind==='audio' && (body===message.file_name || /^(?:🎙️ |Recording: )/.test(body)) ? fileLabel(body) : body, kind };
}

function attachmentType(type: string, url: string | null, name: string | null) {
  if (!url) return null;
  if (type === 'voice' || type === 'audio') return 'audio';
  if (type === 'image' || type === 'video') return type;
  // Signed storage paths may be opaque. Prefer the original file extension.
  const kind = mediaKind(name || '', url.split('#')[0]);
  if (kind !== 'file') return kind;
  if (/\.(avi|mkv)(?:[?#]|$)/i.test(url)) return 'video';
  return mediaKind('', url.split('#')[0]);
}
