import { ChannelAudioPlayer } from './ChannelAudioPlayer';
import type { AudioSource } from '@/hooks/useGlobalAudio';

// Inbox, channel and viewer audio share one persistent player.
export function AudioPlayer({ url, fileName, className, source, durationText }: {
  url: string; fileName?: string; fileSize?: number; durationText?:string|null; className?: string;
  variant?: 'default' | 'compact'; source?: AudioSource;
}) {
  return <ChannelAudioPlayer durationText={durationText} url={url} title={fileName?.replace(/\.(webm|ogg|m4a|mp3|wav|opus|aac|flac)$/i,'') || 'Voice message'} fileName={fileName} className={className} source={source} channelName={source?.label} />;
}
