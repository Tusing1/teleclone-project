// Write-only, bounded category counts. No event payloads, messages or device identifiers.
const origins=new Set(['https://studdybuddyapp.com','https://www.studdybuddyapp.com','https://localhost','capacitor://localhost']);
const kinds=new Set(['startup','render','script','promise','android-crash','native-crash','android-anr']);
const platforms=new Set(['android','web','ios']);
const versions=new Set(['1.9.9','2.0.0','2.0.1','2.1.0','2.2.0']);
export default {
  async fetch(req,env) {
    const origin=req.headers.get('Origin');
    const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Vary':'Origin'};
    const result=status=>new Response(null,{status,headers});
    const url=new URL(req.url);
    if(url.pathname!='/count'||url.search||!origins.has(origin))return result(404);
    headers['Access-Control-Allow-Origin']=origin;
    if(req.method==='OPTIONS'){
      headers['Access-Control-Allow-Methods']='POST';
      headers['Access-Control-Allow-Headers']='content-type';
      return result(204);
    }
    if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return result(415);
    const length=Number(req.headers.get('Content-Length'));
    if(!Number.isInteger(length)||length<1||length>128)return result(413);
    try{
      if(!(await env.RATE.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'})).success)return result(429);
      const body=await req.json().catch(()=>null);
      if(!body || Object.keys(body).sort().join()!=='kind,platform,version' ||
        !versions.has(body.version)||!kinds.has(body.kind)||!platforms.has(body.platform))return result(400);
      if((body.kind.startsWith('android-')||body.kind==='native-crash')&&body.platform!=='android')return result(400);
      await env.HEALTH.prepare("INSERT INTO daily(day,version,platform,kind,total) VALUES(date('now'),?,?,?,1) ON CONFLICT(day,version,platform,kind) DO UPDATE SET total=total+1")
        .bind(body.version,body.platform,body.kind).run();
      return result(204);
    }catch{return result(503);}
  },
  async scheduled(_,env){
    await env.HEALTH.prepare("DELETE FROM daily WHERE day < date('now','-29 days')").run();
  }
};
