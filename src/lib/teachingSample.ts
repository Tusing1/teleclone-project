import { getCallPreferences } from '@/hooks/useCallPreferences';
import { hasActiveCall } from './callActivity';
import { requestMicrophoneAccess } from './microphoneCheck';
import { classroomRecorder, createRecordingMixer } from './recordingMixer';

// Only used after a tap. Keep this separate from the live call and upload paths.
export async function teachingSample(quiet: boolean, signal: AbortSignal, onStart: () => void, headphones = false) {
  const unavailable = () => signal.aborted || document.hidden || hasActiveCall();
  if (unavailable()) return;
  const mic = await requestMicrophoneAccess(navigator.mediaDevices, getCallPreferences(true, quiet, headphones));
  const stopMic = () => mic.getTracks().forEach(track => track.stop());
  signal.addEventListener('abort', stopMic, {once: true});
  let cleanup: (() => void) | undefined;
  let mixer: Awaited<ReturnType<typeof createRecordingMixer>> | undefined;
  try {
    if (unavailable()) return;
    mixer = await createRecordingMixer(mic, []);
    if (unavailable()) return;
    const recorder = classroomRecorder(mixer.stream);
    return await new Promise<Blob | undefined>((resolve, reject) => {
      const parts: Blob[] = [];
      const cancel = () => {
        if (recorder.state !== 'inactive') recorder.stop();
        resolve(undefined);
      };
      const timer = setTimeout(() => {
        stopMic();
        if (recorder.state !== 'inactive') recorder.stop();
      }, 6000);
      const timeout = setTimeout(() => reject(new Error('Sample timed out')), 8500);
      signal.addEventListener('abort', cancel, {once: true});
      recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      recorder.onerror = () => reject(new Error('Sample failed'));
      recorder.onstop = () => {
        if (unavailable()) resolve(undefined);
        else if (parts.length) resolve(new Blob(parts, {type: recorder.mimeType || 'audio/webm'}));
        else reject(new Error('Empty sample'));
      };
      cleanup = () => {
        clearTimeout(timer);
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        if (recorder.state !== 'inactive') recorder.stop();
      };
      recorder.start(1000);
      onStart();
    });
  } finally {
    signal.removeEventListener('abort', stopMic);
    stopMic();
    cleanup?.();
    mixer?.dispose();
  }
}
