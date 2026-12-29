import { StudyArt } from '@/components/StudyArt';
import {ConnectSafety} from './ConnectSafety';
import { useRef, useState } from 'react';
import { UserPlus, RefreshCw, Check, X, MessageSquare, Clock, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Avatar } from './Avatar';
import { useFriendRequests } from '@/hooks/useFriendRequests';
import { formatDistanceToNow } from 'date-fns';

interface FriendRequestsDialogProps {
  open: boolean;
  onClose: () => void;
  onOpenConversation: (conversationId: string) => void;
}

export function FriendRequestsDialog({ open, onClose, onOpenConversation }: FriendRequestsDialogProps) {
  const { incomingRequests, loading, error, refetch, pendingCount, acceptRequest, rejectRequest } = useFriendRequests();

  const lock = useRef(false);
  const [busy,setBusy] = useState(false);
  const handleAccept = async (requestId: string,accept=true) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const conversationId = await (accept?acceptRequest(requestId):rejectRequest(requestId));
      if (conversationId) {
        onOpenConversation(conversationId);
        onClose();
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-primary" />
            Friend Requests
          </DialogTitle>
          <DialogDescription>
            People who want to connect with you
          </DialogDescription>
        </DialogHeader>

        {!error&&<Button variant="ghost" size="sm" className="justify-self-center text-primary" disabled={busy||loading} onClick={()=>void refetch()}><RefreshCw size={15}/>Refresh requests</Button>}
        {error&&<Button variant="secondary" onClick={()=>void refetch()}>Requests may be out of date. Refresh</Button>}
        {pendingCount>incomingRequests.length&&<p>Showing the latest {incomingRequests.length} of {pendingCount} requests.</p>}
        <ScrollArea className="max-h-[60dvh] [&>div]:max-h-[60dvh]">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : incomingRequests.length === 0 ? (
            <div className="text-center py-5">
              {!error&&<StudyArt scene="requests" className="mb-3 max-h-[22dvh]"/>}
              <p className="text-muted-foreground">{error?'Couldn’t load requests':'No pending requests'}</p>
              <p className="text-xs text-muted-foreground mt-1">
                When someone sends you a request, it will appear here
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {incomingRequests.map((request) => {
                const profile = request.sender_profile;
                const displayName = profile?.full_name || profile?.username || 'Unknown';
                
                return (
                  <div
                    key={request.id}
                    className="p-4 rounded-lg bg-secondary/30 space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <Avatar
                        src={profile?.avatar_url}
                        name={displayName}
                        size="md"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{displayName}</p>
                        {profile?.username&&<p className="break-all text-sm text-muted-foreground">@{profile.username}</p>}
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDistanceToNow(new Date(request.created_at), { addSuffix: true })}
                        </p>
                      </div>
                    </div>

                    {request.quiz&&<p className="text-sm font-medium text-primary">Passed your study quiz</p>}
                    {request.message && (
                      <div className="bg-background/50 rounded-lg p-3">
                        <div className="flex items-start gap-2">
                          <MessageSquare className="h-4 w-4 text-muted-foreground mt-0.5" />
                          <p className="text-sm">{request.message}</p>
                        </div>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button
                        variant="default"
                        size="sm"
                        className="flex-1 min-h-11"
                        disabled={busy}
                        onClick={() => handleAccept(request.id)}
                      >
                        <Check className="h-4 w-4 mr-1" />
                        Accept
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 min-h-11"
                        disabled={busy}
                        onClick={() => handleAccept(request.id,false)}
                      >
                        <X className="h-4 w-4 mr-1" />
                        Decline
                      </Button>
                    </div>
                    <ConnectSafety source="request" token={request.id}/>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
