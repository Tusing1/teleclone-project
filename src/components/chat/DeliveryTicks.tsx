import { Check, CheckCheck } from 'lucide-react';

// The server never asserts that all members of a group have read a post.
export function DeliveryTicks({ read }: { read: boolean }) {
  return read
    ? <CheckCheck role="img" aria-label="Read" strokeWidth={2.75} className="size-[18px] shrink-0 text-emerald-200" />
    : <Check role="img" aria-label="Sent" strokeWidth={2.25} className="size-[18px] shrink-0" />;
}
