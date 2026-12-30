import {useEffect,useMemo,useState} from 'react';
import {AudioLines,Bookmark,ChevronRight,Download,FileText,Headphones,Radio} from 'lucide-react';
import {StudyArt} from '@/components/StudyArt';
import type {MessageWithSender} from '@/types/chat';
import {fileLabel,mediaKind} from '@/lib/media';
import {documentId} from '@/lib/studyRoom';
import {MediaViewer} from './MediaViewer';

import {useStudyPage} from '@/hooks/useStudyPage';
type Material={name:string;url:string;kind:string};
type Props={title:string;messages:MessageWithSender[];inClass:boolean;live:boolean;joining:boolean;
  action:()=>void;downloads?:()=>void;saved?:()=>void;hasOlder:boolean;older:()=>void;loading:boolean};
export function StudySpace({title,messages,inClass,live,joining,action,saved,downloads,hasOlder,older,loading}:Props){
  const {state,room}=useStudyPage();
  const [opened,open]=useState<Material>();
  const [match,found]=useState<Material>();
  const [limit,more]=useState(6);
  const materials=useMemo(()=>{
    const unique=new Map<string,Material>();
    for(const m of messages.slice().reverse()){
      if(!m.file_url||!m.file_name||unique.has(m.file_url))continue;
      const kind=mediaKind(m.file_name,m.file_url);
      if(kind==='pdf'||kind==='audio')unique.set(m.file_url,{name:m.file_name,url:m.file_url,kind});
    }
    return Array.from(unique.values());
  },[messages]);
  const shared=room&&!room.teaching?state?.file:null;
  useEffect(()=>{
    let current=true;found(undefined);
    if(shared)void (async()=>{
      for(const f of materials){
        if(!current)return;
        if(f.kind==='pdf'&&await documentId(f.url)===shared){if(current)found(f);return}
      }
    })().catch(()=>{});
    return ()=>{current=false};
  },[shared,materials]);
  const openFile=opened&&materials.find(f=>f.url===opened.url);
  return <>
    {shared&&<button type="button" className="sg-follow" disabled={!match&&(!hasOlder||loading)} onClick={()=>match?open(match):older()}>
      <FileText size={17}/><span className="truncate">{match?'Open '+match.name:hasOlder?'Load older class files':'Open the same class PDF to follow'}</span>
      <b>Page {state?.page}</b>
    </button>}
    <aside className="sg-materials" aria-label="Class materials">
      <h2>Class materials</h2>
      <div className="sg-shelf-art"><StudyArt scene="files" className="w-32"/><strong className="block truncate">{title}</strong><span>{materials.length} recent {materials.length===1?'file':'files'}</span></div>
      <h3>Shared files</h3>
      <div className="sg-file-list">
        {materials.slice(0,limit).map(f=><button key={f.url} onClick={()=>open(f)}>
          {f.kind==='pdf'?<FileText/>:<Headphones/>}
          <span><b>{fileLabel(f.name)}</b><small>{f.kind==='pdf'?'Open in reader':'Listen to audio'}</small></span><ChevronRight/>
        </button>)}
        {!materials.length&&<p>PDFs and audio from this conversation will appear here.</p>}
        {(limit<materials.length||hasOlder)&&<button disabled={loading} onClick={()=>limit<materials.length?more(n=>n+6):older()}>{loading?'Loading…':'Show older files'}</button>}
      </div>
      {live&&<><h3>Live audio</h3><div className="sg-file-list"><button disabled={joining} onClick={action}><AudioLines/><span><b>{inClass?'Return to call':'Join muted'}</b><small>Class in progress</small></span><Radio/></button></div></>}
      <h3>Personal</h3><div className="sg-file-list">
        {saved&&<button onClick={saved}><Bookmark/><span><b>Saved Messages</b></span><ChevronRight/></button>}
        {downloads&&<button onClick={downloads}><Download/><span><b>Downloads</b></span><ChevronRight/></button>}
      </div>
    </aside>
    {openFile&&<MediaViewer key={openFile.url} open url={openFile.url} fileName={openFile.name} onClose={()=>open(undefined)}/>}
  </>;
}
