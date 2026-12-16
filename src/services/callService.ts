import { api } from './axiosClient';

export type ChannelType = 'DIRECT' | 'GROUP';
export type MediaType = 'AUDIO' | 'VIDEO';
export type CallStatus = 'INITIATED' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'REJECTED';
export type ParticipantRole = 'HOST' | 'PARTICIPANT';
export type ParticipantStatus = 'INVITED' | 'RINGING' | 'CONNECTED' | 'DECLINED' | 'LEFT' | 'BUSY' | 'BANNED';

export interface CallParticipant {
  userId: string;
  role: ParticipantRole;
  status: ParticipantStatus;
  audioMuted: boolean;
  videoMuted: boolean;
}

export interface CallSession {
  callSessionId: string;
  channelType: ChannelType;
  mediaType: MediaType;
  conversationId?: string | null;
  hostUserId: string;
  status: CallStatus;
  startedAt?: string;
  participants: CallParticipant[];
}

export interface CallHistoryItem {
  callSessionId: string;
  channelType: ChannelType;
  mediaType: MediaType;
  conversationId?: string | null;
  hostUserId: string;
  status: CallStatus;
  startedAt?: string;
  endedAt?: string;
  durationInSeconds: number;
  myRole: ParticipantRole;
  myStatus: ParticipantStatus;
  participantUserIds?: string[];
}

export interface InitiateCallRequest {
  channelType: ChannelType;
  mediaType: MediaType;
  conversationId?: string;
  targetUserIds: string[];
}

export interface WebRtcSignal {
  callSessionId: string;
  senderId?: string;
  targetUserId?: string;
  signalType:
    | 'INCOMING_CALL'
    | 'OFFER'
    | 'ANSWER'
    | 'ICE_CANDIDATE'
    | 'RINGING'
    | 'ACCEPT'
    | 'REJECT'
    | 'LEAVE'
    | 'END_CALL'
    | 'TOGGLE_AUDIO'
    | 'TOGGLE_VIDEO'
    | 'KICK_PARTICIPANT';
  mediaType?: MediaType;
  channelType?: ChannelType;
  sdp?: any;
  candidate?: any;
  audioMuted?: boolean;
  videoMuted?: boolean;
  timestamp?: string;
}

let inFlightActiveCall: Promise<CallSession | null> | null = null;
let activeCallCache: { data: CallSession | null; timestamp: number } | null = null;
const ACTIVE_CALL_TTL_MS = 5000;

export const callService = {
  // Initiate a new 1-1 or group call
  async initiateCall(request: InitiateCallRequest): Promise<CallSession> {
    activeCallCache = null;
    const response = await api.post('/calls/initiate', request);
    return response.data?.data || response.data;
  },

  // Join an ongoing call session
  async joinCall(callSessionId: string): Promise<CallSession> {
    activeCallCache = null;
    const response = await api.post(`/calls/${callSessionId}/join`);
    return response.data?.data || response.data;
  },

  // Reject / decline an incoming call
  async rejectCall(callSessionId: string, missed = false): Promise<void> {
    activeCallCache = null;
    await api.post(`/calls/${callSessionId}/reject`, null, { params: missed ? { missed: true } : undefined });
  },

  // Leave active call session
  async leaveCall(callSessionId: string): Promise<void> {
    activeCallCache = null;
    await api.post(`/calls/${callSessionId}/leave`);
  },

  // End call for all (host only)
  async endCall(callSessionId: string): Promise<void> {
    activeCallCache = null;
    await api.post(`/calls/${callSessionId}/end`);
  },

  // Toggle mic/camera status on server
  async toggleMedia(callSessionId: string, audioMuted?: boolean, videoMuted?: boolean): Promise<void> {
    await api.put(`/calls/${callSessionId}/media`, { audioMuted, videoMuted });
  },

  // Get current active call session of current user
  // `force`: bỏ qua bản nhớ tạm 5 giây (cần khi đang theo dõi ai vừa vào/ra cuộc gọi nhóm, nếu không danh sách trễ tới 5 giây)
  async getActiveCall(force = false): Promise<CallSession | null> {
    if (!force && activeCallCache && Date.now() - activeCallCache.timestamp < ACTIVE_CALL_TTL_MS) {
      return activeCallCache.data;
    }
    if (inFlightActiveCall) {
      return inFlightActiveCall;
    }
    inFlightActiveCall = (async () => {
      try {
        const response = await api.get('/calls/active');
        const data = response.data?.data || response.data || null;
        activeCallCache = { data, timestamp: Date.now() };
        return data;
      } catch {
        return null;
      } finally {
        inFlightActiveCall = null;
      }
    })();
    return inFlightActiveCall;
  },

  // Get call session by ID
  async getCallSession(callSessionId: string): Promise<CallSession | null> {
    try {
      const response = await api.get(`/calls/${callSessionId}`);
      return response.data?.data || response.data;
    } catch {
      return null;
    }
  },

  // Get call session for a post (live stream room)
  async getCallSessionByPost(postId: string): Promise<CallSession | null> {
    try {
      const response = await api.get(`/calls/post/${postId}`);
      return response.data?.data || response.data;
    } catch {
      return null;
    }
  },

  // Join call session by post ID (viewer joining live room)
  async joinCallByPost(postId: string): Promise<CallSession | null> {
    try {
      const response = await api.post(`/calls/post/${postId}/join`);
      return response.data?.data || response.data;
    } catch {
      return null;
    }
  },

  // Leave call session by post ID (viewer leaving live room)
  async leaveCallByPost(postId: string): Promise<void> {
    try {
      await api.post(`/calls/post/${postId}/leave`);
    } catch (e) {
      console.warn('leaveCallByPost notice:', e);
    }
  },

  // End call session by post ID (host only)
  async endCallByPost(postId: string): Promise<void> {
    try {
      await api.post(`/calls/post/${postId}/end`);
    } catch (e) {
      console.warn('endCallByPost notice:', e);
    }
  },

  // Ban viewer from post live room (host only)
  async banViewerFromPost(postId: string, targetUserId: string): Promise<void> {
    await api.post(`/calls/post/${postId}/ban/${targetUserId}`);
  },

  // Unban viewer from post live room (host only)
  async unbanViewerFromPost(postId: string, targetUserId: string): Promise<void> {
    await api.post(`/calls/post/${postId}/unban/${targetUserId}`);
  },

  // Get call history with pagination
  async getCallHistory(page: number = 1, size: number = 20): Promise<{ content: CallHistoryItem[]; totalElements: number; totalPages: number }> {
    const response = await api.get('/calls/history', { params: { page, size } });
    const data = response.data?.data || response.data;
    return {
      content: data?.content || (Array.isArray(data) ? data : []),
      totalElements: data?.totalElements ?? (Array.isArray(data) ? data.length : 0),
      totalPages: data?.totalPages ?? 1,
    };
  },
};
