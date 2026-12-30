import {get,set,del,keys} from 'idb-keyval';
import {fetchAttachment} from './attachments';

type Part={blob:Blob;etag:string;total:number;expires:number};
type Progress=(p:number)=>void;
const block=2*1024*1024;
const maxPartial=50*1024*1024;
const prefix=(owner:string)=>'studygram-part:'+owner+':';
const active=new Map<string,{work:Promise<Blob>;watch:Set<Progress>}>();
const range=/^bytes (\d+)-(\d+)\/(\d+)$/;
const drop=(key:string)=>del(key).catch(()=>{});
export async function clearParts(owner:string,url?:string){
  const base=prefix(owner);
  if(url)return drop(base+url);
  for(const key of await keys())if(typeof key==='string'&&key.startsWith(base))await drop(key);
}
export async function pruneParts(owner:string){
  const base=prefix(owner);
  let size=0;
  for(const key of await keys()){
    if(typeof key!=='string'||!key.startsWith(base)||active.has(key))continue;
    const p=await get<Part>(key);
    if(!p||p.expires<Date.now()||(size+=p.blob.size)>2*maxPartial)await drop(key);
  }
}
async function load(owner:string,url:string,notify:Progress){
  const key=prefix(owner)+url;
  let part=await get<Part>(key).catch(()=>undefined);
  if(part&&(part.expires<=Date.now()||!part.etag||part.blob.size>=part.total||part.total>maxPartial)){
    await drop(key);part=undefined;
  }
  const request=(start?:number)=>fetchAttachment(url,start?{headers:{Range:'bytes='+start+'-'}}:undefined);
  let response=await request(part?.blob.size);
  const validator=(r:Response)=>r.headers.get('etag')?.trim()||'';
  const identity=(r:Response)=>!r.headers.get('content-encoding')||r.headers.get('content-encoding')==='identity';
  // The server can ignore Range, change the object, or stop supporting ranges.
  // Accept a suffix only when all boundaries and the strong validator agree.
  if(part){
    const span=range.exec(response.headers.get('content-range')||'');
    const ok=response.status===206&&span&&+span[1]===part.blob.size&&+span[2]===part.total-1&&
      +span[3]===part.total&&validator(response)===part.etag&&identity(response);
    if(!ok){
      if([401,403,404].includes(response.status))await drop(key);
      if(![200,206,416].includes(response.status))throw Error('Could not resume the download.');
      await drop(key);part=undefined;
      if(response.status!==200){
        await response.body?.cancel().catch(()=>{});
        response=await request();
      }
    }
  }
  if(!response.ok||(!part&&response.status!==200))throw Error('Download failed.');
  const total=part?.total||(identity(response)?Number(response.headers.get('content-length')):0);
  const etag=validator(response);
  const type=part?.blob.type||response.headers.get('content-type')||'application/octet-stream';
  let received=part?.blob.size||0;
  let checkpoint=received;
  const buffers:BlobPart[]=part?[part.blob]:[];
  const report=()=>{if(total>0)notify(Math.min(99,Math.floor(received/total*100)))};
  async function save(){
    if(received===checkpoint||received>=total||total>maxPartial||!/^"[^"]+"$/.test(etag))return;
    const blob=new Blob(buffers,{type});
    await set(key,{blob,total,etag,expires:Date.now()+86400000}).catch(()=>{});
    checkpoint=received;
    buffers.splice(0,buffers.length,blob);
  }
  const reader=response.body?.getReader();
  if(!reader)throw Error('Empty file response.');
  report();
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      buffers.push(value as Uint8Array<ArrayBuffer>);received+=value.byteLength;report();
      if(received-checkpoint>=block)await save();
    }
    if(!received||total&&received!==total)throw Error('Incomplete download. Tap save again to resume.');
  }catch(error){await save();throw error}
  finally{reader.releaseLock()}
  return new Blob(buffers,{type});
}
export function resumeDownload(owner:string,url:string,progress?:Progress){
  const key=prefix(owner)+url;
  const pending=active.get(key);
  if(pending){if(progress)pending.watch.add(progress);return pending.work}
  const watch=new Set<Progress>(progress?[progress]:[]);
  const work=load(owner,url,p=>watch.forEach(fn=>fn(p))).finally(()=>active.delete(key));
  active.set(key,{work,watch});
  return work;
}
