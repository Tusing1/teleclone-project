import { useEffect, useState, type FormEvent } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound, MailCheck } from 'lucide-react';
import { resetDestination, type RecoveryRoute } from '@/lib/recovery';

const { auth } = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { storageKey: 'studygram-recovery', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

export default function Recovery({ route }: { route: RecoveryRoute }) {
  const [step, setStep] = useState<'request'|'sent'|'checking'|'invalid'|'reset'|'updated'>(
    route.mode === 'request' ? 'request' : 'checking'
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [retryIn, setRetryIn] = useState(0);
  useEffect(() => {
    if (route.mode !== 'reset') return;
    const tokens = route.tokens;
    route.tokens = null;
    if (!tokens) { setStep('invalid'); return; }
    void (async () => {
      const verified = await auth.getUser(tokens.access_token);
      if (verified.error || !verified.data.user?.email) throw new Error();
      const session = await auth.setSession(tokens);
      if (session.error || session.data.user?.id !== verified.data.user.id) throw new Error();
      setEmail(verified.data.user.email);
      setStep('reset');
    })().catch(() => setStep('invalid'));
  }, [route]);
  useEffect(() => {
    if (!retryIn) return;
    const timer = setTimeout(() => setRetryIn(s => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [retryIn]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || retryIn) return;
    const form = e.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError('');
    try {
      if (step === 'request') {
        const result = await auth.resetPasswordForEmail(email.trim(), { redirectTo: resetDestination });
        if (result.error && result.error.status !== 404) {
          if (result.error.status === 429) setRetryIn(60);
          throw new Error();
        }
        setRetryIn(60);
        setStep('sent');
      } else if (step === 'reset') {
        const password = String(values.get('password') || '');
        if (password.length < 8 || password !== values.get('confirm')) {
          setError('Use at least 8 characters and enter the same password twice.');
          return;
        }
        const result = await auth.updateUser({ password });
        if (result.error) {
          if (result.error.status === 401 || result.error.status === 403) setStep('invalid');
          else setError('Choose a different password with letters, numbers and symbols, then try again.');
          return;
        }
        form.reset();
        setStep('updated');
        await auth.signOut({scope:'local'}).catch(() => {});
      }
    } catch {
      setError('Could not connect. Check your internet connection and try again in a minute.');
    } finally { setBusy(false); }
  }

  return <main className="min-h-dvh grid place-items-center p-5 bg-background text-foreground">
    <section className="max-w-sm w-full space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
      <div className="flex gap-2 items-center font-semibold text-primary">
        {step === 'sent' ? <MailCheck/> : <KeyRound/>} StudyGram
      </div>
      <h1 className="text-2xl font-bold">{({
        request: 'Forgot your password?', sent: 'Check your email', checking: 'Checking your link…',
        invalid: 'This link is unavailable', reset: 'Choose a new password', updated: 'Password changed',
      })[step]}</h1>
      {step === 'sent' && <p role="status">If this address has an account, a reset link is on its way. Check your spam folder too. Don’t share the link.</p>}
      {step === 'invalid' && <p role="status">It may have expired or already been used. Request a new link and open it in this browser.</p>}
      {step === 'updated' && <p role="status">Open StudyGram and sign in with your new password.</p>}
      {(step === 'request' || step === 'reset') && <form className="space-y-4" onSubmit={submit}>
        {step === 'request' ? <>
          <p className="text-sm text-muted-foreground">Enter the email you use to sign in. We’ll send a link to reset your password.</p>
          <Label htmlFor="email">Email address</Label>
          <Input id="email" autoComplete="email" type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} />
        </> : <>
          <p className="text-sm break-all">{email}</p>
          <Label htmlFor="new">New password · 8 or more characters</Label>
          <Input id="new" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128}/>
          <Label htmlFor="confirm">Repeat new password</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={128}/>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" disabled={busy || !!retryIn}>{busy ? 'Please wait…' : retryIn ? 'Try again in '+retryIn+'s' : step === 'reset' ? 'Save password' : 'Send reset link'}</Button>
      </form>}
      {(step === 'invalid' || step === 'sent') && <Button variant="secondary" disabled={!!retryIn} onClick={()=>{setError(''); setStep('request');}}>{retryIn ? 'Request again in '+retryIn+'s' : 'Request a fresh link'}</Button>}
      <a href="/auth" className="block py-2 text-sm font-semibold text-primary">Back to sign in</a>
    </section>
  </main>;
}
