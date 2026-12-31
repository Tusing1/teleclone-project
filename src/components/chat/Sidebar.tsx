import {SignOutButton} from './SignOutButton';
import {
  Brain, Contact, Download, Link2, Mic, Moon, Phone, Radio, Settings,
  Sun, UserRoundPlus, Users, type LucideIcon,
} from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import { Avatar } from './Avatar';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { useFriendRequests } from '@/hooks/useFriendRequests';
import { BrandMark } from '@/components/BrandMark';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  onReviewOutbox: () => void;
  onOpenContacts: () => void;
  onOpenCreateGroup: () => void;
  onOpenCreateChannel: () => void;
  onOpenInviteFriends: () => void;
  onStudyBreak?:()=>void;
  onOpenCallsInbox: () => void;
  onOpenFriendRequests?: () => void;
  onOpenSettings?: () => void;
  onOpenRecordings?: () => void;
  onOpenDownloaded?: () => void;
}

export function Sidebar({
  open,
  onClose,
  onReviewOutbox,
  onOpenContacts,
  onOpenCreateGroup,
  onOpenCreateChannel,
  onOpenInviteFriends,
  onStudyBreak,
  onOpenCallsInbox,
  onOpenFriendRequests,
  onOpenSettings,
  onOpenRecordings,
  onOpenDownloaded
}: SidebarProps) {
  const { profile } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { pendingCount } = useFriendRequests();
  const darkMode = theme === 'dark';

  const displayName = profile?.full_name?.trim() || profile?.username || 'My account';
  const menus: { title: string; items: { icon: LucideIcon; label: string; action?: () => void; count?: number }[] }[] = [
    {
      title: 'Connections',
      items: [
        { icon: Contact, label: 'Contacts', action: onOpenContacts },
        { icon: UserRoundPlus, label: 'Friend requests', action: onOpenFriendRequests, count: pendingCount },
        { icon: Link2, label: 'Share my profile', action: onOpenInviteFriends },
        { icon: Users, label: 'New group', action: onOpenCreateGroup },
        { icon: Radio, label: 'New channel', action: onOpenCreateChannel },
      ],
    },
    {
      title: 'Study tools',
      items: [
        { icon: Brain, label: 'Medical Match', action: onStudyBreak },
        { icon: Phone, label: 'Call history', action: onOpenCallsInbox },
        { icon: Mic, label: 'Session recordings', action: onOpenRecordings },
        { icon: Download, label: 'Downloaded', action: onOpenDownloaded },
      ],
    },
  ];

  const openPanel = (action: () => void) => {
    onClose();
    action();
  };

  return (
    <Sheet open={open} onOpenChange={visible => { if (!visible) onClose(); }}>
      <SheetContent
        side="left"
        aria-describedby={undefined}
        className="safe-top safe-bottom flex w-80 max-w-[90vw] flex-col gap-0 border-none bg-card p-0"
      >
        <SheetTitle className="sr-only">StudyGram menu</SheetTitle>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin">
          <header className="border-b bg-accent/60 px-5 pb-5 pt-4">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground" aria-hidden>
              <BrandMark className="size-6" /> StudyGram
            </div>
            <div className="flex items-center gap-3">
              <Avatar src={profile?.avatar_url} name={displayName} className="size-14" />
              <div className="min-w-0">
                <p dir="auto" className="truncate text-base font-semibold">{displayName}</p>
                {profile?.username && <p className="truncate text-sm text-muted-foreground">@{profile.username}</p>}
              </div>
            </div>
          </header>
          <nav aria-label="StudyGram menu" className="divide-y divide-border px-2">
            {menus.map(section => (
              <section key={section.title} className="py-2">
                <h3 className="px-3 pb-1 pt-2 text-xs font-semibold text-primary">{section.title}</h3>
                {section.items.map(({icon: Icon, label, action, count}) => action && (
                  <button type="button" key={label} className="sg-sidebar-row" onClick={() => openPanel(action)}>
                    <Icon aria-hidden />
                    <span className="flex-1">{label}</span>
                    {!!count && <span className="sg-count">{count}</span>}
                  </button>
                ))}
              </section>
            ))}
            <section className="py-2">
              {onOpenSettings && (
                <button type="button" className="sg-sidebar-row" onClick={() => openPanel(onOpenSettings)}>
                  <Settings aria-hidden />Settings
                </button>
              )}
              <button type="button" className="sg-sidebar-row" onClick={toggleTheme} role="switch" aria-checked={darkMode}>
                {darkMode ? <Sun aria-hidden /> : <Moon aria-hidden />}
                <span className="flex-1">Dark mode</span>
                <span aria-hidden className="flex h-5 w-9 items-center rounded-full bg-muted-foreground/60 p-0.5 dark:bg-primary">
                  <span className="block size-4 rounded-full bg-card transition-transform dark:translate-x-4 dark:bg-primary-foreground" />
                </span>
              </button>
            </section>
          </nav>
          <Separator />
          <div className="p-2">
            <SignOutButton close={onClose} review={onReviewOutbox}/>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
