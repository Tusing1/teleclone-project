import {createContext,useContext,useEffect,useState,useSyncExternalStore} from 'react';
import type {StudyRoom} from '@/lib/studyRoom';
export const Workspace=createContext<{room?:StudyRoom;rail:boolean}|null>(null);
export function useWideView(){
  const [wide,set]=useState(()=>innerWidth>=768);
  useEffect(()=>{const check=()=>set(innerWidth>=768);window.addEventListener('resize',check);return ()=>window.removeEventListener('resize',check)},[]);
  return wide;
}
export function useStudyPage(){
  const space=useContext(Workspace);
  const room=space?.room;
  const state=useSyncExternalStore(room?.subscribe??noSubscribe,room?.read??nothing,nothing);
  return {room,state,space};
}
const nothing=()=>null;
const noSubscribe=()=>()=>{};
