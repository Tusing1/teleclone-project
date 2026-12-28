import { supabase } from '@/integrations/supabase/client';
import { deviceAnchor, setDeviceAnchor, historyKeys, generateKeyPair, getStoredPrivateKey, storePrivateKey, publicKeyFromPrivate, publicKeyIdentity, importPublicKey, deriveSharedKey, encryptMessage, decryptMessage, EncryptionMetadata } from './encryption';
type Session = { primary?: string; history?: CryptoKey[]; privateKey: CryptoKey | null; publicKey: string | null; initialized: boolean; loading: boolean; error: string | null };
const empty: Session = { privateKey: null, publicKey: null, initialized: false, loading: true, error: null };
const signedOut: Session = { ...empty, loading: false };
const sessions = new Map<string, Session>();
const listeners = new Set<() => void>();
const pending = new Map<string, Promise<boolean>>();
// An actual private key + peer public key uniquely identify an ECDH secret.
const sharedKeys = new WeakMap<CryptoKey, Map<string, Promise<CryptoKey>>>();
export const encryptionSnapshot = (id?: string) => id ? sessions.get(id) || empty : signedOut;
export const subscribeEncryption = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function publish(id: string, state: Session) { sessions.set(id, state); listeners.forEach(listener => listener()); }
export async function getRecipientPublicKey(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('user_encryption_keys').select('public_key').eq('user_id', id).maybeSingle();
  if (error) throw new Error('Could not check encryption keys. Please retry when connected.');
  return data?.public_key || null;
}
async function enroll(id:string,primary:string,pub:string) {
  if (await deviceAnchor(id) !== publicKeyIdentity(primary)) throw new Error('Account key differs from this device. No key was replaced.');
  const {data,error} = await supabase.rpc('study_chat_device',{p_primary:primary,p_device:pub});
  if (error || !data) throw new Error('Could not connect this device. Check your connection and retry.');
}
export async function disconnectDevice(id:string) {
  await pending.get(id);
  const session = sessions.get(id);
  sessions.delete(id);
  if (!session?.primary || !session.publicKey) return;
  await supabase.rpc('study_chat_device',{p_primary:session.primary,p_device:session.publicKey,p_remove:true})
    .abortSignal(AbortSignal.timeout(4000));
}
export async function chatKeys(peer:string) {
  const {data,error} = await supabase.rpc('study_chat_keys',{p_peer:peer});
  if (error || !data) throw new Error('Cannot reach private chat. Check your connection and retry.');
  return data;
}
export function loadEncryption(id: string, create = false): Promise<boolean> {
  const active = pending.get(id);
  if (active) {
    if (!create) return active;
    return active.then(ok => {
      if (ok || encryptionSnapshot(id).error) return ok;
      return loadEncryption(id,true);
    });
  }
  const operation = async () => {
    let privateKey: CryptoKey | null = null;
    let publicKey: string | null = null;
    try {
      privateKey = await getStoredPrivateKey(id);
      let remote = await getRecipientPublicKey(id);
      if (!privateKey && create) {
        privateKey = (await generateKeyPair()).privateKey;
        if (remote) await setDeviceAnchor(id,remote);
        await storePrivateKey(id,privateKey);
      }
      if (privateKey) publicKey = await publicKeyFromPrivate(privateKey);
      if (!remote && create && publicKey) {
        // Two new installations can race to insert. Never replace the winning key.
        const {error} = await supabase.from('user_encryption_keys').insert({
          user_id:id,public_key:publicKey,key_created_at:new Date().toISOString()
        });
        remote = error ? await getRecipientPublicKey(id) : publicKey;
        if (!remote) throw new Error('Could not set up private chat. Retry when connected.');
        if (error?.code === '23505' && publicKeyIdentity(remote)!==publicKeyIdentity(publicKey)) {
          await setDeviceAnchor(id,remote);
        }
      }
      const secondary = remote && publicKey && publicKeyIdentity(remote)!==publicKeyIdentity(publicKey);
      if (secondary) await enroll(id,remote!,publicKey!);
      const initialized = !!privateKey && !!publicKey && !!remote;
      const history = await historyKeys(id);
      publish(id,{privateKey,publicKey,primary:secondary ? remote! : undefined,history,initialized,loading:false,error:null});
      return initialized;
    } catch (error) {
      publish(id, { privateKey, publicKey, initialized: false, loading: false, error: error instanceof Error ? error.message : 'Encryption unavailable' });
      return false;
    }
  };
  const task = (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(`studygram-encryption-${id}`, operation) : operation()).finally(() => { pending.delete(id); });
  pending.set(id, task);
  return task;
}
async function sharedKey(privateKey: CryptoKey, peer: string) {
  const identity = publicKeyIdentity(peer);
  let cache = sharedKeys.get(privateKey);
  if (!cache) { cache = new Map(); sharedKeys.set(privateKey, cache); }
  let key = cache.get(identity);
  if (!key) {
    key = importPublicKey(peer).then(publicKey => deriveSharedKey(privateKey, publicKey));
    cache.set(identity, key);
    key.catch(() => cache!.delete(identity));
  }
  return key;
}
export async function encryptForAccount(id: string, recipientId: string, content: string) {
  if (!encryptionSnapshot(id).initialized) await loadEncryption(id,true);
  const session = encryptionSnapshot(id);
  if (!session.privateKey || !session.publicKey || session.error) throw new Error(session.error || 'Encryption is still starting. Please retry.');
  const accounts = await chatKeys(recipientId);
  const mine = accounts.find(k => k.user_id===id);
  const peer = accounts.find(k => k.user_id===recipientId);
  const localId = publicKeyIdentity(session.publicKey);
  if (!mine || publicKeyIdentity(mine.public_key)!==publicKeyIdentity(session.primary || session.publicKey)) {
    throw new Error('Account key changed. Message was not sent.');
  }
  if (session.primary && !mine.devices.some(k=>publicKeyIdentity(k)===localId)) {
    await enroll(id,session.primary,session.publicKey);
  }
  if (!peer) throw new Error('Ask this contact to open StudyGram while online, then retry.');
  const recipientPublicKey = peer.public_key;
  const primaryId = publicKeyIdentity(recipientPublicKey);
  const targets = new Map<string,string>();
  for (const key of [mine.public_key,...mine.devices,...peer.devices]) {
    const identity = publicKeyIdentity(key);
    if (identity!==primaryId && identity!==localId) targets.set(identity,key);
  }
  // Every device gets an independent encrypted copy using the existing Web Crypto flow.
  // Keep the main envelope readable by the original installation.
  const seal = async (target:string) => encryptMessage(content, await sharedKey(session.privateKey!,target));
  const [{ciphertext,iv},copies] = await Promise.all([
    seal(recipientPublicKey),
    Promise.all([...targets.values()].map(async target=>({target,...await seal(target)})))
  ]);
  const metadata: EncryptionMetadata = {iv,senderPublicKey:session.publicKey,recipientPublicKey};
  if (copies.length) metadata.copies = copies;
  return {encryptedContent:ciphertext,metadata};
}

export async function decryptForAccount(id:string,ciphertext:string,metadata:EncryptionMetadata,ownMessage=false,recipientId?:string|null) {
  const session = encryptionSnapshot(id);
  if (!session.privateKey || !metadata?.senderPublicKey) return null;
  for (const key of [session.privateKey,...session.history || []]) {
    try {
      const local = key===session.privateKey && session.publicKey ? session.publicKey : await publicKeyFromPrivate(key);
      const identity = publicKeyIdentity(local);
      const sender = publicKeyIdentity(metadata.senderPublicKey);
      if (ownMessage && sender===identity) {
        const recipient = metadata.recipientPublicKey || (recipientId ? await getRecipientPublicKey(recipientId) : null);
        if (recipient) return await decryptMessage(ciphertext,metadata.iv,await sharedKey(key,recipient));
      } else if (!ownMessage && (!metadata.recipientPublicKey || publicKeyIdentity(metadata.recipientPublicKey)===identity)) {
        return await decryptMessage(ciphertext,metadata.iv,await sharedKey(key,metadata.senderPublicKey));
      } else {
        const copy = metadata.copies?.slice(0,16).find(entry=>publicKeyIdentity(entry.target)===identity);
        if (copy) return await decryptMessage(copy.ciphertext,copy.iv,await sharedKey(key,metadata.senderPublicKey));
      }
    } catch { /* Try any keys restored by this account. */ }
  }
  return null;
}
