import {useEffect} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {requestKey} from '@/lib/connect';

// One subscription for the inbox, badge and drawers. Payloads never populate the UI.
export function useRequestUpdates(uid:string|undefined,viewing:boolean){
  const client=useQueryClient();
  useEffect(()=>{
    if(!uid)return;
    let timer:number|undefined,closed=false;
    const refresh=()=>{
      if(closed||document.hidden||!navigator.onLine||timer!==undefined)return;
      timer=window.setTimeout(()=>{
        timer=undefined;
        if(!closed)void client.invalidateQueries({queryKey:requestKey(uid)});
      },250);
    };
    const channel=supabase.channel('requests-'+crypto.randomUUID());
    for(const col of ['receiver_id','sender_id']){
      for(const event of ['INSERT','UPDATE'] as const){
        const config={schema:'public',table:'friend_requests',filter:col+'=eq.'+uid};
        if(event==='INSERT')channel.on('postgres_changes',{...config,event:'INSERT'},refresh);
        else channel.on('postgres_changes',{...config,event:'UPDATE'},refresh);
      }
    }
    channel.subscribe(status=>{if(status==='SUBSCRIBED')refresh()});
    document.addEventListener('visibilitychange',refresh);
    return ()=>{closed=true;clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);void supabase.removeChannel(channel)};
  },[uid,client]);
  useEffect(()=>{
    if(!uid)return;
    const check=()=>{
      if(!document.hidden&&navigator.onLine)void client.refetchQueries({queryKey:requestKey(uid),type:'active'},{cancelRefetch:false});
    };
    if(viewing)check();
    const interval=window.setInterval(check,viewing?12000:120000);
    return ()=>clearInterval(interval);
  },[uid,viewing,client]);
}
