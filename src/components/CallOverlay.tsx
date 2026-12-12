import { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import { db } from '../firebase';
import { formatCallTimer, makeSafeId } from '../lib/format';
import type { CallSession, PublicProfile } from '../types';
import { Avatar } from './Avatar';

interface CallOverlayProps {
  me: PublicProfile;
  activeCall: CallSession | null;
  incomingCall: CallSession | null;
  onAcceptIncoming: (call: CallSession) => void;
  onDeclineIncoming: (call: CallSession) => Promise<void>;
  onCallClosed: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
      ],
    },
  ],
};

function startRingtone(): () => void {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AudioCtx();
    const playPulse = () => {
      if (!ctx || ctx.state === 'closed') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.38);
    };
    playPulse();
    timer = window.setInterval(playPulse, 1800);
  } catch {
    // Autoplay policy blocked audio before user gesture
  }
  return () => {
    if (timer !== null) window.clearInterval(timer);
    if (ctx && ctx.state !== 'closed') {
      void ctx.close();
    }
  };
}

export function CallOverlay({
  me,
  activeCall,
  incomingCall,
  onAcceptIncoming,
  onDeclineIncoming,
  onCallClosed,
}: CallOverlayProps) {
  const [callStateLabel, setCallStateLabel] = useState('Connecting...');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const currentStatusRef = useRef<string>('ringing');

  // Play gentle ringtone while incomingCall is ringing and no active call
  useEffect(() => {
    if (!incomingCall || activeCall) return;
    const stop = startRingtone();
    return stop;
  }, [incomingCall?.id, activeCall?.id]);

  // Call duration timer once active
  useEffect(() => {
    if (!activeCall || callStateLabel !== 'Connected') {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.id, callStateLabel]);

  // WebRTC lifecycle for activeCall
  useEffect(() => {
    if (!activeCall) return;

    let cancelled = false;
    const isCaller = activeCall.callerId === me.uid;
    const isVideo = activeCall.callType === 'video';
    setMicMuted(false);
    setCamOff(!isVideo);
    setScreenSharing(false);
    setMediaNotice(null);
    setHasRemoteVideo(false);
    setCallStateLabel(isCaller ? 'Ringing...' : 'Connecting...');
    currentStatusRef.current = activeCall.status;

    const unsubs: Array<() => void> = [];
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    const remoteStream = new MediaStream();

    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => {
        remoteStream.addTrack(track);
        if (track.kind === 'video') setHasRemoteVideo(true);
      });
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
    };

    pc.onconnectionstatechange = () => {
      if (cancelled) return;
      if (pc.connectionState === 'connected') {
        setCallStateLabel('Connected');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        setCallStateLabel('Reconnecting...');
      }
    };

    const initWebRTC = async () => {
      // 1. Capture local mic/camera (with graceful fallback)
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: isVideo ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        if (localVideoRef.current && isVideo) {
          localVideoRef.current.srcObject = stream;
        }
      } catch {
        setMediaNotice(
          'Camera or microphone permission was unavailable. Continuing in listen-only mode.'
        );
      }

      // 2. ICE candidate writer
      const myCandidateCollection = isCaller ? 'offerCandidates' : 'answerCandidates';
      const peerCandidateCollection = isCaller ? 'answerCandidates' : 'offerCandidates';

      pc.onicecandidate = (event) => {
        if (!event.candidate || cancelled) return;
        const candId = makeSafeId('ice');
        const json = event.candidate.toJSON();
        const payload: Record<string, unknown> = {
          senderId: me.uid,
          candidate: (json.candidate || '').slice(0, 2000),
          createdAt: serverTimestamp(),
        };
        if (typeof json.sdpMid === 'string') payload.sdpMid = json.sdpMid.slice(0, 120);
        if (typeof json.sdpMLineIndex === 'number') payload.sdpMLineIndex = json.sdpMLineIndex;
        void setDoc(
          doc(db, 'calls', activeCall.callId, myCandidateCollection, candId),
          payload
        ).catch(() => {
          // ignore late ICE candidate errors
        });
      };

      const callDocRef = doc(db, 'calls', activeCall.callId);

      // 3. Caller creates Offer; Callee creates Answer
      if (isCaller) {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: isVideo,
        });
        if (cancelled) return;
        await pc.setLocalDescription(offer);
        await updateDoc(callDocRef, {
          offerType: offer.type,
          offerSdp: (offer.sdp || '').slice(0, 20000),
          updatedAt: serverTimestamp(),
        });
      }

      // 4. Listen to Call document for Offer/Answer & terminal status
      let answeredOnce = false;
      const unsubCall = onSnapshot(callDocRef, async (snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as CallSession;
        currentStatusRef.current = data.status;

        if (data.status === 'ended' || data.status === 'declined') {
          setCallStateLabel(data.status === 'declined' ? 'Call declined' : 'Call ended');
          window.setTimeout(() => {
            if (!cancelled) onCallClosed();
          }, 800);
          return;
        }

        if (isCaller && data.answerSdp && !pc.currentRemoteDescription) {
          await pc.setRemoteDescription(
            new RTCSessionDescription({
              type: (data.answerType as RTCSdpType) || 'answer',
              sdp: data.answerSdp,
            })
          );
          setCallStateLabel('Connected');
        }

        if (!isCaller && data.offerSdp && !answeredOnce) {
          answeredOnce = true;
          await pc.setRemoteDescription(
            new RTCSessionDescription({
              type: (data.offerType as RTCSdpType) || 'offer',
              sdp: data.offerSdp,
            })
          );
          const answer = await pc.createAnswer();
          if (cancelled) return;
          await pc.setLocalDescription(answer);
          await updateDoc(callDocRef, {
            status: 'active',
            answerType: answer.type,
            answerSdp: (answer.sdp || '').slice(0, 20000),
            updatedAt: serverTimestamp(),
          });
          setCallStateLabel('Connected');
        }
      });
      unsubs.push(unsubCall);

      // 5. Listen to peer ICE candidates
      const addedCandidates = new Set<string>();
      const unsubIce = onSnapshot(
        collection(db, 'calls', activeCall.callId, peerCandidateCollection),
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type === 'added' && !addedCandidates.has(change.doc.id)) {
              addedCandidates.add(change.doc.id);
              const d = change.doc.data();
              if (d.candidate) {
                void pc
                  .addIceCandidate(
                    new RTCIceCandidate({
                      candidate: d.candidate,
                      sdpMid: d.sdpMid ?? undefined,
                      sdpMLineIndex:
                        typeof d.sdpMLineIndex === 'number' ? d.sdpMLineIndex : undefined,
                    })
                  )
                  .catch(() => {
                    // ignore early candidate race
                  });
              }
            }
          });
        }
      );
      unsubs.push(unsubIce);
    };

    void initWebRTC();

    return () => {
      cancelled = true;
      unsubs.forEach((fn) => fn());
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      pc.close();
      pcRef.current = null;
    };
  }, [activeCall?.id, me.uid, onCallClosed]);

  const handleEndCall = async () => {
    if (!activeCall) return;
    if (
      currentStatusRef.current === 'ringing' ||
      currentStatusRef.current === 'active'
    ) {
      try {
        await updateDoc(doc(db, 'calls', activeCall.callId), {
          status: 'ended',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // already ended
      }
    }
    onCallClosed();
  };

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
  };

  const toggleScreenShare = async () => {
    const pc = pcRef.current;
    if (!pc || !activeCall || activeCall.callType !== 'video') return;
    if (screenSharing) {
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (camTrack && sender) {
        await sender.replaceTrack(camTrack);
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
      }
      setScreenSharing(false);
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
        if (localVideoRef.current) localVideoRef.current.srcObject = displayStream;
        setScreenSharing(true);
        screenTrack.onended = () => {
          setScreenSharing(false);
          const camTrack = localStreamRef.current?.getVideoTracks()[0];
          if (camTrack) void sender.replaceTrack(camTrack);
          if (localVideoRef.current && localStreamRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
          }
        };
      }
    } catch {
      // user cancelled screen share prompt
    }
  };

  // Incoming Call Floating Banner
  if (!activeCall && incomingCall) {
    return (
      <div className="fixed top-5 right-5 z-50 w-[calc(100%-2.5rem)] max-w-sm rounded-2xl bg-[#13151A] border border-[#FF6B35]/40 shadow-2xl p-5">
        <div className="flex items-center gap-3.5 mb-4">
          <Avatar
            src={incomingCall.callerPhoto}
            name={incomingCall.callerName}
            size="lg"
            ring
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[#FF6B35]">
              Incoming {incomingCall.callType === 'video' ? 'Video Call' : 'Voice Call'}
            </p>
            <h3 className="font-display text-lg font-bold text-white truncate">
              {incomingCall.callerName}
            </h3>
            <p className="text-xs text-zinc-400">Calling on Chattrix</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void onDeclineIncoming(incomingCall)}
            className="min-h-[44px] rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
            Decline
          </button>
          <button
            type="button"
            onClick={() => onAcceptIncoming(incomingCall)}
            className="min-h-[44px] rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {incomingCall.callType === 'video' ? (
              <Video className="w-4 h-4" />
            ) : (
              <Phone className="w-4 h-4" />
            )}
            Accept
          </button>
        </div>
      </div>
    );
  }

  if (!activeCall) return null;

  const isCaller = activeCall.callerId === me.uid;
  const peerName = isCaller ? activeCall.calleeName : activeCall.callerName;
  const peerPhoto = isCaller ? activeCall.calleePhoto : activeCall.callerPhoto;
  const isVideo = activeCall.callType === 'video';

  return (
    <div className="fixed inset-0 z-50 bg-[#0B0C0E] flex flex-col">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Top Call Info Bar */}
      <header className="shrink-0 px-6 py-4 flex items-center justify-between border-b border-white/[0.07] bg-[#101216]">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar src={peerPhoto} name={peerName} size="sm" />
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-white truncate">
              {peerName}
            </h2>
            <p className="text-xs text-zinc-400 font-mono tabular-nums">
              {isVideo ? 'Video Call' : 'Voice Call'} · {callStateLabel}
              {callStateLabel === 'Connected' ? ` · ${formatCallTimer(elapsedSec)}` : ''}
            </p>
          </div>
        </div>
      </header>

      {/* Main Call Stage */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden p-4 sm:p-8">
        {isVideo ? (
          <div className="relative w-full h-full max-w-5xl rounded-3xl overflow-hidden bg-[#13151A] border border-white/[0.08] flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${hasRemoteVideo ? 'block' : 'hidden'}`}
            />

            {!hasRemoteVideo && (
              <div className="flex flex-col items-center text-center p-8">
                <Avatar src={peerPhoto} name={peerName} size="xl" ring className="mb-4" />
                <h3 className="font-display text-2xl font-bold text-white">{peerName}</h3>
                <p className="text-sm text-zinc-400 mt-1">{callStateLabel}</p>
              </div>
            )}

            {/* Local Camera PiP */}
            <div className="absolute bottom-4 right-4 w-36 sm:w-48 aspect-video rounded-2xl overflow-hidden bg-[#0B0C0E] border border-white/15 shadow-xl">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${camOff ? 'hidden' : 'block'}`}
              />
              {camOff && (
                <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400">
                  Camera Off
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center p-8">
            <div className="relative mb-6">
              <Avatar src={peerPhoto} name={peerName} size="xl" ring />
            </div>
            <h3 className="font-display text-3xl font-bold text-white">{peerName}</h3>
            <p className="text-sm text-zinc-400 mt-2 font-mono tabular-nums">
              {callStateLabel === 'Connected'
                ? formatCallTimer(elapsedSec)
                : callStateLabel}
            </p>
          </div>
        )}

        {mediaNotice && (
          <div className="absolute top-6 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 max-w-md text-center">
            {mediaNotice}
          </div>
        )}
      </div>

      {/* Bottom Call Controls */}
      <footer className="shrink-0 py-6 px-6 border-t border-white/[0.07] bg-[#101216] flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMic}
          aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
            micMuted
              ? 'bg-red-500/20 border-red-500/40 text-red-300'
              : 'bg-[#1A1D24] hover:bg-[#242934] border-white/10 text-white'
          }`}
        >
          {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {isVideo && (
          <>
            <button
              type="button"
              onClick={toggleCamera}
              aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
              className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                camOff
                  ? 'bg-red-500/20 border-red-500/40 text-red-300'
                  : 'bg-[#1A1D24] hover:bg-[#242934] border-white/10 text-white'
              }`}
            >
              {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={() => void toggleScreenShare()}
              aria-label="Share screen"
              className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                screenSharing
                  ? 'bg-[#FF6B35] border-[#FF6B35] text-white'
                  : 'bg-[#1A1D24] hover:bg-[#242934] border-white/10 text-white'
              }`}
            >
              <MonitorUp className="w-5 h-5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => void handleEndCall()}
          aria-label="End call"
          className="w-16 h-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
      </footer>
    </div>
  );
}
