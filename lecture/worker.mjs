// Only this Worker can address SFU sessions. The client sees short-lived seat IDs.
const origins = new Set(['https://studdybuddyapp.com', 'https://www.studdybuddyapp.com', 'https://localhost']);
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
  const { id } = await get('/auth/v1/user');
  check(uuid.test(id));
  const [membership, rooms] = await Promise.all([
    get('/rest/v1/conversation_participants?select=role&conversation_id=eq.' + input.room + '&user_id=eq.' + id),
    get('/rest/v1/conversations?select=type&id=eq.' + input.room),
  ]);
  check(membership.length === 1 && ['group','channel'].includes(rooms[0]?.type));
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
      check((await env.ACCESS.limit({key: request.headers.get('CF-Connecting-IP') || 'unknown'})).success, 429, 'Try again in a minute');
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
  }
  // Serialize changes across network awaits without holding a DO input gate over an SFU request.
  run(fn) {
    const work = this.tail.then(fn);
    this.tail = work.catch(() => {});
    return work;
  }
  fetch(request) {
    return this.run(async () => {
      const { actor, input } = await request.json();
      return Response.json(await this.execute(actor, input));
    }).catch(failure);
  }
  async rtc(path, body, method='POST') {
    const res = await fetch('https://rtc.live.cloudflare.com/v1/apps/' + this.env.SFU_ID + '/sessions/' + path, {
      method, headers:{Authorization:'Bearer ' + this.env.SFU_SECRET, 'Content-Type':'application/json'},
      body: body ? JSON.stringify(body) : undefined, redirect:'manual', signal:AbortSignal.timeout(6000),
    });
    check(res.ok, 502, 'Could not connect lecture audio');
    const data = await res.json();
    check(!data.errorCode && !data.tracks?.some(t => t.errorCode), 502, 'Audio track unavailable');
    return data;
  }
  async disconnect(links) {
    const failed = [];
    for (let i=0; i<links.length; i+=5) {
      await Promise.all(links.slice(i,i+5).map(async link => {
        try {
          await this.rtc(link.session + '/tracks/close',{tracks:[{mid:link.mid}],force:true},'PUT');
        } catch {
          if ((link.attempts ?? 0) < 3) failed.push({...link,attempts:(link.attempts ?? 0)+1});
        }
      }));
    }
    await this.store.put('retry', failed);
    if (failed.length) await this.store.setAlarm(Date.now()+15000);
  }
  async save(room) {
    await this.store.setAlarm(Math.min(room.until, Date.now()+30000));
    await this.store.put('room', room);
  }
  async drop(room, ids, micOnly=false) {
    const all = !micOnly && ids.includes(room.teacher);
    const removed = room.links.filter(l => all || ids.includes(l.source) || (!micOnly && ids.includes(l.seat)));
    room.links = room.links.filter(l => !removed.includes(l));
    if (!micOnly) room.people = room.people.filter(p => !ids.includes(p.seat));
    else for (const p of room.people) if (ids.includes(p.seat)) p.invited=false;
    const pending = [...await this.store.get('retry') ?? [], ...removed];
    await this.store.put('retry', pending);
    if (all) await this.store.delete('room');
    else await this.save(room);
    await this.disconnect(pending);
    return all ? null : room;
  }
  async expire(now) {
    let room = await this.store.get('room');
    if (room) {
      const stale = room.people.filter(p => p.last + grace <= now || room.until <= now);
      if (stale.length) room = await this.drop(room, stale.map(p => p.seat));
    }
    return room;
  }
  alarm() {
    return this.run(async () => {
      const pending = await this.store.get('retry');
      if (pending?.length) await this.disconnect(pending);
      const room = await this.expire(Date.now());
      if (room) await this.store.setAlarm(Math.min(room.until,Date.now()+30000));
    });
  }
  async execute(actor, input) {
    const {action, room:chat, target} = input;
    const now = Date.now();
    let r = await this.expire(now);
    if (action === 'status') return {
      live:r?.chat === chat && r.links.some(l => l.publisher && l.seat === r.teacher),
      host:actor.host, available:!r, limit:maxSeats, minutes:lifetime/60000,
    };
    const enter = action === 'start' || action === 'join';
    if (action === 'start') {
      check(actor.host);
      check(!r,409,'Another pilot is already running');
      const day = Math.floor(now/86400000);
      const count = await this.store.get('daily');
      const used = count?.day === day ? count.used : 0;
      check(used < 4,429,'Daily pilot limit reached');
      await this.store.put('daily',{day,used:used+1});
      r = {chat, until:now+lifetime, people:[], questions:[], links:[], teacher:crypto.randomUUID()};
    }
    check(r && r.chat === chat,410,'This lecture has ended');
    let me;
    if (enter) {
      check(action === 'start' || r.links.some(l => l.publisher && l.seat === r.teacher),409,'Host is connecting');
      check(!r.people.some(p=>p.id===actor.id),409,'Already joined. After disconnecting, wait up to 90 seconds.');
      check(r.people.length < maxSeats,409,'This pilot is full');
      me = { id:actor.id, seat:action==='start'?r.teacher:crypto.randomUUID(), name:actor.name, last:now, invited:action==='start' };
      r.people.push(me);
    } else {
      me = r.people.find(p=>p.id===actor.id && p.seat===input.seat);
      check(me,410,'Your seat expired');
      me.last = now;
    }
    const host = me.seat === r.teacher;
    if (host && !actor.host) { await this.drop(r,[me.seat]); throw new Fault(403,'Host permission changed'); }
    const member = r.people.find(p=>p.seat===target);
    let media;
    if (action === 'leave') { await this.drop(r,[me.seat]); return {left:true}; }
    if (action === 'invite' || action === 'demote') {
      check(host && member && member !== me);
      if (action==='invite') {
        check(r.people.filter(p=>p.invited).length < 3,409,'Two guests can speak at a time');
        member.invited=true;
      } else await this.drop(r,[target],true);
    } else if (action==='ask') {
      const text = typeof input.text==='string' && input.text.trim();
      check(text && text.length<=300,400,'Use 1–300 characters');
      check(!me.asked || me.asked+5000<=now,429,'Wait a few seconds before posting again');
      me.asked=now;
      r.questions = [...r.questions.slice(-24), {id:crypto.randomUUID(),name:me.name,text}];
    } else if (action==='remove') {
      check(host);
      r.questions=r.questions.filter(q=>q.id!==target);
    } else if (action==='publish' || action==='listen') {
      const pub = action==='publish';
      const source = pub ? me.seat : target;
      const upstream = r.links.find(l=>l.publisher && l.seat===source);
      check(pub ? me.invited : member && member!==me && upstream);
      check(!r.links.some(l=>l.seat===me.seat && l.source===source),409,'Already connected');
      check(!me.attempts || me.attempts < 12,429,'Audio connection limit reached');
      const description = pub ? sdp(input.description,'offer') : undefined;
      if (pub) check(typeof input.mid==='string' && /^\d{1,4}$/.test(input.mid),400);
      me.attempts=(me.attempts||0)+1;
      await this.save(r);
      const {sessionId:session} = await this.rtc('new');
      check(typeof session==='string' && /^[\w-]+$/.test(session),502);
      const trackName = pub ? crypto.randomUUID() : upstream.trackName;
      const track = pub ? {location:'local',trackName,mid:input.mid} : {location:'remote',sessionId:upstream.session,trackName};
      const response = await this.rtc(session+'/tracks/new',{sessionDescription:description,tracks:[track]});
      const mid = response.tracks?.[0]?.mid ?? (pub ? input.mid : undefined);
      check(typeof mid === 'string' && response.sessionDescription?.type === (pub?'answer':'offer'),502,'Audio negotiation failed');
      const id = crypto.randomUUID();
      r.links.push({id,seat:me.seat,source,publisher:pub,session,mid,trackName,answered:pub});
      media = {id,description:response.sessionDescription};
    } else if (action==='answer') {
      const link = r.links.find(l=>l.seat===me.seat && l.id===target && !l.answered);
      check(link && !link.publisher);
      await this.rtc(link.session+'/renegotiate',{sessionDescription:sdp(input.description,'answer')},'PUT');
      link.answered=true;
    } else if (!enter) check(action==='sync',400,'Unknown operation');
    await this.save(r);
    return { seat:me.seat, teacher:r.teacher, until:r.until, media, questions:r.questions,
      people:r.people.map(({seat,name,invited})=>({seat,name,invited,track:r.links.find(l=>l.publisher && l.seat===seat)?.id})) };
  }
}
