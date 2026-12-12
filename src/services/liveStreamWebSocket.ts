import { Client, StompSubscription } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { store } from '../store/store';
import { getWebSocketUrl } from '../utils/wsUrl';
import { getFreshAccessToken } from '../utils/freshAccessToken';

export interface LiveWebRtcSignal {
  callSessionId?: string;
  postId?: string;
  senderId?: string;
  targetUserId?: string;
  signalType:
    | 'OFFER'
    | 'ANSWER'
    | 'ICE_CANDIDATE'
    | 'ACCEPT'
    | 'LEAVE'
    | 'END_CALL'
    | 'VIEWER_COUNT'
    | 'LIVE_COMMENT'
    | 'LIVE_REACTION'
    | 'KICK_PARTICIPANT'
    | 'LIVE_SETTINGS';
  sdp?: any;
  candidate?: any;
  viewerCount?: number;
  payload?: any;
}

/** Sự kiện bình luận của bài viết do máy chủ phát (Redis -> call-service). Chỉ có mã định danh và số đếm, nội dung tải lại qua REST. */
export interface PostRealtimeEvent {
  event: "COMMENT_CREATED" | "COMMENT_DELETED" | "REACTION_CHANGED";
  postId: string;
  commentId?: string;
  parentCommentId?: string | null;
  authorId?: string;
  commentCount?: number;
  likesCount?: number;
}

/** Bài vừa xuất bản (mọi đường: đăng thẳng, media xử lý xong, hẹn giờ, nhóm duyệt). Chỉ mã định danh; nội dung tải qua REST. */
export interface FeedRealtimeEvent {
  event: "POST_PUBLISHED";
  postId: string;
  authorId?: string;
  privacy?: string | null;
  groupId?: string | null;
}

type LiveSignalCallback = (signal: LiveWebRtcSignal) => void;
type FeedEventCallback = (event: FeedRealtimeEvent) => void;
type PostEventCallback = (event: PostRealtimeEvent) => void;

interface PostTopicEntry {
  refs: number;
  callbacks: Set<PostEventCallback>;
  sub?: StompSubscription;
}

class LiveStreamWebSocketService {
  private client: Client | null = null;
  private connected = false;
  private connectionPromise: Promise<boolean> | null = null;
  private roomSubscriptions: Map<string, StompSubscription> = new Map();
  private signalCallbacks: Map<string, Set<LiveSignalCallback>> = new Map();
  private subscribedRooms: Set<string> = new Set();
  // Số bên đang dùng chung mỗi phòng (trang/thẻ live, ngữ cảnh chủ phòng, WebRTC chủ phòng, WebRTC người xem).
  // Đăng ký STOMP của phòng chỉ được gỡ khi bên cuối cùng rời đi.
  private roomRefs: Map<string, number> = new Map();
  private hasConnectedBefore = false;
  private boundToken: string | null = null;

  constructor() {
    // Máy chủ kiểm tra hạn token trên từng frame STOMP: khi token được làm mới (trước lúc hết hạn)
    // thì mở lại kết nối bằng token mới, nếu không tín hiệu WebRTC (OFFER/ANSWER/ICE) sẽ bị từ chối.
    store.subscribe(() => {
      const token = store.getState().auth.accessToken;
      if (token && this.connected && this.client && this.boundToken && token !== this.boundToken) {
        this.reconnectWithFreshToken();
      }
    });
  }
  // Sự kiện bình luận theo bài viết (/topic/posts/{id}); cũng đếm số bên dùng chung như phòng live
  private postTopics: Map<string, PostTopicEntry> = new Map();
  // Sự kiện bài mới toàn hệ thống (/topic/feed) cho banner "Có bài viết mới" ở bảng tin
  private feedCallbacks: Set<FeedEventCallback> = new Set();
  private feedSub?: StompSubscription;

  /** Các phòng live đang được theo dõi (chủ phòng hoặc người xem). */
  public getSubscribedRooms(): string[] {
    return Array.from(this.subscribedRooms);
  }

  /** Gọi khi app quay lại màn hình: nếu đang theo dõi phòng mà kênh đã tắt hẳn thì dựng lại. */
  public ensureConnected(): void {
    if (this.subscribedRooms.size === 0 || this.isConnected() || this.client?.active) return;
    void this.connect();
  }

  public isConnected(): boolean {
    return this.connected && this.client !== null && this.client.active && this.client.connected;
  }

  private async waitUntilConnected(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.isConnected()) return true;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return this.isConnected();
  }

  private reconnectWithFreshToken() {
    console.log('[LiveStreamWS] Access token renewed, reconnecting live socket with the new token.');
    const old = this.client;
    this.client = null;
    this.connected = false;
    this.connectionPromise = null;
    this.boundToken = null;
    this.roomSubscriptions.clear();
    if (old) old.deactivate().catch(() => {});
    void this.connect();
  }

  public async connect(): Promise<boolean> {
    if (this.isConnected()) return true;
    if (this.connectionPromise) return this.connectionPromise;
    // Client hiện tại đang tự nối lại (reconnectDelay). Dựng thêm Client thứ hai sẽ để hai kết nối cùng sống và mỗi bản tin
    // tới hai lần (cả tín hiệu WebRTC), nên chỉ chờ client đó nối xong rồi cho bên gọi (gửi tín hiệu, đăng ký phòng) chạy tiếp.
    if (this.client?.active) return this.waitUntilConnected(10000);

    const token = await getFreshAccessToken();
    if (!token) return false;
    if (this.isConnected()) return true;
    if (this.connectionPromise) return this.connectionPromise;

    this.connectionPromise = new Promise<boolean>((resolve) => {
      const wsUrl = getWebSocketUrl('/ws-call', import.meta.env.VITE_CALL_WS_URL);

      const client: Client = new Client({
        webSocketFactory: () => new SockJS(wsUrl),
        // Mỗi lần (tự) nối lại đều lấy token còn hạn: nếu giữ nguyên token lúc tạo client thì sau khi nó hết hạn, mọi lần
        // tự nối lại đều bị từ chối ("invalid or expired token") và kênh live chết hẳn cho tới khi tải lại trang.
        beforeConnect: async () => {
          const fresh = (await getFreshAccessToken()) || token;
          client.connectHeaders = { Authorization: `Bearer ${fresh}`, access_token: fresh };
          this.boundToken = fresh;
        },
        connectHeaders: {
          Authorization: `Bearer ${token}`,
          access_token: token,
        },
        reconnectDelay: 4000,
        heartbeatIncoming: 10000,
        heartbeatOutgoing: 10000,
        onConnect: () => {
          if (this.client !== client) return;
          console.log('[LiveStreamWS] Connected successfully to Live WebSocket broker.');
          this.connected = true;
          this.connectionPromise = null;
          const isReconnect = this.hasConnectedBefore;
          this.hasConnectedBefore = true;

          // Đây là kết nối MỚI: máy chủ không nhớ đăng ký cũ, còn các StompSubscription trong bảng thuộc về kết nối đã chết.
          // Nếu không xoá, setupStompSubscription thấy phòng "đã đăng ký" và bỏ qua, nên sau mỗi lần rớt mạng/đổi mạng/tunnel ngắt
          // thì bình luận, cảm xúc, số người xem và cả tín hiệu WebRTC của phòng live dừng hẳn.
          this.roomSubscriptions.clear();
          this.subscribedRooms.forEach((pId) => {
            this.setupStompSubscription(pId);
          });
          this.postTopics.forEach((entry, pId) => {
            entry.sub = undefined;
            this.ensurePostSubscription(pId);
          });
          this.feedSub = undefined;
          if (this.feedCallbacks.size > 0) this.ensureFeedSubscription();

          // Những gì phát trong lúc rớt không được gửi lại: báo để nơi dùng nạp bù từ REST
          if (isReconnect && this.subscribedRooms.size > 0) {
            window.dispatchEvent(
              new CustomEvent('kltn_live_ws_reconnected', { detail: { rooms: Array.from(this.subscribedRooms) } })
            );
          }
          if (isReconnect && this.postTopics.size > 0) {
            window.dispatchEvent(
              new CustomEvent('kltn_post_ws_reconnected', { detail: { posts: Array.from(this.postTopics.keys()) } })
            );
          }

          resolve(true);
        },
        onStompError: (frame) => {
          if (this.client !== client) return;
          console.error('[LiveStreamWS] STOMP error frame:', frame.headers['message']);
          this.connected = false;
          this.connectionPromise = null;
          resolve(false);
        },
        onWebSocketClose: () => {
          if (this.client === client) this.connected = false;
        },
        onDisconnect: () => {
          if (this.client !== client) return;
          this.connected = false;
          this.connectionPromise = null;
          this.roomSubscriptions.clear();
        },
      });

      this.client = client;
      client.activate();

      setTimeout(() => {
        if (!this.connected && this.client === client) {
          this.connectionPromise = null;
          resolve(false);
        }
      }, 8000);
    });

    return this.connectionPromise;
  }

  private setupStompSubscription(postId: string) {
    if (!this.isConnected() || !this.client || this.roomSubscriptions.has(postId)) {
      return;
    }

    const topic = `/topic/live/${postId}`;
    try {
      console.log(`[LiveStreamWS] Subscribing to live topic: ${topic}`);
      const sub = this.client.subscribe(topic, (msg) => {
        try {
          const signal: LiveWebRtcSignal = JSON.parse(msg.body);
          if (!signal.postId) {
            signal.postId = postId;
          }

          console.log(`[LiveStreamWS] Received live signal [${signal.signalType}] on ${topic}:`, signal);

          // Always dispatch global custom event for live comments, reactions & status changes
          window.dispatchEvent(
            new CustomEvent('kltn_live_chat_event', {
              detail: {
                ...signal,
                postId,
                type: signal.signalType,
              },
            })
          );

          const cbs = this.signalCallbacks.get(postId);
          if (cbs) {
            cbs.forEach((cb) => {
              try {
                cb(signal);
              } catch (e) {
                console.error('[LiveStreamWS] Callback error:', e);
              }
            });
          }
        } catch (e) {
          console.error('[LiveStreamWS] Parse signal error:', e);
        }
      });
      this.roomSubscriptions.set(postId, sub);
    } catch (err) {
      console.error(`[LiveStreamWS] Failed to subscribe ${topic}:`, err);
    }
  }

  public subscribeRoom(postId: string, callback?: LiveSignalCallback): () => void {
    this.subscribedRooms.add(postId);
    this.roomRefs.set(postId, (this.roomRefs.get(postId) ?? 0) + 1);

    if (callback) {
      if (!this.signalCallbacks.has(postId)) {
        this.signalCallbacks.set(postId, new Set());
      }
      this.signalCallbacks.get(postId)!.add(callback);
    }

    if (!this.isConnected() || !this.client) {
      this.connect().then((ok) => {
        if (ok) this.setupStompSubscription(postId);
      });
    } else {
      this.setupStompSubscription(postId);
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (callback) {
        this.signalCallbacks.get(postId)?.delete(callback);
      }

      // Chỉ gỡ đăng ký STOMP khi bên dùng cuối cùng rời đi. Trước đây chỉ đếm các bên có callback, nên chỉ cần
      // WebRTC người xem/chủ phòng rời (hoặc dựng lại phiên) là phòng bị gỡ khỏi cả trang/thẻ live đang mở: bình
      // luận và cảm xúc dừng mà không có gì đăng ký lại.
      const remaining = (this.roomRefs.get(postId) ?? 1) - 1;
      if (remaining > 0) {
        this.roomRefs.set(postId, remaining);
        return;
      }
      this.roomRefs.delete(postId);
      const sub = this.roomSubscriptions.get(postId);
      if (sub) {
        try { sub.unsubscribe(); } catch {}
        this.roomSubscriptions.delete(postId);
      }
      this.signalCallbacks.delete(postId);
      this.subscribedRooms.delete(postId);
    };
  }

  private ensurePostSubscription(postId: string) {
    const entry = this.postTopics.get(postId);
    if (!entry || entry.sub) return;
    if (!this.isConnected() || !this.client) {
      void this.connect().then((ok) => {
        if (ok) this.ensurePostSubscription(postId);
      });
      return;
    }
    try {
      entry.sub = this.client.subscribe(`/topic/posts/${postId}`, (msg) => {
        try {
          const evt = JSON.parse(msg.body) as PostRealtimeEvent;
          entry.callbacks.forEach((cb) => {
            try { cb(evt); } catch (e) { console.error('[LiveStreamWS] Post event callback error:', e); }
          });
        } catch (e) {
          console.error('[LiveStreamWS] Parse post event error:', e);
        }
      });
    } catch (err) {
      console.error('[LiveStreamWS] Failed to subscribe post topic:', err);
    }
  }

  private ensureFeedSubscription() {
    if (this.feedSub || this.feedCallbacks.size === 0) return;
    if (!this.isConnected() || !this.client) {
      void this.connect().then((ok) => {
        if (ok) this.ensureFeedSubscription();
      });
      return;
    }
    try {
      this.feedSub = this.client.subscribe('/topic/feed', (msg) => {
        try {
          const evt = JSON.parse(msg.body) as FeedRealtimeEvent;
          this.feedCallbacks.forEach((cb) => {
            try { cb(evt); } catch (e) { console.error('[LiveStreamWS] Feed event callback error:', e); }
          });
        } catch (e) {
          console.error('[LiveStreamWS] Parse feed event error:', e);
        }
      });
    } catch (err) {
      console.error('[LiveStreamWS] Failed to subscribe feed topic:', err);
    }
  }

  /** Nhận sự kiện "có bài viết mới" cho bảng tin. Trả về hàm huỷ; kênh chỉ gỡ khi không còn ai nghe. */
  public subscribeFeedEvents(callback: FeedEventCallback): () => void {
    this.feedCallbacks.add(callback);
    this.ensureFeedSubscription();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.feedCallbacks.delete(callback);
      if (this.feedCallbacks.size === 0) {
        try { this.feedSub?.unsubscribe(); } catch {}
        this.feedSub = undefined;
      }
    };
  }

  /** Nhận bình luận mới/xoá của một bài viết theo thời gian thực. Trả về hàm huỷ; kênh chỉ gỡ khi bên dùng cuối cùng rời đi. */
  public subscribePostEvents(postId: string, callback: PostEventCallback): () => void {
    let entry = this.postTopics.get(postId);
    if (!entry) {
      entry = { refs: 0, callbacks: new Set() };
      this.postTopics.set(postId, entry);
    }
    entry.refs += 1;
    entry.callbacks.add(callback);
    this.ensurePostSubscription(postId);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const current = this.postTopics.get(postId);
      if (!current) return;
      current.callbacks.delete(callback);
      current.refs -= 1;
      if (current.refs <= 0) {
        try { current.sub?.unsubscribe(); } catch {}
        this.postTopics.delete(postId);
      }
    };
  }

  public sendSignal(
    postId: string,
    senderId: string,
    targetUserId: string | null,
    signalType: LiveWebRtcSignal['signalType'],
    extra?: {
      sdp?: any;
      candidate?: any;
      viewerCount?: number;
      payload?: any;
    }
  ): boolean {
    if (!this.isConnected() || !this.client) {
      this.connect().then((ok) => {
        if (ok) this.sendSignal(postId, senderId, targetUserId, signalType, extra);
      });
      return false;
    }

    const messagePayload = {
      callSessionId: postId,
      senderId,
      targetUserId: targetUserId || undefined,
      signalType,
      sdp: extra?.sdp,
      candidate: extra?.candidate,
      viewerCount: extra?.viewerCount,
      payload: extra?.payload,
    };

    try {
      this.client.publish({
        destination: `/app/live.signal/${postId}`,
        body: JSON.stringify(messagePayload),
      });
      return true;
    } catch (err) {
      console.error('[LiveStreamWS] Failed to publish live signal:', err);
      return false;
    }
  }

  public disconnect() {
    if (this.client) {
      try { this.client.deactivate(); } catch {}
      this.client = null;
    }
    this.connected = false;
    this.connectionPromise = null;
    this.hasConnectedBefore = false;
    this.boundToken = null;
    this.roomSubscriptions.clear();
    this.signalCallbacks.clear();
    this.roomRefs.clear();
    this.postTopics.clear();
    this.feedCallbacks.clear();
    this.feedSub = undefined;
  }
}

export const liveStreamWebSocketService = new LiveStreamWebSocketService();
