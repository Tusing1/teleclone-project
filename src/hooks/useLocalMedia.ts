import { attachmentSource } from '@/lib/attachments';
import {useEffect,useState} from 'react';
import {useFileCache} from './useFileCache';

export function useLocalMedia(url:string|null,saver=false){
  const {getCachedFile}=useFileCache();
  const [source,setSource]=useState<{url:string;src:string}>();
  useEffect(()=>{
    let active=true, blobUrl:string|undefined;
    setSource(undefined);
    if(!url)return;
    void getCachedFile(url).then(file=>{
      if(!active)return;
      if(file)blobUrl=URL.createObjectURL(file.blob);
      if(blobUrl)setSource({url,src:blobUrl});
      else if(!saver)void attachmentSource(url).then(src=>{if(active)setSource({url,src});}).catch(()=>{});
    });
    return ()=>{active=false;if(blobUrl)URL.revokeObjectURL(blobUrl);};
  },[url,getCachedFile,saver]);
  return source?.url===url?source.src:undefined;
}
