import { type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { Download, Forward, Image as ImageIcon, Loader2, Play } from 'lucide-react';
import type { MessageWithSender } from '@/types/chat';
import { cn } from '@/lib/utils';
import { linkLabel } from '@/lib/linkLabels';
import { googleMeetUrl, messageCards, splitMessageLinks } from '@/lib/messageLinks';
import { useChatTools } from '@/hooks/useChatTools';
import {useOfflineStatus} from '@/hooks/useOfflineStatus';
import { useLocalMedia } from '@/hooks/useLocalMedia';
import { useMediaDownload } from '@/hooks/useMediaDownload';
import { FilePreview } from './FilePreview';
import { LinkPreview } from './LinkPreview';
import { MediaViewer } from './MediaViewer';
import { MeetLink } from './MeetLink';
import type { displayMessage } from './messagePresentation';

// Viewer portals still bubble React events to this row. Keep slider drags and
// viewer gestures separate from the chat's press-and-hold options.
function isolateMediaGesture(event: SyntheticEvent<HTMLDivElement>) {
  const target = event.target as Element;
  if (!event.currentTarget.contains(target) || target.closest('[role="slider"],.touch-none')) {
    event.stopPropagation();
  }
}

function VisualTile({ url, fileName, video, saver, stamp }: {
  url: string;
  fileName: string | null;
  video: boolean;
  saver: boolean;
  stamp?: ReactNode;
}) {
  const tile = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [ratio,setRatio]=useState(4/3);
  const saved=useOfflineStatus(visible?url:'');
  const aspect=(w:number,h:number)=>{
    if(w>0 && h>0)setRatio(Math.min(1.9,Math.max(0.86,w/h)));
  };
  const source = useLocalMedia(visible && saved !== undefined ? url : null, saver, saved, video);
  const label = video ? 'Open video' : 'Open image';
  const file = fileName || (video ? 'Video.mp4' : 'Image.jpg');
  const { download, downloading } = useMediaDownload(url, file);
  useEffect(() => { setFailed(undefined); }, [source]);

  // Avoid opening every cached file or fetching video metadata across a long history.
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(entry => entry.isIntersecting));
    }, { rootMargin: '320px' });
    if (tile.current) observer.observe(tile.current);
    return () => observer.disconnect();
  }, []);

  return <div className="relative">
    {/* Keep pointer events on the tile so the row can distinguish hold from tap. */}
    <div ref={tile} style={{aspectRatio:ratio}} role="button" tabIndex={0} aria-label={label}
      className="group/tile relative isolate grid aspect-[4/3] w-full cursor-pointer touch-manipulation place-items-center overflow-hidden bg-slate-950/85 text-white focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      onClick={() => setOpen(true)}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) setOpen(true);
        }
      }}>
      {source && failed !== source ? (
        video ? <video src={source} onLoadedMetadata={e=>aspect(e.currentTarget.videoWidth,e.currentTarget.videoHeight)} muted playsInline preload="metadata" aria-hidden
          onError={() => setFailed(source)} className="pointer-events-none absolute inset-0 size-full object-contain" />
          : <img src={source} onLoad={e=>aspect(e.currentTarget.naturalWidth,e.currentTarget.naturalHeight)} loading="lazy" decoding="async" draggable={false} alt=""
            onError={() => setFailed(source)} className="pointer-events-none absolute inset-0 size-full object-contain" />
      ) : null}
      {video || !source || failed === source ? (
        <span className="pointer-events-none relative flex items-center gap-2 rounded-full bg-black/55 p-3 text-sm font-medium shadow-sm transition-colors group-hover/tile:bg-black/70">
          {video ? <Play className="size-5" fill="currentColor" aria-hidden /> : <ImageIcon className="size-5" aria-hidden />}
          {((saver && !source) || (source && failed === source)) && label}
        </span>
      ) : null}
      {saved && <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/60 px-2 py-1 text-[11px] text-white">✓ Saved offline</span>}
      {stamp && <span className="pointer-events-none absolute bottom-1.5 right-1.5 flex rounded-full bg-black/60 px-2 py-0.5 [&_time]:!text-white">{stamp}</span>}
    </div>
    {saved === false && !video && (
      <button type="button" aria-label="Save image offline" disabled={downloading}
        className="absolute left-1.5 top-1.5 flex min-h-10 touch-manipulation items-center gap-1.5 rounded-full bg-black/65 px-3 text-xs font-medium text-white shadow-sm hover:bg-black/80"
        onPointerDown={e => e.stopPropagation()}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); }}
        onClick={e => { e.stopPropagation(); void download(); }}>
        {downloading ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />}
        {downloading ? 'Saving…' : 'Save offline'}
      </button>
    )}
    {open && <MediaViewer open onClose={() => setOpen(false)} url={url} fileName={file} visualKind={video?'video':'image'} />}
  </div>;
}

function formattedPart(part: string) {
  return part.split(/(\*\*.*?\*\*|\*.*?\*)/g).map((segment, index) => {
    if (segment.startsWith('**') && segment.endsWith('**')) return <strong key={index}>{segment.slice(2, -2)}</strong>;
    if (segment.startsWith('*') && segment.endsWith('*')) return <em key={index}>{segment.slice(1, -1)}</em>;
    if (segment.startsWith('- ')) return <span key={index} className="my-1 block rounded-r-md border-l-2 border-current/30 bg-current/5 py-1 pl-3">{segment}</span>;
    return segment;
  });
}

interface BubbleContentProps {
  message: MessageWithSender;
  display: ReturnType<typeof displayMessage>;
  audio?: ReactNode;
  stamp?: ReactNode;
  sender?: string;
  own?: boolean;
  post?: boolean;
  groupLinks?: boolean;
  onOpenBrowser?: (url: string) => void;
}

export function BubbleContent({
  message, display, audio, stamp, sender, own, post, groupLinks, onOpenBrowser,
}: BubbleContentProps) {
  const { prefs } = useChatTools();
  const { forwarded, text, kind } = display;
  const visual = kind === 'image' || kind === 'video';
  const url = message.file_url;
  const { text: caption, urls: previews } = text && !url && (post || message.message_type === 'text')
    ? messageCards(text, !!groupLinks) : { text, urls: [] };
  const inline = caption && previews.length === 0;
  const header = sender || forwarded;

  return <>
    {header && (
      <div className={cn('px-3 pt-1.5 text-[13px] font-semibold leading-5', own ? 'text-message-out-foreground' : 'text-primary')}>
        {sender && <p className="truncate">{sender}</p>}
        {forwarded && <p className="flex items-center gap-1 text-xs font-medium leading-5"><Forward aria-hidden className="size-3.5" />Forwarded</p>}
      </div>
    )}

    {url && (
      <div className={visual ? (header ? 'mt-1.5' : undefined) : 'px-1.5 pt-1.5'}
        onPointerDown={isolateMediaGesture} onContextMenu={isolateMediaGesture}>
        {visual ? (
          <VisualTile key={url} url={url} fileName={message.file_name} video={kind === 'video'}
            saver={prefs.saver} stamp={!text ? stamp : undefined} />
        ) : kind === 'audio' && audio ? audio : (
          <FilePreview url={url} fileName={message.file_name || 'File'} fileSize={message.file_size || undefined}
            variant="compact" className={own ? 'bg-card text-card-foreground hover:bg-secondary' : 'bg-secondary/70'} />
        )}
      </div>
    )}

    {caption && (
      <div className={cn('sg-message-text px-3 text-left', (!header || url) && 'pt-1.5', inline && stamp && 'pb-1.5')}>
        {splitMessageLinks(caption).map(({ text: part, url: link }, index) => {
          if (!link) return post ? part : formattedPart(part);
          if (groupLinks && googleMeetUrl(link)) return <MeetLink key={index} url={link} />;
          return (
            <a key={index} data-hold-link draggable={false} href={link} title={link} target={onOpenBrowser ? undefined : '_blank'} rel="noopener noreferrer"
              onClick={event => {
                if (onOpenBrowser) {
                  event.preventDefault();
                  onOpenBrowser(link);
                }
              }}
              className={cn('underline underline-offset-2', own ? 'text-message-out-foreground' : 'text-primary')}>
              {linkLabel(link,part)}
            </a>
          );
        })}
        {inline && stamp}
      </div>
    )}

    {previews.length > 0 && (
      <div className="space-y-1.5 px-1.5 pt-1.5">
        {previews.map(link => (
          <LinkPreview key={link} url={link} onOpenBrowser={onOpenBrowser}
            saver={prefs.saver} encrypted={!!message.is_encrypted}
            className={own ? 'bg-card text-card-foreground hover:bg-secondary' : 'bg-secondary/60'} />
        ))}
      </div>
    )}
    {stamp && !inline && !(visual && !text) && <div className="flex justify-end px-3 pb-1 pt-0.5">{stamp}</div>}
  </>;
}
