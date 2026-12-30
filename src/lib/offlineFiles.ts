import {Capacitor,registerPlugin} from '@capacitor/core';
import type {CachedFile,FileInfo} from '@/hooks/useFileCache';

type Op='list'|'start'|'append'|'finish'|'abort'|'remove'|'info'|'read';
type Params={op:Op;owner:string;url?:string;offset?:number;data?:string} & Partial<FileInfo>;
const bridge=registerPlugin<{file:(p:Params)=>Promise<{files?:FileInfo[];meta?:FileInfo;data?:string}>}>('StudyFiles');
const CHUNK=262144;
const encode=(part:Blob)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(reader.error);
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.readAsDataURL(part);
});

export const nativeStore=['android','ios'].includes(Capacitor.getPlatform())?{
  async list(owner:string){return (await bridge.file({op:'list',owner})).files??[];},
  async info(owner:string,url:string){return (await bridge.file({op:'info',owner,url})).meta;},
  async remove(owner:string,url:string){await bridge.file({op:'remove',owner,url});},
  async write(owner:string,file:CachedFile){
    const {url,name,size,type,cachedAt,blob}=file;
    try {
      await bridge.file({op:'start',owner,url,name,size,type,cachedAt});
      for(let offset=0;offset<size;offset+=CHUNK){
        const data=await encode(blob.slice(offset,offset+CHUNK));
        await bridge.file({op:'append',owner,url,offset,data});
      }
      await bridge.file({op:'finish',owner,url});
    }catch(error){
      await bridge.file({op:'abort',owner,url}).catch(()=>{});
      throw error;
    }
  },
  async read(owner:string,url:string):Promise<CachedFile|null>{
    const meta=await this.info(owner,url);
    if(!meta)return null;
    const chunks:Blob[]=[];
    for(let offset=0;offset<meta.size;offset+=CHUNK){
      const {data,meta:current}=await bridge.file({op:'read',owner,url,offset});
      if(!data||current?.cachedAt!==meta.cachedAt)throw new Error('Offline file changed. Reopen it.');
      const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      chunks.push(new Blob([bytes]));
    }
    const blob=new Blob(chunks,{type:meta.type});
    if(blob.size!==meta.size)throw new Error('Incomplete offline file.');
    return {...meta,blob};
  }
}:undefined;
