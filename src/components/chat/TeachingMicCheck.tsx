import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { hasActiveCall, subscribeCallActivity } from '@/lib/callActivity';
import { teachingSample } from '@/lib/teachingSample';

const modes = ['Standard', 'Quiet room', 'Headphones'];

export function TeachingMicCheck() {
  const session = useRef<AbortController | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const urls = useRef(new Map<number, string>());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  function stopPlayback() {
    player.current?.pause();
    player.current?.removeAttribute('src');
    player.current?.load();
  }
  function clear() {
    session.current?.abort();
    session.current = null;
    stopPlayback();
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current.clear();
    setBusy(false);
    setStatus('');
  }
  useLayoutEffect(() => {
    const interrupt = () => { if (document.hidden || hasActiveCall()) clear(); };
    const unsubscribe = subscribeCallActivity(interrupt);
    document.addEventListener('visibilitychange', interrupt);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', interrupt);
      clear();
    };
  }, []);

  async function sample(index: number) {
    if (session.current || hasActiveCall() || document.hidden) return;
    stopPlayback();
    const controller = new AbortController();
    session.current = controller;
    setBusy(true);
    setStatus('Waiting for microphone access…');
    try {
      const blob = await teachingSample(index !== 0, controller.signal, () =>
        setStatus('Recording ' + modes[index] + ' for six seconds. Speak now.'), index === 2);
      if (!blob || controller.signal.aborted) return;
      const previous = urls.current.get(index);
      if (previous) URL.revokeObjectURL(previous);
      urls.current.set(index, URL.createObjectURL(blob));
      setStatus(modes[index] + ' is ready. Listen for rough or fading speech.');
    } catch {
      if (!controller.signal.aborted) setStatus('Could not record. Check microphone permission and try again.');
    } finally {
      if (session.current === controller) {
        session.current = null;
        setBusy(false);
      }
    }
  }
  function play(index: number) {
    const url = urls.current.get(index);
    if (!url || !player.current || session.current || hasActiveCall() || document.hidden) return;
    player.current.src = url;
    void player.current.play().catch(error => {
      if (error.name !== 'AbortError') setStatus('Could not play this sample.');
    });
  }
  return <section className="rounded-2xl border bg-card p-4 space-y-3">
    <h3 className="font-semibold">Compare your teaching mic</h3>
    <p className="text-xs text-muted-foreground">Say the same phrase for six seconds. Samples stay on this phone and clear when you leave.</p>
    {modes.map((name, index) => <div key={name} className="flex items-center gap-2 flex-wrap">
      <span className="flex-1 font-medium">{name}</span>
      <Button size="sm" disabled={busy} aria-label={'Record ' + name} onClick={() => sample(index)}>Record</Button>
      <Button size="sm" variant="secondary" disabled={busy || !urls.current.has(index)} aria-label={'Play ' + name} onClick={() => play(index)}>Play</Button>
    </div>)}
    <audio ref={player} />
    <p role="status" className="text-xs text-muted-foreground">{status || 'This won’t change your call settings.'}</p>
    {(busy || urls.current.size > 0) && <Button size="sm" variant="outline" onClick={clear}>{busy ? 'Cancel and clear' : 'Clear samples'}</Button>}
  </section>;
}
