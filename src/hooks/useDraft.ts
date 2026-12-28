import {useCallback,useEffect,useRef,useState} from 'react';
import {readNote,writeNote} from '@/lib/localNotes';
import {toast} from 'sonner';

export function useDraft(owner:string|undefined, chat:string, thread?:string|null){
  const slot='draft:'+chat+':'+(thread||'');
  const [text,setText]=useState('');
  const touched=useRef(false);
  useEffect(()=>{
    if(!owner)return;
    let active=true;
    touched.current=false;
    setText('');
    void readNote<string>(owner,slot).then(old=>{
      if(active && !touched.current && old)setText(old);
    }).catch(()=>{if(active)toast.error('Could not restore the draft.');});
    return ()=>{active=false;};
  },[owner,slot]);
  const change=useCallback((value:string)=>{
    touched.current=true;
    setText(value);
    if(owner)void writeNote(owner,slot,value||null).catch(()=>toast.error('Draft could not be saved on this device.',{id:'draft-error'}));
  },[owner,slot]);
  return [text,change] as const;
}
