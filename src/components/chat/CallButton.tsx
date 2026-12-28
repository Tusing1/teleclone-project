import React from 'react';
import { Phone, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface CallButtonProps {
  onStartCall: () => void;
  canStartCall: boolean;
  hasActiveCall: boolean;
  onJoinCall?: () => void;
  pending?: boolean;
}

export const CallButton: React.FC<CallButtonProps> = ({
  onStartCall,
  canStartCall,
  hasActiveCall,
  onJoinCall,
  pending = false
}) => {
  if (hasActiveCall && onJoinCall) {
    return (
      <Button
        variant="default"
        size="icon"
        aria-label="Join live audio session"
        title="Join live audio session"
        onClick={onJoinCall}
        disabled={pending}
        className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25"
      >
        {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Phone className="h-5 w-5" />}
      </Button>
    );
  }

  if (!canStartCall) {
    return null;
  }

  return (
    <Button variant="ghost" size="icon" disabled={pending} onClick={onStartCall} title="Start voice call" aria-label="Start voice call" className="rounded-full text-primary">
      {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Phone className="h-5 w-5" />}
    </Button>
  );
};
