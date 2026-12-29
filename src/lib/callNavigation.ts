import { toast } from 'sonner';
import { hasActiveCall } from './callActivity';
import { isNative, publicOrigin } from './mobile';
import { openNativeLink } from './openNativeLink';

// The inbox owns the audio session. Only public pages may cross from the app to
// the browser, and never with a sign-in code, invite or profile token attached.
export function handlePageDuringCall(path: string): boolean {
  if (!hasActiveCall() || /^\/(?:[?#]|$)/.test(path)) return false;
  const page = path.split(/[?#]/, 1)[0];
  if (!/^\/(privacy|help)\/?$/.test(page)) {
    toast.info('Open this page after your call or lecture ends to keep the audio connected.');
    return true;
  }
  const url = new URL(page, publicOrigin()).href;
  if (isNative) {
    const failed = () => toast.error('The browser could not open. Your call is still connected.');
    void openNativeLink(url).then(opened => { if (!opened) failed(); }, failed);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return true;
}
