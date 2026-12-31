export function classroomRecorder(stream: MediaStream) {
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm'].find(type => MediaRecorder.isTypeSupported?.(type));
  return mimeType ? new MediaRecorder(stream, {mimeType, audioBitsPerSecond: 128000}) : new MediaRecorder(stream);
}

// Mix all audible participants into one recording without playing the local mic back.
export async function createRecordingMixer(local: MediaStream, remotes: MediaStream[]) {
  const context = new AudioContext();
  const destination = context.createMediaStreamDestination();
  // One speech mix. Avoid wasting encoder bandwidth duplicating mono input.
  try { destination.channelCount = 1; } catch { /* Fixed stereo output on older devices. */ }
  // Reduce handling rumble on the recorder's own input only. Keep the live
  // microphone and every peer track untouched. Leave room for simultaneous speech.
  const micTracks=new Set(local.getAudioTracks());
  const filter=context.createBiquadFilter();
  filter.type='highpass';
  filter.frequency.value=80;
  filter.Q.value=-3;
  const peaks=context.createDynamicsCompressor();
  peaks.threshold.value=-5;
  peaks.knee.value=3;
  peaks.ratio.value=6;
  peaks.attack.value=.003;
  peaks.release.value=.11;
  const trim=context.createGain();
  trim.gain.value=.85;
  filter.connect(peaks);
  peaks.connect(trim);
  trim.connect(destination);
  const sources = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    sources.forEach(source => source.disconnect());
    sources.clear();
    filter.disconnect(); peaks.disconnect(); trim.disconnect();
    destination.stream.getTracks().forEach(track => track.stop());
    void context.close().catch(() => {});
  };
  const update = (streams: MediaStream[]) => {
    if (disposed) return;
    const tracks = new Set(streams.flatMap(stream => stream.getAudioTracks()).filter(track => track.readyState === 'live'));
    sources.forEach((source, track) => { if (!tracks.has(track)) { source.disconnect(); sources.delete(track); } });
    tracks.forEach(track => {
      if (!sources.has(track)) {
        const source = context.createMediaStreamSource(new MediaStream([track]));
        source.connect(micTracks.has(track)?filter:peaks); sources.set(track, source);
      }
    });
  };
  try {
    update([local, ...remotes]);
    await context.resume();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    stream: destination.stream,
    update,
    dispose,
  };
}
