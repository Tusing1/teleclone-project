import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Image as Picture } from 'lucide-react';
import { cn } from '@/lib/utils';
import { invitationLabel } from '@/lib/profileLinks';
import { StudyArt } from '@/components/StudyArt';
import { approvedPreview } from '@/lib/linkPolicy';
import { basicLinkPreview, loadLinkPreview } from '@/lib/linkPreview';
import { useAuth } from '@/hooks/useAuth';

interface Props {
  url: string;
  className?: string;
  onOpenBrowser?: (url: string) => void;
  encrypted?: boolean;
  saver?: boolean;
  readOnly?: boolean;
}

export function LinkPreview({ url, className, onOpenBrowser, encrypted, saver, readOnly }: Props) {
  const { user, offlineOwner } = useAuth();
  const owner = user?.id || offlineOwner;
  const [preview, setPreview] = useState(() => basicLinkPreview(url));
  const [requested, setRequested] = useState(false);
  const [imageError, setImageError] = useState(false);
  const anchor = useRef<HTMLAnchorElement>(null);
  const invite=invitationLabel(url);
  const allowNetwork = !invite && !readOnly && !saver && (!encrypted || requested);

  useEffect(() => {
    let active = true;
    let visible = false;
    const load = () => {
      if (!visible) return;
      void loadLinkPreview(url, { owner, encrypted, allowNetwork })
        .then(data => { if (active) setPreview(data); }).catch(() => {});
    };
    const observer = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) load();
    }, { rootMargin: '100px' });
    if (anchor.current) observer.observe(anchor.current);
    if (allowNetwork) window.addEventListener('online', load);
    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener('online', load);
    };
  }, [url, owner, encrypted, allowNetwork]);
  useEffect(() => { setImageError(false); }, [preview?.image]);
  if (!preview) return null;

  const destination = new URL(url);
  const host = destination.host.replace(/^www\./, '');
  const showRequest = encrypted && !readOnly && !saver && !requested && !preview.image && approvedPreview(url);
  return (
    <div className={cn('w-[20rem] max-w-full overflow-hidden rounded-xl border border-border/50 bg-card text-card-foreground', className)}>
      <a ref={anchor} data-hold-link draggable={false} href={readOnly ? undefined : url} target={onOpenBrowser ? undefined : '_blank'}
        rel="noopener noreferrer" title={url}
        onClick={event => { if (!readOnly && onOpenBrowser) { event.preventDefault(); onOpenBrowser(url); } }}
        className="flex min-w-0 items-stretch gap-2.5 p-2 text-left hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
        <span className="relative grid w-[32%] max-w-28 shrink-0 place-items-center overflow-hidden rounded-lg bg-gradient-to-br from-primary/25 to-primary/5 text-2xl font-bold text-primary" aria-hidden>
          {invite ? <StudyArt scene={invite==='Channel invitation'?'broadcast':'requests'} className="w-full"/> : preview.image && !imageError ? (
            <img src={preview.image} alt="" draggable={false} decoding="async" onError={() => setImageError(true)}
              className={cn('pointer-events-none absolute inset-0 size-full', preview.iconOnly ? 'object-contain p-2' : 'object-cover')} />
          ) : host[0]?.toUpperCase()}
        </span>
        <span className="flex h-[5.5rem] min-w-0 flex-1 flex-col justify-center gap-1">
          <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-primary">
            <span className="truncate" dir="rtl"><bdi dir="ltr">{destination.protocol === 'http:' && 'http://'}{host}</bdi></span>
            {!readOnly && <ExternalLink aria-hidden className="size-3 shrink-0" />}
          </span>
          <bdi className="line-clamp-2 text-sm font-semibold leading-[1.18rem]">{invite||preview.title}</bdi>
          {!invite && preview.description && <bdi className="line-clamp-1 text-xs text-muted-foreground">{preview.description}</bdi>}
        </span>
      </a>
      {showRequest && (
        <button type="button" className="flex min-h-11 w-full items-center justify-center gap-2 border-t text-sm font-medium text-primary hover:bg-primary/5"
          onClick={() => setRequested(true)}><Picture className="size-4" aria-hidden />Load link preview</button>
      )}
    </div>
  );
}
