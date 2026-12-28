import { useState, useEffect, useCallback } from 'react';
import { Calendar, Clock, Phone, Trash2, Plus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';

interface ScheduledCall {
  id: string;
  title: string;
  description: string | null;
  scheduled_at: string;
  call_type: string;
  is_cancelled: boolean;
  created_at: string;
}

interface ScheduleCallDialogProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  canManage: boolean;
}

export function ScheduleCallDialog({
  open,
  onClose,
  conversationId, canManage,
}: ScheduleCallDialogProps) {
  const { user } = useAuth();
  const [scheduledCalls, setScheduledCalls] = useState<ScheduledCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  
  // New call form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [failed, setFailed] = useState(false);
  const fetchScheduledCalls = useCallback(async () => {
    setFailed(false);
    setLoading(true);
    const { data, error } = await supabase
      .from('scheduled_calls')
      .select('*')
      .eq('conversation_id', conversationId)
      .eq('is_cancelled', false)
      .gte('scheduled_at', new Date().toISOString())
      .order('scheduled_at', { ascending: true });

    if (error) setFailed(true);
    if (!error && data) {
      setScheduledCalls(data as ScheduledCall[]);
    }
    setLoading(false);
  }, [conversationId]);

  useEffect(() => {
    if (open) void fetchScheduledCalls();
  }, [open, fetchScheduledCalls]);

  const handleCreateCall = async () => {
    if (!canManage) return;
    if (!user || !title.trim() || !scheduledDate || !scheduledTime) {
      toast.error('Please fill in all required fields');
      return;
    }

    const scheduledAt = new Date(`${scheduledDate}T${scheduledTime}`);
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt <= new Date()) {
      toast.error('Scheduled time must be in the future');
      return;
    }

    setCreating(true);
    const { error } = await supabase
      .from('scheduled_calls')
      .insert({
        conversation_id: conversationId,
        created_by: user.id,
        title: title.trim(),
        description: description.trim() || null,
        scheduled_at: scheduledAt.toISOString(),
        call_type: 'voice',
      });

    setCreating(false);

    if (error) {
      toast.error('Failed to schedule call');
    } else {
      toast.success('Added to Upcoming calls. Start the call manually at the scheduled time.');
      setTitle('');
      setDescription('');
      setScheduledDate('');
      setScheduledTime('');
      setShowForm(false);
      fetchScheduledCalls();
    }
  };

  const handleCancelCall = async (callId: string) => {
    const { error } = await supabase
      .from('scheduled_calls')
      .update({ is_cancelled: true })
      .eq('conversation_id', conversationId).eq('id', callId).select('id').single();

    if (error) {
      toast.error('Failed to cancel call');
    } else {
      toast.success('Call cancelled');
      fetchScheduledCalls();
    }
  };

  const formatDateTime = (dateStr: string) => {
    const date = new Date(dateStr);
    return {
      date: date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      time: date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    };
  };

  // Get minimum date (today)
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-foreground">
            <Calendar className="h-5 w-5" />
            Upcoming calls
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Times are shown in your local time zone. Calls start when a host goes live.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {canManage && (showForm ? (
            <div className="space-y-4 p-3 rounded-2xl bg-secondary/75">
              <div className="flex items-center justify-between">
                <Label className="text-foreground">New scheduled call</Label>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setShowForm(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </Button>
              </div>

              <div className="space-y-3">
                <div>
                  <Label htmlFor="call-title" className="text-foreground">Title *</Label>
                  <Input
                    id="call-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Weekly study session"
                    className="mt-1 bg-card"
                  />
                </div>

                <div>
                  <Label htmlFor="call-desc" className="text-foreground">Description</Label>
                  <Textarea
                    id="call-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional description"
                    rows={2}
                    className="mt-1 bg-card"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="call-date" className="text-foreground">Date *</Label>
                    <Input
                      id="call-date"
                      type="date"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      min={today}
                      className="mt-1 bg-card min-w-0"
                    />
                  </div>
                  <div>
                    <Label htmlFor="call-time" className="text-foreground">Time *</Label>
                    <Input
                      id="call-time"
                      type="time"
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="mt-1 bg-card min-w-0"
                    />
                  </div>
                </div>


                <Button 
                  onClick={handleCreateCall} 
                  disabled={creating}
                  className="w-full"
                >
                  Upcoming calls
                </Button>
              </div>
            </div>
          ) : (
            <Button 
              onClick={() => setShowForm(true)}
              variant="outline"
              className="w-full border-input text-foreground hover:bg-accent"
            >
              <Plus className="h-4 w-4 mr-2" />
              Schedule New Call
            </Button>
          ))}

          <Separator className="bg-border" />

          {/* Scheduled calls list */}
          <div>
            <Label className="text-foreground">Upcoming calls</Label>
            <ScrollArea className="h-[250px] mt-2">
              {loading ? (
                <div className="text-center py-4 text-muted-foreground">Loading…</div>
              ) : failed ? (
                <Button variant="ghost" onClick={fetchScheduledCalls}>Couldn’t load calls. Retry</Button>
              ) : scheduledCalls.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  No upcoming calls scheduled
                </div>
              ) : (
                <div className="space-y-2">
                  {scheduledCalls.map((call) => {
                    const { date, time } = formatDateTime(call.scheduled_at);
                    return (
                      <div 
                        key={call.id}
                        className="flex items-start justify-between p-3 rounded-xl bg-secondary/75"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <Phone className="h-4 w-4 text-primary" />
                            <p className="text-sm font-medium text-foreground truncate">
                              {call.title}
                            </p>
                          </div>
                          {call.description && (
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                              {call.description}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-2">
                            <span className="flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              {date}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {time}
                            </span>
                          </div>
                        </div>
                        {canManage && <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Cancel scheduled call" onClick={() => handleCancelCall(call.id)}
                          className="size-11 shrink-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>}
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}