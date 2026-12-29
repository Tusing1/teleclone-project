import { fetchAttachment } from '@/lib/attachments';
import { nativeStore } from '@/lib/offlineFiles';
import { get, set, del, keys } from 'idb-keyval';
import { useCallback } from 'react';
import { useAuth } from './useAuth';
import { storageBudget, planCacheWrite } from '@/lib/storageBudget';

export interface CachedFile {
  blob: Blob; name: string; size: number; type: string; cachedAt: number; url: string; savedOffline?: boolean;
}
export type FileInfo=Omit<CachedFile,'blob'>;
const EXPIRY = 180 * 24 * 60 * 60 * 1000;
export const FILES_CHANGED = 'studygram-files-changed';
// Serialize writes per account so simultaneous downloads cannot both spend the same space.
const writes = new Map<string, Promise<void>>();

export function useFileCache() {
  const { user,offlineOwner } = useAuth();
  const owner=user?.id||offlineOwner;
  const store=owner?nativeStore:undefined;
  const prefix = `studygram-file:${owner || 'signed-out'}:`;
  const fileKey = useCallback((url: string) => prefix + url, [prefix]);
  const announce = () => window.dispatchEvent(new Event(FILES_CHANGED));
  const serialized=useCallback(async <T,>(fn:()=>Promise<T>)=>{
    const previous=writes.get(prefix) || Promise.resolve();
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const queued=previous.then(()=>gate);
    writes.set(prefix,queued);
    await previous;
    try{return await fn();}
    finally{release();if(writes.get(prefix)===queued)writes.delete(prefix);}
  },[prefix]);
  const inventory=useCallback(async(migrate=false):Promise<FileInfo[]>=>{
    const rows=new Map<string,FileInfo>();
    if(store && owner)for(const row of await store.list(owner))rows.set(row.url,row);
    const accountKeys=(await keys()).filter(key=>typeof key==='string'&&key.startsWith(prefix));
    for(const key of accountKeys){
      const file=await get<CachedFile>(key);
      if(!file || key!==fileKey(file.url))continue;
      if(migrate && store && owner && file.savedOffline){
        try{
          if(!rows.has(file.url))await store.write(owner,file);
          await del(key);
        }catch{ /* The original remains accessible if migration was interrupted. */ }
      }
      if(!rows.has(file.url)){
        const {blob,...info}=file;
        rows.set(info.url,info);
      }
    }
    return [...rows.values()];
  },[prefix,owner,store,fileKey]);
  const getFileInfo=useCallback(async(url:string):Promise<FileInfo|null>=>{
    try{
      if(store && owner){
        const info=await store.info(owner,url);
        if(info)return info;
      }
      const file=await get<CachedFile>(fileKey(url));
      return file && (file.savedOffline || Date.now()-file.cachedAt<=EXPIRY)?file:null;
    }catch{return null;}
  },[owner,store,fileKey]);
  const getCachedFile = useCallback(async (url: string): Promise<CachedFile | null> => {
    try {
      if(store && owner){
        const local=await store.read(owner,url).catch(()=>null);
        if(local)return local;
      }
      const cached = await get<CachedFile>(fileKey(url));
      if (!cached) return null;
      if (!cached.savedOffline && Date.now() - cached.cachedAt > EXPIRY) {
        await del(fileKey(url)); return null;
      }
      return cached;
    } catch { return null; }
  }, [fileKey,owner,store]);
  const getDownloadedFiles=useCallback(()=>serialized(async()=>
    (await inventory(true)).filter(row=>row.savedOffline).sort((a,b)=>b.cachedAt-a.cachedAt)
  ),[serialized,inventory]);
  const cacheFile=useCallback(async(url:string,blob:Blob,name:string,savedOffline=false)=>{
    if(!owner)throw new Error('Sign in to save files offline.');
    if(!blob.size)throw new Error('The file was empty. Please retry.');
    await serialized(async()=>{
      const entries=await inventory();
      const old=entries.find(row=>row.url===url);
      if(old?.savedOffline && !savedOffline)return;
      const evict=planCacheWrite(entries.map(row=>({...row,key:fileKey(row.url)})),fileKey(url),blob.size,storageBudget(owner));
      await Promise.all(evict.map(key=>del(key)));
      const file={blob,name,size:blob.size,type:blob.type,cachedAt:Date.now(),url,savedOffline};
      if(store && savedOffline){
        await store.write(owner,file);
        const stored=await store.info(owner,url);
        if(!stored?.savedOffline || stored.size!==file.size)throw new Error('Could not verify the offline copy.');
        await del(fileKey(url));
      }else{
        await set(fileKey(url),file);
        if(savedOffline){
          const stored=await get<CachedFile>(fileKey(url));
          if(!stored?.savedOffline || stored.blob.size!==blob.size)throw new Error('Could not verify the offline copy.');
          void navigator.storage?.persist?.().catch(()=>false);
        }
      }
      announce();
    });
  },[serialized,inventory,owner,store,fileKey]);
  const downloadAndCache = useCallback(async (url: string, name: string, savedOffline = false): Promise<Blob | null> => {
    try {
      const cached = await getCachedFile(url);
      if (cached) {
        if (savedOffline && !cached.savedOffline) await cacheFile(url, cached.blob, name, true);
        return cached.blob;
      }
      const response = await fetchAttachment(url);
      if (!response.ok) throw new Error('Download failed');
      const blob = await response.blob();
      await cacheFile(url, blob, name, savedOffline);
      return blob;
    } catch (error) { if (savedOffline) throw error; return null; }
  }, [getCachedFile, cacheFile]);
  const saveOffline = useCallback(async (url: string, name: string) => {
    const blob = await downloadAndCache(url, name, true);
    if (!blob) throw new Error('Could not save offline. Check your connection and available storage.');
    // cacheFile requests best-effort eviction protection; the browser may decline it.
    return blob;
  }, [downloadAndCache]);
  const downloadWithProgress = useCallback(async (url: string, name: string, onProgress: (percent: number) => void): Promise<Blob | null> => {
    try {
      const cached = await getCachedFile(url);
      if (cached) { if(!cached.savedOffline)await cacheFile(url, cached.blob, name, true); onProgress(100); return cached.blob; }
      const response = await fetchAttachment(url);
      if (!response.ok) throw new Error('Download failed');
      const length = Number(response.headers.get('content-length'));
      if (!response.body || !length) {
        const blob = await response.blob(); await cacheFile(url, blob, name, true); onProgress(100); return blob;
      }
      const reader = response.body.getReader(); const chunks: BlobPart[] = []; let received = 0;
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        chunks.push(value as unknown as BlobPart); received += value.length; onProgress(Math.min(100, Math.round(received / length * 100)));
      }
      const blob = new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
      await cacheFile(url, blob, name, true); return blob;
    } catch (error) { throw error instanceof Error ? error : new Error('Could not save offline.'); }
  }, [getCachedFile, cacheFile]);
  const isFileCached=useCallback(async(url:string)=>!!(await getFileInfo(url)),[getFileInfo]);
  const clearFileCache=useCallback((url:string)=>serialized(async()=>{
    await del(fileKey(url));
    if(store && owner)await store.remove(owner,url);
    announce();
  }),[serialized,fileKey,store,owner]);
  const automaticFiles=useCallback(async()=> (await inventory()).filter(file=>!file.savedOffline),[inventory]);
  const clearAutomatic=useCallback(()=>serialized(async()=>{
    for(const file of await automaticFiles())await del(fileKey(file.url));
    announce();
  }),[serialized,fileKey,automaticFiles]);
  const clearAllCache=useCallback(()=>serialized(async()=>{
    for(const file of await inventory()){
      await del(fileKey(file.url));
      if(store && owner)await store.remove(owner,file.url);
    }
    announce();
  }),[serialized,fileKey,inventory,store,owner]);
  const getCacheStats = useCallback(async () => {
    const files=await inventory();
    return { totalFiles: files.length, totalSizeMB: files.reduce((total,file) => total + file.size, 0) / 1024 / 1024, files: files.map(file => ({ name: file.name, sizeMB: file.size / 1024 / 1024, cachedAt: file.cachedAt })) };
  }, [inventory]);
  return { automaticFiles,clearAutomatic,getFileInfo, getCachedFile, cacheFile, downloadAndCache, saveOffline, downloadWithProgress, isFileCached, clearFileCache, clearAllCache, getCacheStats, getDownloadedFiles };
}
