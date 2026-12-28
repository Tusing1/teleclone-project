import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { android, alerts, device } from '@/lib/android';
import { SafetyDialog } from './Safety';
import { Button } from '@/components/ui/button';

export function AndroidEvents() {
  const {user,loading} = useAuth();
  const owner = user?.id;
  const navigate = useNavigate();
  useEffect(() => {
    if (!android || loading) return;
    let active = true;
    async function open() {
      if (!owner) return;
      const event = await device.consume();
      if (!event.chat || event.owner !== owner) return;
      const {data} = await supabase.from('conversation_participants').select('id')
        .eq('conversation_id',event.chat).eq('user_id',owner).maybeSingle();
      if (!active) return;
      if (!data) return void toast.error('Could not open this chat.');
      if (event.call) {
        const {data:call} = await supabase.from('calls').select('id').eq('id',event.call)
          .eq('conversation_id',event.chat).eq('is_active',true).maybeSingle();
        if (!active) return;
        if (!call) toast('This call is no longer available.');
      }
      navigate('/',{state:{conversationId:event.chat}});
    }
    const refresh = () => void alerts(owner,'refresh').catch(()=>{});
    const handles = [device.addListener('renew',refresh),device.addListener('open',open)];
    refresh();
    void open();
    return () => {active=false; handles.forEach(h=>void h.then(listener=>listener.remove()));};
  },[owner,loading,navigate]);
  return <SafetyDialog owner={owner}/>;
}

export function AndroidAlerts({owner}:{owner:string}) {
  const [enabled,setEnabled] = useState(false);
  const [busy,setBusy] = useState(true);
  useEffect(()=>{
    if (android) void device.status().then(s=>setEnabled(s.allowed && s.owner===owner)).finally(()=>setBusy(false));
  },[owner]);
  if (!android) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      await alerts(owner,enabled?'disable':'enable');
      setEnabled(!enabled);
    } catch(e) {toast.error(e instanceof Error ? e.message : 'Check Android notification settings.');}
    finally {setBusy(false);}
  };
  return <section className="space-y-2">
    <h3 className="font-medium">Android notifications</h3>
    <p className="text-sm text-muted-foreground">Get message and call alerts while StudyGram is closed. Google and Cloudflare process this phone’s notification token and account, chat and event IDs. Alerts omit names and message text.</p>
    <Button variant="outline" disabled={busy} onClick={toggle}>{enabled?'Turn off on this phone':'Enable on this phone'}</Button>
  </section>;
}
