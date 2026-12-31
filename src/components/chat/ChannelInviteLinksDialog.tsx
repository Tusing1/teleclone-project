import { shortLink } from '@/lib/profileLinks';
import {android,device} from '@/lib/android';
import { useState, useEffect, useCallback } from 'react';
import { Link2, Plus, Copy, Trash2, Users, Clock, UserX } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Avatar } from './Avatar';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { Profile } from '@/types/chat';

interface InviteLink {
  id: string;
  code: string;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  name: string | null;
}

interface InviteLinkUse {
  id: string;
  user_id: string;
  joined_at: string;
  profile?: Pick<Profile, 'user_id'|'full_name'|'username'|'avatar_url'>;
}

interface ChannelInviteLinksDialogProps {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  onRemoveUser?: (userId: string) => void;
}

export function ChannelInviteLinksDialog({
  open,
  onClose,
  conversationId,
  onRemoveUser,
}: ChannelInviteLinksDialogProps) {
  const { user } = useAuth();
  const [links, setLinks] = useState<InviteLink[]>([]);
  const [selectedLink, setSelectedLink] = useState<InviteLink | null>(null);
  const [linkUses, setLinkUses] = useState<InviteLinkUse[]>([]);
  const [loading, setLoading] = useState(true);
  const [manual,setManual]=useState('');
  const [showForm, setShowForm] = useState(false);
  const [usesStatus, setUsesStatus] = useState<'loading'|'ready'|'error'>('loading');
  const [linksError, setLinksError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [maxUses, setMaxUses] = useState<string>('');
  const [expiresInHours, setExpiresInHours] = useState<string>('');

  const fetchLinks = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('channel_invite_links')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false });

    setLinksError(!!error);
    if (!error && data) {
      setLinks(data as unknown as InviteLink[]);
    }
    setLoading(false);
  }, [conversationId]);

  useEffect(() => {
    setManual('');
    if (open) void fetchLinks();
  }, [open, fetchLinks]);

  useEffect(() => {
    if (!selectedLink || !open) return;
    let current = true;
    async function fetchUses(linkId: string) {
      const { data, error } = await supabase
        .from('invite_link_uses')
        .select('id,user_id,joined_at')
        .eq('invite_link_id', linkId)
        .order('joined_at', { ascending: false });
      if (!current) return;
      if (error || !data) { setUsesStatus('error'); return; }
      const userIds = data.map(use => use.user_id);
      const { data: profiles } = userIds.length
        ? await supabase.from('study_directory').select('user_id,full_name,username,avatar_url').in('user_id', userIds)
        : { data: [] };
      if (!current) return;
      setLinkUses(data.map(use => ({
        ...use, profile: profiles?.find(p => p.user_id === use.user_id)
      })));
      setUsesStatus('ready');
    }
    void fetchUses(selectedLink.id);
    return () => { current = false; };
  }, [selectedLink, open]);

  function closeForm() {
    setName('');
    setMaxUses('');
    setExpiresInHours('');
    setShowForm(false);
  }

  const handleCreateLink = async () => {
    if (!user || creating) return;
    const positiveLimit = (value: string) => !value || (/^[1-9]\d*$/.test(value) && Number(value) <= 2147483647);
    if (!positiveLimit(maxUses) || !positiveLimit(expiresInHours) || Number(expiresInHours) > 70000000) {
      toast.error('Enter a positive whole number or leave the limit blank.');
      return;
    }

    setCreating(true);
    const expiresAt = expiresInHours
      ? new Date(Date.now() + parseInt(expiresInHours) * 60 * 60 * 1000).toISOString()
      : null;

    const { data, error } = await supabase
      .from('channel_invite_links')
      .insert({
        conversation_id: conversationId,
        created_by: user.id,
        name: name.trim() || null,
        max_uses: maxUses ? parseInt(maxUses) : null,
        expires_at: expiresAt,
      })
      .select()
      .single();

    setCreating(false);

    if (error) {
      toast.error('Failed to create invite link');
    } else {
      toast.success('Invite link created');
      closeForm();
      fetchLinks();
    }
  };

  const handleCopyLink = async (code: string) => {
    const link=shortLink('invite',code);
    setManual('');
    try {
      if(android)await device.shareProfile({code,invite:true,copy:true});
      else await navigator.clipboard.writeText(link);
      toast.success('Link copied to clipboard');
    } catch { setManual(link); }
  };

  const handleDeleteLink = async (linkId: string) => {
    const { error } = await supabase
      .from('channel_invite_links')
      .delete()
      .eq('id', linkId);

    if (error) {
      toast.error('Failed to delete link');
    } else {
      toast.success('Link deleted');
      if (selectedLink?.id === linkId) {
        setSelectedLink(null);
        setLinkUses([]);
      }
      fetchLinks();
    }
  };

  const handleToggleLink = async (link: InviteLink) => {
    const { error } = await supabase
      .from('channel_invite_links')
      .update({ is_active: !link.is_active })
      .eq('id', link.id);

    if (!error) {
      fetchLinks();
    }
  };

  const handleViewUses = (link: InviteLink) => {
    setManual('');
    setUsesStatus('loading');
    setLinkUses([]);
    setSelectedLink(link);
  };

  const handleRemoveUserFromLink = async (userId: string) => {
    onRemoveUser?.(userId);
  };

  const formatExpiry = (expiresAt: string | null) => {
    if (!expiresAt) return 'Never';
    const date = new Date(expiresAt);
    if (date < new Date()) return 'Expired';
    return date.toLocaleDateString();
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-foreground">
            <Link2 className="h-5 w-5" />
            Invite Links
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {showForm ? 'Leave optional fields blank for unlimited access.' : 'Check your links and see who joined through each one.'}
          </DialogDescription>
        </DialogHeader>
        {manual&&<label className="text-sm">Tap the link to copy it manually
          <input readOnly className="sg-field select-text" value={manual} onClick={e=>e.currentTarget.select()} onFocus={e=>e.currentTarget.select()}/>
        </label>}

        <div className="space-y-4 py-2">
          {!selectedLink && !showForm && (
            <Button type="button" className="w-full" onClick={() => { setManual(''); setShowForm(true); }}>
              <Plus className="size-4 mr-2" aria-hidden />Create link
            </Button>
          )}
          {showForm ? (
          <form className="space-y-3 p-3 rounded-2xl bg-secondary/75"
            onSubmit={e => { e.preventDefault(); void handleCreateLink(); }}>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <Input
                  type="number" min={1} step={1} inputMode="numeric"
                  aria-label="Maximum uses" placeholder="Max uses (optional)"
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  className="bg-card"
                />
              </div>
              <div className="flex-1">
                <Input
                  type="number" min={1} step={1} inputMode="numeric"
                  aria-label="Hours until expiry" placeholder="Expiry in hours (optional)"
                  value={expiresInHours}
                  onChange={(e) => setExpiresInHours(e.target.value)}
                  className="bg-card"
                />
              </div>
            </div>
            <div>
              <Input
                aria-label="Link name" placeholder="Link name (optional)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={30}
                className="bg-card"
              />
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={creating} onClick={closeForm}>Cancel</Button>
              <Button type="submit" disabled={creating} className="flex-1">
                {creating ? 'Creating…' : 'Create link'}
              </Button>
            </div>
          </form>
          ) : (
          <ScrollArea key={selectedLink?.id || 'links'} className="h-[min(52dvh,25rem)]">
            {loading ? (
              <div className="text-center py-4 text-muted-foreground">Loading…</div>
            ) : linksError ? (
              <div role="alert" className="py-4 text-center">
                <p>Could not load invite links.</p>
                <Button variant="ghost" onClick={() => void fetchLinks()}>Try again</Button>
              </div>
            ) : links.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                No invite links yet
              </div>
            ) : selectedLink ? (
              <div className="space-y-3">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedLink(null);
                    setLinkUses([]);
                  }}
                  className="text-foreground hover:text-foreground"
                >
                  ← Back to links
                </Button>
                <div className="p-3 rounded-2xl bg-secondary/75">
                  <p className="text-sm font-medium text-foreground">
                    {selectedLink.name || '…' + selectedLink.code.slice(-8)} · {selectedLink.uses_count} joined
                  </p>
                </div>
                {usesStatus === 'loading' ? (
                  <p role="status" className="text-center py-4 text-muted-foreground">Loading members…</p>
                ) : usesStatus === 'error' ? (
                  <p role="alert" className="text-center py-4">Could not load members. Go back and try again.</p>
                ) : linkUses.length === 0 ? (
                  <div className="text-center py-4 text-muted-foreground">
                    No one has used this link yet
                  </div>
                ) : (
                  <div className="space-y-2">
                    {linkUses.map((use) => (
                      <div
                        key={use.id}
                        className="flex items-center justify-between p-2 rounded-xl bg-secondary/75"
                      >
                        <div className="flex items-center gap-2">
                          <Avatar
                            src={use.profile?.avatar_url}
                            name={use.profile?.full_name || use.profile?.username || 'User'}
                            size="sm"
                          />
                          <div>
                            <p className="text-sm font-medium text-foreground">
                              {use.profile?.full_name || use.profile?.username || 'Member'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Joined {new Date(use.joined_at).toLocaleDateString()}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Remove member" onClick={() => handleRemoveUserFromLink(use.user_id)}
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <UserX className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {links.map((link) => (
                  <div
                    key={link.id}
                    className="flex flex-wrap items-center justify-between gap-1 p-3 rounded-xl bg-secondary/75"
                  >
                    <div className="min-w-0 flex-1 basis-32">
                      <div className="flex flex-wrap items-center gap-2">
                        {link.name ? (
                          <div className="flex flex-col">
                            <span className="font-medium text-foreground break-all">{link.name}</span>
                            <span className="text-xs font-mono text-muted-foreground">...{link.code.slice(-8)}</span>
                          </div>
                        ) : (
                          <p className={`text-sm font-mono ${link.is_active ? 'text-foreground' : 'text-muted-foreground'}`}>
                            ...{link.code.slice(-8)}
                          </p>
                        )}
                        {!link.is_active && (
                          <span className="text-xs px-2 py-0.5 rounded bg-border text-muted-foreground">
                            Disabled
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                        <span className="flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {link.uses_count}{link.max_uses ? `/${link.max_uses}` : ''} uses
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatExpiry(link.expires_at)}
                        </span>
                      </div>
                    </div>
                    <div className="ml-auto flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="View uses" onClick={() => handleViewUses(link)}
                        className="size-11 shrink-0 text-muted-foreground hover:text-foreground"
                      >
                        <Users className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Copy link" onClick={() => handleCopyLink(link.code)}
                        className="size-11 shrink-0 text-muted-foreground hover:text-foreground"
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete link" onClick={() => handleDeleteLink(link.id)}
                        className="size-11 shrink-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
