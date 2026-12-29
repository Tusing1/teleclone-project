import { attachmentSource } from '@/lib/attachments';
import {useEffect,useState} from 'react';
import {useFileCache} from './useFileCache';

export function useLocalMedia(url:string|null,saver=false,saved=false,metadata=false){
  const [attempt,setAttempt]=useState(0);
  const {getCachedFile}=useFileCache();
  const [source,setSource]=useState<{url:string;src:string;owner:typeof getCachedFile}>();
  useEffect(()=>{
    let active=true, blobUrl:string|undefined;
    setSource(undefined);
    if(!url)return;
    const request=new AbortController();
    void getCachedFile(url).then(file=>{
      if(!active)return;
      if(file)blobUrl=URL.createObjectURL(file.blob);
      if(blobUrl)setSource({url,src:blobUrl,owner:getCachedFile});
      else if(!saver && (navigator.onLine || url.startsWith('blob:')))void attachmentSource(url,{signal:request.signal,metadata}).then(src=>{if(active)setSource({url,src,owner:getCachedFile});}).catch(()=>{});
    });
    const reconnect=()=>setAttempt(value=>value+1);
    if(!saved && !saver)window.addEventListener('online',reconnect);
    return ()=>{
      active=false;
      request.abort();
      if(blobUrl)URL.revokeObjectURL(blobUrl);
      if(!saved && !saver)window.removeEventListener('online',reconnect);
    };
  },[url,getCachedFile,saver,saved,attempt,metadata]);
  return source?.url===url && source?.owner===getCachedFile?source.src:undefined;
}
