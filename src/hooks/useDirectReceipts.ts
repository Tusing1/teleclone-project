import { useEffect, type RefObject } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { needsReceipt, visibleBubble } from '@/lib/readReceipt';
import type { MessageWithSender } from '@/types/chat';

export function useDirectReceipts(root: RefObject<HTMLDivElement>, rows: MessageWithSender[], owner?: string) {
  useEffect(() => {
    const scroller = root.current;
    if (!scroller || !owner || !('IntersectionObserver' in window)) return;
    const pending = new Map<Element,string>();
    for (const row of rows) {
      if (!needsReceipt(row, owner)) continue;
      const bubble = document.getElementById('message-' + row.id)?.querySelector('.sg-message');
      if (bubble && scroller.contains(bubble)) pending.set(bubble, row.id);
    }
    if (!pending.size) return;

    const visible = new Set<Element>();
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (!active || document.visibilityState !== 'visible' || !visible.size) return;
      timer = setTimeout(async () => {
        if (document.visibilityState !== 'visible' || !navigator.onLine || !scroller.isConnected) return;
        const viewport = scroller.getBoundingClientRect();
        const batch = [...visible].filter(node => pending.has(node) && visibleBubble(node, viewport)).slice(0, 80);
        if (!batch.length) return;
        const ids = batch.map(node => pending.get(node)!);
        batch.forEach(node => pending.delete(node));
        // Missing migration or intermittent network: keep messages usable and
        // retry on a later view. Only server-confirmed flags drive the ticks.
        try {
          const { error } = await supabase.rpc('study_read_direct_messages', { ids });
          if (!error) return;
        } catch { /* a disconnected client may throw instead of returning an error */ }
        batch.forEach((node, i) => pending.set(node, ids[i]));
      }, 450);
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      schedule();
    }, { root: scroller, threshold: [0, 0.5] });
    pending.forEach((_, bubble) => observer.observe(bubble));
    scroller.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('focus', schedule);
    window.addEventListener('pointerup', schedule);
    window.addEventListener('studygram-back', schedule);
    return () => {
      active = false;
      clearTimeout(timer);
      observer.disconnect();
      scroller.removeEventListener('scroll', schedule);
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('focus', schedule);
      window.removeEventListener('pointerup', schedule);
      window.removeEventListener('studygram-back', schedule);
    };
  }, [root, rows, owner]);
}
