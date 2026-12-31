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
    let latest=0;
    async function open() {
      if (!owner) return;
      const event = await device.consume().catch(()=>null);
      if (!event || !active) return;
      if (!event.chat || event.owner !== owner) return;
      const current=++latest;
      const {data,error} = await supabase.from('conversation_participants').select('id')
        .eq('conversation_id',event.chat).eq('user_id',owner).maybeSingle();
      if (!active) return;
      if(current!==latest)return;
      if(error || !data)return void toast.error(error?'Reconnect to open this alert.':'You no longer have access to this chat.');
      if(event.message && !event.call){
        const {data:message,error:failure}=await supabase.from('messages').select('id,reply_to_channel_message_id')
          .eq('id',event.message).eq('conversation_id',event.chat).maybeSingle();
        if(!active || current!==latest)return;
        if(!message)return void toast.error(failure?'Reconnect to open this message.':'This message is no longer available.');
        const state={conversationId:event.chat,messageId:message.id};
        if(message.reply_to_channel_message_id){
          const {data:post,error:missing}=await supabase.from('messages').select('*')
            .eq('id',message.reply_to_channel_message_id).maybeSingle();
          if(!active || current!==latest)return;
          if(!post || post.is_encrypted)return void toast.error(missing?'Reconnect to open this discussion.':'This post is no longer available.');
          const {data:room}=await supabase.from('conversations').select('*')
            .eq('id',post.conversation_id).eq('linked_discussion_id',event.chat).eq('type','channel').maybeSingle();
          if(!active || current!==latest)return;
          if(!room)return void toast.error('This discussion is no longer linked to the post.');
          return navigate('/',{state:{...state,discussion:{discussionId:event.chat,parentChannel:{...room,participants:[]},replyToMessage:post}}});
        }
        return navigate('/',{state});
      }
      if (event.call) {
        const {data:call} = await supabase.from('calls').select('id').eq('id',event.call)
          .eq('conversation_id',event.chat).eq('is_active',true).maybeSingle();
        if (!active || current!==latest) return;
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
  const [offer,setOffer]=useState(false);
  useEffect(()=>{
    setOffer(false);
    if (!android || loading || !owner || localStorage.getItem('alerts-offered:'+owner)) return;
    let current=true;
    void device.status().then(s=>{
      if(current && !s.owner && s.configured) setOffer(true);
    }).catch(()=>{});
    return ()=>{current=false;};
  },[owner,loading]);
  function dismiss(){
    localStorage.setItem('alerts-offered:'+owner,'1');
    setOffer(false);
  }
  return <>
    <SafetyDialog owner={owner}/>
    {owner && offer && <aside className="fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto max-w-sm rounded-2xl border bg-card p-4 text-card-foreground shadow-xl">
      <AndroidAlerts owner={owner} onEnabled={dismiss}/>
      <Button className="mt-2" variant="ghost" onClick={dismiss}>Later in Settings</Button>
    </aside>}
  </>;
}

export function AndroidAlerts({owner,onEnabled}:{owner:string;onEnabled?:()=>void}) {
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
      if (!enabled) onEnabled?.();
    } catch(e) {
      const status=await device.status().catch(()=>null);
      toast.error(e instanceof Error ? e.message : 'Check Android notification settings.',status && !status.allowed ? {
        action:{label:'Open settings',onClick:()=>void device.notificationSettings().catch(()=>toast.error('Open Android settings for StudyGram.'))}
      } : undefined);
    }
    finally {setBusy(false);}
  };
  return <section className="space-y-2">
    <h3 className="font-semibold">{busy?'Android notifications':enabled?'Alerts are on':'Get message and call alerts'}</h3>
    <p className="text-sm text-muted-foreground">Messages use a short chime. Calls and live classes use a double pulse and high priority. Your Android sound and Do Not Disturb settings apply. Tap to open without joining. Alerts distinguish private messages, groups, channels, comments and replies. Names and message text stay out of alerts.</p>
    <p className="text-xs leading-relaxed text-muted-foreground">Google and Cloudflare process device tokens and account, chat and event IDs and the alert category for delivery.</p>
    <Button variant={enabled?'outline':'default'} disabled={busy} onClick={toggle}>{enabled?'Turn off on this phone':'Enable on this phone'}</Button>
    {!onEnabled && <Button variant="link" onClick={()=>void device.notificationSettings().catch(()=>toast.error('Open Android settings for StudyGram.'))}>Android notification settings</Button>}
  </section>;
}
