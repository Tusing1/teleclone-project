import {useEffect} from 'react';
import {useNavigate} from 'react-router-dom';
import {App} from '@capacitor/app';
import {toast} from 'sonner';
import {hasActiveCall,subscribeCallActivity} from '@/lib/callActivity';
import {invitationPath} from '@/lib/profileLinks';

let launchHandled=false;
export function InvitationEvents(){
  const navigate=useNavigate();
  useEffect(()=>{
    let active=true,queued='',received=false;
    function receive(url:string){
      if(!active)return;
      const path=invitationPath(url);
      if(!path)return;
      if(hasActiveCall()){
        queued=path;
        toast.info('Your invitation will open when the call ends.');
        return;
      }
      queued='';
      navigate(path);
    }
    const stop=subscribeCallActivity(()=>{
      if(!hasActiveCall()&&queued){
        const path=queued;queued='';
        queueMicrotask(()=>{if(active&&!hasActiveCall())navigate(path)});
      }
    });
    const handle=App.addListener('appUrlOpen',e=>{received=true;receive(e.url)});
    if(!launchHandled)void App.getLaunchUrl().then(entry=>{
      if(!active||launchHandled)return;
      launchHandled=true;
      if(!received&&entry?.url)receive(entry.url);
    }).catch(()=>{});
    return ()=>{active=false;stop();void handle.then(h=>h.remove())};
  },[navigate]);
  return null;
}
