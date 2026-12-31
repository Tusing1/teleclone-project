// No message content, general-purpose proxy, database admin key or request logging.
const issuer = 'studygram-fcm-sender@studygram-21ce2.iam.gserviceaccount.com';
const oauth = 'https://oauth2.googleapis.com/token';
const rpc = 'https://plhzfgfrlxywxaccewyh.supabase.co/rest/v1/rpc/claim_android_delivery';
const endpoint = 'https://fcm.googleapis.com/v1/projects/studygram-21ce2/messages:send';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const bytes = x => new TextEncoder().encode(x);
const base64url = a => btoa(String.fromCharCode(...a)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const encode = x => base64url(bytes(JSON.stringify(x)));
let cached;
async function access(env) {
  const now=Math.floor(Date.now()/1000);
  if(cached?.expiry>now+120) return cached.token;
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(env.FCM_KEY),c=>c.charCodeAt(0)),
    {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const body=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:issuer,aud:oauth,
    scope:'https://www.googleapis.com/auth/firebase.messaging',iat:now-15,exp:now+1800});
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,bytes(body));
  const res=await fetch(oauth,{method:'POST',redirect:'manual',body:new URLSearchParams({
    grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:body+'.'+base64url(new Uint8Array(sig))})});
  if(!res.ok) throw Error('OAuth');
  const result=await res.json();
  if(!result.access_token) throw Error('OAuth');
  cached={token:result.access_token,expiry:now+result.expires_in};
  return cached.token;
}
const answer=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export default {
  async fetch(req,env) {
    const path=new URL(req.url).pathname;
    try {
      if(path!=='/deliver' || req.method!=='POST') return answer(404);
      if(!req.headers.get('content-type')?.startsWith('application/json') ||
         !Number(req.headers.get('content-length')) || Number(req.headers.get('content-length'))>120) return answer(400);
      const input=await req.json().catch(()=>null);
      if(typeof input?.delivery!=='string' || !uuid.test(input.delivery) || Object.keys(input).length!==1) return answer(400);
      if(!env.CLAIM || !env.DB_PUBLIC || !env.FCM_KEY) return answer(503);
      const response=await fetch(rpc,{method:'POST',redirect:'manual',
        headers:{apikey:env.DB_PUBLIC,'Content-Type':'application/json'},
        body:JSON.stringify({delivery:input.delivery,proof:env.CLAIM})});
      if(!response.ok) return answer(502);
      const rows=await response.json();
      if(!Array.isArray(rows) || !rows.length) return answer(204);
      if(rows.length>32) return answer(502);
      const bearer=await access(env);
      let ok=true;
      for(let i=0;i<rows.length;i+=5){
        await Promise.all(rows.slice(i,i+5).map(async row=>{
          const {recipient,conversation,event,kind,token}=row;
          if(![recipient,conversation,event].every(x=>typeof x==='string'&&uuid.test(x)) ||
            !['message','call','ended'].includes(kind) || typeof token!=='string' || !/^[A-Za-z0-9_:\-]{32,4096}$/.test(token)) return;
          const ttl=Math.min(kind==='message'?3600:45,Math.floor(Number(row.ttl)));
          if(!(ttl>0)) return;
          const r=await fetch(endpoint,{method:'POST',redirect:'manual',
            headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
            body:JSON.stringify({message:{token,data:{recipient,conversation,event,kind,
              ...(kind==='message' && ['direct','channel','group','comment','comment_reply','reply'].includes(row.category)
                ? {category:row.category} : {})},
              android:{priority:kind==='ended'?'NORMAL':'HIGH',ttl:ttl+'s'}}})});
          if(!r.ok && r.status!==404) ok=false;
          await r.body?.cancel();
        }));
      }
      return answer(ok?204:502);
    } catch {return answer(503);}
  }
};
