import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
function compile(file, imports, globals = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { module, exports: module.exports, require: name => imports[name], crypto: webcrypto, TextEncoder, TextDecoder, btoa, atob, console, ...globals });
  return module.exports;
}
function harness(remote=new Map(),devices=new Map()) {
  const local = new Map(); let inserts = 0;
  const crypto = compile('../src/lib/encryption.ts', { './android': {android:false}, 'idb-keyval': { get: async id => local.get(id), set: async (id, key) => local.set(id, key), del: async id => local.delete(id) } });
  const supabase = {
    async rpc(name,args) {
      if (name==='study_chat_keys') return {data:[...remote].map(([user_id,public_key])=>({user_id,public_key,devices:devices.get(user_id)||[]}))};
      assert.equal(name,'study_chat_device');
      const owner=[...remote.keys()].find(id=>remote.get(id)===args.p_primary);
      if (!owner || devices.get('offline')) return {error:{code:'42501'}};
      const keys = new Set(devices.get(owner));
      keys.add(args.p_device); devices.set(owner,[...keys]);
      return {data:true};
    },
    from: () => ({ select: () => ({ eq: (_, id) => ({ maybeSingle: async () => ({ data: remote.has(id) ? { public_key: remote.get(id) } : null, error: null }) }) }), insert: async row => { inserts++; if (remote.has(row.user_id)) return { error: { code: '23505' } }; remote.set(row.user_id, row.public_key); return { error: null }; } }) };
  const session = compile('../src/lib/encryptionSession.ts', { '@/integrations/supabase/client': { supabase }, './encryption': crypto });
  return { crypto, session, local, remote, devices, insertCount: () => inserts };
}
test('the first send waits for key setup even during a read-only startup check', async () => {
  const h = harness();
  await h.session.loadEncryption('peer', true);
  const checking = h.session.loadEncryption('new');
  const sending = h.session.encryptForAccount('new', 'peer', 'ready');
  const setup = h.session.loadEncryption('new', true);
  assert.equal(await checking, false);
  assert.equal(await setup, true);
  const {encryptedContent,metadata} = await sending;
  assert.equal(await h.session.decryptForAccount('peer', encryptedContent, metadata), 'ready');
  assert.equal(h.insertCount(), 2);
});
test('real WebCrypto hi decrypts for receiver and sender, with multiple independent senders', async () => {
  const h = harness(); const s = h.session;
  await Promise.all(['nurses', 'ward', 'asadi'].map(id => s.loadEncryption(id, true)));
  const first = await s.encryptForAccount('nurses', 'ward', 'hi');
  const second = await s.encryptForAccount('asadi', 'ward', 'different sender');
  assert.equal(await s.decryptForAccount('ward', first.encryptedContent, first.metadata), 'hi');
  assert.equal(await s.decryptForAccount('ward', second.encryptedContent, second.metadata), 'different sender');
  assert.equal(await s.decryptForAccount('ward', first.encryptedContent, first.metadata), 'hi');
  assert.equal(await s.decryptForAccount('nurses', first.encryptedContent, first.metadata, true, 'ward'), 'hi');
  const { recipientPublicKey, ...legacy } = first.metadata;
  assert.equal(await s.decryptForAccount('nurses', first.encryptedContent, legacy, true, 'ward'), 'hi');
  assert.equal(await s.decryptForAccount('asadi', first.encryptedContent, first.metadata), null);
});
test('new device cannot replace an existing published key or silently send plaintext', async () => {
  const h = harness(); await h.session.loadEncryption('ward', true);
  const published = h.remote.get('ward'); h.local.clear(); h.devices.set('offline',true);
  assert.equal(await h.session.loadEncryption('ward', true), false);
  assert.equal(h.remote.get('ward'), published); assert.equal(h.insertCount(), 1);
  assert.match(h.session.encryptionSnapshot('ward').error, /connect this device/);
  await assert.rejects(h.session.encryptForAccount('ward', 'nurses', 'hi'), /connect this device/);
});
test('mismatched local key is preserved for history; setup cannot overwrite remote', async () => {
  const h = harness(); await h.session.loadEncryption('ward', true);
  const oldLocal = h.local.get('e2ee_private_key_ward');
  const pair = await h.crypto.generateKeyPair(); h.remote.set('ward', await h.crypto.exportPublicKey(pair.publicKey));
  assert.equal(await h.session.loadEncryption('ward', true), false);
  assert.equal(h.local.get('e2ee_private_key_ward'), oldLocal); assert.equal(h.insertCount(), 1);
  await assert.rejects(h.session.encryptForAccount('ward', 'nurses', 'hi'), /differs/);
});
test('new installations join automatically and send both ways without replacing keys or exposing old text',async()=>{
  const first=harness(),second=harness(first.remote,first.devices),third=harness(first.remote,first.devices);
  for (const id of ['a','b','c']) assert.ok(await first.session.loadEncryption(id,true));
  const old=await first.session.encryptForAccount('a','b','old');
  const original=first.remote.get('a');
  assert.ok(await second.session.loadEncryption('a',true));
  assert.ok(await third.session.loadEncryption('b',true));
  assert.equal(first.remote.get('a'),original);
  assert.equal(await second.session.decryptForAccount('a',old.encryptedContent,old.metadata,true,'b'),null);
  for(const [sender,a,b] of [[second,'a','b'],[third,'b','a'],[first,'a','b']]){
    const {encryptedContent,metadata}=await sender.session.encryptForAccount(a,b,'a private study note');
    assert.doesNotMatch(JSON.stringify(metadata),/a private study note|"d":/);
    for(const [phone,id] of [[first,'a'],[first,'b'],[second,'a'],[third,'b']]){
      assert.equal(await phone.session.decryptForAccount(id,encryptedContent,metadata,id===a,id===a?b:a),'a private study note');
    }
    assert.equal(await first.session.decryptForAccount('c',encryptedContent,metadata),null);
  }
  const wrap=h=>compile('../src/lib/chatKeyBackup.ts',{'./encryption':h.crypto,'./encryptionSession':h.session});
  const {backup,code}=await wrap(first).backupKey('a');
  const installed=second.local.get('e2ee_private_key_a');
  await wrap(second).restoreKey('a',backup,code);
  assert.equal(second.local.get('e2ee_private_key_a'),installed);
  assert.equal(await second.session.decryptForAccount('a',old.encryptedContent,old.metadata,true,'b'),'old');
});
test('hook consumers share initialization; concurrent setup creates only one pair', async () => {
  const h = harness(); let updates = 0;
  const unsubscribe = h.session.subscribeEncryption(() => updates++);
  assert.deepEqual(await Promise.all([h.session.loadEncryption('new', true), h.session.loadEncryption('new', true)]), [true, true]);
  assert.equal(h.insertCount(), 1); assert.equal(updates, 1); unsubscribe();
});
test('standalone encryptForRecipient includes the correct sender public half', async () => {
  const h = harness(); const sender = await h.crypto.generateKeyPair(), receiver = await h.crypto.generateKeyPair();
  const msg = await h.crypto.encryptForRecipient('hi', sender.privateKey, await h.crypto.exportPublicKey(receiver.publicKey));
  assert.equal(await h.crypto.decryptFromSender(msg.encryptedContent, msg.metadata, receiver.privateKey), 'hi');
});
test('a retained local key without a published key still completes first-time setup', async () => {
  const h = harness(); const pair = await h.crypto.generateKeyPair();
  await h.crypto.storePrivateKey('new', pair.privateKey);
  assert.equal(await h.session.loadEncryption('new'), false);
  assert.equal(h.session.encryptionSnapshot('new').initialized, false);
  assert.equal(await h.session.loadEncryption('new', true), true);
  assert.equal(h.session.encryptionSnapshot('new').initialized, true);
  assert.equal(h.crypto.publicKeyIdentity(h.remote.get('new')), h.crypto.publicKeyIdentity(await h.crypto.exportPublicKey(pair.publicKey)));
});
test('safe Saved creation is authenticated, serialized, transactional and non-destructive', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261009120000_safe_saved_messages.sql', import.meta.url), 'utf8');
  assert.match(sql, /actor uuid := auth.uid\(\)/); assert.match(sql, /actor IS NULL/);
  assert.match(sql, /pg_advisory_xact_lock/); assert.match(sql, /count\(\*\).* = 1/);
  assert.match(sql, /ORDER BY c.created_at, c.id/); assert.doesNotMatch(sql, /\bDELETE\b|\bUPDATE\b/i);
  for (const file of ['../src/hooks/useConversations.tsx', '../src/hooks/useLiveStream.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /getSavedMessages\(user.id\)/); assert.doesNotMatch(source, /body: \{ type: 'saved' \}/);
  }
});
test('Saved helper fails closed when the RPC is missing and never invokes the cleanup function', async () => {
  let called = false;
  const supabase = { rpc: async () => ({ error: { code: 'PGRST202' } }), from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }), functions: { invoke: () => { called = true; } } };
  const { getSavedMessages } = compile('../src/lib/savedMessages.ts', { '@/integrations/supabase/client': { supabase } });
  await assert.rejects(getSavedMessages('ward'), /safe backend update/); assert.equal(called, false);
});
test('wrapped key moves between installations of one account without replacing existing keys', async () => {
  const h=harness();
  const {backupKey,restoreKey}=compile('../src/lib/chatKeyBackup.ts',{'./encryption':h.crypto,'./encryptionSession':h.session});
  await h.session.loadEncryption('a',true);
  await h.session.loadEncryption('b',true);
  const before=await h.session.encryptForAccount('b','a','hello');
  const {code,backup}=await backupKey('a');
  const wrong=await backupKey('b');
  await assert.rejects(restoreKey('a',backup,code),/already/);
  h.local.clear();
  await assert.rejects(restoreKey('b',backup,code));
  await assert.rejects(restoreKey('a',backup,wrong.code));
  await assert.rejects(restoreKey('a',backup.slice(0,40)+'!'+backup.slice(41),code));
  assert.equal(h.local.size,0);
  const published=h.remote.get('a');
  h.remote.set('a',h.remote.get('b'));
  await assert.rejects(restoreKey('a',backup,code),/match/);
  h.remote.set('a',published);
  await restoreKey('a',backup,code);
  assert.equal(await h.session.decryptForAccount('a',before.encryptedContent,before.metadata),'hello');
  assert.equal(h.insertCount(),2);
});

for (const platform of ['android','ios']) test(platform+' key migration keeps both originals until a successful vault read-back', async () => {
  const local = new Map();
  let fail = true;
  const vault = new Map();
  const device = { protectChatKey: async ({scope,opening,input}) => {
    if (!opening) { vault.set(scope,input); return {output:'wrapped'}; }
    return {output: fail ? 'wrong' : vault.get(scope)};
  } };
  const lib = compile('../src/lib/encryption.ts', {'./android':{android:platform==='android',ios:platform==='ios',device}, 'idb-keyval':{
    get:async id=>local.get(id),set:async (id,val)=>local.set(id,val)
  }});
  const { privateKey } = await lib.generateKeyPair();
  const raw=await lib.exportPrivateKey(privateKey);
  const slot='e2ee_private_key_me', history='sg-history-me';
  local.set(slot,raw);
  local.set(history,[privateKey]);
  assert.equal(await lib.exportPrivateKey(await lib.getStoredPrivateKey('me')),raw);
  await lib.historyKeys('me');
  assert.equal(local.get(slot),raw);
  assert.equal(local.get(history)[0],privateKey);
  fail=false;
  await lib.getStoredPrivateKey('me');
  await lib.historyKeys('me');
  for(const key of [slot,history])assert.equal(local.get(key).version,platform+'-v1');
  assert.equal(await lib.exportPrivateKey(await lib.getStoredPrivateKey('me')),raw);
  assert.equal(await lib.exportPrivateKey((await lib.historyKeys('me'))[0]),raw);
});
