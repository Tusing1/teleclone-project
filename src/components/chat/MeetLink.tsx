import { Video, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { nativeDevice, device } from '@/lib/android';
import { hasActiveCall } from '@/lib/callActivity';
import { googleMeetUrl } from '@/lib/messageLinks';

export function MeetLink({ url }: { url: string }) {
  const target = googleMeetUrl(url);
  if (!target) return null;
  const code = target.slice(target.lastIndexOf('/') + 1);
  return <a href={target} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
    aria-label={'Join Google Meet ' + code + ' in another app or browser'}
    className="my-1 flex w-fit max-w-full items-center gap-2 rounded-xl border border-primary/25 bg-card px-3 py-2 text-left text-card-foreground shadow-sm hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary"
    onClick={event=>{
      event.stopPropagation();
      if (hasActiveCall()) {
        event.preventDefault();
        toast('Leave your StudyGram audio session before opening Google Meet.');
        return;
      }
      if (nativeDevice) {
        event.preventDefault();
        void device.openMeet({ code }).catch(() => toast.error('Couldn’t open Google Meet. Check your browser or Meet app.'));
      }
    }}>
    <Video className="size-5 shrink-0 text-primary" aria-hidden/>
    <span className="min-w-0 leading-tight">
      <span className="block text-sm font-semibold">Join Google Meet</span>
      <span className="block text-xs text-muted-foreground">{code}</span>
    </span>
    <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
  </a>;
}
