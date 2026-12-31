import {MoveDownloads} from './MoveDownloads';
import { TeachingMicCheck } from './TeachingMicCheck';
import { PhoneLock,DataOptions } from './DeviceOptions';
import { ChatKeyTransfer } from './ChatKeyTransfer';
import { isNative } from '@/lib/mobile';
import { useCallPreferences, updateCallPreference } from '@/hooks/useCallPreferences';
import { useCallActivity } from '@/hooks/useCallActivity';
import { hasActiveCall } from '@/lib/callActivity';
import { handlePageDuringCall } from '@/lib/callNavigation';
import { useState, useEffect } from 'react';
import { Diagnostics } from './Diagnostics';
import { Activity } from 'lucide-react';
import { Agenda } from './Planner';
import { AndroidAlerts } from './AndroidEvents';
import { SafetySettings } from './Safety';
import { useAuth } from '@/hooks/useAuth';
import { useRecentEnabled } from '@/hooks/useRecent';
import { setRecentEnabled } from '@/lib/recentChats';
import { useFileCache, FILES_CHANGED } from '@/hooks/useFileCache';
import { storageBudget, setStorageBudget, GIB, STORAGE_CHANGED } from '@/lib/storageBudget';
import { useAppInstall } from '@/hooks/useAppInstall';
import { Avatar } from './Avatar';
import { android } from '@/lib/android';
import { Download, Moon, Sun, Shield, Smartphone, Wifi, Loader2, ArrowLeft, Bell, ChevronRight, KeyRound, Phone, LockKeyhole, Pencil, HardDrive } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useTheme } from '@/hooks/useTheme';
import { useNavigate } from 'react-router-dom';

interface SettingsDialogProps {
  startPlanner?: boolean;
  open: boolean;
  onClose: () => void;
  onEditProfile?: () => void;
  onOpenDownloads?: () => void;
}

export function SettingsDialog({ startPlanner, open, onClose, onEditProfile, onOpenDownloads }: SettingsDialogProps) {
  const [page,setPage] = useState<'planner'|'storage'|'calls'|'key'|'safety'|'alerts'|'health'|null>(startPlanner?'planner':null);
  const { user, profile } = useAuth();
  const recent=useRecentEnabled(user?.id);
  const { getCacheStats } = useFileCache();
  const [budget, setBudget] = useState(1);
  const [usedMB, setUsedMB] = useState(0);
  const [quotaMB, setQuotaMB] = useState<number | null>(null);
  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    const refresh = () => {
      setBudget(storageBudget(user.id) / GIB);
      void getCacheStats().then(stats => { if (active) setUsedMB(stats.totalSizeMB); });
      void navigator.storage?.estimate?.().then(stats => { if (active && stats.quota) setQuotaMB(stats.quota / 1024 ** 2); });
    };
    refresh(); window.addEventListener(FILES_CHANGED, refresh); window.addEventListener(STORAGE_CHANGED, refresh);
    return () => { active = false; window.removeEventListener(FILES_CHANGED, refresh); window.removeEventListener(STORAGE_CHANGED, refresh); };
  }, [open, user, getCacheStats]);
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const callPreferences = useCallPreferences();
  const inCall = useCallActivity();
  const { installed: isInstalled } = useAppInstall();
  const [relayCheck, setRelayCheck] = useState<'idle' | 'checking' | 'ready' | 'unavailable'>('idle');

  const checkCallConnection = async () => {
    if (hasActiveCall()) return;
    setRelayCheck('checking');
    try {
      const { data, error } = await supabase.functions.invoke('get-turn-credentials', {
        signal: AbortSignal.timeout(15000),
      });
      // Never display/log relay passwords or the response. This checks access, not audio delivery.
      const available = !error && Array.isArray(data?.iceServers) && data.iceServers.some((server: RTCIceServer | null) =>
        server && server.username && server.credential && [server.urls].flat().some(url =>
          typeof url === 'string' && /^turns?:/.test(url)));
      setRelayCheck(available ? 'ready' : 'unavailable');
    } catch {
      setRelayCheck('unavailable');
    }
  };

  const openPage = (path: '/install' | '/privacy') => {
    if (handlePageDuringCall(path)) return;
    navigate(path);
    onClose();
  };

  const choices = [
    ...(android ? [{id:'alerts',label:'Notifications',icon:Bell} as const] : []),
    {id:'planner',label:'Planner and outbox',icon:Bell},
    {id:'storage',label:'Storage and downloads',icon:HardDrive},
    {id:'calls',label:'Calls and recordings',icon:Phone},
    {id:'key',label:'Chat history backup',icon:KeyRound},
    {id:'health',label:'App diagnostics',icon:Activity},
    {id:'safety',label:'Safety and account deletion',icon:Shield},
  ] as const;
  const title=choices.find(c=>c.id===page)?.label || 'Settings';
  const home = () => setPage(null);
  return (
    <Dialog open={open} onOpenChange={next=>{if(!next){home();onClose();}}}>
      <DialogContent aria-describedby={undefined} className="flex max-h-[90dvh] max-w-[440px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="flex min-h-[60px] shrink-0 flex-row items-center gap-2 space-y-0 border-b px-4 pr-12">
          {page && <Button variant="ghost" size="icon" className="-ml-2 rounded-full" onClick={home} aria-label="Back to settings"><ArrowLeft className="size-5"/></Button>}
          <DialogTitle className="text-left text-lg">{title}</DialogTitle>
        </DialogHeader>
        <div key={page || 'main'} className="min-h-0 overflow-y-auto overscroll-contain">
          {!page ? <div className="space-y-3 bg-secondary/65 p-3 text-[15px]">
            <button type="button" className="sg-pref-row rounded-2xl bg-card !p-4" onClick={onEditProfile}>
              <Avatar name={profile?.full_name || profile?.username || 'Me'} src={profile?.avatar_url} size="lg"/>
              <span className="min-w-0 flex-1"><strong className="block truncate text-lg font-semibold">{profile?.full_name || profile?.username || 'Your profile'}</strong>
                <span className="block truncate text-sm text-muted-foreground">{profile?.username && '@'+profile.username+' · '}Edit profile</span></span>
              <Pencil className="size-4 text-primary"/>
            </button>
            <div className="overflow-hidden rounded-2xl bg-card divide-y divide-border/70">
              <div className="sg-pref-row">
                <span className="sg-pref-icon">{theme==='dark'?<Moon size={19}/>:<Sun size={19}/>}</span>
                <Label htmlFor="dark-mode" className="flex-1 text-[15px]">Dark mode</Label>
                <Switch id="dark-mode" checked={theme==='dark'} onCheckedChange={toggleTheme}/>
              </div>
              <PhoneLock/>
              {choices.map(({id,label,icon:Icon})=><button key={id} type="button" className="sg-pref-row" onClick={()=>setPage(id)}>
                <span className="sg-pref-icon"><Icon size={18}/></span>
                <span className="flex-1 font-medium">{label}</span>
                {id==='storage' && <span className="text-xs text-muted-foreground">{usedMB.toFixed(1)} MB</span>}
                <ChevronRight className="size-4 text-muted-foreground"/>
              </button>)}
            </div>
            <div className="overflow-hidden rounded-2xl bg-card divide-y divide-border/70">
              <button className="sg-pref-row disabled:opacity-50" onClick={() => openPage('/install')} disabled={inCall || (!isNative && isInstalled)}
                aria-describedby={inCall && (isNative || !isInstalled) ? 'call-page-limit' : undefined}>
                <span className="sg-pref-icon"><Smartphone size={19}/></span>
                <span className="flex-1">{isNative?'Check call audio':isInstalled?'App installed':'Install StudyGram'}</span>
                {!isNative && !isInstalled && <Download className="size-4 text-muted-foreground"/>}
              </button>
              {inCall && (isNative || !isInstalled) && <p id="call-page-limit" role="status" className="px-4 py-3 text-xs text-muted-foreground">
                {isNative ? 'Check audio' : 'Install StudyGram'} after your call or lecture ends.
              </p>}
              <button className="sg-pref-row" onClick={() => openPage('/privacy')}>
                <span className="sg-pref-icon"><LockKeyhole size={19}/></span><span className="flex-1">Privacy and community rules
                  {inCall && <span className="block text-xs text-muted-foreground">Opens in your browser during a call</span>}
                </span>
                <ChevronRight className="size-4 text-muted-foreground"/>
              </button>
            </div>
          </div> : <div className="space-y-3 p-5 text-sm">
          {page==='health' && <Diagnostics/>}
          {page==='planner' && <Agenda/>}
          {page==='storage' && <section className="space-y-3">
            <DataOptions/>
            <div className="flex items-center gap-3">
              <Label htmlFor="keep-recent" className="flex-1">Keep recent chats offline</Label>
              <Switch id="keep-recent" checked={recent} onCheckedChange={value=>{if(user) void setRecentEnabled(user.id,value);}}/>
            </div>
            <p className="text-xs text-muted-foreground">Reopen your last chat and keep up to 60 recent messages in each of 20 chats for seven days. Turning this off clears these copies and leaves saved downloads alone.</p>
            <progress className="h-2 w-full accent-primary" aria-label="Storage used" value={Math.min(usedMB,budget*1024)} max={budget*1024}/>
            <Label htmlFor="storage-budget">Storage limit on this device</Label>
            <select id="storage-budget" className="w-full rounded-xl border border-border bg-background p-3" value={budget} onChange={event => { if (user) setStorageBudget(user.id, Number(event.target.value) as 1 | 5); }}>
              <option value={1}>1 GB</option><option value={5}>5 GB</option>
            </select>
            <p className="text-xs text-muted-foreground">{usedMB.toFixed(1)} MB used. Saved downloads have no app expiry. Automatic cache lasts up to six months. Only automatic copies are replaced when space is needed.</p>
            <p className="text-xs text-muted-foreground">Lowering the limit won’t remove saved downloads. {isNative ? 'Android keeps offline files in private app storage. Clearing app data or uninstalling removes them.' : 'Clearing browser data or running out of site storage can remove downloads.'}</p>
            {!isNative && quotaMB !== null && quotaMB < budget * 1024 && <p className="text-xs text-amber-600">Your browser currently allows less than this limit ({Math.round(quotaMB)} MB total site quota).</p>}
            <Button variant="outline" className="w-full" onClick={onOpenDownloads}>View downloaded files</Button>
              <MoveDownloads/>
          </section>}
          {page==='calls' && <section className="space-y-4">
            {open && android && !inCall && <TeachingMicCheck />}
            
            {([{ key: 'quietHost', label: 'Quiet room for teaching', hint: 'For your next hosted class, turn off noise filtering and automatic level changes. Use headphones in a quiet room.' }, { key: 'noiseSuppression', label: 'Reduce background noise', hint: 'Keep busy rooms out of your microphone.' }, { key: 'echoCancellation', label: 'Echo cancellation', hint: 'Reduce speaker feedback during group calls.' }, { key: 'autoGainControl', label: 'Automatic microphone level', hint: 'Let your device balance your voice volume.' }] as const).map(setting => (
              <div key={setting.key} className="flex items-center justify-between gap-4">
                <div><Label htmlFor={setting.key}>{setting.label}</Label><p className="text-xs text-muted-foreground mt-1">{setting.hint}</p></div>
                <Switch id={setting.key} checked={callPreferences[setting.key]} onCheckedChange={value => updateCallPreference(setting.key, value)} />
              </div>
            ))}
            <p className="rounded-2xl bg-secondary p-3 text-xs text-muted-foreground leading-relaxed">These preferences apply to new calls where supported by your browser. Recording is always started manually by the host, with a visible indicator. Stopped recordings are saved to Saved messages.</p>
            <div className="space-y-2 rounded-2xl border border-border/60 p-3">
              <Button variant="outline" className="w-full gap-2" disabled={inCall || relayCheck === 'checking'} onClick={checkCallConnection} aria-describedby="call-check-status">
                {relayCheck === 'checking' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
                {relayCheck === 'checking' ? 'Checking relay access…' : 'Check call connection'}
              </Button>
              <p id="call-check-status" role="status" className="text-xs text-muted-foreground leading-relaxed">
                {inCall ? 'You can check the connection when your call or lecture ends.' :
                  relayCheck === 'ready' ? 'Relay credentials available for your signed-in account. Two-device audio still needs testing.' :
                  relayCheck === 'unavailable' ? 'Relay access is unavailable. Check your connection and sign-in, then try again.' :
                    'Checks signed-in relay access only. No microphone, calls or notifications.'}
              </p>
            </div>
          </section>}
          {user && page==='alerts' && <AndroidAlerts owner={user.id}/>}
          {user && page==='key' && <ChatKeyTransfer key={user.id} owner={user.id}/>}
          {user && page==='safety' && <SafetySettings key={user.id} owner={user.id}/>}
          </div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
