import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { store } from '../store/store';
import { setAccessToken } from '../store/slices/authSlice';
import { authService } from './authService';
import { getWebSocketUrl } from '../utils/wsUrl';
import { getFreshAccessToken } from "../utils/freshAccessToken";

export interface ChatMessagePayload {
  messageId?: string;
  id?: string;
  conversationId: string;
  senderId: string;
  content: string;
  type?: string;
  mediaUrl?: string | null;
  edited?: boolean;
  deleted?: boolean;
  createdAt?: string;
}

export interface UserPresencePayload {
  userId: string;
  online: boolean;
  lastActiveAt?: string | null;
}
export interface ChatTypingPayload {
  userId: string;
  typing: boolean;
}

export interface ChatReactionPayload { messageId: string; userId: string; emoji: string; action: 'TOGGLED' | 'REMOVED'; }

export interface ChatReceiptPayload { type: 'DELIVERED' | 'SEEN'; userId: string; messageId: string; }

class WebSocketService {
  private client: Client | null = null;
  private connected: boolean = false;
  private subscriptions: Map<string, StompSubscription> = new Map();
  private messageCallbacks: Map<string, Set<(msg: ChatMessagePayload) => void>> = new Map();
  private receiptCallbacks: Map<string, Set<(receipt: ChatReceiptPayload) => void>> = new Map();
  private typingCallbacks: Map<string, Set<(typing: ChatTypingPayload) => void>> = new Map();
  private reactionCallbacks: Map<string, Set<(reaction: ChatReactionPayload) => void>> = new Map();
  private presenceCallbacks: Set<(presence: UserPresencePayload) => void> = new Set();
  private connectionPromise: Promise<boolean> | null = null;

  constructor() {
    // Lazy initialized when first needed
  }

  public isConnected(): boolean {
    return this.connected && this.client !== null && this.client.active;
  }

  public async connect(): Promise<boolean> {
    if (this.isConnected()) return true;
    if (this.connectionPromise) return this.connectionPromise;

    let token = store.getState().auth.accessToken;
    if (!token) {
      try {
        const refreshed = await authService.refreshToken();
        if (refreshed) {
          token = refreshed;
          store.dispatch(setAccessToken(refreshed));
        }
      } catch {}
    }

    if (!token) {
      console.warn('[WebSocket] Cannot connect: No auth token found.');
      return false;
    }

    this.connectionPromise = new Promise<boolean>((resolve) => {
      // Connect through API gateway (port 8080) where CORS is configured
      const wsUrl = getWebSocketUrl('/ws-chat', import.meta.env.VITE_CHAT_WS_URL);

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
        debug: (str) => {
          if (import.meta.env.DEV) {
            // console.log('[STOMP Debug]:', str);
          }
        },
        reconnectDelay: 4000,
        heartbeatIncoming: 10000,
        heartbeatOutgoing: 10000,
        onConnect: () => {
          console.log('[WebSocket] Connected successfully to chat broker via STOMP.');
          this.connected = true;
          this.connectionPromise = null;

          // Subscribe to presence topic
          this.subscribePresenceTopic();

          // Re-subscribe any pending topic subscriptions
          this.resubscribeAll();
          resolve(true);
        },
        onStompError: (frame) => {
          console.error('[WebSocket] STOMP error frame:', frame.headers['message'], frame.body);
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
        },
      });

      this.client.activate();

      // Timeout safety after 8 seconds
      setTimeout(() => {
        if (!this.connected) {
          this.connectionPromise = null;
          resolve(false);
        }
      }, 8000);
    });

    return this.connectionPromise;
  }

  public async subscribeToConversation(
    conversationId: string,
    callback: (message: ChatMessagePayload) => void
  ): Promise<() => void> {
    if (!conversationId) return () => { };

    // Register callback
    if (!this.messageCallbacks.has(conversationId)) {
      this.messageCallbacks.set(conversationId, new Set());
    }
    this.messageCallbacks.get(conversationId)!.add(callback);

    // Ensure connection is active
    await this.connect();

    // Subscribe to topic if not already subscribed
    const topic = `/topic/conversations/${conversationId}`;
    if (!this.subscriptions.has(conversationId) && this.client && this.client.connected) {
      this.createSubscription(conversationId, topic);
    }

    // Return unsubscribe cleanup function
    return () => {
      const callbacks = this.messageCallbacks.get(conversationId);
      if (callbacks) {
        callbacks.delete(callback);
        if (callbacks.size === 0) {
          this.messageCallbacks.delete(conversationId);
          const sub = this.subscriptions.get(conversationId);
          if (sub) {
            sub.unsubscribe();
            this.subscriptions.delete(conversationId);
          }
        }
      }
    };
  }

  public async subscribeToReceipts(conversationId: string, callback: (receipt: ChatReceiptPayload) => void): Promise<() => void> {
    if (!this.receiptCallbacks.has(conversationId)) this.receiptCallbacks.set(conversationId, new Set());
    this.receiptCallbacks.get(conversationId)!.add(callback);
    await this.connect();
    const key = `receipt:${conversationId}`;
    if (!this.subscriptions.has(key) && this.client?.connected) {
      this.subscriptions.set(key, this.client.subscribe(`/topic/conversations/${conversationId}/receipts`, (frame: IMessage) => {
        try { this.receiptCallbacks.get(conversationId)?.forEach((cb) => cb(JSON.parse(frame.body))); } catch {}
      }));
    }
    return () => {
      const callbacks = this.receiptCallbacks.get(conversationId);
      callbacks?.delete(callback);
      if (callbacks?.size === 0) { this.receiptCallbacks.delete(conversationId); this.subscriptions.get(key)?.unsubscribe(); this.subscriptions.delete(key); }
    };
  }

  private subscribeReactionTopic(conversationId: string) {
    if (!this.client) return;
    const key = `reaction:${conversationId}`;
    this.subscriptions.set(key, this.client.subscribe(`/topic/conversations/${conversationId}/reactions`, (frame: IMessage) => {
      try { this.reactionCallbacks.get(conversationId)?.forEach((cb) => cb(JSON.parse(frame.body))); } catch {}
    }));
  }

  /** Nhận cảm xúc người khác thả lên tin nhắn trong cuộc trò chuyện. */
  public async subscribeToReactions(conversationId: string, callback: (reaction: ChatReactionPayload) => void): Promise<() => void> {
    if (!this.reactionCallbacks.has(conversationId)) this.reactionCallbacks.set(conversationId, new Set());
    this.reactionCallbacks.get(conversationId)!.add(callback);
    await this.connect();
    const key = `reaction:${conversationId}`;
    if (!this.subscriptions.has(key) && this.client?.connected) this.subscribeReactionTopic(conversationId);
    return () => {
      const callbacks = this.reactionCallbacks.get(conversationId);
      callbacks?.delete(callback);
      if (callbacks?.size === 0) { this.reactionCallbacks.delete(conversationId); this.subscriptions.get(key)?.unsubscribe(); this.subscriptions.delete(key); }
    };
  }

  private subscribeTypingTopic(conversationId: string) {
    if (!this.client) return;
    const key = `typing:${conversationId}`;
    this.subscriptions.set(key, this.client.subscribe(`/topic/conversations/${conversationId}/typing`, (frame: IMessage) => {
      try { this.typingCallbacks.get(conversationId)?.forEach((cb) => cb(JSON.parse(frame.body))); } catch {}
    }));
  }

  /** Nhận chỉ báo "đang nhập" của các thành viên khác trong cuộc trò chuyện. */
  public async subscribeToTyping(conversationId: string, callback: (typing: ChatTypingPayload) => void): Promise<() => void> {
    if (!this.typingCallbacks.has(conversationId)) this.typingCallbacks.set(conversationId, new Set());
    this.typingCallbacks.get(conversationId)!.add(callback);
    await this.connect();
    const key = `typing:${conversationId}`;
    if (!this.subscriptions.has(key) && this.client?.connected) this.subscribeTypingTopic(conversationId);
    return () => {
      const callbacks = this.typingCallbacks.get(conversationId);
      callbacks?.delete(callback);
      if (callbacks?.size === 0) { this.typingCallbacks.delete(conversationId); this.subscriptions.get(key)?.unsubscribe(); this.subscriptions.delete(key); }
    };
  }

  /** Báo cho người kia biết mình đang nhập (typing=true) hoặc đã dừng (typing=false). Bỏ qua nếu kênh chưa sẵn sàng. */
  public sendTyping(conversationId: string, typing: boolean): boolean {
    if (!this.isConnected() || !this.client) return false;
    try {
      this.client.publish({ destination: `/app/chat.typing/${conversationId}`, body: JSON.stringify({ typing }) });
      return true;
    } catch {
      return false;
    }
  }

  private createSubscription(conversationId: string, topic: string) {
    if (!this.client || !this.client.connected) return;

    try {
      const sub = this.client.subscribe(topic, (frame: IMessage) => {
        try {
          const payload: ChatMessagePayload = JSON.parse(frame.body);
          const callbacks = this.messageCallbacks.get(conversationId);
          if (callbacks) {
            callbacks.forEach((cb) => cb(payload));
          }
          // Global dispatch so conversations dropdown & other listeners stay updated
          window.dispatchEvent(new CustomEvent('kltn_chat_message_received', { detail: payload }));
        } catch (e) {
          console.error('[WebSocket] Error parsing incoming chat message frame:', e);
        }
      });
      this.subscriptions.set(conversationId, sub);
    } catch (e) {
      console.error('[WebSocket] Failed to subscribe to topic:', topic, e);
    }
  }

  private resubscribeAll() {
    this.subscriptions.clear();
    this.subscribePresenceTopic();
    for (const [conversationId] of this.messageCallbacks.entries()) {
      const topic = `/topic/conversations/${conversationId}`;
      this.createSubscription(conversationId, topic);
    }
    for (const [conversationId] of this.typingCallbacks.entries()) {
      this.subscribeTypingTopic(conversationId);
    }
    for (const [conversationId] of this.reactionCallbacks.entries()) {
      this.subscribeReactionTopic(conversationId);
    }
    for (const [conversationId] of this.receiptCallbacks.entries()) {
      const key = `receipt:${conversationId}`;
      this.subscriptions.set(key, this.client!.subscribe(`/topic/conversations/${conversationId}/receipts`, (frame: IMessage) => {
        try { this.receiptCallbacks.get(conversationId)?.forEach((cb) => cb(JSON.parse(frame.body))); } catch {}
      }));
    }
  }

  private subscribePresenceTopic() {
    if (!this.client || !this.client.connected) return;
    const topic = '/topic/presence';
    if (this.subscriptions.has(topic)) return;

    try {
      const sub = this.client.subscribe(topic, (frame: IMessage) => {
        try {
          const payload: UserPresencePayload = JSON.parse(frame.body);
          this.presenceCallbacks.forEach((cb) => cb(payload));
          // Broadcast to global window event for components to listen easily
          window.dispatchEvent(new CustomEvent('user_presence_updated', { detail: payload }));
        } catch (e) {
          console.error('[WebSocket] Error parsing presence payload:', e);
        }
      });
      this.subscriptions.set(topic, sub);
    } catch (e) {
      console.error('[WebSocket] Failed to subscribe to presence topic:', e);
    }
  }

  public async subscribeToPresence(callback: (presence: UserPresencePayload) => void): Promise<() => void> {
    this.presenceCallbacks.add(callback);
    await this.connect();
    this.subscribePresenceTopic();

    return () => {
      this.presenceCallbacks.delete(callback);
    };
  }

  public sendMessage(conversationId: string, content: string): boolean {
    if (!this.isConnected() || !this.client) {
      return false;
    }

    try {
      this.client.publish({
        destination: `/app/chat.sendMessage/${conversationId}`,
        body: JSON.stringify({
          content,
          type: 'TEXT',
        }),
      });
      return true;
    } catch (e) {
      console.error('[WebSocket] Error publishing chat message:', e);
      return false;
    }
  }

  public disconnect(): void {
    if (this.client) {
      this.subscriptions.forEach((sub) => sub.unsubscribe());
      this.subscriptions.clear();
      this.messageCallbacks.clear();
      this.receiptCallbacks.clear();
      this.typingCallbacks.clear();
      this.reactionCallbacks.clear();
      this.client.deactivate();
      this.client = null;
      this.connected = false;
      this.connectionPromise = null;
    }
  }
}

export const websocketService = new WebSocketService();
