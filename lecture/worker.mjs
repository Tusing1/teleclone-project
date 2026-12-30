// Only this Worker can address SFU sessions. The client sees short-lived seat IDs.
const origins = new Set(['https://studdybuddyapp.com', 'https://www.studdybuddyapp.com', 'https://localhost', 'capacitor://localhost']);
const backend = 'https://plhzfgfrlxywxaccewyh.supabase.co';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const maxSeats = 12, lifetime = 15 * 60000, grace = 90000;
class Fault extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function check(value, status = 403, message = 'Access denied') {
  if (!value) throw new Fault(status, message);
}
function failure(error) {
  return Response.json({ error: error instanceof Fault ? error.message : 'Lecture temporarily unavailable' },
    { status: error instanceof Fault ? error.status : 503 });
}
function configured(env) {
  return uuid.test(env.HOST_ID) && !!env.PUBLIC_KEY && !!env.SFU_ID && !!env.SFU_SECRET;
}
async function authorize(request, env, input) {
  check(typeof input?.room === 'string' && uuid.test(input.room) && typeof input.action === 'string', 400, 'Invalid room');
  const authorization = request.headers.get('Authorization');
  check(/^Bearer [a-z0-9_.-]{50,4096}$/i.test(authorization), 401, 'Sign in again');
  // Reject non-2xx without forwarding credentials. This compatibility date
  // supports manual redirects but throws for the newer error mode.
  const get = async path => {
    const res = await fetch(backend + path, { headers: { authorization, apikey: env.PUBLIC_KEY },
      redirect: 'manual', signal: AbortSignal.timeout(6000) });
    check(res.ok, res.status >= 500 ? 503 : 403);
    return res.json();
  };
  // A repeated invalid token should not be able to spend the campus budget
  // on remote verification. Never send a token itself to the limiter.
  const fingerprint=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(authorization));
  const key='token:'+Array.from(new Uint8Array(fingerprint)).join('.');
  check((await env.ACCESS.limit({key})).success, 429, 'Try again in a minute');
  const { id } = await get('/auth/v1/user');
  check(uuid.test(id));
  check((await env.ACCESS.limit({key: 'user:' + id})).success, 429, 'Try again in a minute');
  // Use the existing membership FK and the caller's RLS policies. Do not
  // cache a role, membership or JWT across requests.
  const membership=await get('/rest/v1/conversation_participants?select=role,conversations!inner(type)&conversation_id=eq.' + input.room + '&user_id=eq.' + id);
  check(membership.length === 1 && ['group','channel'].includes(membership[0]?.conversations?.type));
  const host = id === env.HOST_ID && ['admin','owner'].includes(membership[0].role);
  let name;
  if (input.action === 'join' || input.action === 'start') {
    const rows = await get('/rest/v1/study_directory?select=username&user_id=eq.' + id);
    check(rows[0]?.username);
    name = '@' + rows[0].username.slice(0,48);
  }
  return { id, host, name };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!origins.has(origin)) return new Response(null, {status:403});
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'authorization, content-type', 'Access-Control-Max-Age':'600',
      'Cache-Control':'no-store', 'Vary':'Origin', 'Content-Type':'application/json' };
    if (request.method === 'OPTIONS') return new Response(null, {status:204, headers});
    let result;
    try {
      check(request.method === 'POST' && new URL(request.url).pathname === '/lecture', 404);
      check(configured(env), 503, 'Pilot is not configured');
      // Coarse inbound flood protection for the network, then the existing
      // 180/minute budget for each verified account, even behind campus NAT.
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      check((await env.CAMPUS.limit({key:ip})).success, 429, 'Try again in a minute');
      check(request.headers.get('Content-Type') === 'application/json' && Number(request.headers.get('Content-Length') ?? 0) < 32768, 400);
      const raw = await request.text();
      check(raw.length < 32768, 413);
      const input = JSON.parse(raw);
      const actor = await authorize(request, env, input);
      const stub = env.PILOT.get(env.PILOT.idFromName('one-private-pilot'));
      result = await stub.fetch('https://internal/seat', {method:'POST',body:JSON.stringify({ actor, input })});
    } catch (e) { result = failure(e); }
    return new Response(result.body, {status:result.status, headers});
  }
};

function sdp(description, type) {
  const text = description?.sdp;
  const media = typeof text === 'string' ? text.match(/^m=.*$/gm) : null;
  check(description?.type === type && media?.length === 1 && media[0].startsWith('m=audio '), 400, 'Audio only');
  return { type, sdp:text };
}

export class Lecture {
  constructor(ctx, env) {
    this.store = ctx.storage;
    this.env = env;
    this.tail = Promise.resolve();
    this.room = undefined;
    this.nextAlarm = Infinity;
    this.inFlight = new Set();
    this.mediaSlots = 0;
    this.waiters = [];
    this.answers = [];
    this.starting = 0;
    this.observers=new Map();
  }
  // The simulation overrides this getter in a local subclass only. No request,
  // user claim or environment variable can raise the production limit.
  get limit() { return maxSeats; }

  // Serialize local changes, never a remote audio handshake. Reload persisted
  // data after a storage failure rather than serving a half-written snapshot.
  run(fn) {
    const work = this.tail.then(async()=>{
      const prior=this.room?.revision;
      try { return await fn(); }
      finally {
        if(prior!==this.room?.revision)for(const wake of [...this.observers.values()])wake(true);
      }
    });
    this.tail = work.catch(error => {
      if (!(error instanceof Fault)) { this.room=undefined; this.nextAlarm=Infinity; }
    });
    return work;
  }
  async fetch(request) {
    try {
      const {actor,input} = await request.json();
      return Response.json(await this.execute(actor,input));
    } catch (e) { return failure(e); }
  }
  async schedule(time) {
    if (time >= this.nextAlarm) return;
    await this.store.setAlarm(time);
    this.nextAlarm = time;
  }
  async load() {
    if (this.room !== undefined) return this.room;
    this.nextAlarm = await this.store.getAlarm?.() ?? Infinity;
    const data = await this.store.get('room');
    if (!data) return this.room=null;
    // Older pilot rooms kept all subscriptions in one value.
    if (data.people) {
      data.revision=crypto.randomUUID();
      this.room=data;
      for (const p of data.people) await this.saveSeat(data,p);
      await this.saveHeader(data);
      return data;
    }
    const rows = await this.store.list({prefix:'seat:'+data.teacher+':'});
    const r = {...data,revision:crypto.randomUUID(),people:[],links:[]};
    for (const {person,links} of rows.values()) {
      r.people.push(person);
      r.links.push(...links);
    }
    if (!r.people.some(p=>p.seat===r.teacher)) {
      await this.drop(r,[r.teacher]); return null;
    }
    this.room=r;
    return r;
  }
  async saveHeader(r) {
    const {chat,until,teacher,questions}=r;
    await this.store.put('room',{chat,until,teacher,questions});
  }
  async saveSeat(r,person) {
    const links=r.links.filter(l=>l.seat===person.seat);
    await this.store.put('seat:'+r.teacher+':'+person.seat,{person,links});
  }
  // ICE checks start as soon as the listener sets its local description.
  // Keep capacity available to finish those handshakes during a join burst.
  pumpMedia() {
    while (this.mediaSlots < 24) {
      const answer = this.answers.length > 0;
      if (!answer && (this.starting >= 12 || !this.waiters.length)) return;
      const start = (answer ? this.answers : this.waiters).shift();
      this.mediaSlots++;
      if (!answer) this.starting++;
      start();
    }
  }
  async media(fn, answer = false) {
    // An answer can use reserved headroom even when the start queue is full.
    const immediate = this.mediaSlots < 24 && (answer || this.starting < 12);
    check(immediate || this.waiters.length + this.answers.length < 320,429,'Audio is busy. Please retry.');
    await new Promise(resolve => {
      (answer ? this.answers : this.waiters).push(resolve);
      this.pumpMedia();
    });
    try { return await fn(); }
    finally {
      this.mediaSlots--;
      if (!answer) this.starting--;
      this.pumpMedia();
    }
  }
  async rtc(path, body, method='POST') {
    const res = await fetch('https://rtc.live.cloudflare.com/v1/apps/' + this.env.SFU_ID + '/sessions/' + path, {
      method, headers:{Authorization:'Bearer ' + this.env.SFU_SECRET, 'Content-Type':'application/json'},
      body: body ? JSON.stringify(body) : undefined, redirect:'manual', signal:AbortSignal.timeout(6000),
    });
    // A peer that already disconnected has no remaining track to close.
    // Only explicit cleanup treats 'Gone' as success. Never mask setup failures.
    if (res.status === 410 && method === 'PUT' && path.endsWith('/tracks/close')) {
      await res.body?.cancel().catch(()=>{});
      return {};
    }
    check(res.ok, 502, 'Could not connect lecture audio');
    const data = await res.json();
    check(!data.errorCode && !data.tracks?.some(t => t.errorCode), 502, 'Audio track unavailable');
    return data;
  }
  // Keep a durable close queue. A free Worker has a subrequest budget per
  // invocation. Prioritize publisher tracks and process the tail across alarms.
  async enqueue(removed) {
    if (!removed.length) return;
    const pending = await this.store.get('retry') ?? [];
    const unique = new Map([...pending,...removed].map(l=>[l.id,l]));
    await this.schedule(Date.now()+1000);
    await this.store.put('retry',[...unique.values()].sort((a,b)=>Number(b.publisher)-Number(a.publisher)));
  }
  async drain(limit) {
    if (this.draining) return;
    this.draining = true;
    try {
      const batch = await this.run(async()=> (await this.store.get('retry') ?? []).slice(0,limit));
      if (!batch.length) return;
      const attempts=new Map();
      for (let i=0;i<batch.length;i+=5) {
        await Promise.all(batch.slice(i,i+5).map(async link=>{
          try {
            await this.rtc(link.session+'/tracks/close',{tracks:[{mid:link.mid}],force:true},'PUT');
            attempts.set(link.id,0);
          } catch {
            attempts.set(link.id,(link.attempts ?? 0)+1);
          }
        }));
      }
      await this.run(async()=>{
        const next=(await this.store.get('retry') ?? []).filter(link=>{
          if (!attempts.has(link.id)) return true;
          link.attempts=attempts.get(link.id);
          return link.attempts>0 && link.attempts<=3;
        });
        await this.store.put('retry',next);
        if (next.length) await this.schedule(Date.now()+(next.length>5?1000:10000));
      });
    } finally { this.draining=false; }
  }
  async drop(r,ids,micOnly=false) {
    r.revision=crypto.randomUUID();
    const all=!micOnly && ids.includes(r.teacher);
    const seats=new Set(ids);
    const changed=new Set();
    const removed=r.links.filter(l=>all || seats.has(l.source) || (!micOnly && seats.has(l.seat)));
    for (const l of removed) changed.add(l.seat);
    const removedIds=new Set(removed.map(l=>l.id));
    r.links=r.links.filter(l=>!removedIds.has(l.id));
    await this.enqueue(removed);
    const leaving=[],updated=[];
    for (const member of r.people) {
      if (all || (!micOnly && seats.has(member.seat))) {
        leaving.push('seat:'+r.teacher+':'+member.seat);
        continue;
      }
      if (micOnly && seats.has(member.seat)) {
        member.invited=false;
        delete member.grant;
        changed.add(member.seat);
      }
      if (changed.has(member.seat)) updated.push(member);
    }
    for (let i=0;i<updated.length;i+=50) {
      await Promise.all(updated.slice(i,i+50).map(p=>this.saveSeat(r,p)));
    }
    for (let i=0;i<leaving.length;i+=100) {
      await Promise.all(leaving.slice(i,i+100).map(k=>this.store.delete(k)));
    }
    if (all) {
      await this.store.delete('room');
      this.room=null;
      return null;
    }
    if (!micOnly) r.people=r.people.filter(p=>!seats.has(p.seat));
    return r;
  }
  async expire(now) {
    const room = await this.load();
    if (!room) return null;
    if (now>=room.until) return this.drop(room,[room.teacher]);
    const stale=room.people.filter(p=>p.last+grace<=now);
    if (stale.length) return this.drop(room,stale.map(p=>p.seat));
    return room;
  }
  async alarm() {
    await this.run(async()=>{
      this.nextAlarm=Infinity;
      const room=await this.expire(Date.now());
      if (room) await this.schedule(Math.min(room.until,Date.now()+30000));
      if ((await this.store.get('retry'))?.length) await this.schedule(Date.now()+10000);
    });
    await this.drain(35);
  }
  snapshot(r,me,input,media) {
    // Old clients still receive a complete roster. On large calls, the teacher
    // can invite anyone but listeners only need themselves and the stage.
    if (input.version===2 && input.action==='sync' && input.known===r.revision) {
      return {seat:me.seat,unchanged:true,revision:r.revision};
    }
    const publishers=new Map(r.links.filter(l=>l.publisher).map(l=>[l.seat,l.id]));
    const roster = input.version===2 && r.people.length>12 && me.seat!==r.teacher ?
      r.people.filter(p=>p.seat===me.seat || p.seat===r.teacher || publishers.has(p.seat)) : r.people;
    const people=roster.map(({seat,name,invited})=>({seat,name,invited,track:publishers.get(seat)}));
    return {seat:me.seat,teacher:r.teacher,until:r.until,media,questions:r.questions,
      people,total:r.people.length,revision:r.revision};
  }
  // The long wait runs outside the room's mutation queue. It can only
  // report that a revision changed. Fetching any new state requires fresh auth.
  watch(snapshot) {
    const {seat,revision}=snapshot;
    if(this.room?.revision!==revision)return {refresh:true};
    this.observers.get(seat)?.(true);
    return new Promise(resolve=>{
      const wake=refresh=>{
        clearTimeout(timer);
        this.observers.delete(seat);
        resolve(refresh ? {refresh:true} : snapshot);
      };
      const timer=setTimeout(()=>wake(false),Math.max(1,Math.min(20000,this.room.until-Date.now())));
      this.observers.set(seat,wake);
    });
  }
  async execute(actor,input) {
    const result=await this.run(()=>this.prepare(actor,input));
    if(input.action==='sync' && input.wait===true && result.unchanged)return this.watch(result);
    if (result.perform) {
      try { return await this.media(result.perform, input.action === 'answer'); }
      finally { this.inFlight.delete(result.key); }
    }
    if (input.action==='leave' || input.action==='demote') await this.drain(5);
    return result;
  }
  async prepare(actor,input) {
    const {action,room:chat,target}=input;
    const now=Date.now();
    let r=await this.expire(now);
    if (action==='status') return {
      live:r?.chat===chat && r.links.some(l=>l.publisher && l.seat===r.teacher),
      host:actor.host,available:!r,limit:this.limit,minutes:lifetime/60000,
    };
    const enter=action==='start'||action==='join';
    if (action==='start') {
      check(actor.host);
      check(!r,409,'Another pilot is already running');
      const day=Math.floor(now/86400000);
      const count=await this.store.get('daily');
      const used=count?.day===day ? count.used : 0;
      check(used<4,429,'Daily pilot limit reached');
      await this.store.put('daily',{day,used:used+1});
      r={chat,until:now+lifetime,people:[],questions:[],links:[],teacher:crypto.randomUUID()};
      this.room=r;
      await this.saveHeader(r);
    }
    check(r && r.chat===chat,410,'This lecture has ended');
    await this.schedule(Math.min(r.until,now+30000));
    let me;
    if (enter) {
      check(action==='start'||r.links.some(l=>l.publisher&&l.seat===r.teacher),409,'Host is connecting');
      check(!r.people.some(p=>p.id===actor.id),409,'Already joined. After disconnecting, wait up to 90 seconds.');
      check(r.people.length<this.limit,409,'This pilot is full');
      me={id:actor.id,seat:action==='start'?r.teacher:crypto.randomUUID(),name:actor.name,last:now,invited:action==='start'};
      r.people.push(me);
    } else {
      me=r.people.find(p=>p.id===actor.id && p.seat===input.seat);
      check(me,410,'Your seat expired');
      me.last=now;
    }
    const host=me.seat===r.teacher;
    if (host && !actor.host) { await this.drop(r,[me.seat]);throw new Fault(403,'Host permission changed'); }
    const member=r.people.find(p=>p.seat===target);
    if (action==='leave') { await this.drop(r,[me.seat]);return {left:true}; }
    if (action==='invite'||action==='demote') {
      check(host && member && member!==me);
      if (action==='invite') {
        check(!member.invited && r.people.filter(p=>p.invited).length<3,409,'Two guests can speak at a time');
        member.invited=true;
        member.grant=crypto.randomUUID();
        await this.saveSeat(r,member);
      } else await this.drop(r,[target],true);
    } else if (action==='ask') {
      const text=typeof input.text==='string' && input.text.trim();
      check(text && text.length<=300,400,'Use 1–300 characters');
      check(!me.asked||me.asked+5000<=now,429,'Wait a few seconds before posting again');
      me.asked=now;
      r.questions=[...r.questions.slice(-24),{id:crypto.randomUUID(),name:me.name,text}];
      await this.saveHeader(r);
    } else if (action==='remove') {
      check(host);
      r.questions=r.questions.filter(q=>q.id!==target);
      await this.saveHeader(r);
    } else if (['publish','listen','answer'].includes(action)) {
      return this.reserve(r,me,member,input);
    } else if (!enter) check(action==='sync',400,'Unknown operation');
    if (action!=='sync') r.revision=crypto.randomUUID();
    await this.saveSeat(r,me);
    return this.snapshot(r,me,input);
  }
  async reserve(r,me,member,input) {
    const pub=input.action==='publish',answer=input.action==='answer';
    const seat=me.seat,grant=me.grant;
    const waiting=answer && r.links.find(l=>l.seat===seat && l.id===input.target && !l.answered && !l.publisher);
    if (answer) check(waiting);
    const source=pub?seat:answer?waiting.source:input.target;
    const upstream=r.links.find(l=>l.publisher && l.seat===source);
    const prior=!answer && r.links.find(l=>l.seat===seat && l.source===source);
    if (!answer) {
      if (pub) check(me.invited);
      else if (input.version===2) {
        check(member && member!==me && upstream && input.publication===upstream.id,409,'Speaker changed');
      } else check(member && member!==me && upstream);
      check(!prior || (!pub && input.version===2 && input.replace===true),409,'Already connected');
      check((me.attempts??0)<12,429,'Audio connection limit reached');
    }
    const key=seat+':'+source;
    check(!this.inFlight.has(key),409,'Audio is connecting');
    const description=pub?sdp(input.description,'offer'):answer?sdp(input.description,'answer'):undefined;
    if (pub) check(typeof input.mid==='string' && /^\d{1,4}$/.test(input.mid),400);
    // An offer or answer can be lost after the Worker committed it. Replace
    // only this seat's subscription to the same publication on explicit retry.
    if (prior) {
      await this.enqueue([prior]);
      r.links=r.links.filter(l=>l!==prior);
    }
    if (!answer) me.attempts=(me.attempts||0)+1;
    await this.saveSeat(r,me);
    this.inFlight.add(key);
    // A slow SFU request must not block joins, revocations or ending a class.
    // Check the seat, invitation generation and exact publication again at commit.
    const valid=()=>this.room===r && r.until>Date.now() && r.people.includes(me) &&
      (pub ? me.invited && me.grant===grant : r.links.includes(upstream)) &&
      (!answer || r.links.includes(waiting));
    const staleStatus=()=>this.room===r && r.until>Date.now() && r.people.includes(me) ? 409 : 410;
    return {key,perform:async()=>{
      check(valid(),staleStatus(),'This audio session ended');
      if (answer) {
        await this.rtc(waiting.session+'/renegotiate',{sessionDescription:description},'PUT');
        return this.run(async()=>{
          check(valid(),staleStatus(),'This audio session ended');
          waiting.answered=true;
          await this.saveSeat(r,me);
          return this.snapshot(r,me,input);
        });
      }
      const {sessionId:session}=await this.rtc('new');
      check(typeof session==='string' && /^[\w-]+$/.test(session),502);
      check(valid(),staleStatus(),'This audio session ended');
      const trackName=pub?crypto.randomUUID():upstream.trackName;
      const track=pub?{location:'local',trackName,mid:input.mid}:{location:'remote',sessionId:upstream.session,trackName};
      const response=await this.rtc(session+'/tracks/new',{sessionDescription:description,tracks:[track]});
      const mid=response.tracks?.[0]?.mid ?? (pub?input.mid:undefined);
      check(typeof mid==='string',502,'Audio negotiation failed');
      const id=crypto.randomUUID();
      const link={id,seat,source,publisher:pub,session,mid,trackName,answered:pub};
      return this.run(async()=>{
        if (!valid() || response.sessionDescription?.type!==(pub?'answer':'offer')) {
          await this.enqueue([link]);
          throw new Fault(valid()?502:staleStatus(),'Audio connection expired');
        }
        if (pub) r.revision=crypto.randomUUID();
        r.links.push(link);
        await this.saveSeat(r,me);
        return this.snapshot(r,me,input,{id,description:response.sessionDescription});
      });
    }};
  }
}
