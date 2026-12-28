import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { loadEncryption } from '@/lib/encryptionSession';

// Set up before a chat opens, and reconnect after a network outage.
export function EncryptionInitializer() {
  const { user } = useAuth();
  const owner = user?.id;
  useEffect(() => {
    if (!owner) return;
    const connect = () => { void loadEncryption(owner,true); };
    connect();
    window.addEventListener('online',connect);
    return () => window.removeEventListener('online',connect);
  },[owner]);
  return null;
}
export default EncryptionInitializer;
