import { fetchAttachment } from '@/lib/attachments';
import {useEffect} from 'react';
import {nativeDevice,device} from '@/lib/android';
import {useFileCache} from './useFileCache';
import {useChatTools} from './useChatTools';
import type {MessageWithSender} from '@/types/chat';

const limit=5*1024*1024;
export function eligible(file:MessageWithSender,origin:string){
  if(!file.file_url || !(file.file_size && file.file_size>0 && file.file_size<=limit))return false;
  try{
    const url=new URL(file.file_url);
    return url.protocol==='https:' && url.origin===origin && (url.pathname.startsWith('/storage/v1/object/public/') || url.pathname.startsWith('/storage/v1/object/authenticated/study-files/'))
      && /\.(pdf|jpe?g|webp|png|docx?|pptx?|xlsx?|txt)$/i.test(file.file_name||url.pathname);
  }catch{return false;}
}
export function useAutoFiles(messages:MessageWithSender[],active:boolean){
  const {prefs}=useChatTools();
  const {isFileCached,cacheFile}=useFileCache();
  useEffect(()=>{
    if(!nativeDevice || !active || !prefs.automatic || prefs.saver || !navigator.onLine)return;
    const abort=new AbortController();
    const run=async()=>{
      const origin=new URL(import.meta.env.VITE_SUPABASE_URL).origin;
      const recent=messages.filter(m=>eligible(m,origin)).slice(-5).reverse();
      let total=0;
      for(const m of recent){
        if(abort.signal.aborted || document.hidden || !(await device.onWifi()).allowed)break;
        if(await isFileCached(m.file_url!))continue;
        if(total+m.file_size!>12*1024*1024)break;
        const response=await fetchAttachment(m.file_url!,{signal:abort.signal,credentials:'omit',redirect:'error'});
        const length=Number(response.headers.get('content-length'));
        if(!response.ok || !length || length>limit || length!==m.file_size){
          await response.body?.cancel();continue;
        }
        const blob=await response.blob();
        total+=blob.size;
        if(blob.size===length && !abort.signal.aborted)await cacheFile(m.file_url!,blob,m.file_name||'Study file');
      }
    };
    const wait=setTimeout(()=>void run().catch(()=>{}),900);
    return ()=>{clearTimeout(wait);abort.abort();};
  },[messages,active,prefs.saver,prefs.automatic,cacheFile,isFileCached]);
}
