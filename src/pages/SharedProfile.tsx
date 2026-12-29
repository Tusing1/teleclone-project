import {ConnectSafety} from '@/components/chat/ConnectSafety';
import {useQueryClient} from '@tanstack/react-query';
import {requestKey} from '@/lib/connect';
import {useEffect,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {useAuth} from '@/hooks/useAuth';
import {supabase} from '@/integrations/supabase/client';
import {invitationCode,validCode} from '@/lib/profileLinks';
import {Button} from '@/components/ui/button';
import {Avatar} from '@/components/chat/Avatar';

type Card={username:string;name:string|null;photo:string|null;state:'self'|'available'|'incoming'|'pending'|'accepted'};
const statusText={
  self:'This is your own link.',available:'They can see your name, username and photo when you send a request.',
  incoming:'Check Friend Requests in the menu to respond.',pending:'Request sent. You can chat once they accept.',
  accepted:'You’re connected. Open New Message to start chatting.'
};
export default function SharedProfile(){
  const {user,loading}=useAuth();
  const navigate=useNavigate();
  const {pathname,hash}=useLocation();
  const code=invitationCode('profile',pathname,hash);
  return <main className="grid min-h-dvh place-items-center bg-background p-5 text-foreground">
    <section className="mx-auto w-full max-w-sm space-y-5 rounded-3xl border bg-card p-7 text-center shadow-sm">
      <h1 className="font-semibold text-lg">StudyGram profile</h1>
      {!validCode(code)?<p>Invalid link. Ask for a new one.</p>:loading?<p>Loading…</p>:!user?<><p>Sign in to view this shared profile. Opening the link won’t send a request.</p>
      <Button onClick={()=>{sessionStorage.removeItem('pendingQuiz');sessionStorage.removeItem('pendingInviteCode');sessionStorage.setItem('pendingProfile',code);navigate('/auth',{replace:true})}}>Sign in or create account</Button></>:<ProfileCard key={user.id+code} code={code}/>}
      <Button variant="ghost" className="block mx-auto" onClick={()=>navigate(user?'/':'/auth',{replace:true})}>Back to StudyGram</Button>
    </section>
  </main>;
}
function ProfileCard({code}:{code:string}){
  const navigate=useNavigate();
  const {user}=useAuth();
  const client=useQueryClient();
  const [card,setCard]=useState<Card|null>(null);
  const [busy,setBusy]=useState(true);
  const [failed,setFailed]=useState(false);
  async function read(send:boolean){
    setBusy(true);
    try{
      const {data,error}=await supabase.rpc('open_profile_link',{link_code:code,request_connection:send});
      if(error)throw error;
      if(send)void client.invalidateQueries({queryKey:requestKey(user?.id)});
      setCard(data as Card|null);setFailed(false);
    }catch{setFailed(true);}
    finally{setBusy(false);}
  }
  useEffect(()=>{void read(false)},[code]);
  if(busy)return <p role="status">{card?'Sending…':'Loading…'}</p>;
  if(failed)return <Button onClick={()=>read(false)}>Couldn’t check the link. Retry</Button>;
  if(!card)return <p>This link is unavailable. Ask for a new one.</p>;
  return <><Avatar name={card.name||card.username||'?'} src={card.photo?.startsWith(import.meta.env.VITE_SUPABASE_URL+'/storage/v1/object/public/')?card.photo:null} size="xl" className="mx-auto"/>
    <div><h2 className="text-xl font-bold break-words">{card.name||card.username}</h2><p className="text-muted-foreground break-words">@{card.username}</p></div>
    <p className="text-sm">{statusText[card.state]}</p>
    {card.state==='available'&&<Button onClick={()=>read(true)}>Send friend request</Button>}
    {card.state==='incoming'&&<Button onClick={()=>navigate('/',{state:{connect:'requests'}})}>Review request</Button>}
    {card.state==='accepted'&&<Button onClick={()=>navigate('/',{state:{connect:'contacts'}})}>Open contacts</Button>}
    {card.state!=='self'&&<ConnectSafety source="profile" token={code} onBlocked={()=>navigate('/',{replace:true})}/>}</>;
}
