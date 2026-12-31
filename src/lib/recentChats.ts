import { createStore, get, set, update, keys, delMany } from 'idb-keyval';
import type { ConversationWithDetails, MessageWithSender, Profile } from '@/types/chat';

// Recent screens are separate from saved files. The local wrapping key cannot be
// exported, and is unrelated to any of the keys used to send private messages.
const store = createStore('studygram-recent-v1','screens');
const ttl = 7 * 86400000;
const encoder = new TextEncoder();
const prefix = (owner:string) => owner + ':';
const setting = (owner:string) => 'studygram:recent:' + owner;
const resume = (owner:string) => 'studygram:resume:' + owner;
export const RECENT_CHANGE = 'studygram-recent-change';
export const inboxKey = 'inbox';
export const threadKey = (chat:string, cutoff?:string|null, thread?:string|null) =>
  'room:' + chat + ':' + (cutoff || '') + ':' + (thread || '');
type RecordData = {iv:Uint8Array<ArrayBuffer>; data:ArrayBuffer; saved:number};
type Index = Record<string, number>;
const blocked = new Set<string>();
let pending = Promise.resolve();
function enqueue(task:()=>Promise<void>) {
  pending = pending.then(task).catch(()=>{ /* Private browsing, quota, or a locked store. Keep live chat functional. */ });
  return pending;
}
export function recentEnabled(owner?:string) {
  try { return !!owner && !blocked.has(owner) && localStorage.getItem(setting(owner)) !== 'off'; }
  catch { return false; }
}
export function lastScreen(owner?:string) {
  try { if(owner && recentEnabled(owner)) return localStorage.getItem(resume(owner)); } catch { /* optional */ }
  return null;
}
export function rememberScreen(owner:string, id:string|null) {
  try {
    if (id && recentEnabled(owner)) localStorage.setItem(resume(owner),id);
    else localStorage.removeItem(resume(owner));
  } catch { /* optional */ }
}
export function startRecent(owner:string) { blocked.delete(owner); }
export function clearRecent(owner:string) {
  blocked.add(owner);
  rememberScreen(owner,null);
  return enqueue(async()=>{
    const ids = (await keys(store)).filter(k=>String(k).startsWith(prefix(owner)));
    if (ids.length) await delMany(ids,store);
  });
}
export async function setRecentEnabled(owner:string, enabled:boolean) {
  if (enabled) {
    localStorage.removeItem(setting(owner));
    startRecent(owner);
  } else localStorage.setItem(setting(owner),'off');
  window.dispatchEvent(new Event(RECENT_CHANGE));
  if (!enabled) await clearRecent(owner);
}
function slimProfile(profile?:Profile) {
  if (!profile) return undefined;
  const {user_id,full_name,username,avatar_url} = profile;
  return {user_id,full_name,username,avatar_url};
}
export function recentRows(rows:MessageWithSender[]) {
  return rows.slice(-60).map(({id,conversation_id,sender_id,content,message_type,file_url,file_name,file_size,is_read,
    is_encrypted,created_at,updated_at,reply_to_message_id,reply_to_channel_message_id,view_count,sender,commentCount})=>({
    id,conversation_id,sender_id,content,message_type,file_url,file_name,file_size,is_read,is_encrypted,created_at,
    updated_at,reply_to_message_id,reply_to_channel_message_id,view_count,commentCount,sender:slimProfile(sender)
  }));
}
function compactInbox(chats:ConversationWithDetails[]) {
  return chats.filter(c=>!c.hidden).map(c=>{
    const {id,type,name,avatar_url,created_by,created_at,updated_at,is_archived,protect_content,linked_discussion_id,subscriber_count,
      participants,lastMessage,unreadCount,isSavedMessages,isSelfChat,historyIds,cleared_at}=c;
    return {id,type,name,avatar_url,created_by,created_at,updated_at,is_archived,protect_content,linked_discussion_id,subscriber_count,
      participants:participants.map(({user_id,role,profile})=>({user_id,role,profile:slimProfile(profile)})),
      lastMessage:lastMessage && {...lastMessage,content:lastMessage.is_encrypted?'🔒 Encrypted message':lastMessage.content},
      unreadCount,isSavedMessages,isSelfChat,historyIds,cleared_at};
  });
}
export async function readRecent<T>(owner:string, slot:string):Promise<T|undefined> {
  if (!recentEnabled(owner)) return;
  try {
    const p=prefix(owner);
    const [key,record]=await Promise.all([get<CryptoKey>(p+'key',store),get<RecordData>(p+slot,store)]);
    if (!key || !record) return;
    if (Date.now()-record.saved>ttl) {
      void enqueue(async()=>{
        const old=await get<RecordData>(p+slot,store);
        if (old && Date.now()-old.saved>ttl) await delMany([p+slot],store);
      });
      return;
    }
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:encoder.encode(p+slot)},key,record.data);
    if (recentEnabled(owner)) return JSON.parse(new TextDecoder().decode(bytes));
  } catch { /* Missing key, incompatible or evicted data is a cache miss. */ }
}
async function save(owner:string,slot:string,value:unknown) {
  if (!recentEnabled(owner)) return;
  const p=prefix(owner);
  let key=await get<CryptoKey>(p+'key',store);
  if (!key) {
    const fresh=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    await update<CryptoKey>(p+'key',old=>old || fresh,store);
    key=await get<CryptoKey>(p+'key',store);
  }
  if (!key || !recentEnabled(owner)) return;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=encoder.encode(JSON.stringify(value));
  if (bytes.byteLength>2_000_000) { await delMany([p+slot],store); return; }
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(p+slot)},key,bytes);
  if (recentEnabled(owner)) await set(p+slot,{iv,data,saved:Date.now()},store);
}
async function prune(owner:string,keep:(slot:string)=>boolean,add?:string) {
  const p=prefix(owner);
  const removed:string[]=[];
  await update<Index>(p+'index',old=>{
    const next={...old};
    if (add) next[add]=Date.now();
    const sorted=Object.keys(next).sort((a,b)=>next[b]-next[a]);
    for (const [i,slot] of sorted.entries()) {
      if (!keep(slot) || i>=20 || Date.now()-next[slot]>ttl) {
        removed.push(p+slot);
        delete next[slot];
      }
    }
    return next;
  },store);
  if (removed.length) await delMany(removed,store);
}
export function saveInbox(owner:string,chats:ConversationWithDetails[]) {
  return enqueue(async()=>{
    if (!recentEnabled(owner)) return;
    const rows=compactInbox(chats);
    const allowed=new Set(rows.map(c=>threadKey(c.id,c.cleared_at)));
    await prune(owner,slot=>allowed.has(slot.slice(0,slot.lastIndexOf(':')+1)));
    await save(owner,inboxKey,rows);
  });
}
export function forgetRoom(owner:string,chat:string) {
  if (lastScreen(owner)===chat) rememberScreen(owner,null);
  return enqueue(async()=>{
    const old=await readRecent<ConversationWithDetails[]>(owner,inboxKey);
    await delMany([prefix(owner)+inboxKey],store);
    await prune(owner,slot=>!slot.startsWith('room:'+chat+':'));
    if (old) await save(owner,inboxKey,old.filter(c=>c.id!==chat));
  });
}
export function saveRoom(owner:string,slot:string,rows:MessageWithSender[]) {
  return enqueue(async()=>{
    if (!recentEnabled(owner)) return;
    await prune(owner,()=>true,slot);
    await save(owner,slot,recentRows(rows));
  });
}
