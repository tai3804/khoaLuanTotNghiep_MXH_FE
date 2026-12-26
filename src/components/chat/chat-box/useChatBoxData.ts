import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useChat } from '../../../context/ChatContext';
import { useToast } from '../../../context/ToastContext';
import { chatService, websocketService } from '../../../services/api';
import { userService, fetchAuthorProfile, authorProfileCache } from '../../../services/userService';
import { chatUploads, useChatUploads, ChatUpload } from '../../../services/chatUploadStore';
import { ChatUser } from './types';
import { messageTypeForFile } from './chatAttachment';

export interface Message {
  id: string;
  senderId: string;
  senderName?: string;
  senderAvatar?: string;
  text: string;
  time: string;
  status?: 'SENDING' | 'SENT' | 'DELIVERED' | 'SEEN';
  type?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | string;
  mediaUrl?: string | null;
  edited?: boolean;
  deleted?: boolean;
  fileName?: string;
  fileSize?: number;
  /** Ảnh/video trên máy (blob:) để hiển thị ngay khi đang tải lên */
  previewUrl?: string;
  /** Có giá trị khi tin này là tệp đang gửi (xem services/chatUploadStore) */
  uploadId?: string;
  /** Số lượt thả theo từng emoji */
  reactions?: Record<string, number>;
  /** Emoji của chính mình trên tin này (nếu có) */
  myReaction?: string | null;
}

/** Lấy cảm xúc từ dữ liệu máy chủ trả về cho một tin nhắn. */
const reactionFields = (m: any): Pick<Message, 'reactions' | 'myReaction'> => ({
  reactions: m?.reactionsCount && typeof m.reactionsCount === 'object' ? m.reactionsCount : undefined,
  myReaction: m?.currentUserReaction || null,
});

// Messenger-style timestamp: keep a compact clock for the last 24 hours;
// older messages need their calendar date so a conversation remains clear.
export const formatMessageTime = (value?: string | Date): string => {
  const isEn = typeof window !== 'undefined' && localStorage.getItem('language') === 'en';
  if (!value) return isEn ? 'Just now' : 'Vừa xong';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return isEn ? 'Just now' : 'Vừa xong';
  const now = new Date();
  const age = now.getTime() - date.getTime();
  const locale = isEn ? 'en-US' : 'vi-VN';
  if (age >= 0 && age < 24 * 60 * 60 * 1000) {
    return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(locale, sameYear
    ? { day: '2-digit', month: '2-digit' }
    : { day: '2-digit', month: '2-digit', year: 'numeric' });
};

interface UseChatBoxDataProps {
  friend: ChatUser;
}

export const chatMessagesMemoryCache = new Map<string, Message[]>();
export const chatConvIdMemoryCache = new Map<string, string>();
export const chatProfilesMemoryCache = new Map<string, { name: string; avatar: string }>();

const getStoredMessages = (key: string): Message[] | null => {
  try {
    const memory = chatMessagesMemoryCache.get(key);
    if (memory && memory.length > 0) return memory;
    const raw = sessionStorage.getItem(`chat_cache_${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        chatMessagesMemoryCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {}
  return null;
};

const storeMessages = (key: string, msgs: Message[]) => {
  try {
    chatMessagesMemoryCache.set(key, msgs);
    // bỏ bản xem trước blob: (mất hiệu lực sau khi tải lại trang)
    const slice = msgs
      .slice(-30)
      .map(({ previewUrl: _p, ...m }) => m);
    sessionStorage.setItem(`chat_cache_${key}`, JSON.stringify(slice));
  } catch {}
};

export const useChatBoxData = ({ friend }: UseChatBoxDataProps) => {
  const { user } = useAuth();
  const {
    recordOutgoingMessage,
    registerActiveChat,
    unregisterActiveChat,
    markConversationAsRead: contextMarkAsRead,
  } = useChat();
  const toast = useToast();

  const cacheKey = String(friend.conversationId || friend.userId || friend.id || '');
  const initialCached = cacheKey
    ? getStoredMessages(cacheKey) || (friend.conversationId ? getStoredMessages(friend.conversationId) : null)
    : null;

  // Tin đã có trên máy chủ; tệp đang gửi nằm riêng trong chatUploads và được ghép vào `messages` bên dưới
  const [serverMessages, setMessages] = useState<Message[]>(() => initialCached || []);
  const [inputText, setInputText] = useState('');
  const [isMinimized, setIsMinimized] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(() => (cacheKey ? chatConvIdMemoryCache.get(cacheKey) : null) || friend.conversationId || null);
  const [loading, setLoading] = useState<boolean>(() => !initialCached || initialCached.length === 0);

  const syncChatCache = useCallback((newMsgs: Message[]) => {
    if (cacheKey) storeMessages(cacheKey, newMsgs);
    if (conversationId) storeMessages(conversationId, newMsgs);
    if (friend.conversationId) storeMessages(friend.conversationId, newMsgs);
  }, [cacheKey, conversationId, friend.conversationId]);
  const [isWsLive, setIsWsLive] = useState(false);
  const [groupDetail, setGroupDetail] = useState<any>(null);
  /** Thành viên có thể @ nhắc tên (không gồm chính mình) */
  const [mentionMembers, setMentionMembers] = useState<{ id: string; name: string; avatar: string }[]>([]);
  const [partnerProfile, setPartnerProfile] = useState<{ userId?: string; name: string; avatar: string } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  // Ghép tệp đang gửi vào cuối danh sách. Chúng nằm ngoài state của khung chat nên không mất khi danh sách bị tải lại,
  // khi đóng/mở khung chat hay khi tải lại trang.
  const pendingUploads = useChatUploads(conversationId, user?.id);
  const messages = useMemo<Message[]>(() => {
    if (pendingUploads.length === 0) return serverMessages;
    const byUrl = new Map<string, ChatUpload>();
    pendingUploads.forEach((u) => u.fileUrl && byUrl.set(u.fileUrl, u));
    const matched = new Set<string>();
    // tin đã về qua WebSocket trước khi tệp báo xong: giữ ảnh xem trước để không bị chớp
    const base = serverMessages.map((m) => {
      const u = m.mediaUrl ? byUrl.get(m.mediaUrl) : undefined;
      if (!u) return m;
      matched.add(u.id);
      return { ...m, previewUrl: u.previewUrl, fileSize: m.fileSize ?? u.size, fileName: m.fileName ?? u.name };
    });
    const pending = pendingUploads
      .filter((u) => !matched.has(u.id))
      .map<Message>((u) => ({
        id: `msg-up-${u.id}`,
        uploadId: u.id,
        senderId: user?.id || 'me',
        senderName: 'Bạn',
        senderAvatar: user?.avatar,
        text: u.name,
        // FILE cần một mediaUrl khác rỗng để được vẽ thành thẻ tệp
        mediaUrl: u.fileUrl ?? u.previewUrl ?? 'pending-upload',
        previewUrl: u.previewUrl,
        type: u.kind,
        fileName: u.name,
        fileSize: u.size,
        time: formatMessageTime(new Date(u.createdAt)),
        status: 'SENDING',
      }));
    return [...base, ...pending];
  }, [serverMessages, pendingUploads, user?.id, user?.avatar]);
  // Keep ChatContext informed of active chat to suppress unread badges for current conversation
  useEffect(() => {
    if (conversationId && !isMinimized) {
      registerActiveChat(conversationId);
      return () => {
        unregisterActiveChat(conversationId);
      };
    }
  }, [conversationId, isMinimized, registerActiveChat, unregisterActiveChat]);

  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback((behavior: 'auto' | 'smooth' = 'auto') => {
    const container = messagesContainerRef.current;
    if (!container) return;
    if (behavior === 'auto') {
      container.scrollTop = container.scrollHeight;
    } else {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    }
  }, []);
  const messagePageRef = useRef(0);
  const prependingMessagesRef = useRef(false);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const chatDocInputRef = useRef<HTMLInputElement>(null);
  const memberProfilesRef = useRef<Record<string, { name: string; avatar: string }>>({});
  const handledIncomingRef = useRef<Set<string>>(new Set());

  // "Đang nhập": nhận từ người kia (tự tắt sau 4 giây nếu không có thêm) và báo khi mình đang gõ
  const [peerTyping, setPeerTyping] = useState(false);
  const peerTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;
    websocketService
      .subscribeToTyping(conversationId, (evt) => {
        if (!active || String(evt.userId) === String(user?.id)) return;
        if (peerTypingTimerRef.current) clearTimeout(peerTypingTimerRef.current);
        if (evt.typing) {
          setPeerTyping(true);
          peerTypingTimerRef.current = setTimeout(() => setPeerTyping(false), 4000);
        } else {
          setPeerTyping(false);
        }
      })
      .then((fn) => {
        if (active) unsubscribe = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      active = false;
      unsubscribe?.();
      if (peerTypingTimerRef.current) clearTimeout(peerTypingTimerRef.current);
      setPeerTyping(false);
    };
  }, [conversationId, user?.id]);

  const lastTypingSentRef = useRef(0);
  const typingActiveRef = useRef(false);
  useEffect(() => {
    if (!conversationId) return;
    if (inputText.trim().length > 0) {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 2000) {
        websocketService.sendTyping(conversationId, true);
        lastTypingSentRef.current = now;
      }
      typingActiveRef.current = true;
      // Dừng gõ 3 giây thì tự báo "đã dừng"
      const timer = setTimeout(() => {
        if (typingActiveRef.current) {
          websocketService.sendTyping(conversationId, false);
          typingActiveRef.current = false;
          lastTypingSentRef.current = 0;
        }
      }, 3000);
      return () => clearTimeout(timer);
    }
    if (typingActiveRef.current) {
      websocketService.sendTyping(conversationId, false);
      typingActiveRef.current = false;
      lastTypingSentRef.current = 0;
    }
  }, [inputText, conversationId]);

  // Dùng hàm của ChatContext: vừa báo server vừa đưa số tin chưa đọc trong danh sách chat về 0
  const markConversationAsRead = async (convId: string, messageId?: string) => {
    await contextMarkAsRead(convId, messageId);
  };

  /** Người dùng đã tương tác với khung chat: xóa vạch "Tin nhắn chưa đọc" và đánh dấu đã đọc. */
  const clearUnread = () => {
    if (!conversationId) return;
    const hadUnread = Boolean(firstUnreadId) || unreadCount > 0;
    if (!hadUnread) return;
    setFirstUnreadId(null);
    setUnreadCount(0);
    const lastReal = [...messages].reverse().find((m) => !m.id.startsWith('msg-'));
    markConversationAsRead(conversationId, lastReal?.id);
  };

  // Tệp đang gửi do chatUploads (services/chatUploadStore) lo: chạy nền, không phụ thuộc khung chat còn mở hay không.
  // Khi xong, nếu tin chưa về qua WebSocket thì thêm vào danh sách.
  useEffect(() => {
    if (!conversationId) return;
    return chatUploads.onSent((ev) => {
      if (ev.conversationId !== conversationId) return;
      const id = ev.messageId || `msg-sent-${ev.uploadId}`;
      setMessages((prev) => {
        if (prev.some((m) => m.id === id || m.mediaUrl === ev.fileUrl)) return prev;
        return [
          ...prev,
          {
            id,
            senderId: user?.id || 'me',
            senderName: 'Bạn',
            senderAvatar: user?.avatar,
            text: ev.name,
            mediaUrl: ev.fileUrl,
            type: ev.kind,
            fileName: ev.name,
            fileSize: ev.size,
            time: formatMessageTime(new Date()),
            status: 'SENT',
          },
        ];
      });
    });
  }, [conversationId, user?.id, user?.avatar]);

  const handleChatFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    // cho phép chọn lại cùng tệp
    e.target.value = '';
    if (!picked.length || !conversationId || !user?.id) return;
    picked.forEach((file) =>
      chatUploads.enqueue({ userId: String(user.id), conversationId, file, kind: messageTypeForFile(file) }),
    );
  };

  /** Ảnh dán (Ctrl+V) đang chờ trong ô soạn tin; chỉ gửi đi khi bấm gửi. */
  const [pendingImages, setPendingImages] = useState<{ id: string; file: File; previewUrl: string }[]>([]);

  const handlePasteFiles = (files: File[]) => {
    if (!files.length) return;
    setPendingImages((prev) => [
      ...prev,
      ...files.map((file, i) => {
        const named = file.name && file.name !== 'image.png' ? file : new File([file], `pasted_${Date.now()}_${i}.${(file.type.split('/')[1] || 'png').split('+')[0]}`, { type: file.type });
        return { id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`, file: named, previewUrl: URL.createObjectURL(named) };
      }),
    ]);
  };

  const removePendingImage = (id: string) => {
    setPendingImages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  // Đổi cuộc trò chuyện hoặc đóng khung chat thì bỏ ảnh đang chờ (không gửi nhầm sang cuộc khác)
  useEffect(() => {
    return () => {
      setPendingImages((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        return [];
      });
    };
  }, [conversationId]);

  const handleSendVoice = async (audioBlob: Blob) => {
    if (!conversationId || !user?.id) {
      toast.showError('Không tìm thấy cuộc trò chuyện');
      return;
    }
    const voiceFile = new File([audioBlob], `voice_${Date.now()}.webm`, { type: audioBlob.type || 'audio/webm' });
    chatUploads.enqueue({ userId: String(user.id), conversationId, file: voiceFile, kind: 'AUDIO' });
  };

  /** Thay số đếm cảm xúc của một tin bằng danh sách mới từ máy chủ. */
  const applyReactionList = (messageId: string, list: { userId: string; emoji: string }[]) => {
    const counts: Record<string, number> = {};
    let mine: string | null = null;
    list.forEach((r) => {
      counts[r.emoji] = (counts[r.emoji] || 0) + 1;
      if (String(r.userId) === String(user?.id)) mine = r.emoji;
    });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: counts, myReaction: mine } : m)));
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (!conversationId) return;
    // Cập nhật ngay trên màn hình: cùng emoji = bỏ, emoji khác = đổi
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const counts = { ...(m.reactions || {}) };
        const dec = (e?: string | null) => {
          if (!e) return;
          counts[e] = (counts[e] || 1) - 1;
          if (counts[e] <= 0) delete counts[e];
        };
        if (m.myReaction === emoji) {
          dec(emoji);
          return { ...m, reactions: counts, myReaction: null };
        }
        dec(m.myReaction);
        counts[emoji] = (counts[emoji] || 0) + 1;
        return { ...m, reactions: counts, myReaction: emoji };
      })
    );
    try {
      await chatService.toggleMessageReaction(conversationId, messageId, emoji);
    } catch (err: any) {
      toast.showError('Không thể thả cảm xúc lúc này.');
      try { applyReactionList(messageId, await chatService.getMessageReactions(conversationId, messageId)); } catch { /* bỏ qua */ }
    }
  };

  const handleEditMessage = async (messageId: string, newContent: string) => {
    if (!conversationId) return;
    try {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, text: newContent, edited: true } : m))
      );
      await chatService.editMessage(conversationId, messageId, newContent);
      toast.showSuccess('Đã chỉnh sửa tin nhắn');
    } catch (err: any) {
      toast.showError('Không thể chỉnh sửa tin nhắn: ' + (err.response?.data?.message || err.message));
    }
  };

  const handleRecallMessage = async (messageId: string) => {
    if (!conversationId) return;
    try {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, deleted: true } : m))
      );
      await chatService.recallMessage(conversationId, messageId);
      toast.showSuccess('Đã thu hồi tin nhắn');
    } catch (err: any) {
      toast.showError('Không thể thu hồi tin nhắn: ' + (err.response?.data?.message || err.message));
    }
  };

  const handleDeleteForMe = async (messageId: string) => {
    if (!conversationId) return;
    try {
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      await chatService.deleteMessageForMe(conversationId, messageId);
      toast.showSuccess('Đã xóa tin nhắn ở phía bạn');
    } catch (err: any) {
      toast.showError('Không thể xóa tin nhắn: ' + (err.response?.data?.message || err.message));
    }
  };

  const loadGroupMembers = async (convId: string) => {
    try {
      const detail = await chatService.getConversationDetail(convId);
      if (detail) {
        setGroupDetail(detail);
        if (Array.isArray(detail.members)) {
          const profiles: Record<string, { name: string; avatar: string }> = {};
          const missingUids: string[] = [];

          detail.members.forEach((m: any) => {
            const uid = String(m.userId);
            const cached = authorProfileCache[uid];
            if (cached) {
              profiles[uid] = cached;
            } else {
              missingUids.push(uid);
            }
          });

          // Batch fetch all uncached group member profiles in 1 single query
          if (missingUids.length > 0) {
            const batchLoaded = await userService.getProfilesBatch(missingUids);
            Object.assign(profiles, batchLoaded);
          }

          detail.members.forEach((m: any) => {
            const uid = String(m.userId);
            if (!profiles[uid]) {
              profiles[uid] = authorProfileCache[uid] || {
                name: m.nickname || 'Thành viên',
                avatar: '/default-avatar.png',
              };
            }
          });

          memberProfilesRef.current = { ...memberProfilesRef.current, ...profiles };
          setMentionMembers(
            detail.members
              .filter((m: any) => String(m.userId) !== String(user?.id))
              .map((m: any) => ({ id: String(m.userId), name: profiles[String(m.userId)]?.name || m.nickname || 'Thành viên', avatar: profiles[String(m.userId)]?.avatar || '' }))
          );
          return profiles;
        }
      }
    } catch (err) {
      console.warn('[ChatBox] Error fetching group detail:', err);
    }
    return {};
  };

  // Initialize conversation and load persistent chat history
  useEffect(() => {
    let isMounted = true;

    const initChat = async () => {
      const hasCached = initialCached && initialCached.length > 0;
      if (!hasCached) {
        setLoading(true);
      }
      try {
        let convId: string | null = friend.conversationId || (cacheKey ? chatConvIdMemoryCache.get(cacheKey) : null) || null;
        let directTargetId: string | null = friend.userId || (!friend.isGroup && !friend.conversationId ? friend.id : null);

        if (!convId && directTargetId) {
          const conv = await chatService.createDirectChat(directTargetId);
          convId = conv?.conversationId || conv?.id ? String(conv.conversationId || conv.id) : null;
        }

        if (!convId && friend.id) {
          convId = friend.id;
        }

        if (!convId) {
          if (isMounted) setLoading(false);
          return;
        }

        if (isMounted) {
          setConversationId(convId);
        }

        messagePageRef.current = 0;
        setHasMoreMessages(true);

        const detectedUnread = Number(friend.unreadCount || 0);
        if (cacheKey && convId) {
          chatConvIdMemoryCache.set(cacheKey, convId);
          chatConvIdMemoryCache.set(convId, convId);
        }

        // Fire message query IMMEDIATELY in parallel (Zero-waterfall)
        const messagesPromise = chatService.getMessages(convId, 0, 30);

        let profilesMap: Record<string, { name: string; avatar: string }> = {};
        let resolvedPartnerProf: { name: string; avatar: string } | null = null;

        const profilesPromise = (async () => {
          if (friend.isGroup) {
            return await loadGroupMembers(convId);
          } else {
            if (!directTargetId || directTargetId === convId) {
              try {
                const detail = await chatService.getConversationDetail(convId);
                if (detail && Array.isArray(detail.members)) {
                  const partnerMember = detail.members.find((m: any) => String(m.userId) !== String(user?.id));
                  if (partnerMember) directTargetId = String(partnerMember.userId);
                }
              } catch {}
            }
            if (directTargetId) {
              try {
                const p = await fetchAuthorProfile(directTargetId);
                if (p && isMounted) {
                  resolvedPartnerProf = p;
                  setPartnerProfile({ userId: directTargetId, ...p });
                  return { [directTargetId]: p };
                }
              } catch {}
            }
          }
          return {};
        })();

        // Wait for messages first so UI renders instantly!
        const [rawMsgs, resolvedProfiles] = await Promise.all([messagesPromise, profilesPromise]);
        if (resolvedProfiles) profilesMap = resolvedProfiles;
        if (isMounted && Array.isArray(rawMsgs) && rawMsgs.length > 0) {
          const sorted = [...rawMsgs].reverse();

          // Identify unread messages among loaded messages
          if (detectedUnread > 0) {
            const otherMsgs = sorted.filter((m: any) => String(m.senderId) !== String(user?.id));
            const unreadSublist = otherMsgs.slice(-detectedUnread);
            if (unreadSublist.length > 0) {
              const earliest = unreadSublist[0];
              setFirstUnreadId(String(earliest.messageId || earliest.id));
              setUnreadCount(unreadSublist.length);
            } else {
              setFirstUnreadId(null);
              setUnreadCount(0);
            }
          } else {
            setFirstUnreadId(null);
            setUnreadCount(0);
          }

          const mapped: Message[] = sorted.map((m: any) => {
            const sId = String(m.senderId);
            const isCurrentUser = sId === String(user?.id);
            const prof = profilesMap[sId] || memberProfilesRef.current[sId];
            return {
              id: String(m.messageId || m.id),
              senderId: sId,
              senderName: isCurrentUser ? 'Bạn' : prof?.name || resolvedPartnerProf?.name || partnerProfile?.name || friend.name,
              senderAvatar: prof?.avatar || (isCurrentUser ? user?.avatar : resolvedPartnerProf?.avatar || partnerProfile?.avatar || friend.avatar),
              text: (m.deleted || (m as any).isDeleted) ? '' : (m.content || ''),
              time: formatMessageTime(m.createdAt),
              status: (isCurrentUser ? 'SENT' : 'DELIVERED') as Message['status'],
              type: m.type || (m.mediaUrl ? 'IMAGE' : 'TEXT'),
              mediaUrl: (m.deleted || (m as any).isDeleted) ? null : (m.mediaUrl || null),
              edited: Boolean(m.edited),
              deleted: Boolean(m.deleted || (m as any).isDeleted),
              ...reactionFields(m),
            };
          });
          setMessages(mapped);
          syncChatCache(mapped);
        } else if (isMounted && (!hasCached || messages.length === 0)) {
          setMessages([]);
          setFirstUnreadId(null);
          setUnreadCount(0);
        }
        if (isMounted) {
          const latest = Array.isArray(rawMsgs) ? rawMsgs[0] : null;
          await markConversationAsRead(convId, latest?.messageId || latest?.id);
        }
      } catch (err) {
        console.error('[ChatBox] Error initializing chat conversation:', err);
        if (isMounted && (!hasCached || messages.length === 0)) {
          setMessages([]);
          setFirstUnreadId(null);
          setUnreadCount(0);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
          setTimeout(() => scrollToBottom('auto'), 20);
          setTimeout(() => scrollToBottom('auto'), 100);
          setTimeout(() => scrollToBottom('auto'), 300);
        }
      }
    };

    initChat();
    return () => {
      isMounted = false;
    };
  }, [friend.id, friend.conversationId, friend.isGroup, friend.userId, user?.id]);

  /** Trả về true nếu đã tải thêm được tin nhắn cũ. */
  const loadOlderMessages = async (): Promise<boolean> => {
    if (!conversationId || loadingOlder || !hasMoreMessages) return false;
    const container = messagesContainerRef.current;
    const previousHeight = container?.scrollHeight || 0;
    const previousTop = container?.scrollTop || 0;
    setLoadingOlder(true);
    try {
      const nextPage = messagePageRef.current + 1;
      const rawMsgs = await chatService.getMessages(conversationId, nextPage, 20);
      if (!Array.isArray(rawMsgs) || rawMsgs.length === 0) {
        setHasMoreMessages(false);
        return false;
      }
      const older = [...rawMsgs].reverse().map((m: any) => {
        const senderId = String(m.senderId);
        const isCurrentUser = senderId === String(user?.id);
        const profile = memberProfilesRef.current[senderId];
        return {
          id: String(m.messageId || m.id),
          senderId,
          senderName: isCurrentUser ? 'Bạn' : profile?.name || friend.name,
          senderAvatar: profile?.avatar || (isCurrentUser ? user?.avatar : friend.avatar),
          text: m.content || '',
          time: formatMessageTime(m.createdAt),
          type: m.type || (m.mediaUrl ? 'IMAGE' : 'TEXT'),
          mediaUrl: m.mediaUrl || null,
          edited: Boolean(m.edited),
          deleted: Boolean(m.deleted),
          ...reactionFields(m),
        };
      });
      messagePageRef.current = nextPage;
      if (rawMsgs.length < 20) setHasMoreMessages(false);
      prependingMessagesRef.current = true;
      setMessages((current) => {
        const existing = new Set(current.map((message) => message.id));
        return [...older.filter((message) => !existing.has(message.id)), ...current];
      });
      requestAnimationFrame(() => {
        if (container) container.scrollTop = previousTop + container.scrollHeight - previousHeight;
      });
      return true;
    } catch (error) {
      console.warn('[ChatBox] Unable to load older messages:', error);
      return false;
    } finally {
      setLoadingOlder(false);
    }
  };

  // Real-time WebSocket subscription for live chat
  useEffect(() => {
    if (!conversationId) return;

    let unsubscribe: (() => void) | null = null;
    let unsubscribeReceipts: (() => void) | null = null;
    let unsubscribeReactions: (() => void) | null = null;
    let isSubscribed = true;

    const setupWebSocket = async () => {
      try {
        const isConnected = await websocketService.connect();
        if (isSubscribed && isConnected) {
          setIsWsLive(true);
        }

        unsubscribe = await websocketService.subscribeToConversation(
          conversationId,
          (incoming) => {
            if (!isSubscribed) return;
            setIsWsLive(true);

            // Đánh dấu đã giao/đã đọc là tác dụng phụ (gọi mạng + cập nhật ChatProvider) nên KHÔNG được đặt trong hàm cập nhật
            // của setMessages: hàm đó chạy lúc render và có thể chạy hai lần (React cảnh báo "Cannot update a component while
            // rendering a different component" và request bị gửi lặp). Mỗi tin chỉ xử lý một lần.
            const receivedId = String(incoming.messageId || incoming.id || '');
            if (receivedId && String(incoming.senderId) !== String(user?.id) && !handledIncomingRef.current.has(receivedId)) {
              handledIncomingRef.current.add(receivedId);
              chatService.markAsDelivered(conversationId, receivedId).catch(() => {});
              markConversationAsRead(conversationId, receivedId);
            }

            setMessages((prev) => {
              const incomingId = String(incoming.messageId || incoming.id || '');
              const incomingSender = String(incoming.senderId);
              const incomingContent = incoming.content || '';
              const isCurrentUser = incomingSender === String(user?.id);
              const prof = memberProfilesRef.current[incomingSender];

              // If message already exists by ID, update its content, edited and deleted status
              if (incomingId && prev.some((m) => m.id === incomingId)) {
                return prev
                  .filter((m) => !(m.id.startsWith('msg-') && m.text === incomingContent))
                  .map((m) => {
                    if (m.id === incomingId) {
                      const isRecalled = Boolean(incoming.deleted || (incoming as any).isDeleted || incoming.type === 'MESSAGE_RECALLED');
                      return {
                        ...m,
                        text: isRecalled ? '' : (incomingContent !== undefined ? incomingContent : m.text),
                        edited: incoming.edited !== undefined ? incoming.edited : m.edited,
                        deleted: isRecalled ? true : (incoming.deleted !== undefined ? incoming.deleted : m.deleted),
                        type: incoming.type || m.type,
                        mediaUrl: isRecalled ? null : (incoming.mediaUrl !== undefined ? incoming.mediaUrl : m.mediaUrl),
                      };
                    }
                    return m;
                  });
              }

              const matchIdx = prev.findIndex(
                (m) =>
                  (incomingId && m.id === incomingId) ||
                  (m.id.startsWith('msg-') && m.text === incomingContent && (m.senderId === incomingSender || m.senderId === user?.id || m.senderId === 'me'))
              );

              const formatted: Message = {
                id: incomingId || 'ws-' + Date.now(),
                senderId: incomingSender,
                senderName: isCurrentUser ? 'Bạn' : prof?.name || friend.name,
                senderAvatar: prof?.avatar || (isCurrentUser ? user?.avatar : friend.avatar),
                text: (incoming.deleted || (incoming as any).isDeleted || incoming.type === 'MESSAGE_RECALLED') ? '' : incomingContent,
                time: formatMessageTime(incoming.createdAt),
                status: isCurrentUser ? 'SENT' : 'DELIVERED',
                type: incoming.type || (incoming.mediaUrl ? 'IMAGE' : 'TEXT'),
                mediaUrl: (incoming.deleted || (incoming as any).isDeleted || incoming.type === 'MESSAGE_RECALLED') ? null : (incoming.mediaUrl || null),
                edited: Boolean(incoming.edited),
                deleted: Boolean(incoming.deleted || (incoming as any).isDeleted || incoming.type === 'MESSAGE_RECALLED'),
              };

              if (matchIdx >= 0) {
                const updated = [...prev];
                // giữ bản xem trước + dung lượng của tin gửi tạm để ảnh không nháy lại
                updated[matchIdx] = {
                  ...formatted,
                  previewUrl: prev[matchIdx].previewUrl,
                  fileSize: prev[matchIdx].fileSize ?? formatted.fileSize,
                  fileName: prev[matchIdx].fileName ?? formatted.fileName,
                };
                return updated.filter((m, idx) => idx === matchIdx || !(m.id.startsWith('msg-') && m.text === incomingContent));
              }

              return [...prev, formatted];
            });
          }
        );

        // Người khác thả/đổi/bỏ cảm xúc: tải lại danh sách của tin đó để số đếm luôn đúng (kể cả khi họ đổi emoji)
        unsubscribeReactions = await websocketService.subscribeToReactions(conversationId, async (ev) => {
          if (String(ev.userId) === String(user?.id)) return;
          try {
            const list = await chatService.getMessageReactions(conversationId, ev.messageId);
            if (isSubscribed) applyReactionList(ev.messageId, list);
          } catch { /* giữ nguyên số đếm hiện tại */ }
        });

        unsubscribeReceipts = await websocketService.subscribeToReceipts(conversationId, (receipt) => {
          if (String(receipt.userId) === String(user?.id)) return;
          setMessages((previous) => previous.map((message) => message.senderId === String(user?.id)
            ? { ...message, status: receipt.type === 'SEEN' ? 'SEEN' : (message.status === 'SEEN' ? 'SEEN' : 'DELIVERED') }
            : message));
        });
      } catch (err) {
        console.warn('[ChatBox] WebSocket subscription notice:', err);
      }
    };

    setupWebSocket();

    const handleFocus = async () => {
      try {
        const raw = await chatService.getMessages(conversationId, 0, 20);
        const latest = Array.isArray(raw) ? raw[0] : null;
        await markConversationAsRead(conversationId, latest?.messageId || latest?.id);
        if (Array.isArray(raw) && raw.length > 0) {
          const sorted = [...raw].reverse();
          setMessages(
            sorted.map((m: any) => {
              const sId = String(m.senderId);
              const isCurrentUser = sId === String(user?.id);
              const prof = memberProfilesRef.current[sId];
              return {
                id: String(m.messageId || m.id),
                senderId: sId,
                senderName: isCurrentUser ? 'Bạn' : prof?.name || friend.name,
                senderAvatar: prof?.avatar || (isCurrentUser ? user?.avatar : friend.avatar),
                text: (m.deleted || (m as any).isDeleted) ? '' : (m.content || ''),
                time: formatMessageTime(m.createdAt),
                type: m.type || (m.mediaUrl ? 'IMAGE' : 'TEXT'),
                mediaUrl: (m.deleted || (m as any).isDeleted) ? null : (m.mediaUrl || null),
                edited: Boolean(m.edited),
                deleted: Boolean(m.deleted || (m as any).isDeleted),
                ...reactionFields(m),
              };
            })
          );
        }
      } catch {}
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      isSubscribed = false;
      if (unsubscribe) unsubscribe();
      if (unsubscribeReceipts) unsubscribeReceipts();
      if (unsubscribeReactions) unsubscribeReactions();
      window.removeEventListener('focus', handleFocus);
    };
  }, [conversationId, user?.id]);

  useEffect(() => {
    if (prependingMessagesRef.current) {
      prependingMessagesRef.current = false;
      return;
    }
    scrollToBottom('smooth');
  }, [messages, scrollToBottom]);

  // Auto scroll down when restoring from minimized state
  useEffect(() => {
    if (!isMinimized) {
      setTimeout(() => scrollToBottom('auto'), 20);
      setTimeout(() => scrollToBottom('auto'), 150);
    }
  }, [isMinimized, scrollToBottom]);

  const handleSend = async (e?: React.FormEvent, customText?: string) => {
    if (e) e.preventDefault();
    const rawText = customText !== undefined ? customText : inputText;
    const imagesToSend = customText === undefined ? pendingImages : [];
    if (!rawText.trim() && imagesToSend.length === 0) return;

    // Ảnh đã dán được gửi đi cùng lúc bấm gửi
    if (imagesToSend.length > 0 && conversationId && user?.id) {
      imagesToSend.forEach((img) => {
        chatUploads.enqueue({ userId: String(user.id), conversationId, file: img.file, kind: messageTypeForFile(img.file) });
        URL.revokeObjectURL(img.previewUrl);
      });
      setPendingImages([]);
    }
    if (!rawText.trim()) {
      if (customText === undefined) setInputText('');
      return;
    }

    const textToSend = rawText.trim();
    if (customText === undefined) {
      setInputText('');
    }

    const tempId = 'msg-' + Date.now();
    const optimisticMsg: Message = {
      id: tempId,
      senderId: user?.id || 'me',
      senderName: 'Bạn',
      senderAvatar: user?.avatar,
      text: textToSend,
      time: formatMessageTime(new Date()),
      status: 'SENDING',
      type: 'TEXT',
    };

    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      if (conversationId) {
        // Gửi qua REST API: Backend MessageController lưu DB và tự động broadcast WebSocket /topic/conversations/{id}
        const res = await chatService.sendMessage(conversationId, textToSend);
        if (res && (res.messageId || res.id)) {
          const actualId = String(res.messageId || res.id);
          setMessages((prev) => {
            if (prev.some((m) => m.id === actualId)) {
              return prev.filter((m) => m.id !== tempId);
            }
            return prev.map((m) => (m.id === tempId ? { ...m, id: actualId, status: 'SENT' } : m));
          });
        }
      }
    } catch (err: any) {
      console.error('[ChatBox] Error sending message:', err);
      toast.showError('Gửi tin nhắn thất bại: ' + (err.response?.data?.message || err.message));
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    }
  };

  return {
    user,
    messages,
    inputText,
    setInputText,
    peerTyping,
    isMinimized,
    setIsMinimized,
    loading,
    uploading: false,
    conversationId,
    groupDetail,
    mentionMembers,
    partnerProfile,
    reloadGroupDetail: () => conversationId && loadGroupMembers(conversationId),
    messagesEndRef,
    messagesContainerRef,
    firstUnreadId,
    unreadCount,
    setUnreadCount,
    clearUnread,
    scrollToBottom,
    loadingOlder,
    hasMoreMessages,
    loadOlderMessages,
    chatFileInputRef,
    chatDocInputRef,
    handleChatFileSelect,
    handlePasteFiles,
    pendingImages,
    removePendingImage,
    handleEditMessage,
    handleRecallMessage,
    handleDeleteForMe,
    handleToggleReaction,
    handleSend,
    handleSendVoice,
  };
};
