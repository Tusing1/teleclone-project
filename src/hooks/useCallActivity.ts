import { useSyncExternalStore } from 'react';
import { hasActiveCall, subscribeCallActivity } from '@/lib/callActivity';

// Includes minimized calls and listen-only lectures, even in a different chat.
export function useCallActivity() {
  return useSyncExternalStore(subscribeCallActivity, hasActiveCall, () => false);
}
