import {useQuery,useQueryClient} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useAuth} from '@/hooks/useAuth';
import {toast} from 'sonner';
import {connect,connectError,requestKey} from '@/lib/connect';

type Incoming={id:string;sender_id:string;created_at:string;message:string|null;quiz:boolean;
  sender_profile?:{username:string;full_name:string|null;avatar_url:string|null}};
type Requests={incoming:Incoming[];total:number;sent:string[]};
const decisions=new Set<string>();

export function useFriendRequests(){
  const {user}=useAuth();
  const client=useQueryClient();
  const key=requestKey(user?.id);
  const query=useQuery({
    queryKey:key,enabled:!!user,staleTime:30000,retry:1,refetchOnWindowFocus:'always',refetchOnReconnect:'always',
    queryFn:({signal})=>connect<Requests>('requests',{},signal),
  });
  const incomingRequests=query.data?.incoming??[];
  const getRequestStatus=(id:string)=>incomingRequests.some(r=>r.sender_id===id)?'pending_received'
    :query.data?.sent.includes(id)?'pending_sent':'none';
  async function decide(id:string,accept:boolean){
    const req=incomingRequests.find(r=>r.id===id);
    if(!user||!req||decisions.has(id))return null;
    decisions.add(id);
    try{
      let chat:string|null=null;
      if(accept){
        const {data,error}=await supabase.rpc('study_direct_chat',{peer:req.sender_id,request_id:id});
        if(error||!data)throw error??Error('Unavailable');
        chat=data;
      }else{
        const result=await connect<{ok:boolean}>('decline',{request:id});
        if(!result.ok)throw Error('Request no longer pending');
      }
      await client.cancelQueries({queryKey:key});
      client.setQueryData<Requests>(key,old=>old&&old.incoming.some(r=>r.id===id)?{
        ...old,total:Math.max(0,old.total-1),incoming:old.incoming.filter(r=>r.id!==id)
      }:old);
      toast.success(accept?'Friend request accepted':'Request declined');
      return chat;
    }catch{toast.error(connectError());return null;}
    finally{
      decisions.delete(id);
      void client.invalidateQueries({queryKey:key});
    }
  }
  return {incomingRequests,pendingCount:query.data?.total??0,getRequestStatus,
    acceptRequest:(id:string)=>decide(id,true),rejectRequest:(id:string)=>decide(id,false),
    error:query.isError||query.isPaused,loading:query.isLoading,refetch:query.refetch};
}
