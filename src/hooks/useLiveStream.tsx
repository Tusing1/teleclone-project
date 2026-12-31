import {ios} from '@/lib/android';
import {systemCommand,type AppleCommand} from '@/lib/appleCalls';
import {recoverPeer} from '@/lib/callRecovery';
import {StudyRoom} from '@/lib/studyRoom';
import { uploadAttachment } from '@/lib/attachments';
import type { Tables } from '@/integrations/supabase/types';
import { createRecordingMixer } from '@/lib/recordingMixer';
import { getSavedMessages } from '@/lib/savedMessages';
import { requestMicrophoneAccess } from '@/lib/microphoneCheck';
import { getCallPreferences, updateCallPreference } from './useCallPreferences';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import type { CallParticipant } from './useCalls';
import { toast } from 'sonner';
import { getTurnCredentials, FALLBACK_ICE_SERVERS } from '@/lib/webrtc';

export interface LiveStream {
  id: string;
  conversation_id: string;
  started_by: string;
  started_at: string;
  ended_at: string | null;
  call_type: 'voice' | 'video';
  is_active: boolean;
  is_recording: boolean;
  recording_title: string | null;
  recording_url: string | null;
  recorded_by: string | null;
  livestream_title: string | null;
}

export function useLiveStream(conversationId: string | null, direct = false) {
  const { user } = useAuth();
  const uid = user?.id;
  const [activeStream, setActiveStream] = useState<LiveStream | null>(null);
  const roomId = activeStream?.id;
  const [participants, setParticipants] = useState<CallParticipant[]>([]);
  const [isInStream, setIsInStream] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const peerConnections = useRef<Map<string, RTCPeerConnection>>(new Map());
  const [isRecording, setIsRecording] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [noiseSuppression, setNoiseSuppression] = useState(getCallPreferences().noiseSuppression);
  const [isMuted, setIsMuted] = useState(true); // Non-admins start muted
  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const recordedChunks = useRef<Blob[]>([]);
  const recordingMixer = useRef<Awaited<ReturnType<typeof createRecordingMixer>> | null>(null);
  useEffect(() => {
    if (localStream) recordingMixer.current?.update([localStream, ...remoteStreams.values()]);
  }, [localStream, remoteStreams]);
  const signalingChannel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const appleCall=useRef<{owner:string;event:string}|null>(null);
  const joinedCallId = useRef<string | null>(null);
  const busy = useRef(false);
  const starting = useRef(false);
  const sessionGeneration = useRef(0);
  const activeFetchId = useRef(0);
  const rosterFetch = useRef(0);
  const stopRecordingRef = useRef<() => Promise<void>>();
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');

  const [studyRoom]=useState(()=>new StudyRoom());
  const recovery=useRef(new Map<string,()=>void>());
  const cleanup = useCallback(() => {
    sessionGeneration.current++;
    const system=appleCall.current;
    appleCall.current=null;
    if(system)void systemCommand(system.owner,system.event,'finish');
    rosterFetch.current++;
    joinedCallId.current = null;
    busy.current = false;
    setIsInStream(false); setConnectionStatus('disconnected');
    recovery.current.forEach(stop=>stop());recovery.current.clear();
    studyRoom.end();
    peerConnections.current.forEach(pc => pc.close());
    peerConnections.current.clear();
    setRemoteStreams(new Map());
    localStreamRef.current?.getTracks().forEach(track => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    if (signalingChannel.current) {
      supabase.removeChannel(signalingChannel.current);
      signalingChannel.current = null;
    }
  }, [studyRoom]);

  // Fetch participants
  const fetchParticipants = useCallback(async (callId: string) => {
    const request = ++rosterFetch.current;
    const current = () => request === rosterFetch.current && (!joinedCallId.current || joinedCallId.current === callId);
    const { data: participantsData } = await supabase
      .from('call_participants')
      .select('*')
      .eq('call_id', callId)
      .is('left_at', null);

    if (participantsData && current()) {
      const userIds = participantsData.map(p => p.user_id);
      const { data: profiles } = await supabase
        .from('study_directory')
        .select('user_id, username, full_name, avatar_url')
        .in('user_id', userIds);

      if (!current()) return;
      const participantsWithProfiles = participantsData.map(p => ({
        ...p,
        profile: profiles?.find(pr => pr.user_id === p.user_id)
      })) as CallParticipant[];

      setParticipants(participantsWithProfiles);

      if (uid) {
        const currentParticipant = participantsData.find(p => p.user_id === uid);
        // Joining, explicit departure and confirmed server events own the session.
        // A roster snapshot from before joining must never unmount call audio.
        if (currentParticipant) {
          setHandRaised(currentParticipant.hand_raised || false);
          setIsMuted(localStreamRef.current ? !localStreamRef.current.getAudioTracks()[0]?.enabled : currentParticipant.is_muted);
          setNoiseSuppression(currentParticipant.noise_suppression ?? true);
        }
      }
    }
  }, [uid]);

  // Fetch active stream
  const fetchActiveStream = useCallback(async () => {
    if (!conversationId) return;
    const fetchId = ++activeFetchId.current;
    const requestedGeneration = sessionGeneration.current;

    const { data, error } = await supabase
      .from('calls')
      .select('*')
      .eq('conversation_id', conversationId)
      .eq('is_active', true)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (fetchId !== activeFetchId.current || requestedGeneration !== sessionGeneration.current) return;
    if (error) {
      console.error('Error fetching active stream:', error);
      return; // A transient fetch failure must not hide a working local call.
    }

    // Never swap a joined room for a newer room without a fresh user gesture.
    if (data && joinedCallId.current && data.id !== joinedCallId.current) {
      if (mediaRecorder.current?.state === 'recording') void stopRecordingRef.current?.().catch(() => toast.error('Recording could not finish saving.'));
      cleanup();
    }
    if (data) {
      setActiveStream(data as LiveStream);
      setIsRecording(data.is_recording);
      await fetchParticipants(data.id);
      return;
    }

    if (joinedCallId.current) {
      if (mediaRecorder.current?.state === 'recording') void stopRecordingRef.current?.().catch(() => toast.error('Recording could not finish saving.'));
      cleanup();
    }
    setActiveStream(null); setParticipants([]); setIsRecording(false);
  }, [conversationId, fetchParticipants, cleanup]);

  // Store cached TURN config
  const turnConfigRef = useRef<RTCConfiguration | null>(null);

  const getOrCreatePC = useCallback(async (remoteUserId: string, stream: MediaStream, callId: string) => {
    if (peerConnections.current.has(remoteUserId)) {
      return peerConnections.current.get(remoteUserId)!;
    }

    // Fetch TURN credentials if not cached
    if (!turnConfigRef.current) {
      turnConfigRef.current = await getTurnCredentials();
    }

    if (peerConnections.current.has(remoteUserId)) return peerConnections.current.get(remoteUserId)!;
    if(joinedCallId.current!==callId)throw Error('Call already ended.');
    console.log(`📡 Creating PeerConnection for user: ${remoteUserId} with dynamic TURN`);
    const pc = new RTCPeerConnection(turnConfigRef.current);
    peerConnections.current.set(remoteUserId, pc);

    // Add local tracks
    stream.getTracks().forEach(track => {
      pc.addTrack(track, stream);
    });

    // Handle remote track
    pc.ontrack = (event) => {
      console.log(`🎵 Remote track received from ${remoteUserId}:`, event.track.kind);
      const remoteStream = event.streams[0] || new MediaStream([event.track]);
      setRemoteStreams(prev => {
        const newMap = new Map(prev);
        newMap.set(remoteUserId, remoteStream);
        return newMap;
      });
    };

    // Handle ICE candidates
    pc.onicecandidate = async (event) => {
      if (event.candidate && user && current()) {
        console.log(`📡 Sending ICE Candidate to ${remoteUserId}`);
        await supabase.from('call_signals').insert({
          call_id: callId,
          from_user: user.id,
          to_user: remoteUserId,
          signal_type: 'ice-candidate',
          signal_data: { ...event.candidate.toJSON() }
        });
      }
    };

    const generation=sessionGeneration.current;
    const current=()=>joinedCallId.current===callId&&generation===sessionGeneration.current&&peerConnections.current.get(remoteUserId)===pc;
    studyRoom.attach(pc,remoteUserId);
    const stop=recoverPeer(pc,{
      monitorAudio:direct,current,first:!!user&&user.id<remoteUserId,
      configuration:()=>getTurnCredentials(true),
      offer:async offer=>{
        if(!user||!current())return;
        const {error}=await supabase.from('call_signals').insert({
          call_id:callId,from_user:user.id,to_user:remoteUserId,signal_type:'offer',
          signal_data:{type:offer.type,sdp:offer.sdp}
        });
        if(error)throw error;
      },
      status:state=>{
        if(!current())return;
        if(state==='connected'&&Array.from(peerConnections.current.values()).some(other=>other!==pc&&['failed','disconnected'].includes(other.connectionState)))return;
        setConnectionStatus(state);
        if(state==='disconnected')toast.error('Could not reconnect. Leave and rejoin the session.',{id:'call-retry'});
      }
    });
    recovery.current.set(remoteUserId,stop);

    return pc;
  }, [user,studyRoom,direct]);

  // Toggle mute
  const toggleMute = useCallback(async () => {
    if (!uid || !roomId || !localStream) throw new Error('Rejoin the session to reconnect your microphone.');

    const audioTrack = localStream.getAudioTracks()[0];
    if (!audioTrack || audioTrack.readyState === 'ended') throw new Error('Your microphone disconnected. Leave and rejoin the session.');
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      const newMutedState = !audioTrack.enabled;
      setIsMuted(newMutedState);

      const { error } = await Promise.resolve(supabase
        .from('call_participants')
        .update({ is_muted: newMutedState })
        .eq('call_id', roomId)
        .eq('user_id', uid)).catch(() => ({ error: true }));

      if (error) {
        audioTrack.enabled = false;
        setIsMuted(true);
        throw new Error('Your microphone is off. Its status could not sync. Please try again.');
      }
      setIsMuted(!audioTrack.enabled);
    }
  }, [uid,roomId,localStream]);

  useEffect(()=>{
    if(!ios || !direct || !uid || !conversationId)return;
    const handle=(event:Event)=>{
      const cmd=(event as CustomEvent<AppleCommand>).detail;
      if(cmd.owner!==uid || cmd.chat!==conversationId || cmd.event!==appleCall.current?.event)return;
      if(cmd.action==='cancel'||cmd.action==='end'){
        cleanup();
        void supabase.from('call_participants').update({left_at:new Date().toISOString()})
          .eq('call_id',cmd.event).eq('user_id',uid).then(()=>{});
        return;
      }
      const track=localStreamRef.current?.getAudioTracks()[0];
      const mute=cmd.action!=='unmute';
      if(!track || track.readyState!=='live'){
        void systemCommand(uid,cmd.event,'muted',false);return;
      }
      const done=(ok:boolean)=>{if(cmd.action!=='interrupt')void systemCommand(uid,cmd.event,'muted',ok);};
      if(track.enabled===mute)void toggleMute().then(()=>done(true)).catch(()=>done(false));
      else done(true);
    };
    window.addEventListener('studygram-apple-control',handle);
    return ()=>window.removeEventListener('studygram-apple-control',handle);
  },[conversationId,direct,uid,toggleMute,cleanup]);

  // Listen for participant updates (e.g. being unmuted by admin)
  useEffect(() => {
    if (!activeStream?.id || !user?.id || !localStream) return;

    const channel = supabase
      .channel(`participant-updates-${user.id}-${activeStream.id}-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'call_participants',
          filter: `call_id=eq.${activeStream.id}`
        },
        payload => {
          const newParticipant = payload.new;
          // Only care about updates to OUR record
          if (newParticipant.user_id !== user.id) return;

          if (newParticipant.left_at) { cleanup(); toast.info('You left the session.'); return; }
          console.log('🔔 Received participant update for self:', newParticipant);

          // Sync mute state
          const audioTrack = localStream.getAudioTracks()[0];
          if (audioTrack) {
            const shouldBeMuted = newParticipant.is_muted;
            // Note: audioTrack.enabled = true means UNMUTED
            if (audioTrack.enabled === shouldBeMuted) {
              console.log('🔄 Syncing mute state to:', shouldBeMuted);
              // A host can silence audio, but must never remotely switch on a microphone.
              if (shouldBeMuted) {
                audioTrack.enabled = false;
                setIsMuted(true);
                toast.info('You have been muted by the host');
              } else {
                // Keep the shared mic indicator honest until the member explicitly accepts.
                void supabase.from('call_participants').update({ is_muted: true }).eq('call_id', activeStream.id).eq('user_id', user.id).then(({ error }) => {
                  if (error) { toast.error('Microphone is still off, but its status could not sync.'); return; }
                  toast.info('The host invited you to speak', {
                    duration: 15000,
                    description: 'Your microphone stays off until you accept.',
                    action: { label: 'Unmute', onClick: () => {
                      if (!audioTrack.enabled && audioTrack.readyState !== 'ended') void toggleMute().catch(error => toast.error(error instanceof Error ? error.message : 'Could not unmute.'));
                    } },
                  });
                });
              }
            }
          }

          // Sync hand raise state
          if (newParticipant.hand_raised !== handRaised) {
            setHandRaised(newParticipant.hand_raised);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeStream?.id, user?.id, localStream, handRaised, cleanup, toggleMute]);

  // Start a new live stream
  const startStream = async (title: string = 'Live Stream'): Promise<string | null> => {
    if (!user || !conversationId) {
      console.log('Cannot start stream: missing user or conversationId');
      return null;
    }

    if (starting.current || busy.current || joinedCallId.current) return null;
    starting.current = true;
    const startingGeneration = sessionGeneration.current;
    let preparedStream: MediaStream | undefined;
    try {
    const { data: permission } = await supabase.from('conversation_participants').select('role').eq('conversation_id', conversationId).eq('user_id', user.id).maybeSingle();
    if (!permission || (!direct && !['admin', 'owner'].includes(permission.role))) throw new Error('Only admins can start a session.');
    // If a stream is already active for this channel, just join it.
    const { data: existing, error: existingError } = await supabase
      .from('calls')
      .select('*')
      .eq('conversation_id', conversationId)
      .eq('is_active', true)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (startingGeneration !== sessionGeneration.current) throw new Error('Starting the call was cancelled.');
    if (existingError) throw existingError;
    if (existing) {
      console.log('Stream already active, joining instead of creating:', existing.id);
      await joinStream(existing.id, true);
      return existing.id;
    }

    // Ask for the microphone before announcing a call to the conversation.
    preparedStream = await requestMicrophoneAccess(navigator.mediaDevices, getCallPreferences());
    if (startingGeneration !== sessionGeneration.current) throw new Error('Starting the call was cancelled.');
    console.log('Starting live stream...', { conversationId, title });

    const { data, error } = await supabase
      .from('calls')
      .insert({
        conversation_id: conversationId,
        started_by: user.id,
        call_type: 'voice',
        livestream_title: title
      })
      .select()
      .single();

    if (error) {
      console.error('Error starting stream:', error);
      throw error;
    }

    console.log('Stream created:', data);

    // Join the stream immediately
    try {
      if (startingGeneration !== sessionGeneration.current) throw new Error('Starting the call was cancelled.');
      await joinStream(data.id, false, preparedStream);
    }
    catch (error) { await supabase.from('calls').update({ is_active: false, ended_at: new Date().toISOString() }).eq('id', data.id).eq('started_by', user.id); throw error; }
    // Send a system message to notify channel members
    if (!direct) try {
      const { error: noticeError } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: user.id,
          id: data.id, // Tie this notice to the exact call, even when a title is reused.
          content: `🔴 Live Stream Started: "${title}"`,
          message_type: 'text'
        });
      if (noticeError) throw noticeError;
    } catch {
      toast.warning('Session started, but the announcement could not be posted. Members can join from the header.');
    }

    void supabase.functions.invoke('send-push-notification', { body: { call_id: data.id } }).then(({ error }) => { if (error) console.warn('Call push could not be delivered'); });
    return data.id;
    } catch (error) {
      preparedStream?.getTracks().forEach(track => track.stop());
      throw error;
    } finally { starting.current = false; }
  };

  // Joining is an explicit local session, not inferred from a stale database row.
  const joinStream = async (callId: string, startMuted = true, preparedStream?: MediaStream, appleAnswer = false) => {
    if (!user || !conversationId) throw new Error('Sign in before joining.');
    if (busy.current || (joinedCallId.current === callId && localStreamRef.current)) { preparedStream?.getTracks().forEach(track => track.stop()); return; }
    busy.current = true;
    const generation = sessionGeneration.current;
    const assertCurrent = () => { if (generation !== sessionGeneration.current) throw new Error('Joining was cancelled.'); };
    setConnectionStatus('connecting');
    try {
      const { data: call, error: callError } = await supabase.from('calls').select('*').eq('id', callId).eq('conversation_id', conversationId).eq('is_active', true).single();
      if (callError || !call) throw new Error('This session has ended. Refresh the channel.');
      const { data: member, error: memberError } = await supabase.from('conversation_participants').select('role').eq('conversation_id', conversationId).eq('user_id', user.id).single();
      assertCurrent();
      if (memberError || !member) throw new Error('Join this channel before joining its call.');
      if(appleAnswer){
        if(!ios || !direct || call.started_by===user.id || call.call_type!=='voice' || Date.now()-Date.parse(call.started_at)>45000)
          throw Error('Call unavailable.');
        appleCall.current={owner:user.id,event:callId};
        if(!await systemCommand(user.id,callId,'permit'))throw Error('The call ended before you joined.');
        assertCurrent();
      }
      const muted = !direct && (startMuted || !['owner', 'admin'].includes(member.role));
      const stream = preparedStream || await requestMicrophoneAccess(navigator.mediaDevices, getCallPreferences());
      if (generation !== sessionGeneration.current) { stream.getTracks().forEach(track => track.stop()); throw new Error('Joining was cancelled.'); }
      if(appleAnswer && (!await systemCommand(user.id,callId,'permit') || generation!==sessionGeneration.current)){
        stream.getTracks().forEach(track=>track.stop());throw Error('Joining was cancelled.');
      }
      localStreamRef.current = stream; setLocalStream(stream);
      stream.getAudioTracks().forEach(track => { track.enabled = !muted; });
      setIsMuted(muted);
      turnConfigRef.current = await getTurnCredentials();
      assertCurrent();
      if (!turnConfigRef.current.iceServers?.some(server => [server.urls].flat().some(url => /^turns?:/.test(url)))) toast.warning('Relay service is unavailable. Calls across different networks may fail.');
      const joinedAt = new Date().toISOString();
      const { data: old, error: oldError } = await supabase.from('call_participants').select('id').eq('call_id', callId).eq('user_id', user.id).limit(1).maybeSingle();
      assertCurrent();
      if (oldError) throw oldError;
      const row = { is_muted: muted, is_video_off: true, hand_raised: false, noise_suppression: getCallPreferences().noiseSuppression, left_at: null, joined_at: joinedAt };
      const result = old ? await supabase.from('call_participants').update(row).eq('id', old.id) : await supabase.from('call_participants').insert({ ...row, call_id: callId, user_id: user.id });
      assertCurrent();
      if (result.error) throw result.error;
      activeFetchId.current++;
      rosterFetch.current++;
      if(!direct)studyRoom.begin(user.id,call.started_by);
      joinedCallId.current = callId; setActiveStream(call as LiveStream);
      const seen = new Set<string>();
      const queues = new Map<string, Promise<void>>();
      const pendingIce = new Map<string, RTCIceCandidateInit[]>();
      const send = async (remote: string, type: string, data: { type: RTCSdpType; sdp?: string }) => {
        const { error } = await supabase.from('call_signals').insert({ call_id: callId, from_user: user.id, to_user: remote, signal_type: type, signal_data: data });
        if (error) throw error;
      };
      const handleSignal = (signal: Tables<'call_signals'>) => {
        if (generation !== sessionGeneration.current || signal.from_user === user.id || signal.to_user !== user.id || seen.has(signal.id)) return;
        seen.add(signal.id);
        const remote = signal.from_user;
        const task = (queues.get(remote) || Promise.resolve()).then(async () => {
          if (generation !== sessionGeneration.current) return;
          const pc = await getOrCreatePC(remote, stream, callId);
          if (signal.signal_type === 'ice-candidate') {
            const candidate=signal.signal_data as RTCIceCandidateInit;
            if (!pc.remoteDescription || candidate.usernameFragment && !pc.remoteDescription.sdp.includes('a=ice-ufrag:'+candidate.usernameFragment)) {
              pendingIce.set(remote,[...(pendingIce.get(remote)||[]).slice(-63),candidate]);return;
            }
            await pc.addIceCandidate(signal.signal_data as RTCIceCandidateInit); return;
          }
          if (signal.signal_type === 'offer') {
            if (pc.signalingState !== 'stable') {
              if (user.id < remote) return; // Deterministic polite side resolves simultaneous offers.
              await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription(signal.signal_data as unknown as RTCSessionDescriptionInit);
            const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
            await send(remote, 'answer', { type: answer.type, sdp: answer.sdp });
          } else if (signal.signal_type === 'answer' && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(signal.signal_data as unknown as RTCSessionDescriptionInit);
          } else return;
          for (const candidate of pendingIce.get(remote) || []) {
            if(!candidate.usernameFragment||pc.remoteDescription?.sdp.includes('a=ice-ufrag:'+candidate.usernameFragment))await pc.addIceCandidate(candidate).catch(()=>{});
          }
          pendingIce.delete(remote);
        }).catch(error => { console.warn('Call signaling failed:', error); setConnectionStatus('connecting'); });
        queues.set(remote, task);
      };
      const channel = supabase.channel(`livestream-signal-${callId}-${user.id}-${crypto.randomUUID()}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: `call_id=eq.${callId}` }, payload => handleSignal(payload.new as Tables<'call_signals'>));
      let subscribed=false;
      const catchUp=async()=>{
        if(generation!==sessionGeneration.current)return;
        const {data}=await supabase.from('call_signals').select('*').eq('call_id',callId).eq('to_user',user.id).gte('created_at',joinedAt).order('created_at');
        if(generation===sessionGeneration.current)data?.forEach(handleSignal);
      };
      signalingChannel.current = channel;
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Could not connect signaling. Try joining again.')), 12000);
        channel.subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            if(subscribed){void catchUp().catch(()=>{});return}
            subscribed=true;clearTimeout(timeout);resolve();
          }
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timeout); reject(new Error('Call signaling unavailable.')); }
        });
      });
      assertCurrent();
      // Replay any targeted signals received while the subscription was connecting.
      const { data: replay } = await supabase.from('call_signals').select('*').eq('call_id', callId).eq('to_user', user.id).gte('created_at', joinedAt).order('created_at');
      assertCurrent();
      replay?.forEach(handleSignal);
      const { data: activeParticipants, error: participantError } = await supabase.from('call_participants').select('user_id').eq('call_id', callId).is('left_at', null);
      assertCurrent();
      if (participantError) throw participantError;
      for (const remote of activeParticipants?.filter(row => row.user_id !== user.id) || []) {
        assertCurrent();
        const pc = await getOrCreatePC(remote.user_id, stream, callId);
        if (pc.signalingState !== 'stable' || pc.remoteDescription) continue;
        const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
        await send(remote.user_id, 'offer', { type: offer.type, sdp: offer.sdp });
      }
      const { data: stillActive } = await supabase.from('calls').select('is_active').eq('id', callId).single();
      assertCurrent();
      if (!stillActive?.is_active) throw new Error('This session ended while you were joining.');
      if(appleAnswer && !await systemCommand(user.id,callId,'connected')) throw Error('Call no longer active.');
      assertCurrent();
      setIsInStream(true);
      if (!activeParticipants?.some(row => row.user_id !== user.id)) setConnectionStatus('connected');
      await fetchParticipants(callId);
    } catch (error) {
      if(appleAnswer)void systemCommand(user.id,callId,"failed");
      if (generation === sessionGeneration.current) cleanup();
      if (joinedCallId.current !== callId) await supabase.from('call_participants').update({ left_at: new Date().toISOString() }).eq('call_id', callId).eq('user_id', user.id);
      throw error;
    } finally { if (generation === sessionGeneration.current || !joinedCallId.current) busy.current = false; }
  };

  const leaveStream = async () => {
    const callId = joinedCallId.current;
    if (!user || !callId || busy.current) return;
    busy.current = true;
    try {
      if (mediaRecorder.current?.state === 'recording') void stopRecording().catch(() => toast.error('Recording could not finish saving.'));
      // Release microphone and peers immediately; a slow server must not keep broadcasting.
      cleanup(); setHandRaised(false);
      if (direct) {
        const { data, error } = await supabase.from('calls').update({ is_active: false, ended_at: new Date().toISOString() }).eq('id', callId).select('id').single();
        if (error || !data) toast.error('Disconnected locally; ending the call could not sync.');
      }
      const { error } = await supabase.from('call_participants').update({ left_at: new Date().toISOString() }).eq('call_id', callId).eq('user_id', user.id);
      if (error) toast.error('Disconnected locally, but leaving could not sync. Check your connection.');
      await fetchActiveStream();
    } finally { busy.current = false; }
  };

  const endStream = async () => {
    if (!activeStream || !user || !conversationId || busy.current) return;
    busy.current = true;
    try {
      const { data: permission } = await supabase.from('conversation_participants').select('role').eq('conversation_id', conversationId).eq('user_id', user.id).maybeSingle();
      if (!direct && activeStream.started_by !== user.id && !['owner', 'admin'].includes(permission?.role || '')) throw new Error('Only the host or an admin can end this session.');
      if (mediaRecorder.current?.state === 'recording') void stopRecording().catch(() => toast.error('Recording could not finish saving.'));
      const { data, error } = await supabase.from('calls').update({ is_active: false, ...(user.id === activeStream.started_by && { is_recording: false }), ended_at: new Date().toISOString() }).eq('id', activeStream.id).select('id').single();
      if (error || !data) throw new Error('Session could not be ended. Check your connection and try again.');
      cleanup(); setActiveStream(null); setParticipants([]);
      await supabase.from('call_participants').update({ left_at: new Date().toISOString() }).eq('call_id', activeStream.id).eq('user_id', user.id);
      // The timeline derives a separate end entry from ended_at. A second
      // database message would duplicate it and trigger an extra push.
    } finally { busy.current = false; }
  };

  // Raise hand
  const raiseHand = async () => {
    if (!user || !activeStream) return;

    const { error } = await supabase
      .from('call_participants')
      .update({ hand_raised: true })
      .eq('call_id', activeStream.id)
      .eq('user_id', user.id);

    if (error) throw new Error('Could not raise your hand. Try again.');
    setHandRaised(true);
  };

  // Lower hand
  const lowerHand = async () => {
    if (!user || !activeStream) return;

    const { error } = await supabase
      .from('call_participants')
      .update({ hand_raised: false })
      .eq('call_id', activeStream.id)
      .eq('user_id', user.id);

    if (error) throw new Error('Could not lower your hand. Try again.');
    setHandRaised(false);
  };

  // Unmute participant (admin only)
  const unmuteParticipant = async (userId: string) => {
    if (!activeStream) return;

    const { data, error } = await supabase
      .from('call_participants')
      .update({ is_muted: false, hand_raised: false })
      .eq('call_id', activeStream.id)
      .eq('user_id', userId)
      .select('id').single();

    if (error || !data) throw new Error('Could not invite this member to speak. They may have left, or host permission is missing.');
    toast.info('Invitation sent. The member chooses when to unmute.');
    await fetchParticipants(activeStream.id);
  };

  // Mute participant (admin only)
  const muteParticipant = async (userId: string) => {
    if (!activeStream) return;

    const { data, error } = await supabase
      .from('call_participants')
      .update({ is_muted: true })
      .eq('call_id', activeStream.id)
      .eq('user_id', userId)
      .select('id').single();

    if (error || !data) throw new Error('Could not mute this member. They may have left, or host permission is missing.');
    await fetchParticipants(activeStream.id);
  };

  // Toggle noise suppression
  const toggleNoiseSuppression = async () => {
    if (!user || !activeStream) return;

    const newValue = !noiseSuppression;
    updateCallPreference('noiseSuppression', newValue);
    setNoiseSuppression(newValue);

    await supabase
      .from('call_participants')
      .update({ noise_suppression: newValue })
      .eq('call_id', activeStream.id)
      .eq('user_id', user.id);

    // Apply constraints to the existing microphone; do not stop a track still sent to peers.
    try { await localStreamRef.current?.getAudioTracks()[0]?.applyConstraints({ noiseSuppression: newValue }); }
    catch { toast.error('This microphone cannot change noise suppression during a call.'); }
  };

  // Update stream title
  const updateStreamTitle = async (title: string) => {
    if (!activeStream) return;

    const { error } = await supabase
      .from('calls')
      .update({ livestream_title: title })
      .eq('id', activeStream.id);

    if (error) throw new Error('Could not save the session title.');
    setActiveStream(prev => (prev ? { ...prev, livestream_title: title } : null));
  };

  // Start recording
  const startRecording = async (title: string) => {
    if (!user || !activeStream || !localStream) return;
    if (activeStream.started_by !== user.id || !activeStream.is_active) throw new Error('Only the call host can start recording in an active session.');

    try {
      recordedChunks.current = [];
      recordingMixer.current?.dispose();
      recordingMixer.current = await createRecordingMixer(localStream, [...remoteStreams.values()]);

      // Pick a supported mimeType (prevents "start recording" failures on some browsers)
      const preferredMimeType = 'audio/webm;codecs=opus';
      let recorder: MediaRecorder;

      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(preferredMimeType)) {
        recorder = new MediaRecorder(recordingMixer.current.stream, { mimeType: preferredMimeType });
      } else if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.('audio/webm')) {
        recorder = new MediaRecorder(recordingMixer.current.stream, { mimeType: 'audio/webm' });
      } else {
        recorder = new MediaRecorder(recordingMixer.current.stream);
      }

      mediaRecorder.current = recorder;

      mediaRecorder.current.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunks.current.push(event.data);
        }
      };

      mediaRecorder.current.onstop = async () => {
        const blob = new Blob(recordedChunks.current, { type: mediaRecorder.current?.mimeType || 'audio/webm' });
        await saveRecording(blob, title);
      };


      const { error: recordingError } = await supabase
        .from('calls')
        .update({
          is_recording: true,
          recording_title: title,
          recorded_by: user.id,
        })
        .eq('id', activeStream.id).eq('is_active', true).select('id').single();

      if (recordingError) throw recordingError;
      recorder.start(1000);
      setIsRecording(true);
    } catch (error) {
      recordedChunks.current = [];
      const failedRecorder = mediaRecorder.current;
      if (failedRecorder) {
        failedRecorder.onstop = null;
        failedRecorder.ondataavailable = null;
        if (failedRecorder.state !== 'inactive') failedRecorder.stop();
      }
      mediaRecorder.current = null;
      setIsRecording(false);
      await supabase.from('calls').update({ is_recording: false }).eq('id', activeStream.id);
      recordingMixer.current?.dispose();
      recordingMixer.current = null;
      console.error('Error starting recording:', error);
      toast.error('Could not start recording. Please try again.');
      throw new Error('Could not start recording. Check microphone access and recording support.');
    }
  };

  // Stop recording (always clears the backend "is_recording" flag; saves locally if possible)
  const stopRecording = async () => {
    if (!user || !activeStream) return;

    // Only the user who started the recording can stop it.
    if (activeStream.started_by !== user.id) return;

    const recordingTitle = activeStream.recording_title || activeStream.livestream_title || 'Live Stream Recording';
    const recorder = mediaRecorder.current;

    console.log('Stopping recording...', { recordingTitle, hasRecorder: !!recorder, chunks: recordedChunks.current.length });

    try {
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.requestData();
        } catch {
          // ignore
        }

        await new Promise<void>((resolve) => {
          recorder.onstop = async () => {
            try {
              console.log('Recorder stopped, chunks:', recordedChunks.current.length);
              if (recordedChunks.current.length > 0) {
                const blob = new Blob(recordedChunks.current, { type: mediaRecorder.current?.mimeType || 'audio/webm' });
                console.log('Saving recording blob, size:', blob.size);
                await saveRecording(blob, recordingTitle);
              } else {
                console.warn('No recorded chunks to save');
                toast.error('No audio recorded');
              }
            } catch (err) {
              console.error('Error saving recording on stop:', err);
              toast.error('Failed to save recording');
            } finally {
              resolve();
            }
          };

          try {
            recorder.stop();
          } catch (err) {
            console.error('Failed to stop recorder:', err);
            resolve();
          }
        });
      } else if (recordedChunks.current.length > 0) {
        // If recorder missing but chunks exist, save anyway
        const blob = new Blob(recordedChunks.current, { type: mediaRecorder.current?.mimeType || 'audio/webm' });
        console.log('Saving orphaned chunks, size:', blob.size);
        await saveRecording(blob, recordingTitle);
      } else {
        console.warn('No recorder and no chunks to save');
      }
    } finally {
      mediaRecorder.current = null;
      recordingMixer.current?.dispose();
      recordingMixer.current = null;
      recordedChunks.current = [];

      await supabase
        .from('calls')
        .update({ is_recording: false })
        .eq('id', activeStream.id);

      setIsRecording(false);
    }
  };

  stopRecordingRef.current = stopRecording;

  // Save recording
  const saveRecording = async (blob: Blob, title: string) => {
    if (!user) {
      console.error('saveRecording: No user');
      return;
    }

    console.log('saveRecording called:', { title, blobSize: blob.size });
    toast.loading('Saving recording...', { id: 'save-recording' });

    try {
      const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
      const ref = await uploadAttachment(user.id, blob, extension);

      // Channel recordings belong in the owner's Telegram-style Saved Messages.
      const savedMessagesId = await getSavedMessages(user.id);

      console.log('Inserting channel recording into Saved Messages:', savedMessagesId);

      // Create message with recording (store as a normal file; UI detects .webm as audio)
      const displayTitle = (title || 'Live Stream Recording').trim() || 'Live Stream Recording';
      const safeFileTitle = displayTitle.replace(/[\\\\/]/g, '-');

      const { error: msgError } = await supabase
        .from('messages')
        .insert({
          conversation_id: savedMessagesId,
          sender_id: user.id,
          content: displayTitle,
          message_type: 'file',
          file_url: ref,
          file_name: `${safeFileTitle}.${extension}`,
          file_size: blob.size,
        });

      if (msgError) {
        console.error('Error inserting recording message:', msgError);
        toast.error('Failed to save recording to Saved Messages', { id: 'save-recording' });
        return;
      }

      await supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', savedMessagesId);

      console.log('Recording saved successfully!');
      toast.success('Recording saved to Saved Messages', { id: 'save-recording' });
    } catch (error) {
      console.error('Error saving recording:', error);
      toast.error('Failed to save recording', { id: 'save-recording' });
    }
  };

  // Subscribe to changes
  useEffect(() => {
    if (!conversationId) return;

    fetchActiveStream();
    const refresh = () => { if (!document.hidden && !joinedCallId.current) void fetchActiveStream(); };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    // Joined rooms already reconcile on resume. A visible invitation must also
    // disappear if a sleeping phone missed the closing update.
    const retry = roomId ? setInterval(() => { if (!joinedCallId.current) refresh(); }, 45000) : undefined;

    const channel = supabase
      .channel(`livestream-${conversationId}-${crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'calls', filter: `conversation_id=eq.${conversationId}` },
        () => fetchActiveStream()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'call_participants', filter: 'call_id=eq.' + (roomId ?? '00000000-0000-0000-0000-000000000000') },
        payload => {
          const row = payload.new as Partial<Tables<'call_participants'>>;
          if (!roomId || row?.call_id !== roomId || !row.user_id) return;
          const memberId = row.user_id;
          if (row.left_at) {
            recovery.current.get(memberId)?.();recovery.current.delete(memberId);
            studyRoom.detach(memberId);
            peerConnections.current.get(memberId)?.close();
            peerConnections.current.delete(memberId);
            setRemoteStreams(prev => { const next = new Map(prev); next.delete(memberId); return next; });
          }
          void fetchParticipants(roomId);
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(retry);
      supabase.removeChannel(channel);
    };
  }, [conversationId, fetchActiveStream, roomId, fetchParticipants]);

  // Reconcile an end or removal that happened while the phone suspended realtime.
  useEffect(() => {
    if (!isInStream || !user?.id) return;
    const resume = async () => {
      const id = joinedCallId.current;
      if (document.hidden || !id) return;
      const generation = sessionGeneration.current;
      await fetchActiveStream();
      if (generation !== sessionGeneration.current || joinedCallId.current !== id) return;
      const { data, error } = await supabase.from('call_participants')
        .select('left_at').eq('call_id',id).eq('user_id',user.id).maybeSingle();
      if (!error && generation === sessionGeneration.current && joinedCallId.current === id && (!data || data.left_at)) {
        cleanup();
        toast.info('You left the session.');
      }
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [isInStream, user?.id, fetchActiveStream, cleanup]);

  // A server update may silence a microphone. Only a local user gesture may enable it.
  useEffect(() => {
    const self = participants.find(p => p.user_id === user?.id && p.call_id === activeStream?.id);
    const track = localStream?.getAudioTracks()[0];
    if (self?.is_muted && track?.enabled) {
      track.enabled = false;
      setIsMuted(true);
    }
  }, [participants, user?.id, activeStream?.id, localStream]);

  // Thorough cleanup on unmount
  useEffect(() => {
    return () => {
      const callId = joinedCallId.current;
      if (mediaRecorder.current?.state === 'recording') void stopRecordingRef.current?.();
      if (callId && uid) {
        void supabase.from('call_participants').update({ left_at: new Date().toISOString() }).eq('call_id', callId).eq('user_id', uid).then(() => {});
        if (direct) void supabase.from('calls').update({ is_active: false, ended_at: new Date().toISOString() }).eq('id', callId).then(() => {});
      }
      cleanup();
    };
  }, [cleanup, direct, uid]);

  return {
    studyRoom,
    activeStream,
    participants,
    isInStream,
    localStream,
    remoteStreams,
    isRecording,
    handRaised,
    noiseSuppression,
    isMuted,
    connectionStatus,
    startStream,
    joinStream,
    leaveStream,
    endStream,
    raiseHand,
    lowerHand,
    toggleMute,
    unmuteParticipant,
    muteParticipant,
    toggleNoiseSuppression,
    updateStreamTitle,
    startRecording,
    stopRecording
  };
}
