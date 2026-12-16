import { Client, StompSubscription } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { WebRtcSignal } from './callService';
import { api } from './axiosClient';
import { authService } from './authService';
import { store } from '../store/store';
import { getWebSocketUrl } from '../utils/wsUrl';
import { setAccessToken } from '../store/slices/authSlice';
import { getFreshAccessToken } from "../utils/freshAccessToken";

type SignalCallback = (signal: WebRtcSignal) => void;

function getUserIdFromToken(): string | null {
  try {
    const token = store.getState().auth.accessToken;
    if (!token) return null;
    const payload = JSON.parse(
      decodeURIComponent(
        atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      )
    );
    return payload.sub || payload.userId || null;
  } catch {
    return null;
  }
}

class CallWebSocketService {
  private client: Client | null = null;
  private connected: boolean = false;
  private currentUserId: string | null = null;
  private userQueueSub: StompSubscription | null = null;
  private userTopicSub: StompSubscription | null = null;
  private roomSubs: Map<string, StompSubscription> = new Map();
  /** Các phòng cuộc gọi cần nghe: đăng ký lại sau mỗi lần nối lại, vì đăng ký của kết nối cũ mất khi socket đứt. */
  private desiredRooms: Map<string, SignalCallback | undefined> = new Map();
  private signalCallbacks: Set<SignalCallback> = new Set();
  private reconnectListeners: Set<() => void> = new Set();
  private connectWaiters: Array<(ok: boolean) => void> = [];
  private connectionPromise: Promise<boolean> | null = null;
  private recentSignalKeys: Map<string, number> = new Map();

  public isConnected(): boolean {
    // `active` only means that STOMP is trying to connect. Subscribing while
    // it is active but before the underlying socket is connected throws
    // "There is no underlying STOMP connection".
    return this.connected && this.client !== null && this.client.active && this.client.connected;
  }

  /** Chờ client STOMP đang tự nối lại (mất mạng thoáng qua) thay vì dựng thêm một client thứ hai. */
  private waitForConnection(timeoutMs: number): Promise<boolean> {
    if (this.isConnected()) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const waiter = (ok: boolean) => {
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => {
        this.connectWaiters = this.connectWaiters.filter((item) => item !== waiter);
        resolve(false);
      }, timeoutMs);
      this.connectWaiters.push(waiter);
    });
  }

  private flushConnectWaiters(ok: boolean) {
    const waiters = this.connectWaiters;
    this.connectWaiters = [];
    waiters.forEach((waiter) => waiter(ok));
  }

  public async connect(userId?: string): Promise<boolean> {
    if (userId) {
      this.currentUserId = userId;
      try { localStorage.removeItem('currentUserId'); } catch {}
    } else if (!this.currentUserId) {
      this.currentUserId = getUserIdFromToken();
    }

    if (this.isConnected()) {
      if (this.currentUserId && (!this.userQueueSub || !this.userTopicSub)) {
        this.subscribeUserChannels(this.currentUserId);
      }
      return true;
    }

    if (this.connectionPromise) {
      return this.connectionPromise;
    }

    // Socket vừa đứt nhưng client STOMP vẫn đang tự nối lại: chờ nó, không tạo client mới.
    if (this.client && this.client.active) {
      return this.waitForConnection(8000);
    }

    // Redux is intentionally memory-only, so it is empty after a hard reload.
    // Refresh the HttpOnly-cookie session before opening STOMP; otherwise a
    // user who is visibly logged in cannot start or receive any call.
    let token = store.getState().auth.accessToken;
    if (!token) {
      try {
        const refreshedToken = await authService.refreshToken();
        if (refreshedToken) {
          token = refreshedToken;
          store.dispatch(setAccessToken(refreshedToken));
        }
      } catch (error) {
        console.warn('[CallWS] Session refresh failed before WebSocket connection', error);
      }
    }
    if (!token) {
      console.warn('[CallWS] Cannot connect: No token available');
      return false;
    }

    // Trong lúc làm mới phiên có thể đã có lời gọi connect() khác dựng xong client
    if (this.isConnected()) return true;
    if (this.connectionPromise) return this.connectionPromise;
    if (this.client && this.client.active) return this.waitForConnection(8000);

    this.connectionPromise = new Promise<boolean>((resolve) => {
      // Connect through API gateway (port 8080) or configured URL
      const wsUrl = getWebSocketUrl('/ws-call', import.meta.env.VITE_CALL_WS_URL);

      this.client = new Client({
        webSocketFactory: () => new SockJS(wsUrl),
        // Token còn hạn cho mỗi lần (nối lại): store chỉ được làm mới khi có request HTTP gặp 401
        beforeConnect: async (client) => {
          const freshToken = await getFreshAccessToken();
          if (freshToken) {
            client.connectHeaders = {
              Authorization: `Bearer ${freshToken}`,
              access_token: freshToken,
            };
          }
        },
        connectHeaders: {
          Authorization: `Bearer ${token}`,
          access_token: token,
        },
        reconnectDelay: 4000,
        heartbeatIncoming: 10000,
        heartbeatOutgoing: 10000,
        debug: (str) => {
          if (import.meta.env.DEV) {
            // console.log('[CallWS Debug]:', str);
          }
        },
        onConnect: () => {
          console.log('[CallWS] Connected successfully to Call WebSocket broker.');
          this.connected = true;
          this.connectionPromise = null;
          // Kết nối STOMP mới không có đăng ký nào của kết nối trước. Nếu giữ tham chiếu cũ thì subscribeUserChannels
          // tưởng đã đăng ký rồi bỏ qua, và máy này không nhận được cuộc gọi đến cho tới khi tải lại trang.
          this.userQueueSub = null;
          this.userTopicSub = null;
          this.roomSubs.clear();

          let activeUserId = this.currentUserId || getUserIdFromToken();

          if (activeUserId) {
            this.currentUserId = activeUserId;
            // Allow STOMP to finish installing its WebSocket before creating
            // subscriptions. This also ignores a stale callback from a client
            // that was replaced while reconnecting.
            const connectedClient = this.client;
            setTimeout(() => {
              if (this.client === connectedClient && this.isConnected()) {
                this.subscribeUserChannels(activeUserId!);
                this.resubscribeRooms();
                this.reconnectListeners.forEach((listener) => {
                  try {
                    listener();
                  } catch (e) {
                    console.error('[CallWS] Error in reconnect listener:', e);
                  }
                });
              }
            }, 0);
          } else {
            console.warn('[CallWS] Connected but no activeUserId found to subscribe.');
          }

          resolve(true);
          this.flushConnectWaiters(true);
        },
        onStompError: (frame) => {
          console.error('[CallWS] STOMP error frame:', frame.headers['message'], frame.body);
          this.connected = false;
          this.connectionPromise = null;
          resolve(false);
        },
        onWebSocketClose: () => {
          this.connected = false;
        },
        onDisconnect: () => {
          this.connected = false;
          this.connectionPromise = null;
          this.userQueueSub = null;
          this.userTopicSub = null;
          this.roomSubs.clear();
        },
      });

      this.client.activate();

      setTimeout(() => {
        if (!this.connected) {
          this.connectionPromise = null;
          resolve(false);
        }
      }, 8000);
    });

    return this.connectionPromise;
  }

  public subscribeUserChannels(userId: string) {
    this.currentUserId = userId;
    if (!this.isConnected() || !this.client) return;

    // 1. Subscribe to User Queue
    if (!this.userQueueSub) {
      try {
        this.userQueueSub = this.client.subscribe('/user/queue/call-signal', (msg) => {
          try {
            const signal: WebRtcSignal = JSON.parse(msg.body);
            this.dispatchSignal(signal);
          } catch (e) {
            console.error('[CallWS] Parse user queue signal error:', e);
          }
        });
      } catch (err) {
        console.error('[CallWS] Failed to subscribe /user/queue/call-signal:', err);
      }
    }

    // 2. Subscribe to fallback Topic /topic/call-user.{userId}
    if (!this.userTopicSub) {
      try {
        this.userTopicSub = this.client.subscribe(`/topic/call-user.${userId}`, (msg) => {
          try {
            const signal: WebRtcSignal = JSON.parse(msg.body);
            this.dispatchSignal(signal);
          } catch (e) {
            console.error('[CallWS] Parse topic call-user error:', e);
          }
        });
      } catch (err) {
        console.error('[CallWS] Failed to subscribe fallback topic:', err);
      }
    }
  }

  private subscribeRoomNow(callSessionId: string, onRoomSignal?: SignalCallback) {
    if (!this.isConnected() || !this.client || this.roomSubs.has(callSessionId)) return;
    const topic = `/topic/call/${callSessionId}`;
    try {
      const sub = this.client.subscribe(topic, (msg) => {
        try {
          const signal: WebRtcSignal = JSON.parse(msg.body);
          this.dispatchSignal(signal);
          onRoomSignal?.(signal);
        } catch (e) {
          console.error('[CallWS] Parse room signal error:', e);
        }
      });
      this.roomSubs.set(callSessionId, sub);
    } catch (err) {
      console.error(`[CallWS] Failed to subscribe ${topic}:`, err);
    }
  }

  private resubscribeRooms() {
    this.desiredRooms.forEach((callback, callSessionId) => this.subscribeRoomNow(callSessionId, callback));
  }

  public subscribeCallRoom(callSessionId: string, onRoomSignal?: SignalCallback): () => void {
    // Ghi nhớ phòng cần nghe kể cả khi socket đang đứt: sẽ đăng ký ngay khi nối lại
    this.desiredRooms.set(callSessionId, onRoomSignal);
    this.subscribeRoomNow(callSessionId, onRoomSignal);

    return () => {
      this.unsubscribeCallRoom(callSessionId);
    };
  }

  public unsubscribeCallRoom(callSessionId: string) {
    this.desiredRooms.delete(callSessionId);
    const sub = this.roomSubs.get(callSessionId);
    if (sub) {
      try {
        sub.unsubscribe();
      } catch {}
      this.roomSubs.delete(callSessionId);
    }
  }

  /** Thoát mọi phòng cuộc gọi (gọi khi cuộc gọi kết thúc để không giữ đăng ký của phiên cũ). */
  public unsubscribeAllCallRooms() {
    Array.from(this.desiredRooms.keys()).forEach((callSessionId) => this.unsubscribeCallRoom(callSessionId));
    Array.from(this.roomSubs.keys()).forEach((callSessionId) => this.unsubscribeCallRoom(callSessionId));
  }

  public onSignal(callback: SignalCallback): () => void {
    this.signalCallbacks.add(callback);
    return () => {
      this.signalCallbacks.delete(callback);
    };
  }

  /** Gọi mỗi khi kênh cuộc gọi (nối lại) sẵn sàng: nơi nghe dùng để lấy lại cuộc gọi đang đổ chuông đã lỡ trong lúc đứt. */
  public onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  private dispatchSignal(signal: WebRtcSignal) {
    // The server deliberately publishes to the authenticated user queue and a
    // topic fallback.  A client subscribed to both must process that one
    // logical signal only once (especially INCOMING_CALL and REJECT).
    // `timestamp` do máy chủ đóng một lần cho mỗi tín hiệu nên hai bản sao (queue + topic) trùng khoá, còn hai lần bật/tắt
    // camera liên tiếp có timestamp khác nhau thì không bị coi là trùng.
    const key = [
      signal.callSessionId,
      signal.senderId || '',
      signal.signalType,
      signal.timestamp || '',
      JSON.stringify(signal.sdp || signal.candidate || {
        audioMuted: signal.audioMuted,
        videoMuted: signal.videoMuted,
        mediaType: signal.mediaType,
      }),
    ].join('|');
    const now = Date.now();
    const seenAt = this.recentSignalKeys.get(key);
    if (seenAt && now - seenAt < 5000) return;
    this.recentSignalKeys.set(key, now);
    this.recentSignalKeys.forEach((timestamp, cachedKey) => {
      if (now - timestamp > 10000) this.recentSignalKeys.delete(cachedKey);
    });

    this.signalCallbacks.forEach((cb) => {
      try {
        cb(signal);
      } catch (e) {
        console.error('[CallWS] Error in signal callback:', e);
      }
    });
  }

  public sendSignal(
    callSessionId: string,
    targetUserId: string | null,
    signalType: WebRtcSignal['signalType'],
    extra?: {
      sdp?: any;
      candidate?: any;
      audioMuted?: boolean;
      videoMuted?: boolean;
    }
  ): boolean {
    if (!this.isConnected() || !this.client) {
      console.warn('[CallWS] Cannot send signal: client not connected');
      return false;
    }

    const payload = {
      callSessionId,
      senderId: this.currentUserId,
      targetUserId: targetUserId || undefined,
      signalType,
      sdp: extra?.sdp,
      candidate: extra?.candidate,
      audioMuted: extra?.audioMuted,
      videoMuted: extra?.videoMuted,
    };

    try {
      this.client.publish({
        destination: `/app/call.signal/${callSessionId}`,
        body: JSON.stringify(payload),
      });
      return true;
    } catch (err) {
      console.error('[CallWS] Failed to publish signal:', err);
      return false;
    }
  }

  public disconnect() {
    if (this.client) {
      try {
        this.client.deactivate();
      } catch {}
      this.client = null;
    }
    this.connected = false;
    this.connectionPromise = null;
    this.userQueueSub = null;
    this.userTopicSub = null;
    this.roomSubs.clear();
    this.desiredRooms.clear();
    this.recentSignalKeys.clear();
    this.flushConnectWaiters(false);
    // signalCallbacks và reconnectListeners do React đăng ký theo vòng đời component: không xoá ở đây, nếu không đăng xuất
    // rồi đăng nhập lại (hay isAuthenticated nhấp nháy khi làm mới token) sẽ làm CallContext điếc vĩnh viễn.
  }
}

export const callWebSocketService = new CallWebSocketService();
