import { useEffect, useRef, useState } from 'react';

export function RemoteAudioPlayer({ stream, muted = false }: { stream: MediaStream; muted?: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    let disposed = false;
    audio.srcObject = stream;
    const play = () => { void audio.play().then(() => { if (!disposed) setBlocked(false); }).catch(() => { if (!disposed) setBlocked(true); }); };
    const resume = () => {
      if (!disposed && !document.hidden && audio.paused && stream.active) play();
    };
    play();
    window.addEventListener('click', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    stream.addEventListener('addtrack', play);
    return () => {
      disposed = true;
      window.removeEventListener('click', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
      stream.removeEventListener('addtrack', play);
      audio.pause();
      audio.srcObject = null;
    };
  }, [stream]);
  return <><audio ref={audioRef} autoPlay playsInline muted={muted} className="hidden" />{blocked && !muted && <button className="rounded-full bg-primary px-3 py-2 text-xs text-primary-foreground" onClick={() => { void audioRef.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true)); }}>Tap to hear call</button>}</>;
}
