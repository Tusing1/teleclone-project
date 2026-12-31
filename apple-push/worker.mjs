// Standalone Apple sender. Disabled until provisioned separately from Android.
// No client-selected notification contents, URLs, device tokens or recipients.
const rpc = 'https://plhzfgfrlxywxaccewyh.supabase.co/rest/v1/rpc/apple_claim';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const isID = x => typeof x==='string' && uuid.test(x);
const answer = status => new Response(null,{status,headers:{'cache-control':'no-store'}});
const seconds = () => Math.floor(Date.now()/1000);
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const text = value => new TextEncoder().encode(value);
const json = value => encode(text(JSON.stringify(value)));
let authorization;
async function provider(env) {
  const iat=seconds();
  const scope=env.APPLE_TEAM+'.'+env.APPLE_KEY_ID;
  if (authorization?.scope===scope && authorization.expires>iat) return authorization.bearer;
  const der=env.APPLE_P8.replace(/-----[A-Z ]+-----|\s/g,'');
  const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(der),c=>c.charCodeAt(0)),
    {name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const input=json({alg:'ES256',kid:env.APPLE_KEY_ID})+'.'+json({iss:env.APPLE_TEAM,iat});
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,text(input));
  const bearer='bearer '+input+'.'+encode(new Uint8Array(signature));
  authorization={scope,bearer,expires:iat+2400};
  return bearer;
}
export function packet(row,now=seconds(),allowVoip=false) {
  if(!row || typeof row.token!=='string' || !/^(?:[a-f0-9]{2}){16,256}$/.test(row.token)) return null;
  const {binding,conversation,event,kind,expires,environment}=row;
  if(![binding,conversation,event].every(isID) || !['message','call','ended'].includes(kind) ||
    !['sandbox','production'].includes(environment) || !Number.isSafeInteger(expires) ||
    expires<=now || expires-now>(kind==='message'?3605:50)) return null;
  const call=kind==='call',silent=kind==='ended';
  const voip=allowVoip && call && row.direct===true && typeof row.voip==='string' &&
    row.voip!==row.token && /^(?:[a-f0-9]{2}){16,256}$/.test(row.voip);
  const aps=voip ? {} : silent ? {'content-available':1} : {
    alert:{title:'StudyGram',body:call?'A voice call started. Open StudyGram to check if it’s still live.':'You have a new message.'},
    sound:call?'sg_call.wav':'sg_message.wav',
    ...(call?{category:'SG_CALL'}:{})
  };
  const host=environment==='sandbox'?'api.sandbox.push.apple.com':'api.push.apple.com';
  return {
    url:'https://'+host+'/3/device/'+(voip?row.voip:row.token),
    headers:{
      'apns-push-type':voip?'voip':silent?'background':'alert',
      'apns-priority':silent?'5':'10',
      'apns-expiration':call?'0':String(expires),
      'apns-collapse-id':event,
      'content-type':'application/json'
    },
    body:JSON.stringify({aps,binding,conversation,event,kind,expires,...(voip?{direct:true}:{})})
  };
}
export default {
  async fetch(req,env) {
    try {
      if(req.method!=='POST'||new URL(req.url).pathname!=='/deliver') return answer(404);
      const length=Number(req.headers.get('content-length'));
      if(!(length>0 && length<=120) || !req.headers.get('content-type')?.startsWith('application/json')) return answer(400);
      const data=await req.json().catch(()=>null);
      if(!isID(data?.delivery)||Object.keys(data).length!==1) return answer(400);
      if(!env.DB_PUBLIC || !/^[a-f0-9]{64}$/.test(env.APPLE_CLAIM||'') || !env.APPLE_P8 ||
         ![env.APPLE_TEAM,env.APPLE_KEY_ID].every(x=>/^[A-Z0-9]{10}$/.test(x||'')) ||
         !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+){2,}$/.test(env.APPLE_BUNDLE||'')) return answer(503);
      // Never infer unrestricted delivery from an empty or mistyped test setting.
      // Check the scope before consuming a single-use ticket.
      const trial=env.APPLE_DELIVERY_SCOPE==='single-device';
      if (trial ? !isID(env.APPLE_TEST_REGISTRATION)
                : env.APPLE_DELIVERY_SCOPE!=='all-eligible' || env.APPLE_TEST_REGISTRATION!==undefined) {
        return answer(503);
      }
      const bearer=await provider(env);
      const result=await fetch(rpc,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(4500),
        headers:{apikey:env.DB_PUBLIC,'content-type':'application/json'},
        body:JSON.stringify({delivery:data.delivery,proof:env.APPLE_CLAIM})});
      if(!result.ok) return answer(502);
      const rows=await result.json();
      if(!Array.isArray(rows)||rows.length>24) return answer(502);
      const targets=trial ? rows.filter(row=>row?.environment==='sandbox' &&
        row.registration===env.APPLE_TEST_REGISTRATION) : rows;
      if (trial && targets.length>1) return answer(502);
      let ok=true;
      for(let i=0;i<targets.length;i+=5){
        const results=await Promise.allSettled(targets.slice(i,i+5).map(async row=>{
          const p=packet(row,seconds(),env.CALLKIT==='enabled');
          if(!p) return;
          const r=await fetch(p.url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(4000),
            headers:{...p.headers,'apns-topic':env.APPLE_BUNDLE+(p.headers['apns-push-type']==='voip'?'.voip':''),authorization:bearer},body:p.body});
          await r.body?.cancel();
          // Fallback only after a definitive token rejection. A timeout might
          // already have rung the phone and must never produce a second invite.
          if (p.headers['apns-push-type']==='voip' && [400,410].includes(r.status)) {
            const alert=packet(row);
            if(!alert)return;
            const retry=await fetch(alert.url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(4000),
              headers:{...alert.headers,'apns-topic':env.APPLE_BUNDLE,authorization:bearer},body:alert.body});
            await retry.body?.cancel();
            if(!retry.ok && retry.status!==410) ok=false;
          } else if(!r.ok && r.status!==410) ok=false;
        }));
        if(results.some(r=>r.status==='rejected')) ok=false;
      }
      return answer(ok?204:502);
    } catch { return answer(503); }
  }
};
