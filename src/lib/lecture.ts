import { supabase } from '@/integrations/supabase/client';
import { nativeDevice, device } from './android';
import { hasActiveCall, holdCallActivity } from './callActivity';

const endpoint = 'https://studygram-lectures.juliustusing1.workers.dev/lecture';
export type PilotStatus = { live: boolean; available: boolean; host: boolean; limit: number; minutes: number };
type Person = { seat: string; name: string; invited: boolean; track?: string };
type Room = {
  seat: string; teacher: string; until: number; people: Person[]; total?: number; revision?: string;
  questions: { id: string; name: string; text: string }[];
  media?: { id: string; description: RTCSessionDescriptionInit };
};
export type LectureState = Room & { muted: boolean; microphone: boolean; streams: Map<string, MediaStream> };
type Peer = { pc: RTCPeerConnection; publication: string; stream?: MediaStream; timer?: ReturnType<typeof setTimeout>; lost?: () => void };
class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
async function request<T>(uid: string, room: string, action: string, args = {}, signal?:AbortSignal): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || session.user.id !== uid) throw new RequestError(401, 'Please sign in again.');
  const res = await fetch(endpoint, {
    method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
    body: JSON.stringify({ ...args, room, action }), signal: signal ?? AbortSignal.timeout(18000),
  });
  if (!res.ok) {
    // A gateway can return HTML instead of JSON. Authorization and expiry
    // still take precedence over transport recovery.
    const data = await res.json().catch(() => null);
    throw new RequestError(res.status, typeof data?.error === 'string' ? data.error : 'Lecture unavailable.');
  }
  return res.json();
}
export const checkLecture = (uid: string, room: string) => request<PilotStatus>(uid, room, 'status');

// Complete gathering before the one-shot offer or answer. No client trickle endpoint.
async function local(pc: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== 'complete') await new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', change); resolve(); };
    const change = () => { if (pc.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, 3000);
    pc.addEventListener('icegatheringstatechange', change);
    change();
  });
  if (!pc.localDescription) throw Error('Audio setup was interrupted.');
  return pc.localDescription.toJSON();
}

export class LectureSession {
  private state?: Room;
  private peers = new Map<string, Peer>();
  private microphone?: MediaStreamTrack;
  private release?: () => void;
  private stopped = false;
  private tail: Promise<unknown> = Promise.resolve();
  private timer?: ReturnType<typeof setInterval>;
  private failures = 0;
  private syncing = false;
  private watching?:AbortController;
  private serviceMode?: boolean;
  private repairs = 0;
  private repairTimer?: ReturnType<typeof setTimeout>;

  // Re-subscribe only to incoming audio. The server checks current membership
  // and publication again. Never replay a join, host action or mic request.
  private repair() {
    if (this.stopped || this.repairTimer !== undefined) return;
    if (this.repairs >= 3) {
      this.close('Lecture audio disconnected. Reopen the pilot to reconnect.');
      return;
    }
    const backoff = 400 * 2 ** this.repairs++ + Math.random() * 800;
    this.warn('Reconnecting to lecture audio…');
    this.repairTimer = setTimeout(() => {
      this.repairTimer = undefined;
      if (this.stopped || !this.state) return;
      if (Date.now() >= this.state.until) { this.close('Lecture ended.'); return; }
      if (this.state.people.some(p => p.track && p.seat !== this.state!.seat && !this.peers.has(p.seat))) {
        void this.action('sync');
      }
    }, backoff);
  }
  constructor(private uid: string, private room: string,
    private changed: (state: LectureState) => void, private ended: (message?: string) => void,
    private warn: (message: string) => void) {}

  private update() {
    if (!this.state || this.stopped) return;
    const streams = new Map<string, MediaStream>();
    for (const [seat, peer] of this.peers) if (peer.stream) streams.set(seat, peer.stream);
    this.changed({ ...this.state, muted: !this.microphone?.enabled, microphone: !!this.microphone, streams });
  }
  private service() {
    const listen = !this.microphone;
    if (!nativeDevice || this.stopped || listen === this.serviceMode) return;
    this.serviceMode = listen;
    void device.audio({ active: true, listen }).catch(() => {
      this.serviceMode = undefined;
      if (!this.stopped) this.warn('Keep StudyGram open during this lecture.');
    });
  }
  private async call(action: string, args = {}) {
    if (this.stopped) throw Error('Lecture closed.');
    const s = await request<Room | { seat:string; unchanged:true; revision:string }>(this.uid, this.room, action, {
      ...args, seat:this.state?.seat, version:2, known:action==='sync' ? this.state?.revision : undefined,
    });
    if (this.stopped) {
      if (action === 'join' || action === 'start') void this.depart(s.seat);
      throw Error('Lecture closed.');
    }
    if ('unchanged' in s) {
      if (!this.state || this.state.seat !== s.seat || s.revision !== this.state.revision) throw Error('Lecture state is out of date.');
      return this.state;
    }
    this.state = s;
    return s;
  }
  private peer(seat: string, publication: string) {
    const pc = new RTCPeerConnection({ iceServers: [{ urls:'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
    const item: Peer = { pc, publication };
    this.peers.set(seat, item);
    const lost = () => {
      if (this.stopped || this.peers.get(seat) !== item) return;
      if (seat === this.state?.seat) {
        this.close('Lecture audio disconnected. Reopen the pilot to reconnect.');
        return;
      }
      this.peers.delete(seat);
      clearTimeout(item.timer);
      pc.close();
      this.update();
      this.repair();
    };
    item.lost = lost;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') clearTimeout(item.timer);
      if (pc.connectionState === 'failed') lost();
    };
    pc.ontrack = event => {
      if (this.stopped || this.peers.get(seat) !== item) return;
      event.track.onended = lost;
      item.stream = new MediaStream([event.track]);
      this.update();
    };
    return item;
  }
  private async capture() {
    const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true},video:false});
    const mic = stream.getAudioTracks()[0];
    if (this.stopped) { stream.getTracks().forEach(t => t.stop()); throw Error('Lecture closed.'); }
    if (!mic) throw Error('Microphone unavailable.');
    this.microphone = mic;
    mic.onended = () => this.close('Microphone disconnected.');
    this.service();
  }
  private async publish() {
    const me = this.state!.seat;
    const item = this.peer(me, '');
    const sender = item.pc.addTransceiver(this.microphone!, { direction:'sendonly', sendEncodings:[{maxBitrate:32000}] });
    const description = await local(item.pc, await item.pc.createOffer());
    const result = await this.call('publish',{mid:sender.mid,description});
    item.publication = result.media!.id;
    await item.pc.setRemoteDescription(result.media!.description);
  }
  private async reconcile() {
    const room = this.state!;
    const wanted = new Map(room.people.filter(p=>p.track).map(p=>[p.seat,p.track!]));
    for (const [seat,peer] of this.peers) {
      if (peer.publication === wanted.get(seat)) continue;
      this.peers.delete(seat);
      clearTimeout(peer.timer);
      peer.pc.close();
      if (seat === room.seat) {
        this.microphone?.stop();
        this.microphone = undefined;
        this.service();
      }
    }
    this.update();
    for (const [seat,track] of wanted) {
      if (this.stopped || seat === room.seat || this.peers.has(seat)) continue;
      const item = this.peer(seat,track);
      try {
        const result = await this.call('listen',{target:seat,publication:track,replace:true});
        await item.pc.setRemoteDescription(result.media!.description);
        const description = await local(item.pc, await item.pc.createAnswer());
        await this.call('answer',{target:result.media!.id,description});
        // An answer can succeed while the receiver stays stuck connecting.
        // Detect transport setup only. Silent/muted speakers are still connected.
        const pending = () => ['new','connecting'].includes(item.pc.connectionState);
        if (this.peers.get(seat) === item && pending()) {
          item.timer = setTimeout(() => {
            if (pending() && !['connected','completed'].includes(item.pc.iceConnectionState)) item.lost?.();
          }, 12000);
        }
      } catch (e) {
        if (this.peers.get(seat) === item) {
          this.peers.delete(seat);
          item.pc.close();
        }
        throw e;
      }
    }
    this.update();
  }
  private async observe(){
    const state=this.state;
    if(!state || this.stopped)return;
    if(!state.revision || this.failures || state.people.some(p=>p.track && this.peers.get(p.seat)?.publication!==p.track)){await this.action('sync');return;}
    const watching=this.watching=new AbortController();
    const timeout=setTimeout(()=>watching.abort(),32000);
    try{
      const update=await request<{unchanged?:boolean;revision?:string}>(this.uid,this.room,'sync',
        {seat:state.seat,version:2,known:state.revision,wait:true},watching.signal);
      if(this.stopped || update.unchanged && update.revision===state.revision)return;
      // This request does not hold the action queue. A later invite or answer
      // may already have applied the change, so always fetch the latest state.
      await this.action('sync');
    }catch(error){
      if(this.stopped)return;
      if(error instanceof RequestError && [401,403,410].includes(error.status)){
        this.close(error.message,false,error.status!==410);
      }else await this.action('sync');
    }finally{
      clearTimeout(timeout);
      this.watching=undefined;
    }
  }
  async enter(host: boolean) {
    if (hasActiveCall()) throw Error('Leave your current call first.');
    this.release = holdCallActivity();
    try {
      if (host) await this.capture();
      await this.call(host ? 'start' : 'join');
      if (host) await this.publish();
      this.service();
      try {
        await this.reconcile();
      } catch (err) {
        // A lost listen/answer response can leave a valid seat behind.
        // A fresh sync replaces only that subscription, with bounded retries.
        if (host || this.stopped || (err instanceof RequestError && err.status < 500)) throw err;
        this.repair();
      }
      if (this.stopped) return;
      this.timer = setInterval(() => {
        if (this.state && Date.now() >= this.state.until) this.close('Lecture ended.');
        else if (!this.syncing) {
          this.syncing = true;
          void this.observe().finally(() => { this.syncing = false; });
        }
      }, 6000);
    } catch (error) {
      if (!this.stopped) this.close(error instanceof Error ? error.message : 'Could not join lecture.');
    }
  }
  toggle(muteOnly=false) {
    if (!this.microphone) return;
    this.microphone.enabled = !muteOnly && !this.microphone.enabled;
    this.update();
  }
  action(action: 'sync'|'invite'|'demote'|'speak'|'ask'|'remove', target?: string) {
    const result = this.tail.then(async () => {
      if (this.stopped || !this.state) return false;
      try {
        const previous = this.state;
        if (action === 'speak') {
          if (this.microphone || !this.state.people.find(p=>p.seat===this.state!.seat)?.invited) return;
          await this.capture();
          await this.publish();
        } else await this.call(action, action === 'ask' ? {text:target} : {target});
        // A failed subscription must still be retried even with an unchanged roster.
        const tracks = this.state.people.filter(p=>p.track);
        if (this.state !== previous || this.failures > 0 || tracks.length !== this.peers.size ||
          tracks.some(p=>this.peers.get(p.seat)?.publication !== p.track)) await this.reconcile();
        this.failures = 0;
        return true;
      } catch (e) {
        if (this.stopped) return;
        // Do not send a redundant leave from every student when the host already
        // closed the room. During a large simultaneous shutdown that can starve retries.
        if (e instanceof RequestError && [401,403,410].includes(e.status)) this.close(e.message,false,e.status!==410);
        else if (action === 'speak' && this.microphone) this.close('Could not start your microphone. Rejoin to listen.');
        else if (action === 'sync') {
          if (++this.failures >= 3) this.close('Lost contact with the lecture. Rejoin when online.');
          else if (this.failures === 1) this.warn('Reconnecting to the lecture…');
        } else this.warn(e instanceof Error ? e.message : 'Try again.');
      }
    });
    this.tail = result;
    return result;
  }
  private async depart(seat: string) {
    try { await request(this.uid,this.room,'leave',{seat}); }
    catch (error) {
      if (!(error instanceof RequestError && error.status===410)) this.warn('Disconnected here. The server will close your inactive seat automatically.');
    }
  }
  close(message?: string, quiet=false, notifyServer=true) {
    if (this.stopped) return;
    this.stopped=true;
    clearInterval(this.timer);
    clearTimeout(this.repairTimer);
    this.repairTimer = undefined;
    this.watching?.abort();
    this.microphone?.stop();
    this.peers.forEach(p=>{clearTimeout(p.timer);p.pc.close();});
    this.peers.clear();
    if (nativeDevice && this.serviceMode !== undefined) void device.audio({active:false}).catch(()=>{});
    this.release?.();
    if (this.state && notifyServer) void this.depart(this.state.seat);
    if (!quiet) this.ended(message);
  }
}
