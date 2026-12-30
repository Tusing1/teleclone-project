type RecoveryOptions={
  monitorAudio?:boolean;first:boolean;current:()=>boolean;configuration:()=>Promise<RTCConfiguration>;
  offer:(offer:RTCSessionDescriptionInit)=>Promise<void>;
  status:(s:'connected'|'connecting'|'disconnected')=>void;
};

// Keep the same audio tracks, permissions and signaling session on ICE restart.
// Give brief network handovers time to settle. Stagger the peers to avoid glare.
export function recoverPeer(pc:RTCPeerConnection,options:RecoveryOptions){
  let timer:number|undefined,attempt=0,closed=false,busy=false,interrupted=false;
  const current=()=>!closed&&options.current()&&pc.signalingState!=='closed';
  const cancel=()=>{window.clearTimeout(timer);timer=undefined};
  const broken=()=>['failed','disconnected'].includes(pc.iceConnectionState)||['failed','disconnected'].includes(pc.connectionState);
  let stalled=false,previous=0,missed=0,sampling=false;
  // ICE can remain connected even when one audio direction stops receiving.
  // Packet counters are local diagnostics only. Silence is not a network failure.
  async function sample(){
    if(!current()||sampling||pc.connectionState!=='connected'||!pc.getStats)return;
    sampling=true;
    try{
      const stats=await pc.getStats();
      if(!current())return;
      let incoming=0,outgoing=0;
      stats.forEach(row=>{
        if((row.kind??row.mediaType)!=='audio')return;
        if(row.type==='inbound-rtp')incoming+=Number(row.packetsReceived)||0;
        if(row.type==='outbound-rtp')outgoing+=Number(row.packetsSent)||0;
      });
      const muted=pc.getReceivers().some(r=>r.track?.kind==='audio'&&r.track.muted);
      missed=incoming===previous&&muted?missed+1:0;
      previous=incoming;
      if(missed>=3&&!stalled){
        stalled=true;interrupted=true;options.status('connecting');plan(options.first?200:1500);
      }else if(!missed&&stalled&&incoming>0){stalled=false;changed()}
      window.dispatchEvent(new CustomEvent('studygram-call-flow',{detail:{incoming,outgoing,stalled}}));
    }catch{/* Stats are optional on older WebViews. */}
    finally{sampling=false}
  }
  const samplingTimer=options.monitorAudio&&pc.getStats?window.setInterval(sample,2000):undefined;
  const healthy=()=>!stalled&&!broken()&&(pc.connectionState==='connected'||['connected','completed'].includes(pc.iceConnectionState));
  function plan(delay:number){
    if(!current()||timer!==undefined||busy||!interrupted||navigator.onLine===false)return;
    timer=window.setTimeout(()=>{timer=undefined;void retry()},delay);
  }
  async function retry(){
    if(!current()||!interrupted||busy||navigator.onLine===false)return;
    if(healthy()){changed();return}
    if(attempt>=4){options.status('disconnected');return}
    busy=true;
    try{
      attempt++;
      if(pc.signalingState==='have-local-offer'){
        await pc.setLocalDescription({type:'rollback'});
      }
      if(!current()||pc.signalingState!=='stable')return;
      if(attempt===1||attempt===3){
        const config=await options.configuration();
        if(!current()||!interrupted||healthy())return;
        if(config.iceServers?.some(s=>[s.urls].flat().some(url=>/^turns?:/.test(url))))pc.setConfiguration(config);
      }
      if(pc.signalingState!=='stable')return;
      const offer=await pc.createOffer({iceRestart:true});
      if(!current()||!interrupted||healthy()||pc.signalingState!=='stable')return;
      await pc.setLocalDescription(offer);
      if(current()&&interrupted)await options.offer(offer);
    }catch{/* Retry here, never start a second call or reopen a microphone. */}
    finally{busy=false;plan([0,7000,11000,16000,20000][attempt])}
  }
  function changed(){
    if(!current())return;
    if(healthy()){
      cancel();attempt=0;interrupted=false;options.status('connected');return;
    }
    if(!broken())return;
    interrupted=true;options.status('connecting');
    const failed=pc.iceConnectionState==='failed'||pc.connectionState==='failed';
    plan((failed?500:3500)+(options.first?0:5500));
  }
  function back(){
    if(!current()||!interrupted)return;
    if(healthy()){changed();return}
    cancel();attempt=0;plan(options.first?300:5400);
  }
  function away(){if(current()){interrupted=true;cancel();options.status('connecting')}}
  pc.oniceconnectionstatechange=changed;
  pc.onconnectionstatechange=changed;
  window.addEventListener('online',back);
  window.addEventListener('offline',away);
  return ()=>{
    closed=true;cancel();if(samplingTimer!==undefined)window.clearInterval(samplingTimer);
    pc.oniceconnectionstatechange=null;pc.onconnectionstatechange=null;
    window.removeEventListener('online',back);
    window.removeEventListener('offline',away);
  };
}
