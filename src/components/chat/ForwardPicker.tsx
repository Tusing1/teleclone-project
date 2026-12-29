import { useMemo, useState } from 'react';
import { Check, Forward, Loader2, Search, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { ConversationWithDetails } from '@/types/chat';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { Avatar } from './Avatar';
import { forwardTargets } from './forwardTargets';

interface ForwardPickerProps {
  title: string;
  preview: string;
  conversations: ConversationWithDetails[];
  onClose: () => void;
  onSend: (conversationId: string) => Promise<boolean>;
}

export function ForwardPicker({ title, preview, conversations, onClose, onSend }: ForwardPickerProps) {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [recipient, setRecipient] = useState('');
  const [sending, setSending] = useState(false);
  const targets = useMemo(() => user ? forwardTargets(conversations, user.id, search) : [], [conversations, user, search]);
  const selected = targets.find(target => target.id === recipient);

  const filter = (query: string) => {
    setSearch(query);
    setRecipient('');
  };

  async function send() {
    if (!selected || sending) return;
    setSending(true);
    try {
      if (await onSend(selected.id)) onClose();
    } catch {
      toast.error('Could not forward. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !sending) onClose(); }}>
      <DialogContent className="max-w-md gap-3 p-4 sm:p-5"
        onOpenAutoFocus={event => {
          // Let people choose from recent chats before the soft keyboard takes up half the screen.
          if (window.matchMedia('(pointer: coarse)').matches && event.currentTarget instanceof HTMLElement) {
            event.preventDefault();
            event.currentTarget.focus();
          }
        }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Forward className="size-5 text-primary" aria-hidden />{title}</DialogTitle>
          <DialogDescription className="truncate">{preview}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
          <Input type="text" inputMode="search" autoComplete="off" aria-label="Search chats or usernames" placeholder="Search chats or usernames"
            value={search} disabled={sending} onChange={event => filter(event.target.value)} className="rounded-full bg-secondary pl-10 pr-10" />
          {search && <Button type="button" size="icon" variant="ghost" aria-label="Clear search" className="absolute right-0 top-0"
            disabled={sending} onClick={() => filter('')}><X aria-hidden /></Button>}
        </div>

        <div role="group" aria-label="Choose a chat" aria-busy={sending}
          className="-mx-1 h-[clamp(7rem,42dvh,22rem)] min-w-0 overflow-y-auto overscroll-contain px-1">
          {!targets.length && <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            {search ? 'No matching chats' : 'No chats available for forwarding'}
          </p>}
          {targets.map(target => (
            <button key={target.id} type="button" aria-pressed={selected === target} disabled={sending}
              onClick={() => setRecipient(target.id)}
              className={cn('flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                selected === target ? 'bg-accent' : 'hover:bg-secondary')}>
              <span aria-hidden>
                <Avatar src={target.avatar} name={target.name} userId={target.peerId} size="sm" type={target.type} />
              </span>
              <span className="min-w-0 flex-1">
                <bdi className="block truncate text-[15px] font-medium">{target.name}</bdi>
                <bdi className="block truncate text-xs text-muted-foreground">{target.detail}</bdi>
              </span>
              <span className={cn('grid size-5 shrink-0 place-items-center rounded-full border',
                selected === target ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
                {selected === target && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
              </span>
            </button>
          ))}
        </div>
        <Button type="button" disabled={!selected || sending} onClick={send} className="min-w-0 rounded-full">
          {sending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          <span className="truncate">{sending ? 'Sending…' : selected ? <>Send to <bdi>{selected.detail.startsWith('@') ? selected.detail : selected.name}</bdi></> : 'Choose a chat'}</span>
        </Button>
      </DialogContent>
    </Dialog>
  );
}
