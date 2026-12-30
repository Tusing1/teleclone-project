export type PageSignal={file:string;page:number};
export async function documentId(url:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
// One small, negotiated WebRTC channel per regular class peer. The authenticated
// session determines the teacher. No URL, student notes or PDF bytes travel here.
export class StudyRoom{
  private page:PageSignal|null=null;
  private listeners=new Set<()=>void>();
  private channels=new Map<string,RTCDataChannel>();
  private host='';
  private self='';
  get teaching(){return !!this.host&&this.host===this.self}
  read=()=>this.page;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}};
  private update(value:PageSignal|null){
    if(value?.file===this.page?.file&&value?.page===this.page?.page)return;
    this.page=value;this.listeners.forEach(fn=>fn());
  }
  begin(self:string,host:string){this.end();this.self=self;this.host=host}
  private send(pipe:RTCDataChannel){
    if(pipe.readyState!=='open'||!this.teaching)return;
    try{pipe.send(JSON.stringify(this.page))}catch{/* a departing listener */}
  }
  share(page:PageSignal|null){
    if(!this.teaching)return;
    this.update(page);this.channels.forEach(channel=>this.send(channel));
  }
  attach(pc:RTCPeerConnection,peer:string){
    if(!this.host||(!this.teaching&&peer!==this.host)||!pc.createDataChannel)return;
    this.detach(peer);
    let pipe:RTCDataChannel;
    try{pipe=pc.createDataChannel('studygram-page-v1',{negotiated:true,id:42,ordered:true})}catch{return}
    this.channels.set(peer,pipe);
    pipe.onopen=()=>this.send(pipe);
    pipe.onmessage=e=>{
      if(this.teaching||this.host!==peer||this.channels.get(peer)!==pipe||typeof e.data!=='string'||e.data.length>122)return;
      try{
        const next=JSON.parse(e.data);
        if(next===null)this.update(null);
        else if(typeof next.file==='string'&&/^[0-9a-f]{64}$/.test(next.file)&&Number.isInteger(next.page)&&next.page>0&&next.page<=100000)
          this.update({file:next.file,page:next.page});
      }catch{/* ignore incompatible packets */}
    };
    pipe.onclose=()=>{if(this.channels.get(peer)===pipe)this.detach(peer)};
  }
  detach(peer:string){
    const pipe=this.channels.get(peer);
    this.channels.delete(peer);
    if(pipe){pipe.onclose=pipe.onmessage=pipe.onopen=null;pipe.close()}
    if(peer===this.host)this.update(null);
  }
  end(){
    this.channels.forEach((_,peer)=>this.detach(peer));this.host=this.self='';this.update(null);
  }
}
