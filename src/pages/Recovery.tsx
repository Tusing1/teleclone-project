import { useEffect, useState, type FormEvent } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound, MailCheck } from 'lucide-react';
import { StudyArt } from '@/components/StudyArt';
import { recoveryKey, recoveryStorage, resetDestination, validRecoveryCode, verifierKey, type RecoveryRoute } from '@/lib/recovery';

const storage=recoveryStorage({
  getItem:key=>window.localStorage.getItem(key),
  setItem:(key,value)=>window.localStorage.setItem(key,value),
  removeItem:key=>window.localStorage.removeItem(key),
});
const { auth } = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { storageKey: recoveryKey, storage, flowType:'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
});

export default function Recovery({ route }: { route: RecoveryRoute }) {
  const codesHere = ['studdybuddyapp.com','www.studdybuddyapp.com'].includes(location.hostname);
  const method = new URLSearchParams(location.search).get('method');
  const [step, setStep] = useState<'request'|'sent'|'checking'|'invalid'|'reset'|'updated'|'continue'|'transfer'|'otp'|'requestCode'>(
    route.mode !== 'request' ? 'checking' :
      method==='code' ? 'otp' : codesHere && method!=='link' ? 'requestCode' : 'request'
  );
  const [codeEnabled,setCodeEnabled]=useState(false);
  useEffect(()=>{
    if (!codesHere) return;
    const abort = new AbortController();
    let closed = false;
    const timeout = window.setTimeout(()=>abort.abort(),4000);
    void fetch('/api/request-code',{credentials:'omit',cache:'no-store',signal:abort.signal,redirect:'error'})
      .then(response=>response.status===204).catch(()=>false).then(available=>{
        clearTimeout(timeout);
        if(closed)return;
        setCodeEnabled(available);
        if(!available)setStep(current=>current==='requestCode'?'request':current);
      });
    return ()=>{closed=true;clearTimeout(timeout);abort.abort()};
  },[codesHere]);
  const [pendingCode,setPendingCode]=useState('');
  const [reveal,setReveal]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [retryIn, setRetryIn] = useState(0);
  useEffect(() => {
    if (route.mode !== 'reset') return;
    if(route.code){
      setPendingCode(route.code);
      route.code=null;
      setStep(storage.getItem(verifierKey)?'continue':'transfer');
      return;
    }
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

  const [codeWait,setCodeWait]=useState(0);
  useEffect(()=>{
    if (!codeWait) return;
    const timer=window.setTimeout(()=>setCodeWait(n=>Math.max(0,n-1)),1000);
    return ()=>clearTimeout(timer);
  },[codeWait]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || (step==='request' && retryIn) || (step==='requestCode' && codeWait)) return;
    const form = e.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError('');
    try {
      if (step==='otp' || step==='requestCode') {
        if(!navigator.onLine){setError('Connect to the internet to finish the reset.');return;}
        const address=email.trim().toLowerCase();
        if(step==='requestCode'){
          if(!codeEnabled)return;
          const abort=new AbortController();
          const timeout=window.setTimeout(()=>abort.abort(),12000);
          const response=await fetch('/api/request-code',{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
            headers:{'Content-Type':'application/json'},body:JSON.stringify({email:address}),signal:abort.signal})
            .catch(()=>null).finally(()=>clearTimeout(timeout));
          if(response?.status===429){
            setCodeWait(60);
            setError('The code request limit has been reached. Use a reset link now or try again later.');
            return;
          }
          if(response?.status!==202){setError('We couldn’t confirm delivery. Check your inbox or use a reset link.');return;}
          setEmail(address);
          setCodeWait(60);
          setStep('otp');
          return;
        }
        const token=String(values.get('otp')||'').trim();
        if(!/^[0-9]{6,10}$/.test(token)){setError('Enter the digits from the newest email.');return;}
        const result=await auth.verifyOtp({email:address,token,type:'recovery'});
        if(result.error || !result.data.session || result.data.user?.email?.toLowerCase()!==address){
          await auth.signOut({scope:'local'}).catch(()=>{});
          setError(result.error?.status===429?'Wait a minute before trying again.':'Check the email address and newest code. The code may have expired.');
          return;
        }
        setEmail(address);
        setStep('reset');
      } else if (step==='continue' || step==='sent') {
        const code=step==='continue'?pendingCode:String(values.get('code')||'').trim();
        if(!validRecoveryCode(code) || !storage.getItem(verifierKey)){
          setError('Use the code from the email page in the browser where you requested the reset.');
          return;
        }
        if(!navigator.onLine){setError('Connect to the internet to finish the reset.');return;}
        const result=await auth.exchangeCodeForSession(code);
        setPendingCode('');
        if(result.error || !('redirectType' in result.data) || result.data.redirectType!=='PASSWORD_RECOVERY' || !result.data.user?.email || !result.data.session){
          await auth.signOut({scope:'local'}).catch(()=>{});
          setStep('invalid');
          return;
        }
        setEmail(result.data.user.email);
        setStep('reset');
      } else if (step === 'request') {
        if (!globalThis.crypto?.subtle) {setError('Open this page in a secure browser.');return;}
        try {
          window.localStorage.setItem(recoveryKey+'-check','1');
          window.localStorage.removeItem(recoveryKey+'-check');
        } catch {setError('Allow site storage in your browser before requesting a reset.');return;}
        const result = await auth.resetPasswordForEmail(email.trim(), { redirectTo: resetDestination });
        if (result.error && result.error.status !== 404) {
          if (result.error.status === 429) {setRetryIn(60);setError('Too many requests. Wait a minute before trying again.');return;}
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
      {(step==='requestCode'||step==='otp'||step==='request')&&<StudyArt scene="requests" className="w-32"/>}
      <h1 className="text-2xl font-bold">{({
        otp:'Enter your email code', requestCode:'Get an email code', request: 'Forgot your password?', sent: 'Check your email', checking: 'Checking your link…',
        continue: 'Finish your reset', transfer:'Return to your first browser',
        invalid: 'This link is unavailable', reset: 'Choose a new password', updated: 'Password changed',
      })[step]}</h1>
      {(step==='otp'||step==='requestCode') && <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-muted-foreground">{step==='otp'?'Enter the code from the newest StudyGram email. Check Spam if it’s missing. Never share it, even with support.':'If this address has an account, we’ll email a one-time code. Keep this page open.'}</p>
        <Label htmlFor="email">Email address</Label>
        <Input id="email" autoComplete="email" type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/>
        {step==='otp' && <><Label htmlFor="otp">One-time code</Label>
          <Input id="otp" name="otp" className="font-mono text-lg tracking-widest" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" minLength={6} maxLength={10} required/></>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" disabled={busy || (step==='requestCode' && (!codeEnabled||!!codeWait))}>{busy?'Please wait…':step==='otp'?'Verify code':!codeEnabled?'Checking availability…':codeWait?'Try again in '+codeWait+'s':'Send email code'}</Button>
        <Button className="w-full" type="button" variant="secondary" disabled={busy} onClick={()=>{setError('');setStep('request');}}>Use a reset link instead</Button>
        {step==='requestCode'
          ? <Button type="button" className="w-full" variant="ghost" disabled={busy} onClick={()=>{setError('');setStep('otp')}}>I already have a code</Button>
          : codeEnabled && <Button type="button" className="w-full" variant="ghost" disabled={busy||!!codeWait} onClick={()=>{setError('');setStep('requestCode')}}>{codeWait?'Request a new code in '+codeWait+'s':'Request a new code'}</Button>}
      </form>}
      {step === 'sent' && <div className="space-y-4">
        <p role="status">If this address has an account, a reset link is on its way. Check Spam too. Open the newest link in this browser. Keep this tab open if you read mail elsewhere.</p>
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Opened the link on another device?</summary>
          <form className="space-y-3 pt-3" onSubmit={submit}>
            <Label htmlFor="code">Reset code from the StudyGram page</Label>
            <Input id="code" type="password" name="code" autoComplete="off" maxLength={512} required/>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button disabled={busy} className="w-full">Continue</Button>
          </form>
        </details>
      </div>}
      {step==='continue' && <form onSubmit={submit} className="space-y-4">
        <p>Continue only if you requested a password reset. You’ll choose your password on the next screen.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" disabled={busy}>{busy?'Checking…':'Continue to password reset'}</Button>
      </form>}
      {step==='transfer' && <div className="space-y-4">
        <p>This link was opened in a different browser. In the original StudyGram tab, choose “Opened the link on another device?” and enter the code below.</p>
        <p className="text-sm font-medium">Never share the code with anyone, including support. Only use it if you started the reset yourself.</p>
        <Button variant="secondary" onClick={()=>setReveal(!reveal)}>{reveal?'Hide code':'Show reset code'}</Button>
        {reveal && <p className="rounded-lg bg-secondary p-3 break-all font-mono select-all">{pendingCode}</p>}
      </div>}
      {step === 'invalid' && <p role="status">{route.mode==='reset' && route.expired?'This link expired or was already used.':'The link is incomplete, expired or already used.'} Request a fresh link and use it once in the same browser.</p>}
      {step === 'updated' && <p role="status">Open StudyGram and sign in with your new password.</p>}
      {(step === 'request' || step === 'reset') && <form className="space-y-4" onSubmit={submit}>
        {step === 'request' ? <>
          <p className="text-sm text-muted-foreground">We’ll send a reset link. Open it in this browser. Requesting a new link can replace a previous code.</p>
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
        <Button className="w-full" disabled={busy || (step==='request' && !!retryIn)}>{busy ? 'Please wait…' : step==='request' && retryIn ? 'Try again in '+retryIn+'s' : step === 'reset' ? 'Save password' : 'Send reset link'}</Button>
      </form>}
      {(step === 'invalid' || step === 'sent' || step==='transfer') && <Button variant="secondary" disabled={!!retryIn} onClick={()=>{setError(''); setPendingCode(''); setReveal(false); setStep('request');}}>{retryIn ? 'Request again in '+retryIn+'s' : 'Request a fresh link'}</Button>}
      {step==='request' && codeEnabled && <Button className="w-full" variant="secondary" disabled={busy} onClick={()=>{setError('');setStep('requestCode');}}>Use an email code instead</Button>}
      {(step==='request'||step==='invalid'||step==='sent') && codesHere && <Button className="w-full" variant="ghost" disabled={busy} onClick={()=>{setError('');setStep('otp');}}>I already have a code</Button>}
      <a href="/auth" className="block py-2 text-sm font-semibold text-primary">Back to sign in</a>
    </section>
  </main>;
}
