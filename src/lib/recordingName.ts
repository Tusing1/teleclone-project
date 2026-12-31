type Clip = {
  file_name: string | null; content: string | null; message_type: string;
  file_url: string | null; is_encrypted?: boolean | null;
};

const suffix = /\.(webm|ogg|m4a|mp3|wav|opus|aac|flac)$/i;

export function recordingTitle(clip: Clip) {
  if (!clip.file_url || !clip.file_name || clip.is_encrypted ||
      !['file','voice','audio'].includes(clip.message_type) || !suffix.test(clip.file_name)) return null;
  const name = clip.file_name.replace(suffix,'');
  return /^voice_\d+$/i.test(name) ? 'Voice message' : name;
}

// Preserve the storage reference, duration marker, independent caption and forward attribution.
export function renamePatch(clip: Clip, input: string) {
  if (!recordingTitle(clip) || !clip.file_name) throw Error('Choose a saved audio recording.');
  const name = input.trim().replace(/(?:\.(?:webm|ogg|m4a|mp3|wav|opus|aac|flac))+$/i,'').trim();
  if (!name || name.length > 100 || /^[. ]+$|^voice_\d+$|[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/iu.test(name))
    throw Error('Use 1–100 characters without slashes or special file symbols.');
  const old = clip.file_name.replace(suffix,'');
  const file_name = name + clip.file_name.slice(old.length);
  const body = clip.content || '';
  const prefix = body.match(/^(?:📤 Forwarded:\r?\n)*/u)![0];
  const caption = body.slice(prefix.length);
  for (const tag of ['', '🎙️ ', 'Recording: ']) {
    if (caption === tag + old || caption === tag + clip.file_name)
      return { file_name, content: prefix + tag + name };
  }
  return { file_name };
}
