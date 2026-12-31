import {ProtectedContent} from './ContentProtection';
import {useContext} from 'react';
import type { ReactNode } from 'react';
import { Copy, Forward, MoreHorizontal, Pencil, Pin, Reply, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

interface BubbleActionsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  text: string;
  attachment: string | null;
  own?: boolean;
  post?: boolean;
  onReply?: () => void;
  onForward?: () => void;
  onRename?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onPin?: () => void;
  safety?: ReactNode;
}

export function BubbleActions({
  open, onOpenChange, text, attachment, own, post, onReply, onForward, onRename, onEdit, onDelete, onPin, safety,
}: BubbleActionsProps) {
  const label = post ? 'Post options' : 'Message options';
  const protectedRoom=useContext(ProtectedContent);
  async function copy() {
    if(protectedRoom)return;
    try {
      await navigator.clipboard.writeText(text || attachment || '');
      toast.success('Copied');
    } catch {
      toast.error('Could not copy. Please allow clipboard access.');
    }
  }

  if (!(text || attachment || onReply || onForward || onRename || onEdit || onPin || onDelete || safety)) return null;

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} title={label}
          className={cn(
            'sg-hold-options size-9 shrink-0 text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-primary',
            !post && 'sg-message-tools hover:bg-card focus-visible:bg-card',
          )}>
          <MoreHorizontal aria-hidden className="size-[18px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={own ? 'start' : 'end'} collisionPadding={8}
        className="w-64 max-w-[calc(100vw-1rem)] [&_svg]:mr-3 [&_svg]:size-[18px] [&_svg]:shrink-0">
        {onReply && <DropdownMenuItem onSelect={onReply}><Reply aria-hidden />Reply</DropdownMenuItem>}
        {!protectedRoom && onForward && <DropdownMenuItem onSelect={onForward}><Forward aria-hidden />Forward</DropdownMenuItem>}
        {!protectedRoom && (text || attachment) && <DropdownMenuItem onSelect={copy}>
          <Copy aria-hidden />{text ? 'Copy text' : 'Copy attachment link'}
        </DropdownMenuItem>}
        {onPin && <DropdownMenuItem onSelect={onPin}><Pin aria-hidden />Pin</DropdownMenuItem>}
        {onRename && <DropdownMenuItem onSelect={onRename}><Pencil aria-hidden />Rename recording</DropdownMenuItem>}
        {onEdit && <DropdownMenuItem onSelect={onEdit}><Pencil aria-hidden />Edit</DropdownMenuItem>}
        {(safety || onDelete) && <DropdownMenuSeparator />}
        {safety}
        {onDelete && <DropdownMenuItem onSelect={onDelete} className="text-destructive focus:bg-destructive/10 focus:text-destructive">
          <Trash2 aria-hidden />Delete
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
