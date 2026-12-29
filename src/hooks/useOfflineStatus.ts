import { useEffect, useState } from 'react';
import { FILES_CHANGED, useFileCache } from './useFileCache';
export function useOfflineStatus(url: string) {
  const { getFileInfo } = useFileCache();
  const [status,setStatus] = useState<{url:string;source:typeof getFileInfo;saved:boolean}>();
  const saved=url.startsWith('blob:') ? true : status?.url===url && status.source===getFileInfo ? status.saved : undefined;
  useEffect(() => {
    if(!url||url.startsWith('blob:'))return;
    let revision=0;
    const check=()=>{
      const current=++revision;
      void getFileInfo(url).then(file=>{
        if(current===revision)setStatus({url,source:getFileInfo,saved:!!file?.savedOffline && file.size>0});
      });
    };
    check();
    window.addEventListener(FILES_CHANGED,check);
    return ()=>{revision++;window.removeEventListener(FILES_CHANGED,check);};
  },[url,getFileInfo]);
  return saved;
}
