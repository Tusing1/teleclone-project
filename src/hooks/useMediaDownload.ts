import { useState } from 'react';
import { toast } from 'sonner';
import { useFileCache } from './useFileCache';

export function mediaSaveError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('Offline storage limit reached.')) return message;
  if (message === 'Could not verify the offline copy.') {
    return 'Could not verify this copy on your device. Check available storage before saving again. (I03)';
  }
  if (error instanceof Error && (error.name === 'QuotaExceededError' || /disk full|no space left/i.test(message))) {
    return 'Not enough device storage. Free some space to save this file. (I03)';
  }
  if (!navigator.onLine || /^(offline|you are offline|no internet|reconnect to open)\b/i.test(message)) {
    return 'No internet. Reconnect to save this file offline. (I01)';
  }
  return 'Could not save this file. Check your connection and available storage. (I02)';
}

export function useMediaDownload(url: string, fileName: string) {
  const { saveOffline } = useFileCache();
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    if (downloading || !url || url.startsWith('blob:')) return;
    setDownloading(true);
    try {
      // Let the cache promote an existing temporary copy even with no connection.
      await saveOffline(url, fileName);
      toast.success('Saved offline in StudyGram · Downloaded');
    } catch (error) {
      toast.error(mediaSaveError(error));
    } finally {
      setDownloading(false);
    }
  };
  return { download, downloading };
}
