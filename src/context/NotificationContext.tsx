import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Client } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { NotificationItem, NotificationSetting } from '../types/notification';
import { notificationService } from '../services/notificationService';
import { onAppResume } from '../utils/appResume';
import { getWebSocketUrl } from '../utils/wsUrl';
import { isChatOpen, isConversationMuted } from '../components/chat/chat-box/chatPrefs';
import { getFreshAccessToken } from "../utils/freshAccessToken";

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  settings: NotificationSetting | null;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  dismissNotification: (id: string) => void;
  updateSettings: (newSettings: Partial<NotificationSetting>) => Promise<boolean>;
  playNotificationSound: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated, tokens } = useAuth();
  const { showInfo } = useToast();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [settings, setSettings] = useState<NotificationSetting | null>(null);

  const stompClientRef = useRef<Client | null>(null);
  const soundEnabledRef = useRef<boolean>(true);

  // Play audio chime using Web Audio API (safe, no external assets needed)
  const playNotificationSound = useCallback(() => {
    try {
      if (!soundEnabledRef.current) return;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch {
      // Audio autoplay policy fallback
    }
  }, []);

  // Fetch initial notifications and unread badge count
  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      setLoading(true);
      const [notifData, count] = await Promise.all([
        notificationService.getNotifications(1, 30),
        notificationService.getUnreadCount(true),
      ]);
      setNotifications(notifData.content);
      setUnreadCount(count);
    } catch (err) {
      console.error('[NotificationContext] Failed to load notifications:', err);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  // Dismiss notification locally
  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Fetch user settings
  const fetchSettings = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const s = await notificationService.getSettings();
      setSettings(s);
      soundEnabledRef.current = s.sound;
    } catch (err) {
      console.error('[NotificationContext] Failed to load settings:', err);
    }
  }, [isAuthenticated]);

  // Update settings
  const updateSettings = useCallback(async (newSettings: Partial<NotificationSetting>) => {
    try {
      const updated = await notificationService.updateSettings(newSettings);
      if (updated) {
        setSettings(updated);
        soundEnabledRef.current = updated.sound;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  // Mark single notification as read
  const markAsRead = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, isRead: true } : item))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    await notificationService.markAsRead(id);
  }, []);

  // Mark all notifications as read
  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    setUnreadCount(0);
    await notificationService.markAllAsRead();
  }, []);

  // Initial load
  useEffect(() => {
    if (isAuthenticated) {
      fetchNotifications();
      fetchSettings();
    } else {
      setNotifications([]);
      setUnreadCount(0);
      setSettings(null);
    }
  }, [isAuthenticated, fetchNotifications, fetchSettings]);

  // App quay lại màn hình hoặc có mạng lại: nạp bù thông báo và số chưa đọc đã bỏ lỡ lúc WebView bị tạm dừng / mất kết nối
  // (sự kiện WebSocket không được phát lại). Nạp ngầm, không bật loading để danh sách đang mở không nháy.
  useEffect(() => {
    if (!isAuthenticated) return;
    return onAppResume(() => {
      Promise.all([notificationService.getNotifications(1, 30), notificationService.getUnreadCount()])
        .then(([notifData, count]) => {
          setNotifications(notifData.content);
          setUnreadCount(count);
        })
        .catch(() => {});
    });
  }, [isAuthenticated]);

  // UC-NO06: Realtime WebSocket connection via STOMP
  useEffect(() => {
    const token = tokens?.accessToken;
    const userId = user?.id;
    if (!isAuthenticated || !userId || !token) return;

    // Connect through API gateway (port 8080) where CORS is configured
    const wsUrl = getWebSocketUrl('/ws-notifications', import.meta.env.VITE_NOTIFICATION_WS_URL);

    let isSubscribed = true;
    const client = new Client({
      webSocketFactory: () => new SockJS(wsUrl),
      // Token còn hạn cho mỗi lần (nối lại): store chỉ được làm mới khi có request HTTP gặp 401
      beforeConnect: async () => {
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
        access_token: token || '',
      },
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        if (!isSubscribed) return;

        // Mỗi lần (kết nối lại) WebSocket: tải lại danh sách và số chưa đọc để không lệch với server
        fetchNotifications();

        // Subscribe to user's realtime notification feed
        client.subscribe(`/topic/notifications.${userId}`, (msg) => {
          try {
            const newNotif: NotificationItem = JSON.parse(msg.body);
            
            // Check if user was banned
            if (newNotif.type === 'SYSTEM' && newNotif.title === 'ACCOUNT_BANNED') {
              showInfo(newNotif.content || 'Tài khoản của bạn đã bị khóa.');
              window.dispatchEvent(new Event('auth_session_expired'));
              return;
            }

            // Auto-hide/remove post from realtime feed if post was moderated (hidden or deleted)
            // BE gửi: "đã bị tạm ẩn", "đã bị gỡ bỏ", "đang chờ kiểm duyệt" (nội dung: "bị tạm ẩn vì có dấu hiệu vi phạm"...)
            if (
              newNotif.targetId &&
              /tạm ẩn|bị ẩn|gỡ bỏ|chờ kiểm duyệt/i.test(`${newNotif.title || ''} ${newNotif.content || ''}`)
            ) {
              window.dispatchEvent(
                new CustomEvent('post_moderated_hidden', { detail: { postId: newNotif.targetId } })
              );
            }
            
            // Tin nhắn chat không vào chuông thông báo (giống Facebook: hiện ở biểu tượng tin nhắn); vẫn báo âm thanh/thông báo nổi bên dưới
            if (newNotif.type !== 'NEW_MESSAGE') {
              setNotifications((prev) => {
                if (prev.some((n) => n.id === newNotif.id)) return prev;
                return [newNotif, ...prev];
              });
              setUnreadCount((prev) => prev + 1);
            }

            // Thông báo liên quan tới quan hệ bạn bè: làm mới danh sách lời mời/bạn bè/gợi ý, huy hiệu ở thanh trên và trạng thái
            // nút kết bạn ở trang cá nhân (các nơi này đã nghe sự kiện friend_status_updated nhưng trước đây chỉ do thao tác cục bộ phát)
            if (newNotif.type === 'FRIEND_REQUEST' || newNotif.type === 'ACCEPT_FRIEND' || newNotif.type === 'FOLLOW_USER') {
              window.dispatchEvent(new CustomEvent('friend_status_updated', { detail: { source: 'notification', actorId: newNotif.actorId } }));
            }

            // Check if current user is broadcasting or if notification is a comment on a live stream
            const activeLivePostId = sessionStorage.getItem('kltn_active_live_postId');
            const isLiveStreamComment =
              Boolean(activeLivePostId) &&
              (newNotif.type === 'COMMENT_POST' || newNotif.type === 'REPLY_COMMENT');

            // Only play chime & show popup toast if not streaming live comments
            // Tin nhắn mới: không kêu, không bật thông báo nổi nếu cuộc trò chuyện đã tắt chuông hoặc đang mở sẵn trong khung chat
            const isMutedChat =
              newNotif.type === 'NEW_MESSAGE' && (isConversationMuted(newNotif.targetId) || isChatOpen(newNotif.targetId));

            if (!isLiveStreamComment && !isMutedChat) {
              playNotificationSound();
              showInfo(newNotif.title ? `${newNotif.title}: ${newNotif.content}` : newNotif.content);
            }
          } catch (e) {
            console.error('[Notification WebSocket] Parse error:', e);
          }
        });

        // Subscribe to user's realtime unread count
        client.subscribe(`/topic/notifications.count.${userId}`, (msg) => {
          try {
            const data = JSON.parse(msg.body);
            if (typeof data.unreadCount === 'number') {
              setUnreadCount(data.unreadCount);
            }
          } catch (e) {
            console.error('[Notification WebSocket] Count parse error:', e);
          }
        });
      },
      onStompError: (frame) => {
        console.warn('[Notification WebSocket] STOMP error:', frame);
      },
      onWebSocketError: () => {
        // Suppress unhandled handshake abortion logs during React development remounts
      },
    });

    client.activate();
    stompClientRef.current = client;

    return () => {
      isSubscribed = false;
      if (stompClientRef.current) {
        const clientToDeactivate = stompClientRef.current;
        stompClientRef.current = null;
        setTimeout(() => {
          try {
            clientToDeactivate.deactivate().catch(() => {});
          } catch {}
        }, 0);
      }
    };
  }, [isAuthenticated, user?.id, playNotificationSound, showInfo, tokens?.accessToken, fetchNotifications]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        settings,
        fetchNotifications,
        markAsRead,
        markAllAsRead,
        dismissNotification,
        updateSettings,
        playNotificationSound,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotification = (): NotificationContextType => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotification must be used within a NotificationProvider');
  }
  return context;
};
