/**
 * End-to-End Encryption utilities using Web Crypto API
 * Uses ECDH for key exchange and AES-GCM for message encryption
 */

import { get, set, del } from 'idb-keyval';
import {android,ios,device} from './android';

const PRIVATE_KEY_STORAGE_KEY = 'e2ee_private_key';
const KEY_ALGORITHM = { name: 'ECDH', namedCurve: 'P-256' };
const ENCRYPTION_ALGORITHM = 'AES-GCM';
const IV_LENGTH = 12;

// Convert ArrayBuffer to Base64 string
export const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

// Convert Base64 string to ArrayBuffer
export const base64ToArrayBuffer = (base64: string): ArrayBuffer => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
};

// Generate a new ECDH key pair
export const generateKeyPair = async (): Promise<CryptoKeyPair> => {
  return await crypto.subtle.generateKey(
    KEY_ALGORITHM,
    true, // extractable
    ['deriveKey', 'deriveBits']
  );
};

// Export public key to JWK format for storage
export const exportPublicKey = async (publicKey: CryptoKey): Promise<string> => {
  const jwk = await crypto.subtle.exportKey('jwk', publicKey);
  return JSON.stringify(jwk);
};

// Import public key from JWK format
export const importPublicKey = async (jwkString: string): Promise<CryptoKey> => {
  const jwk = JSON.parse(jwkString);
  return await crypto.subtle.importKey(
    'jwk',
    jwk,
    KEY_ALGORITHM,
    true,
    []
  );
};

// Export private key to JWK format for storage
export const exportPrivateKey = async (privateKey: CryptoKey): Promise<string> => {
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  return JSON.stringify(jwk);
};

// Import private key from JWK format
export const importPrivateKey = async (jwkString: string): Promise<CryptoKey> => {
  const jwk = JSON.parse(jwkString);
  return await crypto.subtle.importKey(
    'jwk',
    jwk,
    KEY_ALGORITHM,
    true,
    ['deriveKey', 'deriveBits']
  );
};

// Derive shared secret using ECDH
export const deriveSharedKey = async (
  privateKey: CryptoKey,
  publicKey: CryptoKey
): Promise<CryptoKey> => {
  return await crypto.subtle.deriveKey(
    {
      name: 'ECDH',
      public: publicKey,
    },
    privateKey,
    { name: ENCRYPTION_ALGORITHM, length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
};

// Encrypt a message
export const encryptMessage = async (
  message: string,
  sharedKey: CryptoKey
): Promise<{ ciphertext: string; iv: string }> => {
  const encoder = new TextEncoder();
  const data = encoder.encode(message);
  
  // Generate random IV
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  
  const encrypted = await crypto.subtle.encrypt(
    { name: ENCRYPTION_ALGORITHM, iv },
    sharedKey,
    data
  );
  
  return {
    ciphertext: arrayBufferToBase64(encrypted),
    iv: arrayBufferToBase64(iv.buffer),
  };
};

// Decrypt a message
export const decryptMessage = async (
  ciphertext: string,
  iv: string,
  sharedKey: CryptoKey
): Promise<string> => {
  const encryptedData = base64ToArrayBuffer(ciphertext);
  const ivData = base64ToArrayBuffer(iv);
  
  const decrypted = await crypto.subtle.decrypt(
    { name: ENCRYPTION_ALGORITHM, iv: new Uint8Array(ivData) },
    sharedKey,
    encryptedData
  );
  
  const decoder = new TextDecoder();
  return decoder.decode(decrypted);
};

// Link a secondary device only to the exact primary it was enrolled against.
export const deviceAnchor = (id:string) => get<string>('sg-device-anchor-' + id);
export const setDeviceAnchor = (id:string,primary:string) => set('sg-device-anchor-' + id,publicKeyIdentity(primary));
const deviceVault = android ? 'android-v1' : ios ? 'ios-v1' : undefined;
type Wrapped = { version: 'android-v1'|'ios-v1'; wrapped: string };
const wrap = async (scope:string, input:string):Promise<Wrapped> => {
  if(!deviceVault) throw new Error('No device vault.');
  const {output}=await device.protectChatKey({scope,input,opening:false});
  const protectedKey:Wrapped={version:deviceVault,wrapped:output};
  // Verify before the atomic IndexedDB replacement, never discard an unreadable key.
  if(!output || await unwrap(scope,protectedKey)!==input) throw new Error('Could not verify protected chat key.');
  return protectedKey;
};
const unwrap = async (scope:string, value:Wrapped) => {
  if(!deviceVault || value?.version!==deviceVault || !value.wrapped)throw new Error('Unable to open this device key.');
  return (await device.protectChatKey({scope,input:value.wrapped,opening:true})).output;
};
export async function historyKeys(id:string):Promise<CryptoKey[]> {
  const slot='sg-history-'+id, scope='history:'+id;
  const data=await get<CryptoKey[]|Wrapped>(slot);
  if(!data)return [];
  if(!Array.isArray(data)){
    const entries:string[]=JSON.parse(await unwrap(scope,data));
    return Promise.all(entries.map(importPrivateKey));
  }
  if(deviceVault && data.length){
    try { await set(slot,await wrap(scope,JSON.stringify(await Promise.all(data.map(exportPrivateKey))))); }
    catch { /* Leave all existing history readable and retry on next launch. */ }
  }
  return data;
}
export async function addHistoryKey(id:string,key:CryptoKey) {
  const keys = await historyKeys(id);
  const identity = publicKeyIdentity(await publicKeyFromPrivate(key));
  for (const k of keys) if (identity === publicKeyIdentity(await publicKeyFromPrivate(k))) return;
  const next=[...keys,key];
  await set('sg-history-'+id,deviceVault?await wrap('history:'+id,JSON.stringify(await Promise.all(next.map(exportPrivateKey)))):next);
}

export const storePrivateKey = async (userId: string, privateKey: CryptoKey): Promise<void> => {
  const exportedKey = await exportPrivateKey(privateKey);
  await set(PRIVATE_KEY_STORAGE_KEY+'_'+userId, deviceVault ? await wrap('current:'+userId,exportedKey) : exportedKey);
};

export const getStoredPrivateKey = async (userId: string): Promise<CryptoKey | null> => {
  const slot=PRIVATE_KEY_STORAGE_KEY+'_'+userId;
  const existing=await get<string|Wrapped>(slot);
  if(existing==null)return null;
  if(typeof existing!=='string')return importPrivateKey(await unwrap('current:'+userId,existing));
  const key=await importPrivateKey(existing);
  if(deviceVault){
    try {
      const protectedKey=await wrap('current:'+userId,existing);
      if(await get(slot)===existing)await set(slot,protectedKey);
    } catch { /* Keep the original intact and retry migration at the next load. */ }
  }
  return key;
};

// Delete private key from IndexedDB
export const deleteStoredPrivateKey = async (userId: string): Promise<void> => {
  await del(`${PRIVATE_KEY_STORAGE_KEY}_${userId}`);
};

// Check if user has encryption keys set up
export const hasEncryptionKeys = async (userId: string): Promise<boolean> => {
  const key = await get(`${PRIVATE_KEY_STORAGE_KEY}_${userId}`);
  return !!key;
};

// Interface for encrypted message metadata
export interface EncryptionMetadata {
  iv: string;
  senderPublicKey: string;
  recipientPublicKey?: string;
  copies?: { target: string; iv: string; ciphertext: string }[];
}

// Full encryption flow: encrypt message for a recipient
export const encryptForRecipient = async (
  message: string,
  senderPrivateKey: CryptoKey,
  recipientPublicKeyJwk: string
): Promise<{ encryptedContent: string; metadata: EncryptionMetadata; senderPublicKey: string }> => {
  // Import recipient's public key
  const recipientPublicKey = await importPublicKey(recipientPublicKeyJwk);
  
  // Derive shared key
  const sharedKey = await deriveSharedKey(senderPrivateKey, recipientPublicKey);
  
  // Encrypt the message
  const { ciphertext, iv } = await encryptMessage(message, sharedKey);
  
  // Export sender's public key for the recipient to derive the same shared key
  const senderPublicKey = await publicKeyFromPrivate(senderPrivateKey);
  
  return {
    encryptedContent: ciphertext,
    metadata: { iv, senderPublicKey, recipientPublicKey: recipientPublicKeyJwk },
    senderPublicKey,
  };
};

// Full decryption flow: decrypt message from a sender
// Derive the public half of the actual private key, never a freshly generated pair.
export const publicKeyFromPrivate = async (privateKey: CryptoKey): Promise<string> => {
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', privateKey);
  return JSON.stringify({ kty, crv, x, y, ext: true, key_ops: [] });
};
export const publicKeyIdentity = (value: string): string => {
  const { kty, crv, x, y } = JSON.parse(value);
  if (kty !== 'EC' || crv !== 'P-256' || !x || !y) throw new Error('Invalid encryption key');
  return JSON.stringify([kty, crv, x, y]);
};

export const decryptFromSender = async (
  encryptedContent: string,
  metadata: EncryptionMetadata,
  recipientPrivateKey: CryptoKey
): Promise<string> => {
  // Import sender's public key
  const senderPublicKey = await importPublicKey(metadata.senderPublicKey);
  
  // Derive shared key (same as sender used)
  const sharedKey = await deriveSharedKey(recipientPrivateKey, senderPublicKey);
  
  // Decrypt the message
  return await decryptMessage(encryptedContent, metadata.iv, sharedKey);
};
