import { deviceSource, playbackFeedback } from '@/lib/playbackFeedback';
import { attachmentSource } from '@/lib/attachments';
import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { useFileCache } from './useFileCache';
import { useAuth } from './useAuth';
import { toast } from 'sonner';

export interface AudioSource { conversationId: string; messageId?: string; label?: string; duration?:number }

interface AudioState {
  url: string;
  title?: string;
  channelName?: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackSpeed: number;
  source?: AudioSource;
}

interface GlobalAudioContextType {
  audioState: AudioState | null;
  audioRef: React.RefObject<HTMLAudioElement>;
  play: (url: string, title?: string, channelName?: string, startTime?: number, source?: AudioSource, rate?:number) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  seek: (time: number) => void;
  renameSource: (id: string, title: string) => void;
  setSpeed: (speed: number) => void;
  getSavedPosition: (url: string) => number;
  isCurrentAudio: (url: string) => boolean;
}

const GlobalAudioContext = createContext<GlobalAudioContextType | null>(null);


export function GlobalAudioProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [audioState, setAudioState] = useState<AudioState | null>(null);
  const saveIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { user,offlineOwner } = useAuth();
  const owner=user?.id||offlineOwner;
  const POSITION_STORAGE_KEY = `studygram-audio-positions:${owner || 'signed-out'}`;
  const { getCachedFile } = useFileCache();
  const ownedUrl = useRef<string | null>(null);
  const generation = useRef(0);
  const loading = useRef<AbortController | null>(null);
  const pendingSeek = useRef<number | null>(null);
  useEffect(() => {
    const audio=audioRef.current;
    const cancel=()=>{generation.current++;loading.current?.abort();audio?.pause();};
    cancel();
    if (audioRef.current) audioRef.current.removeAttribute('src');
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null; setAudioState(null);
    return () => { cancel(); if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current); ownedUrl.current = null; };
  }, [owner]);

  // Load saved positions from localStorage
  const getSavedPositions = useCallback((): Record<string, number> => {
    try {
      const saved = localStorage.getItem(POSITION_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  }, [POSITION_STORAGE_KEY]);

  // Save position to localStorage
  const savePosition = useCallback((url: string, time: number) => {
    try {
      const positions = getSavedPositions();
      positions[url] = time;
      // Keep only last 50 positions to prevent localStorage bloat
      const keys = Object.keys(positions);
      if (keys.length > 50) {
        delete positions[keys[0]];
      }
      localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(positions));
    } catch (error) {
      console.error('Error saving audio position:', error);
    }
  }, [getSavedPositions, POSITION_STORAGE_KEY]);

  // Get saved position for a URL
  const getSavedPosition = useCallback((url: string): number => {
    const positions = getSavedPositions();
    return positions[url] || 0;
  }, [getSavedPositions]);

  // Check if this URL is the current playing audio
  const isCurrentAudio = useCallback((url: string): boolean => {
    return audioState?.url === url;
  }, [audioState?.url]);

  const report=useCallback((local:boolean,code?:number)=>{
    toast.error(playbackFeedback(local,navigator.onLine!==false,code),{id:'audio-playback-error'});
  },[]);
  const start=useCallback(async(audio:HTMLAudioElement,ticket:number)=>{
    try { await audio.play(); }
    catch (error) {
      if (ticket!==generation.current || (error instanceof Error && error.name==='AbortError')) return;
      if (error instanceof Error && error.name==='NotAllowedError') {
        toast.error('Tap the play button to allow sound on this device. (A06)');
      } else report(deviceSource(audio.src),audio.error?.code);
    }
  },[report]);

  // Play audio (new or resume)
  const play = useCallback(async (url: string, title?: string, channelName?: string, startTime?: number, source?: AudioSource, rate?:number) => {
    const audio = audioRef.current;
    if (!audio) return;

    const ticket=++generation.current;
    loading.current?.abort();
    // Re-resolve failed or expired remote sources. Never evict the previous
    // player just because the next item has not been downloaded.
    if (audioState?.url === url && !audio.error && audio.src && (deviceSource(audio.src) || navigator.onLine!==false)) {
      if (source) setAudioState(previous => previous ? { ...previous, source, title: title || previous.title, channelName: channelName || previous.channelName } : null);
      if (startTime !== undefined) audio.currentTime = startTime;
      await start(audio,ticket);
      return;
    }

    // Save current position before switching
    if (audioState?.url) {
      savePosition(audioState.url, audio.currentTime);
    }

    const cached = await getCachedFile(url).catch(()=>null);
    if(ticket!==generation.current)return;
    if(!cached && !deviceSource(url) && navigator.onLine===false) { report(false); return; }
    const request = new AbortController();
    loading.current=request;
    let src:string;
    try {
      src=cached ? URL.createObjectURL(cached.blob) : deviceSource(url) ? url : await attachmentSource(url,{signal:request.signal});
    } catch {
      if(ticket===generation.current) report(!!cached);
      return;
    }
    if(ticket!==generation.current){if(cached)URL.revokeObjectURL(src); return;}
    loading.current=null;
    const owned=!!cached || (src!==url && src.startsWith('blob:'));
    const savedPosition = startTime ?? (audioState?.url===url ? audioState.currentTime : getSavedPosition(url));
    audio.pause();
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = owned ? src : null;
    audio.src=src;
    if (owned && /webm/i.test(cached?.blob.type || url) && typeof Audio!=='undefined'){
      // A separate, local-only element can find the end of an unindexed
      // MediaRecorder file without moving the user's playback position.
      const probe=new Audio();
      const release=()=>{clearTimeout(timeout);probe.removeAttribute('src');};
      const timeout=setTimeout(release,5000);
      const apply=()=>{
        if(ticket!==generation.current){release();return;}
        const duration=probe.duration;
        if(Number.isFinite(duration) && duration>0){
          setAudioState(prev=>prev?.url===url?{...prev,duration}:prev);
          release();
        }
      };
      probe.onloadedmetadata=()=>{if(!Number.isFinite(probe.duration))probe.currentTime=1e7;else apply();};
      probe.ondurationchange=apply;
      probe.onseeked=apply;
      probe.onerror=release;
      probe.src=ownedUrl.current!;
    }
    pendingSeek.current = savedPosition;

    setAudioState({
      url,
      title,
      channelName,
      isPlaying: false,
      currentTime: savedPosition,
      duration: source?.duration || 0,
      playbackSpeed: rate || audioState?.playbackSpeed || 1,
      source,
    });

    // Apply saved playback speed
    audio.playbackRate = rate || audioState?.playbackSpeed || 1;
    await start(audio,ticket);
  }, [audioState, getSavedPosition, savePosition, getCachedFile, report, start]);

  // Pause current audio
  const pause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    
    audio.pause();
    setAudioState(prev => prev ? { ...prev, isPlaying: false } : null);
    
    // Save position on pause
    if (audioState?.url) {
      savePosition(audioState.url, audio.currentTime);
    }
  }, [audioState?.url, savePosition]);

  // Resume current audio
  const resume = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audioState) return;
    
    void play(audioState.url,audioState.title,audioState.channelName,undefined,audioState.source,audioState.playbackSpeed);
  }, [audioState,play]);

  // Stop and clear audio
  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    
    // Save position before stopping
    if (audioState?.url) {
      savePosition(audioState.url, audio.currentTime);
    }
    
    audio.pause();
    audio.removeAttribute('src');
    generation.current++;
    loading.current?.abort();
    pendingSeek.current = null;
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    ownedUrl.current = null;
    setAudioState(null);
  }, [audioState?.url, savePosition]);

  // Seek to time
  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    
    if(!Number.isFinite(time))return;
    time=Math.max(0,Math.min(time,lengthOf(audio)||time));
    audio.currentTime = time;
    setAudioState(prev => prev ? { ...prev, currentTime: time } : null);
  }, []);

  // Set playback speed
  const setSpeed = useCallback((speed: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    
    audio.playbackRate = speed;
    setAudioState(prev => prev ? { ...prev, playbackSpeed: speed } : null);
  }, []);

  // WebM recordings can report Infinity at loadedmetadata and become finite
  // only when the last cluster arrives. A partial buffered range is not a length.
  const lengthOf=(audio:HTMLAudioElement)=>Number.isFinite(audio.duration) && audio.duration>0 ? audio.duration : 0;
  const handleDurationChange=useCallback(()=>{
    const audio=audioRef.current;
    if(!audio)return;
    const duration=lengthOf(audio);
    if(duration)setAudioState(prev=>prev && duration!==prev.duration ? {...prev,duration} : prev);
  },[]);

  // Handle time update
  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    
    setAudioState(prev => prev ? { ...prev, currentTime: audio.currentTime, duration:lengthOf(audio)||prev.duration } : null);
  }, []);

  // Handle loaded metadata
  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (pendingSeek.current !== null) {
      audio.currentTime = Math.min(pendingSeek.current, Number.isFinite(audio.duration) ? audio.duration : pendingSeek.current);
      pendingSeek.current = null;
    }
    
    handleDurationChange();
  }, [handleDurationChange]);

  // Handle audio ended
  const handleEnded = useCallback(() => {
    if (audioState?.url) {
      // Clear saved position when audio finishes
      const positions = getSavedPositions();
      delete positions[audioState.url];
      try { localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(positions)); } catch { /* Private browsing may decline position storage. */ }
    }
    const finalTime=audioRef.current?.currentTime || 0;
    setAudioState(prev => prev ? { ...prev, duration:prev.duration || finalTime, isPlaying: false, currentTime: 0 } : null);
  }, [audioState?.url, getSavedPositions, POSITION_STORAGE_KEY]);

  // Auto-save position every 5 seconds while playing
  useEffect(() => {
    if (audioState?.isPlaying && audioState?.url) {
      saveIntervalRef.current = setInterval(() => {
        const audio = audioRef.current;
        if (audio && audioState.url) {
          savePosition(audioState.url, audio.currentTime);
        }
      }, 5000);
    }

    return () => {
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }
    };
  }, [audioState?.isPlaying, audioState?.url, savePosition]);

  // Save position on page unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      const audio = audioRef.current;
      if (audio && audioState?.url) {
        savePosition(audioState.url, audio.currentTime);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [audioState?.url, savePosition]);

  return (
    <GlobalAudioContext.Provider value={{
      audioState,
      audioRef,
      play,
      pause,
      resume,
      stop,
      seek,
      renameSource: (id, title) => setAudioState(prev => prev?.source?.messageId === id ? {...prev, title} : prev),
      setSpeed,
      getSavedPosition,
      isCurrentAudio,
    }}>
      {children}
      <audio
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onDurationChange={handleDurationChange}
        onCanPlay={handleDurationChange}
        onEnded={handleEnded}
        onPlay={() => setAudioState(prev => prev ? { ...prev, isPlaying: true } : null)}
        onPause={() => setAudioState(prev => prev ? { ...prev, isPlaying: false } : null)}
        onError={event => {
          const element=event.currentTarget;
          if(!element.hasAttribute('src') || !element.error || element.error.code===1)return;
          setAudioState(prev => prev ? { ...prev, isPlaying: false } : null);
          report(deviceSource(element.src),element.error.code);
        }}
        style={{ display: 'none' }}
      />
    </GlobalAudioContext.Provider>
  );
}

export function useGlobalAudio() {
  const context = useContext(GlobalAudioContext);
  if (!context) {
    throw new Error('useGlobalAudio must be used within a GlobalAudioProvider');
  }
  return context;
}
