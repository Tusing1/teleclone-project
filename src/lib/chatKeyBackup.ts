import { getRecipientPublicKey, loadEncryption } from './encryptionSession';
import { arrayBufferToBase64, base64ToArrayBuffer, getStoredPrivateKey, storePrivateKey,
  publicKeyFromPrivate, publicKeyIdentity } from './encryption';

const aad = (owner:string)=>new TextEncoder().encode('StudyGram v1/'+owner);
async function check(owner:string,key:CryptoKey){
  const remote=await getRecipientPublicKey(owner);
  if(!remote || publicKeyIdentity(remote)!==publicKeyIdentity(await publicKeyFromPrivate(key)))
    throw new Error('This key does not match your account.');
}

// Only export a wrapped key. The independent random code is never stored by StudyGram.
export async function backupKey(owner:string){
  const key=await getStoredPrivateKey(owner);
  if(!key)throw new Error('Open Settings on the device that can read your private chats.');
  await check(owner,key);
  const secret=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['wrapKey']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const wrapped=await crypto.subtle.wrapKey('jwk',key,secret,{name:'AES-GCM',iv,additionalData:aad(owner)});
  return {code:arrayBufferToBase64(await crypto.subtle.exportKey('raw',secret)),
    backup:['SG1',arrayBufferToBase64(iv.buffer),arrayBufferToBase64(wrapped)].join('.')};
}

export async function restoreKey(owner:string,backup:string,code:string){
  const restore=async()=>{
    if(await getStoredPrivateKey(owner))throw new Error('This device already has a private key. It was left unchanged.');
    const [version,iv,cipher,...extra]=backup.trim().split('.');
    if(version!=='SG1'||extra.length || backup.length>2048 || iv?.length!==16 || !cipher || code.trim().length!==44)
      throw new Error('Check your encrypted backup and recovery code.');
    const secret=await crypto.subtle.importKey('raw',base64ToArrayBuffer(code.trim()),'AES-GCM',false,['unwrapKey']);
    const key=await crypto.subtle.unwrapKey('jwk',base64ToArrayBuffer(cipher),secret,
      {name:'AES-GCM',iv:base64ToArrayBuffer(iv),additionalData:aad(owner)},
      {name:'ECDH',namedCurve:'P-256'},true,['deriveKey','deriveBits']);
    await check(owner,key);
    if(await getStoredPrivateKey(owner))throw new Error('Key already exists.');
    await storePrivateKey(owner,key);
  };
  if(typeof navigator!=='undefined' && navigator.locks) await navigator.locks.request('studygram-encryption-'+owner,restore);
  else await restore();
  if(!await loadEncryption(owner))throw new Error('Reopen StudyGram to refresh your chats.');
}
