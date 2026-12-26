import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { openNextCamera } from '../utils/cameraSwitch';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import {
  callService,
  CallSession,
  CallParticipant as ServerCallParticipant,
  MediaType,
  WebRtcSignal,
  CallHistoryItem,
  CallStatus,
  ParticipantStatus,
} from '../services/callService';
import { callWebSocketService } from '../services/callWebSocket';
import { onAppResume } from '../utils/appResume';
import { callAudio } from '../utils/callAudio';
import { userService } from '../services/userService';
import { getIceConfig, loadIceConfig, clearIceConfig } from '../services/iceServers';

export type CallState = 'idle' | 'calling' | 'incoming' | 'connected' | 'ended';

export interface CallUserInfo {
  id: string;
  name: string;
  avatar: string;
}

export interface RemoteCallParticipant extends CallUserInfo {
  stream: MediaStream;
  videoMuted: boolean;
}

/**
 * Một thành viên trong cuộc gọi nhóm, gộp từ danh sách của máy chủ (ai đã vào, ai đang đổ chuông) và các luồng WebRTC
 * đã nhận. Ô của thành viên hiện ngay khi họ nghe máy, không phải đợi hình/tiếng tới.
 */
export interface CallParticipantView {
  id: string;
  name: string;
  avatar: string;
  /** ringing: chưa nghe máy · connecting: đã vào cuộc gọi, hình/tiếng chưa tới · connected: đã nhận được luồng */
  status: 'ringing' | 'connecting' | 'connected';
  stream: MediaStream | null;
  videoMuted: boolean;
  audioMuted: boolean;
}

interface CallContextType {
  callState: CallState;
  callSession: CallSession | null;
  remoteUser: CallUserInfo | null;
  mediaType: MediaType;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteVideoMuted: boolean;
  remoteParticipants: Record<string, RemoteCallParticipant>;
  /** Cuộc gọi nhóm: các thành viên khác (không kể mình), đã gộp thông tin máy chủ và luồng WebRTC. */
  callParticipants: CallParticipantView[];
  /** Cuộc gọi nhóm: số người đang ở trong cuộc gọi, kể cả mình (không tính người còn đang đổ chuông). */
  participantCount: number;
  isAudioMuted: boolean;
  isVideoMuted: boolean;
  isScreenSharing: boolean;
  callDuration: number;
  isMinimized: boolean;
  isCallHistoryOpen: boolean;
  startCall: (targetUser: CallUserInfo, type: MediaType, conversationId?: string) => Promise<void>;
  startGroupCall: (groupName: string, memberIds: string[], type: MediaType, conversationId: string) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleAudio: () => void;
  toggleVideo: () => void;
  /** Lật sang camera khác (trước/sau); không làm gì nếu đang tắt camera hoặc chia sẻ màn hình */
  switchCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  setIsMinimized: (val: boolean) => void;
  setIsCallHistoryOpen: (val: boolean) => void;
  callHistory: CallHistoryItem[];
  loadingCallHistory: boolean;
  callUserProfiles: Record<string, any>;
  refreshCallHistory: (silent?: boolean) => Promise<void>;
}

const CallContext = createContext<CallContextType | undefined>(undefined);

interface PeerNegotiation {
  /** Đang tạo/gửi offer: dùng để phát hiện hai bên cùng gửi offer một lúc (glare). */
  makingOffer: boolean;
  /** Đã bỏ qua offer của bên kia vì đụng offer của mình: các ICE candidate của offer đó cũng bỏ qua. */
  ignoreOffer: boolean;
  /** Lần thương lượng đầu đã xong: từ đây thêm/bớt track (bật camera, chia sẻ màn hình) tự thương lượng lại. */
  ready: boolean;
}

const sameId = (a?: string | null, b?: string | null) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

const CAMERA_CONSTRAINTS: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' };

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  // Hàm toast có thể đổi danh tính mỗi lần render: giữ bản mới nhất trong ref để các effect/handler không phải phụ thuộc vào nó
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [callState, setCallState] = useState<CallState>('idle');
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [remoteUser, setRemoteUser] = useState<CallUserInfo | null>(null);
  const [mediaType, setMediaType] = useState<MediaType>('VIDEO');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteVideoMuted, setRemoteVideoMuted] = useState(false);
  const [remoteParticipants, setRemoteParticipants] = useState<Record<string, RemoteCallParticipant>>({});
  const [sessionParticipants, setSessionParticipants] = useState<ServerCallParticipant[]>([]);
  const [participantProfiles, setParticipantProfiles] = useState<Record<string, { name: string; avatar: string }>>({});
  const [participantMedia, setParticipantMedia] = useState<Record<string, { audioMuted?: boolean; videoMuted?: boolean }>>({});
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isCallHistoryOpen, setIsCallHistoryOpen] = useState(false);
  const [callHistory, setCallHistory] = useState<CallHistoryItem[]>([]);
  const [loadingCallHistory, setLoadingCallHistory] = useState(false);
  const [callUserProfiles, setCallUserProfiles] = useState<Record<string, any>>({});
  // Chỉ để ép render lại khi một track từ xa thêm/bật/tắt (đối tượng MediaStream không đổi nhưng danh sách track đổi)
  const [, setRemoteMediaTick] = useState(0);
  const bumpRemoteMedia = useCallback(() => setRemoteMediaTick((tick) => tick + 1), []);

  const callHistoryRef = useRef<CallHistoryItem[]>([]);
  callHistoryRef.current = callHistory;
  const callUserProfilesRef = useRef<Record<string, any>>({});
  callUserProfilesRef.current = callUserProfiles;
  const hasLoadedCallHistoryRef = useRef(false);
  const callStartTimeRef = useRef<number | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  // A group call is a small WebRTC mesh: one peer connection per member.
  // Keep the legacy primary reference for the existing single-video UI, but
  // never replace or close another member's connection when they answer.
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudioRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  /** Mỗi thành viên một MediaStream tổng hợp mọi track nhận từ họ (tiếng, hình, hình chia sẻ màn hình). */
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  /** Track camera đang bật (null = camera tắt). Tắt camera là dừng hẳn track để đèn camera tắt, bật lại thì xin track mới. */
  const camTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  // ICE candidate đến trước khi có remote description phải xếp hàng RIÊNG cho từng thành viên:
  // dùng chung một hàng thì candidate của người này bị nạp nhầm vào kết nối với người kia (cuộc gọi nhóm không nối được).
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const negotiationRef = useRef<Map<string, PeerNegotiation>>(new Map());
  const durationTimerRef = useRef<any>(null);
  const timeoutTimerRef = useRef<any>(null);
  const callSessionRef = useRef<CallSession | null>(null);
  /** Đang tự kết thúc cuộc gọi (bấm nút tắt): bỏ qua tín hiệu END_CALL/LEAVE dội về để modal không đóng rồi mở lại. */
  const endingLocallyRef = useRef(false);
  const remoteUserRef = useRef<CallUserInfo | null>(null);
  /** Đang trong lúc bấm "Trả lời" (xin camera/mic, vào phiên): chưa có luồng nội bộ nên chưa thể gửi offer cho ai. */
  const acceptingRef = useRef(false);
  const deferredAcceptsRef = useRef<WebRtcSignal[]>([]);
  const profileRequestedRef = useRef<Set<string>>(new Set());

  // Bản mới nhất của state cần đọc trong các handler không đăng ký lại theo mỗi lần render
  const callStateRef = useRef<CallState>('idle');
  callStateRef.current = callState;
  const mediaTypeRef = useRef<MediaType>('VIDEO');
  mediaTypeRef.current = mediaType;
  const isAudioMutedRef = useRef(false);
  isAudioMutedRef.current = isAudioMuted;
  const isVideoMutedRef = useRef(false);
  isVideoMutedRef.current = isVideoMuted;
  const isScreenSharingRef = useRef(false);
  isScreenSharingRef.current = isScreenSharing;
  const userIdRef = useRef<string | undefined>(undefined);
  userIdRef.current = user?.id;

  callSessionRef.current = callSession;
  remoteUserRef.current = remoteUser;

  const getNegotiation = (peerId: string): PeerNegotiation => {
    let negotiation = negotiationRef.current.get(peerId);
    if (!negotiation) {
      negotiation = { makingOffer: false, ignoreOffer: false, ready: false };
      negotiationRef.current.set(peerId, negotiation);
    }
    return negotiation;
  };

  // End a session using explicit data.  Timers must not rely on React state
  // captured before setCallSession() has completed.
  const endSession = useCallback(async (session: CallSession, targetUserId: string | null) => {
    try {
      // A group call has no destructive hang-up button. Every participant,
      // including the original host, only leaves their own seat; the server
      // keeps the room alive while at least one member remains connected.
      if (session.channelType === 'GROUP') {
        callWebSocketService.sendSignal(session.callSessionId, null, 'LEAVE');
        await callService.leaveCall(session.callSessionId).catch(() => {});
        return;
      }

      // In direct 1-1 calls: ALWAYS notify END_CALL so the other side immediately terminates!
      callWebSocketService.sendSignal(session.callSessionId, targetUserId, 'END_CALL');

      if (sameId(session.hostUserId, userIdRef.current)) {
        await callService.endCall(session.callSessionId).catch(() => callService.leaveCall(session.callSessionId).catch(() => {}));
      } else {
        await callService.leaveCall(session.callSessionId).catch(() => {});
      }
    } catch (error) {
      console.warn('[CallContext] Failed to close call session:', error);
    }
  }, []);

  // A previous browser crash/refresh can leave an ACTIVE row on the server.
  // When this user deliberately starts a different call, release that stale
  // membership once and retry instead of exposing the raw backend error.
  const initiateWithRecovery = useCallback(async (request: Parameters<typeof callService.initiateCall>[0]) => {
    try {
      return await callService.initiateCall(request);
    } catch (error: any) {
      const message = String(error?.response?.data?.message || error?.message || '');
      if (!message.toLowerCase().includes('already in an active call')) {
        throw error;
      }

      const previousCall = await callService.getActiveCall(true);
      if (!previousCall) throw error;

      const otherUserIds = previousCall.participants
        .filter((participant) => !sameId(participant.userId, userIdRef.current))
        .map((participant) => participant.userId);
      otherUserIds.forEach((userId) => {
        callWebSocketService.sendSignal(previousCall.callSessionId, userId, 'END_CALL');
      });

      if (sameId(previousCall.hostUserId, userIdRef.current)) {
        await callService.endCall(previousCall.callSessionId);
      } else {
        await callService.leaveCall(previousCall.callSessionId);
      }

      toastRef.current.showInfo('Đã đóng phiên gọi cũ chưa kết thúc. Đang thực hiện cuộc gọi mới...');
      return callService.initiateCall(request);
    }
  }, []);

  // Record call to history locally (Single Source of Truth, no extra fetch needed)
  const recordCallToHistory = useCallback(
    (finalStatus: CallStatus, myFinalStatus: ParticipantStatus, duration = 0) => {
      const session = callSessionRef.current;
      if (!session || !session.callSessionId) return;

      const myId = userIdRef.current;
      const sessionId = session.callSessionId;
      const isHost = sameId(session.hostUserId, myId);
      const remoteId = remoteUserRef.current?.id;
      const otherParticipants =
        session.participants?.map((p) => p.userId).filter((id) => !sameId(id, myId)) || [];
      if (remoteId && !otherParticipants.includes(remoteId) && !remoteId.startsWith('group:')) {
        otherParticipants.push(remoteId);
      }

      if (remoteId && remoteUserRef.current && !remoteId.startsWith('group:')) {
        setCallUserProfiles((prev) => ({
          ...prev,
          [remoteId]: prev[remoteId] || {
            displayName: remoteUserRef.current?.name,
            avatarUrl: remoteUserRef.current?.avatar,
          },
        }));
      }

      const historyItem: CallHistoryItem = {
        callSessionId: sessionId,
        channelType: session.channelType || 'DIRECT',
        mediaType: session.mediaType || mediaTypeRef.current || 'VIDEO',
        conversationId: session.conversationId || null,
        hostUserId: session.hostUserId || myId || '',
        status: finalStatus,
        startedAt: session.startedAt || new Date().toISOString(),
        endedAt: new Date().toISOString(),
        durationInSeconds: duration,
        myRole: isHost ? 'HOST' : 'PARTICIPANT',
        myStatus: myFinalStatus,
        participantUserIds: otherParticipants,
      };

      setCallHistory((prev) => {
        const idx = prev.findIndex((item) => item.callSessionId === sessionId);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], ...historyItem };
          return updated;
        }
        return [historyItem, ...prev];
      });
    },
    []
  );

  // Fetch call history once on mount / login
  const fetchCallHistory = useCallback(
    async (silent = false) => {
      if (!isAuthenticated) return;
      if (!silent && callHistoryRef.current.length === 0) setLoadingCallHistory(true);
      try {
        const res = await callService.getCallHistory(1, 40);
        const items = res.content || [];
        setCallHistory(items);

        const otherUserIds = new Set<string>();
        items.forEach((item) => {
          if (item.hostUserId && item.hostUserId !== user?.id) {
            otherUserIds.add(item.hostUserId);
          }
          if (item.participantUserIds) {
            item.participantUserIds.forEach((pId) => {
              if (pId !== user?.id) otherUserIds.add(pId);
            });
          }
        });

        const missingUids = Array.from(otherUserIds).filter((uid) => !callUserProfilesRef.current[uid]);
        if (missingUids.length > 0) {
          try {
            const batchLoaded = await userService.getProfilesBatch(missingUids);
            if (batchLoaded && Object.keys(batchLoaded).length > 0) {
              setCallUserProfiles((prev) => ({ ...prev, ...batchLoaded }));
            }
          } catch {
            const profilePromises = missingUids.map(async (uid) => {
              try {
                const prof = await userService.getUserProfile(uid);
                return { uid, prof };
              } catch {
                return { uid, prof: null };
              }
            });
            const profiles = await Promise.all(profilePromises);
            const map: Record<string, any> = {};
            profiles.forEach(({ uid, prof }) => {
              if (prof) map[uid] = prof;
            });
            setCallUserProfiles((prev) => ({ ...prev, ...map }));
          }
        }
      } catch (err) {
        console.error('[CallContext] Error fetching call history:', err);
      } finally {
        if (!silent) setLoadingCallHistory(false);
      }
    },
    [isAuthenticated, user?.id]
  );

  // Tải trước cấu hình ICE (STUN + tài khoản TURN tạm thời) ngay khi đăng nhập để cuộc gọi và live dùng được TURN
  useEffect(() => {
    if (isAuthenticated) {
      void loadIceConfig();
    } else {
      clearIceConfig();
    }
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    if (isAuthenticated) {
      if (!hasLoadedCallHistoryRef.current) {
        hasLoadedCallHistoryRef.current = true;
        fetchCallHistory(false);
      }
    } else {
      hasLoadedCallHistoryRef.current = false;
      setCallHistory((prev) => (prev.length > 0 ? [] : prev));
      setCallUserProfiles((prev) => (Object.keys(prev).length > 0 ? {} : prev));
    }
  }, [isAuthenticated, fetchCallHistory]);

  // Cleanup all streams, peer connection, audio and timers
  const cleanupCall = useCallback(() => {
    callAudio.stopAll();

    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (camTrackRef.current) {
      camTrackRef.current.stop();
      camTrackRef.current = null;
    }
    if (screenTrackRef.current) {
      screenTrackRef.current.onended = null;
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }

    peerConnectionsRef.current.forEach((connection) => {
      try {
        connection.close();
      } catch {}
    });
    peerConnectionsRef.current.clear();
    pcRef.current = null;
    remoteAudioRef.current.forEach((audio) => {
      audio.pause();
      audio.srcObject = null;
    });
    remoteAudioRef.current.clear();
    remoteStreamsRef.current.clear();
    negotiationRef.current.clear();
    pendingCandidatesRef.current.clear();
    deferredAcceptsRef.current = [];
    acceptingRef.current = false;
    // Thôi nghe phòng của phiên vừa xong (cuộc gọi sau sẽ đăng ký phòng mới)
    callWebSocketService.unsubscribeAllCallRooms();

    setLocalStream(null);
    setRemoteStream(null);
    setRemoteVideoMuted(false);
    setRemoteParticipants({});
    setSessionParticipants([]);
    setParticipantMedia({});
    setIsAudioMuted(false);
    setIsVideoMuted(false);
    setIsScreenSharing(false);
    isScreenSharingRef.current = false;
    setCallDuration(0);
    callStartTimeRef.current = null;
  }, []);

  // Gracefully terminate active/incoming call locally and reset all UI state
  const terminateCallLocally = useCallback((message = 'Cuộc gọi đã kết thúc') => {
    callAudio.playCallEndedTone();
    toastRef.current.showInfo(message);
    const connected = callStateRef.current === 'connected';
    const dur = callStartTimeRef.current ? Math.max(0, Math.round((Date.now() - callStartTimeRef.current) / 1000)) : 0;
    const finalStatus: CallStatus = connected ? 'ENDED' : 'MISSED';
    const myStatus: ParticipantStatus = connected ? 'LEFT' : 'DECLINED';
    recordCallToHistory(finalStatus, myStatus, dur);
    cleanupCall();
    callSessionRef.current = null;
    remoteUserRef.current = null;
    callStateRef.current = 'idle';
    setCallState('idle');
    setCallSession(null);
    setRemoteUser(null);
  }, [cleanupCall, recordCallToHistory]);
  const terminateRef = useRef(terminateCallLocally);
  terminateRef.current = terminateCallLocally;

  // ---- Danh sách thành viên cuộc gọi nhóm -------------------------------------------------------------------------

  const ensureProfiles = useCallback(async (ids: string[]) => {
    const missing = Array.from(new Set(ids.filter((id) => id && !profileRequestedRef.current.has(id))));
    if (missing.length === 0) return;
    missing.forEach((id) => profileRequestedRef.current.add(id));
    try {
      const batch = await userService.getProfilesBatch(missing);
      if (batch && Object.keys(batch).length > 0) {
        setParticipantProfiles((previous) => ({ ...previous, ...batch }));
      }
      // Cái nào chưa lấy được thì cho phép thử lại ở lần làm mới sau
      missing.forEach((id) => {
        if (!batch || !batch[id]) profileRequestedRef.current.delete(id);
      });
    } catch {
      missing.forEach((id) => profileRequestedRef.current.delete(id));
    }
  }, []);

  /** Lấy danh sách thành viên mới nhất của cuộc gọi nhóm từ máy chủ (bỏ qua bộ nhớ tạm để số người luôn đúng). */
  const refreshSessionParticipants = useCallback(async () => {
    const current = callSessionRef.current;
    if (!current || current.channelType !== 'GROUP') return;
    const active = await callService.getActiveCall(true);
    const latest = callSessionRef.current;
    if (!active || !latest || !sameId(active.callSessionId, latest.callSessionId)) return;
    setSessionParticipants(active.participants || []);
    // Chỉ điền trạng thái mic/camera ban đầu cho người chưa có: tín hiệu TOGGLE_* mới hơn bản máy chủ
    setParticipantMedia((previous) => {
      let changed = false;
      const next = { ...previous };
      (active.participants || []).forEach((participant) => {
        if (next[participant.userId] === undefined) {
          next[participant.userId] = { audioMuted: participant.audioMuted, videoMuted: participant.videoMuted };
          changed = true;
        }
      });
      return changed ? next : previous;
    });
    void ensureProfiles((active.participants || []).map((participant) => participant.userId));
  }, [ensureProfiles]);

  // ---- Kết nối WebRTC ----------------------------------------------------------------------------------------------

  const closePeer = (peerId: string) => {
    const peer = peerConnectionsRef.current.get(peerId);
    if (peer) {
      try { peer.close(); } catch {}
      peerConnectionsRef.current.delete(peerId);
      if (pcRef.current === peer) {
        pcRef.current = peerConnectionsRef.current.values().next().value || null;
      }
    }
    const audio = remoteAudioRef.current.get(peerId);
    if (audio) {
      audio.pause();
      audio.srcObject = null;
      remoteAudioRef.current.delete(peerId);
    }
    remoteStreamsRef.current.delete(peerId);
    negotiationRef.current.delete(peerId);
    pendingCandidatesRef.current.delete(peerId);
    setRemoteParticipants((previous) => {
      if (!previous[peerId]) return previous;
      const next = { ...previous };
      delete next[peerId];
      return next;
    });
  };

  // Create RTCPeerConnection with track routing and ICE gathering
  const createPeerConnection = (sessionId: string, targetUserId: string): RTCPeerConnection => {
    const existing = peerConnectionsRef.current.get(targetUserId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(getIceConfig());
    peerConnectionsRef.current.set(targetUserId, pc);
    pcRef.current = pc;
    const negotiation = getNegotiation(targetUserId);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        callWebSocketService.sendSignal(sessionId, targetUserId, 'ICE_CANDIDATE', {
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      console.log('[CallContext] Received remote track:', event.track.kind);
      // Mọi track của một người (tiếng, hình, chia sẻ màn hình) gom vào MỘT MediaStream, kể cả track nhận sau khi
      // thương lượng lại không kèm stream (thành viên bật camera giữa cuộc gọi).
      let stream = event.streams?.[0] || remoteStreamsRef.current.get(targetUserId);
      if (!stream) stream = new MediaStream();
      if (!stream.getTracks().includes(event.track)) stream.addTrack(event.track);
      remoteStreamsRef.current.set(targetUserId, stream);

      // Only one remote video is featured in the existing modal, but every
      // participant's audio must play during a group call.
      let audio = remoteAudioRef.current.get(targetUserId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        remoteAudioRef.current.set(targetUserId, audio);
      }
      if (audio.srcObject !== stream) {
        audio.srcObject = stream;
      }
      audio.play().catch(() => {});

      // Hình chỉ có khi RTP thật sự chảy về (track hết "muted"): bật/tắt camera của người kia làm track mute/unmute
      const onMediaChange = () => bumpRemoteMedia();
      event.track.addEventListener('unmute', () => {
        if (event.track.kind === 'video') {
          setRemoteVideoMuted(false);
          setParticipantMedia((previous) => ({ ...previous, [targetUserId]: { ...previous[targetUserId], videoMuted: false } }));
        }
        onMediaChange();
      });
      event.track.addEventListener('mute', onMediaChange);
      event.track.addEventListener('ended', onMediaChange);
      stream.addEventListener?.('removetrack', onMediaChange);

      setRemoteStream(stream);
      bumpRemoteMedia();
      setRemoteParticipants((previous) => ({
        ...previous,
        [targetUserId]: {
          id: targetUserId,
          name: previous[targetUserId]?.name || 'Thành viên',
          avatar: previous[targetUserId]?.avatar || '',
          stream,
          videoMuted: previous[targetUserId]?.videoMuted || false,
        },
      }));
      void ensureProfiles([targetUserId]);
    };

    const onPeerFailed = (message: string) => {
      const session = callSessionRef.current;
      if (!session || session.channelType === 'DIRECT') {
        terminateRef.current(message);
      } else {
        closePeer(targetUserId);
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log('[CallContext] ICE State for', targetUserId, ':', pc.iceConnectionState);
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        onPeerFailed('Cuộc gọi đã kết thúc');
      } else if (pc.iceConnectionState === 'disconnected') {
        setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
            const session = callSessionRef.current;
            if (!session || session.channelType === 'DIRECT') {
              terminateRef.current('Kết nối cuộc gọi đã kết thúc');
            }
          }
        }, 3500);
      }
    };

    pc.onconnectionstatechange = () => {
      console.log('[CallContext] Connection State for', targetUserId, ':', pc.connectionState);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        onPeerFailed('Cuộc gọi đã kết thúc');
      } else if (pc.connectionState === 'disconnected') {
        setTimeout(() => {
          if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            const session = callSessionRef.current;
            if (!session || session.channelType === 'DIRECT') {
              terminateRef.current('Kết nối cuộc gọi đã kết thúc');
            }
          }
        }, 3500);
      }
    };

    // Thương lượng lại khi thêm/bớt track giữa cuộc gọi (bật camera trong cuộc gọi thoại, chia sẻ màn hình...).
    // Lần thương lượng đầu do ACCEPT/OFFER điều khiển nên bị bỏ qua cho tới khi `ready`.
    pc.onnegotiationneeded = async () => {
      if (!negotiation.ready || pc.signalingState !== 'stable') return;
      try {
        negotiation.makingOffer = true;
        await pc.setLocalDescription();
        callWebSocketService.sendSignal(sessionId, targetUserId, 'OFFER', { sdp: pc.localDescription });
      } catch (err) {
        console.warn('[CallContext] Renegotiation failed:', err);
      } finally {
        negotiation.makingOffer = false;
      }
    };

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    return pc;
  };

  // Process queued ICE candidates after remote description is set
  const processPendingIceCandidates = async (peerId: string, pc: RTCPeerConnection) => {
    const queue = pendingCandidatesRef.current.get(peerId);
    if (!queue || queue.length === 0) return;
    pendingCandidatesRef.current.delete(peerId);
    for (const cand of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (e) {
        console.error('[CallContext] Error adding queued ICE candidate:', e);
      }
    }
  };

  /** Bên đã ở trong cuộc gọi tạo offer gửi cho người vừa nghe máy (mỗi cặp chỉ một bên gửi offer đầu tiên). */
  const offerToPeer = async (sessionId: string, peerId: string) => {
    const pc = createPeerConnection(sessionId, peerId);
    if (pc.localDescription || pc.signalingState !== 'stable') return;
    const negotiation = getNegotiation(peerId);
    negotiation.makingOffer = true;
    try {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: mediaTypeRef.current === 'VIDEO',
      });
      await pc.setLocalDescription(offer);
      callWebSocketService.sendSignal(sessionId, peerId, 'OFFER', { sdp: offer });
    } finally {
      negotiation.makingOffer = false;
    }
  };

  const startDurationTimer = () => {
    if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    callStartTimeRef.current = Date.now();
    setCallDuration(0);
    durationTimerRef.current = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);
  };

  const closeIncomingAsMissed = (session: CallSession, callerId: string | null) => {
    callAudio.stopAll();
    recordCallToHistory('MISSED', 'DECLINED', 0);
    callWebSocketService.sendSignal(session.callSessionId, callerId, 'REJECT');
    callService.rejectCall(session.callSessionId, true).catch(() => {});
    callWebSocketService.unsubscribeCallRoom(session.callSessionId);
    callSessionRef.current = null;
    remoteUserRef.current = null;
    callStateRef.current = 'idle';
    setCallState('idle');
    setCallSession(null);
    setRemoteUser(null);
    toastRef.current.showInfo('Bạn đã bỏ lỡ cuộc gọi');
  };

  // ---- Xử lý tín hiệu WebRTC ---------------------------------------------------------------------------------------
  // Hàm này được tạo lại mỗi lần render để luôn đọc state mới nhất; effect bên dưới chỉ đăng ký một lần và gọi qua ref,
  // nên không còn tình trạng handler dùng state cũ (trạng thái "idle" từ lúc đăng ký) như trước.
  const handleSignal = async (signal: WebRtcSignal) => {
    console.log('[CallContext] Received WebRTC Signal:', signal.signalType, signal);
    const myId = userIdRef.current;

    switch (signal.signalType) {
      case 'INCOMING_CALL': {
        console.log('[CallContext] >>> INCOMING CALL DETECTED from', signal.senderId, signal);
        // Đang bận (đang gọi/đổ chuông/trong cuộc gọi): từ chối tự động. Phiên cũ còn sót trong ref khi đã về "idle"
        // (do một tín hiệu kết thúc đến trễ) KHÔNG được coi là bận, nếu không cuộc gọi mới bị từ chối ngầm và máy
        // này không hề đổ chuông.
        if (callSessionRef.current && callStateRef.current !== 'idle') {
          // Queue + fallback topic may deliver the same invitation twice.
          // It is not a second caller and must never reject the real call.
          if (sameId(callSessionRef.current.callSessionId, signal.callSessionId)) {
            return;
          }
          callWebSocketService.sendSignal(signal.callSessionId, signal.senderId || null, 'REJECT');
          callService.rejectCall(signal.callSessionId).catch(() => {});
          return;
        }

        const callType = signal.mediaType || 'VIDEO';
        const incomingSession: CallSession = {
          callSessionId: signal.callSessionId,
          channelType: signal.channelType || 'DIRECT',
          mediaType: callType,
          hostUserId: signal.senderId || '',
          status: 'INITIATED',
          participants: [],
        };
        setMediaType(callType);
        mediaTypeRef.current = callType;
        callSessionRef.current = incomingSession;
        setCallSession(incomingSession);

        // Pre-subscribe to the call room
        callWebSocketService.subscribeCallRoom(signal.callSessionId);

        // Initial caller placeholder info for instant UI render
        const initialCaller: CallUserInfo = {
          id: signal.senderId || '',
          name: 'Cuộc gọi đến...',
          avatar: '',
        };

        // 1. Instantly pop up the modal and ringtone (Zero delay)
        remoteUserRef.current = initialCaller;
        setRemoteUser(initialCaller);
        callStateRef.current = 'incoming';
        setCallState('incoming');
        callAudio.startIncomingRingtone();

        // 2. Fetch full caller profile in background and update UI
        if (signal.senderId) {
          userService.getUserProfile(signal.senderId).then((res) => {
            if (res) {
              const fullName = res.displayName ||
                [res.firstName, res.middleName, res.lastName].filter(Boolean).join(' ').trim() ||
                res.fullName ||
                res.username ||
                'Người dùng';
              const avatar = res.avatarUrl || res.avatar || '';
              setRemoteUser((prev) => ({
                id: signal.senderId!,
                name: fullName,
                avatar: avatar || prev?.avatar || '',
              }));

              // 3. Desktop Notification (Like Facebook)
              if ('Notification' in window && Notification.permission === 'granted') {
                try {
                  new Notification('Cuộc gọi đến từ ' + fullName, {
                    body: callType === 'VIDEO' ? 'Cuộc gọi video đến' : 'Cuộc gọi thoại đến',
                    icon: avatar || '/favicon.ico',
                  });
                } catch {}
              }
            }
          }).catch((err) => {
            console.warn('[CallContext] Error fetching caller profile:', err);
          });
        }

        // Auto-timeout after 35s if unanswered
        if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);
        timeoutTimerRef.current = setTimeout(() => {
          const activeSession = callSessionRef.current;
          if (activeSession && sameId(activeSession.callSessionId, signal.callSessionId) && callStateRef.current === 'incoming') {
            closeIncomingAsMissed(activeSession, remoteUserRef.current?.id || signal.senderId || null);
          }
        }, 35000);
        break;
      }

      case 'ACCEPT': {
        if (sameId(signal.senderId, myId)) break;
        const current = callSessionRef.current;
        const sessionId = signal.callSessionId || current?.callSessionId;
        // Phòng cuộc gọi nhóm phát ACCEPT cho TẤT CẢ mọi người trong phòng, kể cả người còn đang đổ chuông (đã nghe
        // trước phòng). Chỉ người đang gọi hoặc đã vào cuộc gọi mới tiếp nhận người mới; người đang đổ chuông phải tự
        // bấm "Trả lời", không được tự nhảy sang "đã kết nối" khi người khác nghe máy.
        if (!current || !sessionId || !sameId(current.callSessionId, sessionId)) break;
        const state = callStateRef.current;
        if (state !== 'calling' && state !== 'connected') break;
        if (acceptingRef.current) {
          // Mình đang xin camera/mic để vào cuộc gọi: chưa có luồng nội bộ, hoãn lại xử lý sau
          deferredAcceptsRef.current.push(signal);
          break;
        }

        // Caller receives ACCEPT from Callee
        callAudio.stopAll();
        if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);

        if (state === 'calling') {
          callStateRef.current = 'connected';
          setCallState('connected');
          startDurationTimer();
        }

        const targetId = signal.senderId || remoteUserRef.current?.id;
        if (!targetId) return;

        if (current.channelType === 'GROUP') {
          void refreshSessionParticipants();
        }

        try {
          await offerToPeer(sessionId, targetId);
        } catch (err) {
          console.error('[CallContext] Error creating WebRTC Offer:', err);
          toastRef.current.showError('Lỗi thiết lập cuộc gọi WebRTC');
        }
        break;
      }

      case 'OFFER': {
        // Callee receives OFFER from Caller (hoặc offer thương lượng lại giữa cuộc gọi)
        const sessionId = signal.callSessionId || callSessionRef.current?.callSessionId;
        const targetId = signal.senderId || remoteUserRef.current?.id;
        if (!sessionId || !targetId || !signal.sdp) return;
        // Chưa vào cuộc gọi (đang đổ chuông/đã về rảnh) thì không dựng kết nối
        if (!callSessionRef.current || !sameId(callSessionRef.current.callSessionId, sessionId)) return;
        if (callStateRef.current !== 'connected' && callStateRef.current !== 'calling') return;

        try {
          const pc = peerConnectionsRef.current.get(targetId) || createPeerConnection(sessionId, targetId);
          const negotiation = getNegotiation(targetId);
          // Hai bên cùng gửi offer một lúc: bên có id lớn hơn ("lịch sự") lùi lại và nhận offer của bên kia,
          // bên còn lại bỏ qua offer đến và giữ offer của mình.
          const polite = String(myId) > String(targetId);
          const collision = negotiation.makingOffer || pc.signalingState !== 'stable';
          negotiation.ignoreOffer = collision && !polite;
          if (negotiation.ignoreOffer) break;
          if (collision) {
            await pc.setLocalDescription({ type: 'rollback' });
          }

          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await processPendingIceCandidates(targetId, pc);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          negotiation.ready = true;

          callWebSocketService.sendSignal(sessionId, targetId, 'ANSWER', {
            sdp: answer,
          });
        } catch (err) {
          console.error('[CallContext] Error handling WebRTC Offer:', err);
        }
        break;
      }

      case 'ANSWER': {
        // Caller receives ANSWER from Callee
        const peerId = signal.senderId;
        const peer = peerId ? peerConnectionsRef.current.get(peerId) : pcRef.current;
        if (peer && signal.sdp && peer.signalingState === 'have-local-offer') {
          try {
            await peer.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            if (peerId) {
              getNegotiation(peerId).ready = true;
              await processPendingIceCandidates(peerId, peer);
            }
          } catch (err) {
            console.error('[CallContext] Error handling WebRTC Answer:', err);
          }
        }
        break;
      }

      case 'ICE_CANDIDATE': {
        if (!signal.candidate) break;
        const peerId = signal.senderId;
        if (!peerId) break;
        const peer = peerConnectionsRef.current.get(peerId);
        if (peer && peer.remoteDescription) {
          try {
            await peer.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } catch (e) {
            // Candidate của offer đã bị bỏ qua vì đụng offer: lỗi này là bình thường
            if (!getNegotiation(peerId).ignoreOffer) {
              console.error('[CallContext] Error adding ICE candidate:', e);
            }
          }
        } else {
          const queue = pendingCandidatesRef.current.get(peerId) || [];
          queue.push(signal.candidate);
          pendingCandidatesRef.current.set(peerId, queue);
        }
        break;
      }

      case 'REJECT': {
        if (!callSessionRef.current || !sameId(callSessionRef.current.callSessionId, signal.callSessionId)) return;
        // A decline in a group must only remove that participant.  Ending
        // the shared session here would disconnect everyone else who is
        // still ringing or already connected.
        if (callSessionRef.current.channelType === 'GROUP') {
          toastRef.current.showInfo('Một thành viên đã từ chối cuộc gọi');
          void refreshSessionParticipants();
          break;
        }
        recordCallToHistory('REJECTED', 'LEFT', 0);
        callAudio.playCallEndedTone();
        toastRef.current.showInfo('Người dùng đã từ chối cuộc gọi');
        cleanupCall();
        callSessionRef.current = null;
        remoteUserRef.current = null;
        callStateRef.current = 'idle';
        setCallState('idle');
        setCallSession(null);
        setRemoteUser(null);
        break;
      }

      case 'LEAVE':
      case 'END_CALL': {
        const currentId = callSessionRef.current?.callSessionId;
        const incomingId = signal.callSessionId;
        // Chỉ xử lý tín hiệu của cuộc gọi mà CallContext đang quản lý. Phiên phát trực tiếp cũng gửi LEAVE/END_CALL tới
        // mọi người trong phiên (chủ phòng + người xem) mỗi khi có người xem thoát: không có cuộc gọi nào ở đây thì
        // không được hiện "Cuộc gọi đã kết thúc" hay phát âm báo kết thúc cuộc gọi.
        if (!currentId || !incomingId || !sameId(currentId, incomingId)) {
          return;
        }
        // Máy chủ phát END_CALL/LEAVE lên phòng /topic/call/{id} mà chính người bấm tắt cũng đăng ký: bỏ qua tín hiệu
        // của chính mình và mọi tín hiệu đến trong lúc đang tự kết thúc, endCall() đã tự dọn trạng thái.
        if (endingLocallyRef.current || sameId(signal.senderId, myId)) {
          return;
        }
        if (signal.signalType === 'LEAVE' && callSessionRef.current?.channelType === 'GROUP') {
          if (signal.senderId) closePeer(signal.senderId);
          toastRef.current.showInfo('Một thành viên đã rời cuộc gọi');
          void refreshSessionParticipants();
          break;
        }
        // Chủ phòng đang đổ chuông mà nhận END_CALL từ người khác: máy chủ báo người cuối cùng được mời đã từ chối.
        const allDeclined = callStateRef.current === 'calling' && callSessionRef.current?.channelType === 'GROUP';
        terminateCallLocally(allDeclined ? 'Mọi người đã từ chối cuộc gọi' : 'Cuộc gọi đã kết thúc');
        break;
      }

      case 'TOGGLE_AUDIO': {
        if (!signal.senderId || sameId(signal.senderId, myId)) break;
        const muted = Boolean(signal.audioMuted);
        setParticipantMedia((previous) => ({ ...previous, [signal.senderId!]: { ...previous[signal.senderId!], audioMuted: muted } }));
        break;
      }

      case 'TOGGLE_VIDEO': {
        if (!signal.senderId || sameId(signal.senderId, myId)) break;
        const muted = Boolean(signal.videoMuted);
        setRemoteVideoMuted(muted);
        setParticipantMedia((previous) => ({ ...previous, [signal.senderId!]: { ...previous[signal.senderId!], videoMuted: muted } }));
        setRemoteParticipants((previous) => previous[signal.senderId!]
          ? { ...previous, [signal.senderId!]: { ...previous[signal.senderId!], videoMuted: muted } }
          : previous);
        break;
      }
    }
  };
  const handleSignalRef = useRef(handleSignal);
  handleSignalRef.current = handleSignal;

  // Connect to Call WebSocket on auth
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      callWebSocketService.disconnect();
      return;
    }

    callWebSocketService.connect(user.id);
    // Quay lại màn hình / có mạng lại: nối lại kênh cuộc gọi nếu đã đứt để không lỡ cuộc gọi đến
    return onAppResume(() => {
      void callWebSocketService.connect(user.id);
    });
  }, [isAuthenticated, user?.id]);

  // Listen to WebRTC signals: đăng ký một lần cho mỗi người dùng, luôn gọi bản handler mới nhất qua ref
  useEffect(() => {
    const unsub = callWebSocketService.onSignal((signal: WebRtcSignal) => {
      Promise.resolve(handleSignalRef.current(signal)).catch((err) => console.error('[CallContext] Signal handler error:', err));
    });
    return () => {
      unsub();
    };
  }, [user?.id]);

  // WebSocket messages are not durable.  If the receiver reconnects while a
  // call is still ringing, recover that invitation from the API and show the
  // same incoming-call UI instead of silently leaving them unable to answer.
  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;

    let cancelled = false;
    const recoverIncomingCall = async () => {
      if (callStateRef.current !== 'idle') return;
      await callWebSocketService.connect(user.id);
      const activeCall = await callService.getActiveCall(true);
      const myParticipant = activeCall?.participants?.find((participant) => sameId(participant.userId, user.id));

      if (cancelled || callSessionRef.current || !activeCall || sameId(activeCall.hostUserId, user.id)
        || !myParticipant || !['INVITED', 'RINGING'].includes(myParticipant.status)) {
        return;
      }

      const caller: CallUserInfo = { id: activeCall.hostUserId, name: 'Cuộc gọi đến...', avatar: '' };
      setMediaType(activeCall.mediaType);
      mediaTypeRef.current = activeCall.mediaType;
      callSessionRef.current = activeCall;
      remoteUserRef.current = caller;
      setCallSession(activeCall);
      setRemoteUser(caller);
      callStateRef.current = 'incoming';
      setCallState('incoming');
      callWebSocketService.subscribeCallRoom(activeCall.callSessionId);
      callAudio.startIncomingRingtone();

      const elapsed = activeCall.startedAt ? Date.now() - new Date(activeCall.startedAt).getTime() : 0;
      const remaining = Math.max(0, 35000 - elapsed);
      if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = setTimeout(() => {
        const session = callSessionRef.current;
        if (session && sameId(session.callSessionId, activeCall.callSessionId) && callStateRef.current === 'incoming') {
          closeIncomingAsMissed(session, activeCall.hostUserId);
        }
      }, remaining);

      userService.getUserProfile(activeCall.hostUserId).then((profile) => {
        if (cancelled || !profile) return;
        const name = profile.displayName || [profile.firstName, profile.middleName, profile.lastName]
          .filter(Boolean).join(' ').trim() || profile.fullName || profile.username || 'Người dùng';
        setRemoteUser({ id: activeCall.hostUserId, name, avatar: profile.avatarUrl || profile.avatar || '' });
      }).catch(() => {});
    };

    // Check incoming call on mount once, on focus/visible, and every time the call channel (re)connects
    const recoveryTimer = setTimeout(recoverIncomingCall, 700);
    const handleFocus = () => { void recoverIncomingCall(); };
    const handleVisible = () => { if (document.visibilityState === 'visible') void recoverIncomingCall(); };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisible);
    const offReconnect = callWebSocketService.onReconnect(() => { void recoverIncomingCall(); });

    return () => {
      cancelled = true;
      clearTimeout(recoveryTimer);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisible);
      offReconnect();
    };
  }, [isAuthenticated, user?.id]);

  // Create or retrieve local media stream
  const acquireMediaStream = async (type: MediaType): Promise<MediaStream> => {
    const adopt = (stream: MediaStream) => {
      localStreamRef.current = stream;
      setLocalStream(stream);
      const videoTrack = stream.getVideoTracks()[0] || null;
      camTrackRef.current = videoTrack;
      // Cuộc gọi thoại hoặc không có camera: bắt đầu ở trạng thái "camera tắt" để nút camera cho phép bật sau
      setIsVideoMuted(!videoTrack);
      return stream;
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === 'VIDEO' ? CAMERA_CONSTRAINTS : false,
      });
      return adopt(stream);
    } catch (err: any) {
      console.warn('[CallContext] Camera/Mic access denied or unavailable, trying audio-only:', err);
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        adopt(audioStream);
        if (type === 'VIDEO') {
          // Do not leave the interface showing an enabled camera when the
          // browser only granted microphone access.
          toastRef.current.showWarning('Không truy cập được camera. Bạn đã vào cuộc gọi bằng âm thanh; bấm nút camera để cấp quyền và bật lại.');
        }
        return audioStream;
      } catch (audioErr) {
        console.error('[CallContext] Microphone access also failed:', audioErr);
        throw audioErr;
      }
    }
  };

  // REST fallback for an ACCEPT signal that is lost while the caller's STOMP
  // connection reconnects. The join endpoint is authoritative, so never keep
  // ringing once any invited participant has actually joined the session.
  useEffect(() => {
    if (callState !== 'calling' || !callSession || !user?.id) return;

    let disposed = false;
    const syncAcceptedParticipant = async () => {
      const active = await callService.getActiveCall(true);
      if (disposed || !active || !sameId(active.callSessionId, callSession.callSessionId)) return;
      const connectedOthers = active.participants.filter(
        (participant) => !sameId(participant.userId, user.id) && participant.status === 'CONNECTED'
      );
      if (connectedOthers.length === 0) return;

      callAudio.stopAll();
      if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);
      setCallSession(active);
      callSessionRef.current = active;
      callStateRef.current = 'connected';
      setCallState('connected');
      startDurationTimer();
      if (active.channelType === 'GROUP') {
        setSessionParticipants(active.participants || []);
        void ensureProfiles(active.participants.map((participant) => participant.userId));
      }

      for (const participant of connectedOthers) {
        offerToPeer(active.callSessionId, participant.userId)
          .catch((e) => console.warn('[CallContext] Fallback offer generation notice:', e));
      }
    };

    syncAcceptedParticipant();
    const interval = setInterval(syncAcceptedParticipant, 1200);
    return () => {
      disposed = true;
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callSession, callState, user?.id]);

  // Cuộc gọi nhóm: theo dõi ai đã vào/ra để số người và các ô luôn đúng (không chỉ dựa vào luồng hình/tiếng đã tới)
  useEffect(() => {
    if (!callSession || callSession.channelType !== 'GROUP' || (callState !== 'calling' && callState !== 'connected')) return;
    let disposed = false;
    const tick = () => {
      if (!disposed) void refreshSessionParticipants();
    };
    tick();
    const interval = setInterval(tick, 3000);
    return () => {
      disposed = true;
      clearInterval(interval);
    };
  }, [callSession?.callSessionId, callSession?.channelType, callState, refreshSessionParticipants]);

  // Periodically verify active call status on the server while connected.
  // If the remote peer closed their tab, network crashed, or hung up,
  // this guarantees the remaining client closes automatically.
  useEffect(() => {
    if (callState !== 'connected' || !callSession || !user?.id) return;

    let disposed = false;
    const checkCallLiveness = async () => {
      try {
        const active = await callService.getActiveCall(true);
        if (disposed) return;
        if (!active || active.status === 'ENDED' || !sameId(active.callSessionId, callSession.callSessionId)) {
          console.log('[CallContext] Server call session ended or inactive, terminating locally');
          terminateRef.current('Cuộc gọi đã kết thúc');
          return;
        }
        if (active.channelType === 'DIRECT') {
          const otherParticipant = active.participants?.find((p) => !sameId(p.userId, user.id));
          if (otherParticipant && (otherParticipant.status === 'LEFT' || otherParticipant.status === 'DECLINED')) {
            console.log('[CallContext] Remote participant has left, terminating locally');
            terminateRef.current('Người dùng đã ngắt kết nối');
          }
        }
      } catch {
        // Transient network flicker, continue
      }
    };

    const interval = setInterval(checkCallLiveness, 8000);
    return () => {
      disposed = true;
      clearInterval(interval);
    };
  }, [callSession, callState, user?.id]);

  // Handle unexpected browser close / refresh
  useEffect(() => {
    const handleUnload = () => {
      const active = callSessionRef.current;
      if (active) {
        try {
          const targetId = remoteUserRef.current?.id || null;
          callWebSocketService.sendSignal(active.callSessionId, targetId, 'LEAVE');
        } catch {}
      }
    };

    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
    };
  }, []);

  // Start outgoing call
  const startCall = async (targetUser: CallUserInfo, type: MediaType, conversationId?: string) => {
    if (callStateRef.current !== 'idle') {
      toastRef.current.showWarning('Bạn đang trong một cuộc gọi');
      return;
    }

    try {
      setMediaType(type);
      mediaTypeRef.current = type;
      setRemoteUser(targetUser);
      remoteUserRef.current = targetUser;
      callStateRef.current = 'calling';
      setCallState('calling');
      setIsMinimized(false);

      // A connected/subscribed socket is required so signaling is ready on
      // this client before a call session is created.
      const socketReady = await callWebSocketService.connect(user?.id);
      if (!socketReady) {
        throw new Error('Không thể kết nối máy chủ cuộc gọi');
      }

      // 1. Acquire media stream (mic/camera)
      await acquireMediaStream(type);

      // 2. Play ringback tone
      callAudio.startRingbackTone();

      // 3. Call REST API to initiate session
      const session = await initiateWithRecovery({
        channelType: 'DIRECT',
        mediaType: type,
        conversationId: conversationId || undefined,
        targetUserIds: [targetUser.id],
      });

      callSessionRef.current = session;
      setCallSession(session);
      callWebSocketService.subscribeCallRoom(session.callSessionId);

      // 4. Timeout after 35 seconds if no response
      if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = setTimeout(() => {
        if (callSessionRef.current && sameId(callSessionRef.current.callSessionId, session.callSessionId)) {
          callAudio.playCallEndedTone();
          toastRef.current.showInfo('Người dùng không trả lời');
          recordCallToHistory('MISSED', 'LEFT', 0);
          endSession(session, targetUser.id).finally(() => {
            cleanupCall();
            callStateRef.current = 'idle';
            setCallState('idle');
            setCallSession(null);
            setRemoteUser(null);
          });
        }
      }, 35000);
    } catch (err: any) {
      console.error('[CallContext] Error starting call:', err);
      cleanupCall();
      callStateRef.current = 'idle';
      callSessionRef.current = null;
      setCallState('idle');
      setCallSession(null);
      setRemoteUser(null);
      toastRef.current.showError('Không thể bắt đầu cuộc gọi: ' + (err.response?.data?.message || err.message || 'Lỗi thiết bị'));
    }
  };

  // Start a Facebook-style group call. The backend creates one shared session
  // and sends an incoming-call signal to every other group member; each member
  // that accepts receives a separate WebRTC connection in the same session.
  const startGroupCall = async (groupName: string, memberIds: string[], type: MediaType, conversationId: string) => {
    if (callStateRef.current !== 'idle') {
      toastRef.current.showWarning('Bạn đang trong một cuộc gọi');
      return;
    }

    const targets = [...new Set(memberIds.map(String))].filter((id) => id && !sameId(id, user?.id));
    if (targets.length === 0) {
      toastRef.current.showWarning('Nhóm cần có ít nhất một thành viên khác để gọi');
      return;
    }

    try {
      setMediaType(type);
      mediaTypeRef.current = type;
      const groupUser = { id: `group:${conversationId}`, name: groupName, avatar: '' };
      setRemoteUser(groupUser);
      remoteUserRef.current = groupUser;
      callStateRef.current = 'calling';
      setCallState('calling');
      setIsMinimized(false);

      const socketReady = await callWebSocketService.connect(user?.id);
      if (!socketReady) throw new Error('Không thể kết nối máy chủ cuộc gọi');

      await acquireMediaStream(type);
      callAudio.startRingbackTone();

      const session = await initiateWithRecovery({
        channelType: 'GROUP',
        mediaType: type,
        conversationId,
        targetUserIds: targets,
      });

      callSessionRef.current = session;
      setCallSession(session);
      setSessionParticipants(session.participants || []);
      void ensureProfiles((session.participants || []).map((participant) => participant.userId));
      callWebSocketService.subscribeCallRoom(session.callSessionId);

      if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = setTimeout(() => {
        if (callSessionRef.current && sameId(callSessionRef.current.callSessionId, session.callSessionId) && callStateRef.current === 'calling') {
          callAudio.playCallEndedTone();
          toastRef.current.showInfo('Chưa có thành viên nào trả lời cuộc gọi');
          recordCallToHistory('MISSED', 'LEFT', 0);
          endSession(session, null).finally(() => {
            cleanupCall();
            callStateRef.current = 'idle';
            setCallState('idle');
            setCallSession(null);
            setRemoteUser(null);
          });
        }
      }, 35000);
    } catch (err: any) {
      console.error('[CallContext] Error starting group call:', err);
      cleanupCall();
      callStateRef.current = 'idle';
      callSessionRef.current = null;
      setCallState('idle');
      setCallSession(null);
      setRemoteUser(null);
      toastRef.current.showError('Không thể bắt đầu cuộc gọi nhóm: ' + (err.response?.data?.message || err.message || 'Lỗi thiết bị'));
    }
  };

  // Callee accepts incoming call
  const acceptCall = async () => {
    const session = callSessionRef.current;
    const caller = remoteUserRef.current;
    if (!session || !caller) return;
    callAudio.stopAll();
    if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);

    acceptingRef.current = true;
    try {
      callStateRef.current = 'connected';
      setCallState('connected');
      setIsMinimized(false);

      // 1. Acquire media stream
      await acquireMediaStream(mediaTypeRef.current);

      // 2. Call backend join API
      const joined = await callService.joinCall(session.callSessionId);
      callWebSocketService.subscribeCallRoom(session.callSessionId);
      if (joined?.participants) {
        setSessionParticipants(joined.participants);
        void ensureProfiles(joined.participants.map((participant) => participant.userId));
      }

      // 3. Create peer connection
      createPeerConnection(session.callSessionId, caller.id);

      // 4. Send ACCEPT signal to Caller
      callWebSocketService.sendSignal(session.callSessionId, caller.id, 'ACCEPT');

      // 5. Start timer
      startDurationTimer();
    } catch (err: any) {
      console.error('[CallContext] Error accepting call:', err);
      cleanupCall();
      callStateRef.current = 'idle';
      callSessionRef.current = null;
      setCallState('idle');
      setCallSession(null);
      setRemoteUser(null);
      toastRef.current.showError('Không thể kết nối cuộc gọi');
      return;
    } finally {
      acceptingRef.current = false;
    }

    // Những người khác nghe máy trong lúc mình còn đang xin camera/mic: giờ đã sẵn sàng, tiếp nhận họ
    const deferred = deferredAcceptsRef.current;
    deferredAcceptsRef.current = [];
    deferred.forEach((signal) => {
      void handleSignalRef.current(signal);
    });
    if (session.channelType === 'GROUP') void refreshSessionParticipants();
  };

  // Callee rejects incoming call
  const rejectCall = async () => {
    const session = callSessionRef.current;
    if (!session) return;
    recordCallToHistory('REJECTED', 'DECLINED', 0);
    callAudio.stopAll();
    if (timeoutTimerRef.current) clearTimeout(timeoutTimerRef.current);

    const sessionId = session.callSessionId;
    const targetId = remoteUserRef.current?.id || null;

    try {
      callWebSocketService.sendSignal(sessionId, targetId, 'REJECT');
      await callService.rejectCall(sessionId);
    } catch {}

    cleanupCall();
    callSessionRef.current = null;
    remoteUserRef.current = null;
    callStateRef.current = 'idle';
    setCallState('idle');
    setCallSession(null);
    setRemoteUser(null);
  };

  // End active call
  const endCall = async () => {
    if (endingLocallyRef.current) return;
    endingLocallyRef.current = true;
    callAudio.playCallEndedTone();
    const dur = callStartTimeRef.current ? Math.max(0, Math.round((Date.now() - callStartTimeRef.current) / 1000)) : 0;
    recordCallToHistory('ENDED', 'LEFT', dur);
    const session = callSessionRef.current;
    const sessionId = session?.callSessionId;
    const targetId = remoteUserRef.current?.id ||
      session?.participants?.find((p) => !sameId(p.userId, userIdRef.current))?.userId ||
      (session && !sameId(session.hostUserId, userIdRef.current) ? session.hostUserId : null) ||
      null;

    // Hiện "Cuộc gọi kết thúc" ngay rồi mới báo máy chủ, để tín hiệu kết thúc dội về không làm modal đóng rồi mở lại
    callStateRef.current = 'ended';
    setCallState('ended');
    if (sessionId && session) {
      await endSession(session, targetId);
    }

    setTimeout(() => {
      cleanupCall();
      callSessionRef.current = null;
      remoteUserRef.current = null;
      callStateRef.current = 'idle';
      setCallState('idle');
      setCallSession(null);
      setRemoteUser(null);
      endingLocallyRef.current = false;
    }, 800);
  };

  // ---- Mic / camera / chia sẻ màn hình -----------------------------------------------------------------------------

  const notifyMedia = (type: 'TOGGLE_AUDIO' | 'TOGGLE_VIDEO', audioMuted: boolean, videoMuted: boolean) => {
    const session = callSessionRef.current;
    if (!session) return;
    callService.toggleMedia(session.callSessionId, audioMuted, videoMuted).catch(() => {});
    callWebSocketService.sendSignal(
      session.callSessionId,
      session.channelType === 'GROUP' ? null : remoteUserRef.current?.id || null,
      type,
      type === 'TOGGLE_AUDIO' ? { audioMuted } : { videoMuted }
    );
  };

  // Toggle Microphone
  const toggleAudio = () => {
    if (!localStreamRef.current) return;
    const audioTrack = localStreamRef.current.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      const muted = !audioTrack.enabled;
      setIsAudioMuted(muted);
      notifyMedia('TOGGLE_AUDIO', muted, isVideoMutedRef.current);
    }
  };

  /** Đưa một track hình (camera, màn hình hoặc null = không gửi hình) vào mọi kết nối; thiếu "chỗ" gửi hình thì thương lượng lại. */
  const setOutgoingVideoTrack = async (track: MediaStreamTrack | null) => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getVideoTracks().forEach((existing) => {
        if (existing !== track) stream.removeTrack(existing);
      });
      if (track && !stream.getVideoTracks().includes(track)) stream.addTrack(track);
    }
    await Promise.all([...peerConnectionsRef.current.values()].map(async (peer) => {
      const transceiver = peer.getTransceivers().find(
        (item) => item.currentDirection !== 'stopped' && (item.sender.track?.kind === 'video' || item.receiver.track?.kind === 'video')
      );
      if (transceiver) {
        await transceiver.sender.replaceTrack(track);
        if (track) {
          if (stream) {
            try { transceiver.sender.setStreams(stream); } catch {}
          }
          if (transceiver.direction === 'recvonly') transceiver.direction = 'sendrecv';
          else if (transceiver.direction === 'inactive') transceiver.direction = 'sendonly';
        }
      } else if (track && stream) {
        peer.addTrack(track, stream);
      }
    }));
    setLocalStream(stream ? new MediaStream(stream.getTracks()) : null);
  };

  // Toggle Camera: tắt = dừng hẳn track (đèn camera tắt), bật = xin track mới và gắn vào mọi kết nối.
  // Cách này bật lại được cả khi cuộc gọi bắt đầu không có camera (cuộc gọi thoại, bị từ chối quyền, camera bận)
  // và khi hệ điều hành đã tự dừng camera lúc ứng dụng ở nền.
  const toggleVideo = async () => {
    if (!localStreamRef.current) {
      if (callStateRef.current === 'idle') return;
      const empty = new MediaStream();
      localStreamRef.current = empty;
      setLocalStream(empty);
    }

    if (!isVideoMutedRef.current) {
      // TẮT camera
      const cam = camTrackRef.current;
      camTrackRef.current = null;
      isVideoMutedRef.current = true;
      setIsVideoMuted(true);
      if (!isScreenSharingRef.current) {
        try { await setOutgoingVideoTrack(null); } catch (err) { console.warn('[CallContext] Could not release camera sender:', err); }
      }
      cam?.stop();
      notifyMedia('TOGGLE_VIDEO', isAudioMutedRef.current, true);
      return;
    }

    // BẬT camera
    try {
      const cameraStream = await navigator.mediaDevices.getUserMedia({ video: CAMERA_CONSTRAINTS, audio: false });
      const track = cameraStream.getVideoTracks()[0];
      if (!track) throw new Error('Không tìm thấy camera');
      camTrackRef.current = track;
      if (!isScreenSharingRef.current) {
        await setOutgoingVideoTrack(track);
      }
      isVideoMutedRef.current = false;
      setIsVideoMuted(false);
      notifyMedia('TOGGLE_VIDEO', isAudioMutedRef.current, false);
    } catch (error) {
      console.warn('[CallContext] Could not enable camera:', error);
      toastRef.current.showError('Không thể bật camera. Hãy kiểm tra quyền Camera hoặc đóng ứng dụng đang dùng camera.');
    }
  };

  const switchCamera = async () => {
    if (isVideoMutedRef.current || isScreenSharingRef.current || !camTrackRef.current) return;
    try {
      const track = await openNextCamera(camTrackRef.current, CAMERA_CONSTRAINTS);
      if (!track) return;
      camTrackRef.current = track;
      await setOutgoingVideoTrack(track);
    } catch (error) {
      console.warn('[CallContext] Could not switch camera:', error);
      toastRef.current.showError('Không thể đổi camera. Hãy thử lại hoặc tắt rồi bật lại camera.');
      // Camera cũ đã bị dừng: bật lại camera để không bị đen hình
      camTrackRef.current = null;
      isVideoMutedRef.current = true;
      setIsVideoMuted(true);
      notifyMedia('TOGGLE_VIDEO', isAudioMutedRef.current, true);
    }
  };

  const stopScreenShare = async () => {
    const screenTrack = screenTrackRef.current;
    screenTrackRef.current = null;
    if (screenTrack) {
      screenTrack.onended = null;
      screenTrack.stop();
    }
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    // Quay về camera nếu đang bật, không thì ngừng gửi hình
    try { await setOutgoingVideoTrack(camTrackRef.current); } catch (err) { console.warn('[CallContext] Restore camera after share failed:', err); }
    toastRef.current.showInfo('Đã dừng chia sẻ màn hình');
  };

  // Toggle Screen Sharing
  const toggleScreenShare = async () => {
    if (peerConnectionsRef.current.size === 0) return;

    if (isScreenSharingRef.current) {
      await stopScreenShare();
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenTrackRef.current = screenTrack;
      // Handle native "Stop Sharing" bar from browser
      screenTrack.onended = () => {
        if (screenTrackRef.current === screenTrack) void stopScreenShare();
      };
      isScreenSharingRef.current = true;
      await setOutgoingVideoTrack(screenTrack);
      setIsScreenSharing(true);
      toastRef.current.showSuccess('Đang chia sẻ màn hình');
    } catch (err) {
      screenTrackRef.current = null;
      isScreenSharingRef.current = false;
      console.warn('[CallContext] Screen share cancelled or rejected:', err);
    }
  };

  // ---- Giá trị cung cấp cho giao diện ------------------------------------------------------------------------------

  const callParticipants = useMemo<CallParticipantView[]>(() => {
    if (callSession?.channelType !== 'GROUP') return [];
    const myId = user?.id;
    const views = new Map<string, CallParticipantView>();

    sessionParticipants.forEach((participant) => {
      if (sameId(participant.userId, myId)) return;
      if (participant.status !== 'CONNECTED' && participant.status !== 'RINGING' && participant.status !== 'INVITED') return;
      const profile = participantProfiles[participant.userId];
      const media = participantMedia[participant.userId];
      views.set(participant.userId, {
        id: participant.userId,
        name: profile?.name || 'Thành viên',
        avatar: profile?.avatar || '',
        status: participant.status === 'CONNECTED' ? 'connecting' : 'ringing',
        stream: null,
        videoMuted: media?.videoMuted ?? participant.videoMuted ?? false,
        audioMuted: media?.audioMuted ?? participant.audioMuted ?? false,
      });
    });

    Object.values(remoteParticipants).forEach((remote) => {
      const profile = participantProfiles[remote.id];
      const media = participantMedia[remote.id];
      const previous = views.get(remote.id);
      views.set(remote.id, {
        id: remote.id,
        name: profile?.name || previous?.name || remote.name || 'Thành viên',
        avatar: profile?.avatar || previous?.avatar || remote.avatar || '',
        status: 'connected',
        stream: remote.stream,
        videoMuted: media?.videoMuted ?? remote.videoMuted ?? false,
        audioMuted: media?.audioMuted ?? previous?.audioMuted ?? false,
      });
    });

    return Array.from(views.values());
  }, [callSession?.channelType, sessionParticipants, remoteParticipants, participantProfiles, participantMedia, user?.id]);

  const participantCount = useMemo(
    () => (callSession?.channelType === 'GROUP' ? 1 + callParticipants.filter((participant) => participant.status !== 'ringing').length : callSession ? 2 : 0),
    [callSession, callParticipants]
  );

  return (
    <CallContext.Provider
      value={{
        callState,
        callSession,
        remoteUser,
        mediaType,
        localStream,
        remoteStream,
        remoteVideoMuted,
        remoteParticipants,
        callParticipants,
        participantCount,
        isAudioMuted,
        isVideoMuted,
        isScreenSharing,
        callDuration,
        isMinimized,
        isCallHistoryOpen,
        startCall,
        startGroupCall,
        acceptCall,
        rejectCall,
        endCall,
        toggleAudio,
        toggleVideo,
        switchCamera,
        toggleScreenShare,
        setIsMinimized,
        setIsCallHistoryOpen,
        callHistory,
        loadingCallHistory,
        callUserProfiles,
        refreshCallHistory: fetchCallHistory,
      }}
    >
      {children}
    </CallContext.Provider>
  );
};

export const useCall = () => {
  const context = useContext(CallContext);
  if (!context) {
    throw new Error('useCall must be used within a CallProvider');
  }
  return context;
};
