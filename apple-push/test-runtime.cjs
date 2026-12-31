// Requires Miniflare 4. All outbound requests are intercepted locally.
const {Miniflare}=require('miniflare');
const {readFileSync}=require('node:fs');
const {generateKeyPairSync,randomUUID,randomBytes,verify}=require('node:crypto');
const assert=require('node:assert/strict');
const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
const proof=randomBytes(32).toString('hex');
const batches=new Map(),expected=new Map(),received=new Set();
const systemCalls=process.argv.includes("--callkit");
const trial=process.argv.includes('--single-device');
const selected=173;
const registration=randomUUID();
const conversation=randomUUID(),event=randomUUID();
for(let i=0;i<300;i++){
  const token=randomBytes(32).toString('hex');
  const binding=randomUUID();
  const voip=randomBytes(32).toString("hex");
  if(!trial || i===selected)expected.set(systemCalls?voip:token,binding);
  const group=Math.floor(i/24);
  if(!batches.has(group)) batches.set(group,[]);
  batches.get(group).push({registration:i===selected?registration:randomUUID(),token,voip,direct:systemCalls,binding,kind:'call',event,conversation,environment:'sandbox',expires:Math.floor(Date.now()/1000)+45});
}
const tickets=new Map(Array.from(batches.values(),rows=>[randomUUID(),rows]));
const mf=new Miniflare({workers:[{
  modules:true,compatibilityDate:'2026-10-08',script:readFileSync('apple-push/worker.mjs','utf8'),
  bindings:{...(trial?{APPLE_TEST_REGISTRATION:registration}:{}),
    APPLE_DELIVERY_SCOPE:trial?'single-device':'all-eligible',CALLKIT:systemCalls?'enabled':'off',APPLE_KEY_ID:'ABC1234DEF',APPLE_TEAM:'XYZ1234DEF',APPLE_BUNDLE:'org.example.studygram',
    APPLE_CLAIM:proof,DB_PUBLIC:'mock',APPLE_P8:privateKey.export({format:'pem',type:'pkcs8'})},
  outboundService:async req=>{
    const url=new URL(req.url);
    const body=await req.json();
    if(url.pathname==='/rest/v1/rpc/apple_claim'){
      assert.equal(body.proof,proof);
      const rows=tickets.get(body.delivery)||[];
      tickets.delete(body.delivery);
      return Response.json(rows);
    }
    assert.equal(url.hostname,'api.sandbox.push.apple.com');
    const token=url.pathname.split('/').pop();
    assert.equal(expected.get(token),body.binding);
    assert(!received.has(token));
    assert.equal(body.event,event);
    assert(!('registration' in body));
    assert.equal(body.conversation,conversation);
    assert.equal(req.headers.get('apns-topic'),systemCalls?'org.example.studygram.voip':'org.example.studygram');
    assert.equal(req.headers.get('apns-push-type'),systemCalls?'voip':'alert');
    if(systemCalls){assert.deepEqual(body.aps,{});assert.equal(body.direct,true);}
    else assert.equal(body.aps.sound,'sg_call.wav');
    assert.equal(req.headers.get('apns-expiration'),'0');
    const [head,data,sig]=req.headers.get('authorization').slice(7).split('.');
    assert(verify('sha256',Buffer.from(head+'.'+data),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')));
    received.add(token);
    return new Response(null,{status:200});
  }
}]});
(async()=>{
  try{
    const ids=[...tickets.keys()];
    for(const delivery of [...ids,...ids]){
      const body=JSON.stringify({delivery});
      const result=await mf.dispatchFetch('https://test.invalid/deliver',{method:'POST',
        headers:{'content-type':'application/json','content-length':String(body.length)},body});
      assert.equal(result.status,204);
    }
    assert.equal(tickets.size,0);
    assert.equal(received.size,trial?1:300);
    console.log(systemCalls?'CallKit':'Standard',received.size,'of 300 simulated alerts routed, 13 duplicate tickets ignored.');
  } finally {await mf.dispose();}
})().catch(err=>{console.error(err.message);process.exitCode=1;});
