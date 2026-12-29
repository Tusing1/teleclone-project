// Read and strip the fragment before initializing the regular app session.
// Recovery is deliberately isolated, including when the auth provider falls back to "/".
export function recoveryRoute(path: string, hash: string) {
  const fragment = new URLSearchParams(hash.slice(1));
  const recovery = fragment.get('type') === 'recovery';
  if (!recovery && path !== '/reset-password' && path !== '/reset-password/') {
    return path === '/forgot-password' ? { mode: 'request' as const } : null;
  }
  const access_token = fragment.get('access_token');
  const refresh_token = fragment.get('refresh_token');
  return {
    mode: 'reset' as const,
    tokens: recovery && !fragment.has('error') && access_token && refresh_token
      ? { access_token, refresh_token } : null,
  };
}

export type RecoveryRoute = NonNullable<ReturnType<typeof recoveryRoute>>;
export const resetDestination = 'https://studdybuddyapp.com/reset-password';
