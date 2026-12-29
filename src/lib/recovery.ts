// Read and strip the fragment before initializing the regular app session.
// Recovery is deliberately isolated, including when the auth provider falls back to "/".
export function validRecoveryCode(value:string | null):value is string {
  return !!value && /^[a-zA-Z0-9_.~-]{16,512}$/.test(value);
}

export function recoveryRoute(path: string, hash: string, search='') {
  const query = new URLSearchParams(search);
  const code = query.get('code');
  const fragment = new URLSearchParams(hash.slice(1));
  const recovery = fragment.get('type') === 'recovery';
  const invalid = ['error','error_code','error_description'].some(k=>query.has(k) || fragment.has(k));
  if (!recovery && path !== '/reset-password' && path !== '/reset-password/') {
    return path === '/forgot-password' ? { mode: 'request' as const } : null;
  }
  const access_token = fragment.get('access_token');
  const refresh_token = fragment.get('refresh_token');
  return {
    mode: 'reset' as const,
    expired: (query.get('error_code') || fragment.get('error_code')) === 'otp_expired',
    code: !invalid && !recovery && query.getAll('code').length===1 && validRecoveryCode(code) ? code : null,
    tokens: recovery && !invalid && !code && access_token && refresh_token
      ? { access_token, refresh_token } : null,
  };
}

export type RecoveryRoute = NonNullable<ReturnType<typeof recoveryRoute>>;
// Only the temporary PKCE verifier may survive navigation. The isolated
// recovery session and user details never enter the regular login store.
export const recoveryKey = 'studygram-password-reset';
export const verifierKey = recoveryKey + '-code-verifier';
export function recoveryStorage(store: Pick<Storage,'getItem'|'setItem'|'removeItem'>, now=Date.now) {
  const memory=new Map<string,string>();
  return {
    getItem(key:string) {
      if(key!==verifierKey)return memory.get(key)??null;
      try {
        const saved=JSON.parse(store.getItem(key)||'null');
        if(saved && typeof saved.value==='string' && saved.until>now())return saved.value as string;
        store.removeItem(key);
      } catch { /* Blocked browser storage cannot verify a fresh code. */ }
      return null;
    },
    setItem(key:string,value:string) {
      if(key===verifierKey)store.setItem(key,JSON.stringify({value,until:now()+3600000}));
      else memory.set(key,value);
    },
    removeItem(key:string) {
      if(key===verifierKey){try {store.removeItem(key);}catch { /* storage disabled */ }}
      else memory.delete(key);
    }
  };
}

export const resetDestination = 'https://studdybuddyapp.com/reset-password';
