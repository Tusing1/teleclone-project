import {useMemo,useSyncExternalStore} from 'react';
import {useAuth} from './useAuth';
import {muteApple} from '@/lib/applePush';
import {android,ios,device} from '@/lib/android';
export type RoomPrefs={pin?:number;folder?:string;mute?:number};
type Tools={rooms:Record<string,RoomPrefs>;saver?:boolean;automatic?:boolean};
const key=(id:string)=>'studygram-options:'+id;
const changed='studygram-options-change';
function subscribe(fn:()=>void){
  window.addEventListener(changed,fn);
  window.addEventListener('storage',fn);
  return ()=>{window.removeEventListener(changed,fn);window.removeEventListener('storage',fn);};
}
function read(owner?:string){
  try{return owner?localStorage.getItem(key(owner)):null;}catch{return null;}
}
function parse(text:string|null):Tools{
  try{const parsed=text && JSON.parse(text);if(parsed?.rooms)return parsed;}catch{ /* reset invalid preferences */ }
  return {rooms:{}};
}
export function useChatTools(){
  const {user,offlineOwner}=useAuth();
  const owner=user?.id||offlineOwner;
  const text=useSyncExternalStore(subscribe,()=>read(owner));
  const prefs=useMemo(()=>parse(text),[text]);
  function save(patch:Partial<Tools>){
    if(!owner)throw new Error('Sign in first.');
    localStorage.setItem(key(owner),JSON.stringify({...parse(read(owner)),...patch}));
    window.dispatchEvent(new Event(changed));
  }
  async function change(chat:string,patch:RoomPrefs,ids?:string[]){
    if(!owner)return;
    if(ios && patch.mute!==undefined) await muteApple(owner,ids?.length?ids:[chat],patch.mute);
    if(android && patch.mute!==undefined){
      await Promise.all((ids?.length?ids:[chat]).map(id=>device.mute({owner,chat:id,until:patch.mute!})));
    }
    const {rooms}=parse(read(owner));
    save({rooms:{...rooms,[chat]:{...rooms[chat],...patch}}});
  }
  return {prefs,save,change};
}
