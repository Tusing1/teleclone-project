import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../android-push/worker.mjs';
const id=crypto.randomUUID();
const post=(body={delivery:id})=>{
  const text=JSON.stringify(body);
  return new Request('https://test.invalid/deliver',{method:'POST',body:text,
    headers:{'Content-Type':'application/json','content-length':String(text.length)}});
};
test('sender only accepts one-time database events and excludes text and names',async t=>{
  const key=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
    publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const env={CLAIM:'fake',DB_PUBLIC:'fake',FCM_KEY:Buffer.from(await crypto.subtle.exportKey('pkcs8',key.privateKey)).toString('base64')};
  let redeemed=false;
  const messages=[];
  t.mock.method(global,'fetch',async (url,opt)=>{
    if(url.includes('/rpc/')){
      assert.deepEqual(JSON.parse(opt.body),{delivery:id,proof:'fake'});
      if(redeemed) return Response.json([]);
      redeemed=true;
      return Response.json(['message','call','ended','other'].map(kind=>({recipient:id,conversation:id,event:id,
        kind,token:'a'.repeat(56),ttl:3600,content:'private',name:'private'})));
    }
    if(url.includes('oauth2.'))return Response.json({access_token:'test',expires_in:3600});
    assert.match(url,/^https:\/\/fcm.googleapis.com\//);
    messages.push(JSON.parse(opt.body).message);
    return Response.json({});
  });
  for(const bad of [{delivery:'bad'},{delivery:id,token:'injected'},null])assert.equal((await worker.fetch(post(bad),env)).status,400);
  assert.equal(redeemed,false);
  for(let i=0;i<2;i++)assert.equal((await worker.fetch(post(),env)).status,204);
  assert.deepEqual(messages.map(m=>m.android.ttl),['3600s','45s','45s']);
  for(const m of messages)assert.deepEqual(Object.keys(m.data),['recipient','conversation','event','kind']);
});
