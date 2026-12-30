import {createStore,get,set,del,delMany,keys,update} from 'idb-keyval';

// An account's drafts and annotations never use the public file cache or the server.
const store=createStore('studygram-tools-v1','private');
const utf8=new TextEncoder();
type Sealed={iv:Uint8Array<ArrayBuffer>;data:ArrayBuffer};
let writes=Promise.resolve();
const signedOut=new Set<string>();
export function serial(task:()=>Promise<void>) {
  const work=writes.then(task);
  writes=work.catch(()=>{});
  return work;
}
async function keyFor(owner:string) {
  const name=owner+':key';
  const existing=await get<CryptoKey>(name,store);
  if(existing) return existing;
  const made=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  await update<CryptoKey>(name,old=>old||made,store);
  return (await get<CryptoKey>(name,store))!;
}
export function writeNote(owner:string,slot:string,value:unknown) {
  return serial(async()=>{
    if(!owner || signedOut.has(owner)) throw new Error('Sign in to save.');
    const id=owner+':'+slot;
    if(value===null) return del(id,store);
    const key=await keyFor(owner);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(id)},key,utf8.encode(JSON.stringify(value)));
    await set(id,{iv,data},store);
  });
}
export async function readNote<T>(owner:string,slot:string):Promise<T|undefined> {
  await writes;
  const id=owner+':'+slot;
  const val=await get<Sealed>(id,store);
  if(!val || signedOut.has(owner)) return;
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:val.iv,additionalData:utf8.encode(id)},await keyFor(owner),val.data);
  if(!signedOut.has(owner))return JSON.parse(new TextDecoder().decode(bytes));
}
export async function noteIds(owner:string,group:string) {
  await writes;
  const prefix=owner+':'+group;
  return (await keys(store)).map(String).filter(k=>k.startsWith(prefix)).map(k=>k.slice(owner.length+1));
}
export function startNotes(owner:string) {signedOut.delete(owner);}
export function forgetPending(owner:string,chat?:string) {
  if(!chat)signedOut.add(owner);
  return serial(async()=>{
    const ids=(await keys(store)).filter(k=>(!chat&&k===owner+':quiz-editor')||(chat?['job','draft']:['job','draft','quiz','quiz-editor']).some(kind=>String(k).startsWith(owner+':'+kind+':'+(chat?chat+':':''))));
    if(ids.length)await delMany(ids,store);
  });
}
