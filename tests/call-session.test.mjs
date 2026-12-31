import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const microphoneModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/lib/microphoneCheck.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { module: microphoneModule, exports: microphoneModule.exports, setTimeout, clearTimeout });

// Exercise the real hook with fake media/signaling; no accounts or shared calls are touched.
function harness({ ios = false, systemCommand = async()=>false, signalingFails = false, microphoneFails = false, remote = false, inSession = false, failUpdate = '', direct = false, callStarter = 'me' } = {}) {
  const log = { microphones: 0, stopped: 0, closed: 0, removed: 0, signals: [], ice: [], notices: [] };
  const track = { readyState:'live', enabled: true, stop() { log.stopped++; }, applyConstraints: async () => {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const call = { call_type:'voice', started_at:new Date().toISOString(), id: 'call', conversation_id: 'room', started_by: callStarter, is_active: true, is_recording: false };
  const members = remote ? [{ id: 'remote-row', user_id: 'them', call_id: 'call', left_at: null }] : [];
  const events = new Map();
  const lifecycle = {
    hidden: false,
    addEventListener(type, fn){ events.set(type,fn); },
    removeEventListener(type, fn){ if (events.get(type) === fn) events.delete(type); },
  };
  let signalListener;
  let participantListener;
  class Query {
    constructor(table) { this.table = table; this.filters = {}; this.mode = 'select'; }
    select() { return this; } eq(key, value) { this.filters[key] = value; return this; }
    is(key, value) { this.filters[key] = value; return this; }
    order() { return this; } limit() { return this; } gte() { return this; } in() { return this; }
    single() { this.one = true; return this; } maybeSingle() { this.one = true; return this; }
    update(value) { this.mode = 'update'; this.value = value; return this; }
    insert(value) { this.mode = 'insert'; this.value = value; return this; }
    then(resolve, reject) {
      if (this.mode === 'update' && this.table === failUpdate) return Promise.resolve({ data: null, error: new Error('Offline') }).then(resolve, reject);
      let data = null;
      if (this.table === 'calls') {
        if (this.mode === 'update') Object.assign(call, this.value);
        data = call;
      } else if (this.table === 'conversation_participants') data = { role: 'owner' };
      else if (this.table === 'call_participants') {
        if (this.mode === 'insert') members.push({ id: 'mine', ...this.value });
        const found = members.filter(row => Object.entries(this.filters).every(([key, value]) => row[key] === value));
        if (this.mode === 'update') found.forEach(row => Object.assign(row, this.value));
        data = this.one ? found[0] || null : found;
      } else if (this.table === 'call_signals') {
        if (this.mode === 'insert') log.signals.push(this.value);
        data = [];
      } else if (this.table === 'profiles') data = [];
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    }
  }
  const db = {
    from: table => new Query(table),
    channel: () => {
      const channel = {
        on: (_event, options, listener) => { if (options.table === 'call_signals') signalListener = listener; if (options.table === 'call_participants' && options.filter) participantListener = listener; return channel; },
        subscribe: listener => { listener?.(signalingFails ? 'CHANNEL_ERROR' : 'SUBSCRIBED'); return channel; },
      };
      return channel;
    },
    removeChannel: () => { log.removed++; },
  };
  class Peer {
    signalingState = 'stable';
    remoteDescription = null;
    connectionState = 'new';
    addTrack() {} setConfiguration() {}
    async createOffer() { return { type: 'offer', sdp: 'test-offer' }; }
    async createAnswer() { return { type: 'answer', sdp: 'test-answer' }; }
    async setLocalDescription(description) { this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable'; }
    async setRemoteDescription(description) { this.remoteDescription = description; this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable'; }
    async addIceCandidate(candidate) { assert.ok(this.remoteDescription, 'ICE must wait for remote SDP'); log.ice.push(candidate); }
    close() { log.closed++; this.signalingState = 'closed'; }
  }
  let stateIndex = 0;
  const effects = [];
  const react = { useState: value => { const index = stateIndex++; return [inSession && index === 0 ? call : inSession && index === 2 ? true : inSession && index === 3 ? stream : typeof value === 'function' ? value() : value, () => {}]; }, useRef: value => ({ current: value }), useEffect: (fn, deps) => effects.push({ fn, deps }), useCallback: fn => fn };
  const peerEvents=new Set();log.peerEvents=peerEvents;
  const library=name=>{
    const exports={};
    vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,
      {exports,window:{addEventListener:(_,fn)=>peerEvents.add(fn),removeEventListener:(_,fn)=>peerEvents.delete(fn),setTimeout,clearTimeout},navigator:{onLine:true}});
    return exports;
  };
  const imports = {
    '@/lib/android':{ios}, '@/lib/appleCalls':{systemCommand},
    '@/lib/callRecovery':library('callRecovery'),'@/lib/studyRoom':library('studyRoom'),
    react, '@/lib/attachments': {}, '@/integrations/supabase/client': { supabase: db },
    './useAuth': { useAuth: () => ({ user: { id: 'me' } }) },
    './useCallPreferences': { getCallPreferences: () => ({ noiseSuppression: true }), updateCallPreference() {} },
    '@/lib/recordingMixer': { createRecordingMixer: async () => {} },
    '@/lib/savedMessages': { getSavedMessages: async () => 'saved-test-chat' },
    '@/lib/microphoneCheck': microphoneModule.exports,
    '@/lib/webrtc': { getTurnCredentials: async () => ({ iceServers: [{ urls: 'turn:relay.test' }] }) },
    sonner: { toast: { error() {}, info(message, options) { log.notices.push({ message, options }); }, warning() {}, success() {} } },
  };
  const compiled = ts.transpileModule(readFileSync(new URL('../src/hooks/useLiveStream.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, require: name => { if (!(name in imports)) throw new Error(name); return imports[name]; },
    console: { log() {}, warn() {}, error() {} }, RTCPeerConnection: Peer,
    document:lifecycle, window: { ...lifecycle, setTimeout, clearTimeout }, clearTimeout,
    navigator: { mediaDevices: { getUserMedia: async () => { log.microphones++; if (microphoneFails) throw new Error('Microphone denied'); return stream; } } },
    setTimeout, Map, Set, Date, Promise, crypto: { randomUUID: () => 'test-subscription' },
  });
  const room = module.exports.useLiveStream('room', direct);
  return { room, log, members, track, lifecycle, events,
    system:()=>effects.find(effect=>effect.deps?.[0]==='room' && effect.deps?.[1]===true && effect.deps?.[2]==='me').fn(),
    watch: () => effects.find(effect => effect.deps?.[0] === true && effect.deps?.[1] === 'me').fn(),
    signal: data => signalListener({ new: data }), listenForHost: () => effects.find(effect => effect.deps?.[0] === 'call' && effect.deps?.[2] === stream).fn(), participant: data => participantListener({ new: { user_id: 'me', left_at: null, ...data } }) };
}

test('a host invitation never remotely enables the member microphone', () => {
  const { track, listenForHost, participant } = harness({ inSession: true });
  track.enabled = false;
  const unsubscribe = listenForHost();
  participant({ is_muted: false, hand_raised: false });
  assert.equal(track.enabled, false);
  unsubscribe();
});
test('a host mute still immediately silences the member microphone', () => {
  const { track, listenForHost, participant } = harness({ inSession: true });
  const unsubscribe = listenForHost();
  participant({ is_muted: true, hand_raised: false });
  assert.equal(track.enabled, false);
  unsubscribe();
});

test('member explicitly accepts the invitation to enable their microphone', async () => {
  const { track, listenForHost, participant, log } = harness({ inSession: true });
  track.enabled = false;
  const unsubscribe = listenForHost();
  participant({ is_muted: false, hand_raised: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(track.enabled, false);
  const invitation = log.notices.find(notice => notice.options?.action);
  assert.equal(invitation.options.action.label, 'Unmute');
  invitation.options.action.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(track.enabled, true);
  unsubscribe();
});

test('host controls reject missing participant rows rather than claiming success', async () => {
  const { room, log } = harness({ inSession: true });
  await assert.rejects(room.unmuteParticipant('missing'), /Could not invite/);
  await assert.rejects(room.muteParticipant('missing'), /Could not mute/);
  assert.ok(!log.notices.some(notice => notice.message.startsWith('Invitation sent')));
});

test('unmute reports a disconnected microphone instead of falsely enabling it', async () => {
  const { room, track } = harness({ inSession: true });
  track.enabled = false; track.readyState = 'ended';
  await assert.rejects(room.toggleMute(), /microphone disconnected/);
  assert.equal(track.enabled, false);
});

test('a direct-call participant cannot start recording before media capture', async () => {
  const { room } = harness({ inSession: true, direct: true, callStarter: 'them' });
  await assert.rejects(room.startRecording('Class'), /Only the call host can start recording/);
});

test('leaving a direct call releases media even if server end fails', async () => {
  const { room, log } = harness({ direct: true, failUpdate: 'calls', remote: true });
  await room.joinStream('call', false);
  await room.leaveStream();
  assert.equal(log.stopped, 1);
  assert.equal(log.closed, 1);
  assert.equal(log.removed, 1);
});

test('failed mute synchronization still silences the local microphone', async () => {
  const { room, track } = harness({ inSession: true, failUpdate: 'call_participants' });
  await assert.rejects(room.toggleMute(), /could not sync/i);
  assert.equal(track.enabled, false);
});
test('failed hand and member controls do not report success', async () => {
  const { room } = harness({ inSession: true, failUpdate: 'call_participants' });
  await assert.rejects(room.raiseHand(), /raise your hand/i);
  await assert.rejects(room.lowerHand(), /lower your hand/i);
  await assert.rejects(room.muteParticipant('them'), /mute this member/i);
  await assert.rejects(room.unmuteParticipant('them'), /invite this member/i);
});
test('failed session title update stays an actionable error', async () => {
  const { room } = harness({ inSession: true, failUpdate: 'calls' });
  await assert.rejects(room.updateStreamTitle('Revision'), /save the session title/i);
});
test('joining twice opens one microphone; leaving stops media and signaling', async () => {
  const { room, log, members } = harness({ remote: true });
  await room.joinStream('call', false);
  await room.joinStream('call', false);
  assert.equal(log.microphones, 1);
  assert.equal(log.signals.filter(row => row.signal_type === 'offer').length, 1);
  await room.leaveStream();
  assert.equal(log.stopped, 1);
  assert.equal(log.closed, 1);
  assert.equal(log.removed, 1);
  assert.ok(members.find(row => row.user_id === 'me').left_at);
});
test('a failed signaling subscription releases the microphone and marks departure', async () => {
  const { room, log, members } = harness({ signalingFails: true });
  await assert.rejects(room.joinStream('call'), /signaling unavailable/i);
  assert.equal(log.stopped, 1);
  assert.equal(log.removed, 1);
  assert.ok(members.find(row => row.user_id === 'me').left_at);
});
test('denied microphone permission does not create a participant', async () => {
  const { room, log, members } = harness({ microphoneFails: true });
  await assert.rejects(room.joinStream('call'), /Microphone denied/);
  assert.equal(members.length, 0);
  assert.equal(log.signals.length, 0);
});
test('early ICE is queued until its offer arrives', async () => {
  const { room, log, signal } = harness();
  await room.joinStream('call');
  signal({ id: 'ice', from_user: 'them', to_user: 'me', signal_type: 'ice-candidate', signal_data: { candidate: 'test' } });
  signal({ id: 'offer', from_user: 'them', to_user: 'me', signal_type: 'offer', signal_data: { type: 'offer', sdp: 'incoming' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(log.ice.length, 1);
  assert.equal(log.signals.filter(row => row.signal_type === 'answer').length, 1);
  await room.leaveStream();
});

test('minimizing and returning to a channel preserves muted audio and the original peer', async () => {
  const {room, log, track, lifecycle, events, watch} = harness({inSession:true, remote:true});
  await room.joinStream('call',true);
  const stop = watch();
  lifecycle.hidden = true;
  await events.get('visibilitychange')();
  lifecycle.hidden = false;
  await events.get('visibilitychange')();
  await events.get('online')();
  assert.equal(log.microphones,1);
  assert.equal(log.stopped,0);
  assert.equal(log.closed,0);
  assert.equal(log.signals.filter(row=>row.signal_type==='offer').length,1);
  assert.equal(track.enabled,false);
  stop();
  assert.equal(events.size,0);
  assert.equal(log.peerEvents.size,2);
  await room.leaveStream();
  assert.equal(log.peerEvents.size,0);
  assert.equal(log.closed,1);
  assert.equal(log.stopped,1);
});

test('a confirmed departure during suspension disconnects the returning device', async () => {
  const {room, log, members, events, watch} = harness({inSession:true,remote:true});
  await room.joinStream('call');
  const stop=watch();
  members.find(member=>member.user_id==='me').left_at = new Date().toISOString();
  await events.get('online')();
  assert.equal(log.stopped,1);
  assert.equal(log.closed,1);
  assert.equal(log.removed,1);
  stop();
});

test('opening and closing a PDF only relocates controls and restores the previous slot', () => {
  const source=readFileSync(new URL('../src/lib/readerSlot.ts',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const api={};
  let updates=0;
  vm.runInNewContext(compiled.outputText,{exports:api,require:()=>({
    useSyncExternalStore(subscribe,read){subscribe(()=>updates++);return read;}
  })});
  const read=api.useReaderSlot();
  assert.equal(read(),null);
  const a={},b={};
  const closeA=api.registerReader(a);
  assert.equal(read(),a);
  const closeB=api.registerReader(b);
  assert.equal(read(),b);
  closeB();
  assert.equal(read(),a);
  closeA();
  assert.equal(read(),null);
  assert.equal(updates,4);
});

test('historical posts never indicate a live session or invite members to an unrelated call', () => {
  const source = readFileSync(new URL('../src/lib/sessionNotice.ts',import.meta.url),'utf8');
  const api = {};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:api});
  const post = {id:'abc', sender_id:'host', conversation_id:'math', content:'🔴 Live Stream Started: "Review"'};
  const room = {id:'abc', started_by:'host', conversation_id:'math', is_active:true};
  const ended = {...room,is_active:false,started_at:'2026-03-02T13:01:00Z',ended_at:'2026-03-02T13:06:01Z',livestream_title:'Review'};
  assert.equal(api.sessionNotice(post,room,[ended]).label,'Livestream started');
  assert.equal(api.sessionNotice(post,room,[ended]).live,false);
  assert.equal(api.sessionNotice(post,room,[ended]).endedId,ended.id);
  assert.equal(api.sessionNotice(post,null,[{...ended,started_by:'other'}]).label,'Audio session');
  const legacy = {...post,id:'old',created_at:'2026-03-02T13:01:04Z'};
  assert.equal(api.sessionNotice(legacy,null,[ended]).label,'Livestream started');
  assert.equal(api.sessionNotice(legacy,null,[ended,{...ended,id:'another'}]).label,'Audio session');
  assert.equal(api.elapsedLabel(ended.ended_at,ended.started_at),'');
  assert.equal(api.elapsedLabel(ended.started_at,'2026-03-02T14:03:15Z'),'1h 02m');
  assert.equal(api.sessionNotice(post,room).live,true);
  assert.equal(api.sessionNotice(post).live,false);
  for (const change of [{id:'old'},{is_active:false},{started_by:'another'},{conversation_id:'art'}]) {
    assert.equal(api.sessionNotice(post,{...room,...change}).live,false);
  }
  assert.equal(api.sessionNotice({...post,content:'⚫ Live Stream Ended: "Review"'},room).live,false);
  assert.equal(api.sessionNotice({...post,content:'Regular text'},room),null);
});

test('CallKit response cannot join a room, outgoing call or expired action',async()=>{
  for(const options of [{direct:false,callStarter:'them'},{direct:true,callStarter:'me'},{direct:true,callStarter:'them'}]){
    const {room,log}=harness({ios:true,...options});
    await assert.rejects(room.joinStream('call',false,undefined,true));
    assert.equal(log.microphones,0);
  }
});
test('CallKit repeats the authorization check after microphone access and releases on cancellation',async()=>{
  let permits=0;
  const {room,log}=harness({ios:true,direct:true,callStarter:'them',systemCommand:async(_,id,op)=>op==='permit' && ++permits===1});
  await assert.rejects(room.joinStream('call',false,undefined,true));
  assert.equal(log.microphones,1);
  assert.equal(log.stopped,1);
});
test('CallKit uses the normal direct session and only its own end stops that microphone',async()=>{
  const actions=[];
  const {room,events,log,system}=harness({ios:true,direct:true,remote:true,callStarter:'them',systemCommand:async(_,id,op)=>{actions.push(op);return true;}});
  const stop=system();
  await room.joinStream('call',false,undefined,true);
  assert.deepEqual(actions,['permit','permit','connected']);
  assert.equal(log.microphones,1);
  const hangup=event=>events.get('studygram-apple-control')({detail:{event,action:'end',owner:'me',chat:'room'}});
  hangup('other');assert.equal(log.stopped,0);
  hangup('call');assert.equal(log.stopped,1);
  stop();
});
