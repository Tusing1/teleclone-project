import { useEffect, useRef } from 'react';
import { useGlobalAudio } from '@/hooks/useGlobalAudio';
import { device } from '@/lib/android';
import { hasActiveCall, subscribeCallActivity } from '@/lib/callActivity';
import { toast } from 'sonner';

export function AndroidPlayer() {
  const player = useGlobalAudio();
  const current = useRef(player);
  const ownsPlayback = useRef(false);
  current.current = player;
  const {audioState: state, audioRef} = player;
  useEffect(() => {
    const listener = device.addListener('player', ({action,position}) => {
      const p = current.current;
      if (!p.audioState) return;
      switch (action) {
        case 'play': if (!hasActiveCall()) p.resume(); break;
        case 'pause': p.pause(); break;
        case 'stop': p.stop(); break;
        case 'seek': case 'forward': case 'back': {
          const time = action === 'seek' ? position/1000 : p.audioState.currentTime + (action === 'back' ? -15 : 15);
          p.seek(Math.max(0,Math.min(p.audioState.duration || time,time)));
        }
      }
    });
    const unsubscribe = subscribeCallActivity(() => {
      if (hasActiveCall() && current.current.audioState?.isPlaying) current.current.pause();
    });
    return () => {
      unsubscribe();
      void listener.then(h=>h.remove());
      if (ownsPlayback.current) void device.playback({stop:true}).catch(()=>{});
      ownsPlayback.current = false;
    };
  },[]);
  useEffect(() => {
    const audio = audioRef.current;
    const sync = () => {
      const state = current.current.audioState;
      if (!state || audio?.ended) {
        if (ownsPlayback.current) void device.playback({stop:true}).catch(()=>{});
        ownsPlayback.current = false;
        return;
      }
      if (hasActiveCall() && state.isPlaying) { current.current.pause(); return; }
      if (!state.isPlaying && !ownsPlayback.current) return;
      ownsPlayback.current = true;
      void device.playback({playing:state.isPlaying, title:state.title?.slice(0,100) || 'StudyGram audio',
        position:Math.round((audio?.currentTime || 0)*1000), speed:state.playbackSpeed || 1,
        duration:Number.isFinite(state.duration) ? Math.round(state.duration*1000) : 0})
        .catch(()=>{if (state.isPlaying) toast('Keep StudyGram open to play this audio.');});
    };
    sync();
    audio?.addEventListener('seeked',sync);
    audio?.addEventListener('ended',sync);
    return () => {
      audio?.removeEventListener('seeked',sync);
      audio?.removeEventListener('ended',sync);
    };
  },[state?.url,state?.duration,state?.isPlaying,state?.playbackSpeed,state?.title,audioRef]);
  return null;
}
