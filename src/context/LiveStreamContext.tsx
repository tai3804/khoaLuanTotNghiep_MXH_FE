import React, { createContext, useContext, useState, useRef, useCallback, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { Post } from '../types';
import { postService, fetchAuthorProfile } from '../services/api';
import { getApiErrorMessage } from '../utils/apiError';
import { callService } from '../services/callService';
import { liveStreamWebSocketService } from '../services/liveStreamWebSocket';
import { liveWebRtcService } from '../services/liveWebRtcService';
import { openNextCamera } from '../utils/cameraSwitch';
import { onAppResume } from '../utils/appResume';
import { registerHostedRoom } from '../services/liveRoomSettings';
import {
  HostLiveSession,
  clearHostLiveSession,
  hostResumeRemainingMs,
  readHostLiveSession,
  readResumableHostLiveSession,
  writeHostLiveSession,
} from '../utils/liveHostSession';

export interface LiveBroadcastState {
  isBroadcasting: boolean;
  postId: string | null;
  stream: MediaStream | null;
  title: string;
  description: string;
  startedAt: number | null;
  isCameraOn: boolean;
  isMicOn: boolean;
  viewerCount: number;
  /** Chủ phòng đang chia sẻ màn hình thay cho camera */
  isScreenSharing?: boolean;
}

export interface LiveComment {
  id: string;
  /** id người bình luận, để chủ phòng mời đúng người ra khỏi phòng */
  authorId?: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  time: string;
  replyToAuthor?: string;
  replyToContent?: string;
}

export interface LiveReaction {
  id: string;
  emoji: string;
  x: number; // horizontal percentage position (15% to 85%)
}

const ENDED_STREAMS_STORAGE_KEY = 'kltn_ended_streams';

export const getStoredEndedStreamIds = (): Set<string> => {
  try {
    // Clean up legacy localStorage if exists
    try { localStorage.removeItem(ENDED_STREAMS_STORAGE_KEY); } catch {}

    const raw = sessionStorage.getItem(ENDED_STREAMS_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return new Set(arr);
      }
    }
  } catch {}
  return new Set();
};

export const saveStoredEndedStreamId = (postId: string) => {
  if (!postId) return;
  try {
    const set = getStoredEndedStreamIds();
    set.add(postId);
    sessionStorage.setItem(ENDED_STREAMS_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {}
};

interface LiveStreamContextType {
  activeBroadcast: LiveBroadcastState;
  liveCommentsMap: Record<string, LiveComment[]>;
  liveReactionsMap: Record<string, LiveReaction[]>;
  endedStreamMap: Record<string, boolean>;
  isStudioOpen: boolean;
  isStudioMinimized: boolean;
  setIsStudioOpen: (open: boolean) => void;
  setIsStudioMinimized: (minimized: boolean) => void;
  openStudio: () => void;
  closeStudio: () => void;
  toggleStudioMinimize: () => void;
  loadPostComments: (postId: string) => Promise<void>;
  startBroadcast: (
    title: string,
    description: string,
    stream: MediaStream,
    privacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE',
    onPostCreated: (post: Post) => void
  ) => Promise<Post>;
  stopBroadcast: (postId?: string) => void;
  toggleCamera: () => void;
  toggleMic: () => void;
  toggleScreenShare: () => Promise<void>;
  /** Lật sang camera khác (trước/sau) khi đang phát */
  switchCamera: () => Promise<void>;
  sendLiveComment: (
    postId: string,
    content: string,
    replyTo?: { authorName: string; content: string }
  ) => void;
  sendLiveReaction: (postId: string, emoji: string) => void;
  incrementViewerCount: (postId: string) => void;
  decrementViewerCount: (postId: string) => void;
  updateViewerCount: (postId: string, count: number) => void;
  isPostLive: (post: Post) => boolean;
  /** Buổi phát của chính mình đang được giữ chờ sau khi tải lại trang (chưa mở lại được camera). */
  resumableLive: HostLiveSession | null;
  isResumingLive: boolean;
  resumeBroadcast: () => Promise<boolean>;
  discardResumableLive: () => void;
}

const LiveStreamContext = createContext<LiveStreamContextType | undefined>(undefined);

export const LiveStreamProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const toast = useToast();

  const [activeBroadcast, setActiveBroadcast] = useState<LiveBroadcastState>({
    isBroadcasting: false,
    postId: null,
    stream: null,
    title: '',
    description: '',
    startedAt: null,
    isCameraOn: true,
    isMicOn: true,
    viewerCount: 0,
  });

  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [isStudioMinimized, setIsStudioMinimized] = useState(false);
  const [liveCommentsMap, setLiveCommentsMap] = useState<Record<string, LiveComment[]>>({});
  const [liveReactionsMap, setLiveReactionsMap] = useState<Record<string, LiveReaction[]>>({});
  const [endedStreamMap, setEndedStreamMap] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    getStoredEndedStreamIds().forEach((id) => {
      map[id] = true;
    });
    return map;
  });

  const streamRef = useRef<MediaStream | null>(null);
  // Chia sẻ màn hình: giữ track camera để quay lại, track màn hình để dừng
  const camTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenPostIdRef = useRef<string | null>(null);

  // Tải lại trang làm mất camera và kết nối nhưng không được làm kết thúc buổi phát: giữ chỗ chờ chủ phòng nối lại
  const [resumableLive, setResumableLive] = useState<HostLiveSession | null>(() => readResumableHostLiveSession());
  const [isResumingLive, setIsResumingLive] = useState(false);
  const autoResumeTriedRef = useRef(false);

  const loadPostComments = useCallback(async (postId: string) => {
    if (!postId) return;
    try {
      const comments = await postService.getComments(postId);
      if (Array.isArray(comments) && comments.length > 0) {
        const liveComments: LiveComment[] = comments.map((c, i, arr) => {
          let replyToAuthor = (c as any).replyToAuthor;
          let replyToContent = (c as any).replyToContent;
          let cleanContent = (c.content || '').trim();

          const bracketMatch = cleanContent.match(/^@\[([^\]]+)\]\s*(.*)$/);
          const simpleMatch = cleanContent.match(/^@([^\s:]+)[:\s]\s*(.*)$/);

          if (bracketMatch) {
            replyToAuthor = bracketMatch[1];
            cleanContent = bracketMatch[2];
          } else if (simpleMatch) {
            replyToAuthor = simpleMatch[1];
            cleanContent = simpleMatch[2];
          }

          if (replyToAuthor && !replyToContent) {
            const prevItem = [...arr.slice(0, i)].reverse().find((item) => {
              const itemAuthor = (item.authorName || '').trim();
              return itemAuthor === replyToAuthor?.trim() || itemAuthor.includes(replyToAuthor!) || replyToAuthor!.includes(itemAuthor);
            });
            if (prevItem?.content) {
              replyToContent = prevItem.content.replace(/^@\[[^\]]+\]\s*/, '').replace(/^@[^\s:]+[:\s]\s*/, '').trim();
            }
          }
          return {
            id: String(c.id),
            authorId: (c as any).userId && (c as any).userId !== 'user' ? String((c as any).userId) : undefined,
            authorName: c.authorName || 'Người dùng',
            authorAvatar: c.authorAvatar,
            content: cleanContent,
            time: c.createdAt || 'Vừa xong',
            replyToAuthor,
            replyToContent,
          };
        });

        setLiveCommentsMap((prev) => {
          const existing = prev[postId] || [];
          const merged: LiveComment[] = [...existing];

          liveComments.forEach((backendComment) => {
            const idx = merged.findIndex(
              (e) =>
                e.id === backendComment.id ||
                (e.id.startsWith('lc-') &&
                  e.authorName === backendComment.authorName &&
                  e.content.trim() === backendComment.content.trim())
            );
            if (idx >= 0) {
              // Preserve reply metadata from optimistic state or backend comment
              merged[idx] = {
                ...backendComment,
                replyToAuthor: merged[idx].replyToAuthor || backendComment.replyToAuthor,
                replyToContent: merged[idx].replyToContent || backendComment.replyToContent,
              };
            } else {
              merged.push(backendComment);
            }
          });

          return {
            ...prev,
            [postId]: merged.slice(-50),
          };
        });
      }
    } catch (err) {
      console.warn('[LiveStreamContext] loadPostComments warning:', err);
    }
  }, []);

  // Kênh live rớt rồi nối lại (hoặc app vừa quay lại từ nền): bình luận phát trong lúc đó không được gửi lại,
  // nên nạp bù từ REST cho mọi phòng đang theo dõi. Việc đăng ký lại phòng do liveStreamWebSocketService tự làm.
  useEffect(() => {
    const backfill = (rooms: string[]) => {
      rooms.forEach((roomId) => {
        void loadPostComments(roomId);
      });
    };
    const handleReconnected = (event: Event) => {
      backfill((event as CustomEvent<{ rooms?: string[] }>).detail?.rooms ?? []);
    };
    window.addEventListener('kltn_live_ws_reconnected', handleReconnected);
    const offResume = onAppResume(() => {
      liveStreamWebSocketService.ensureConnected();
      backfill(liveStreamWebSocketService.getSubscribedRooms());
    });
    return () => {
      window.removeEventListener('kltn_live_ws_reconnected', handleReconnected);
      offResume();
    };
  }, [loadPostComments]);

  // Auto-subscribe to WebSocket room whenever an active broadcast exists
  useEffect(() => {
    if (activeBroadcast.isBroadcasting && activeBroadcast.postId) {
      const pId = activeBroadcast.postId;
      const unsub = liveStreamWebSocketService.subscribeRoom(pId);
      loadPostComments(pId);
      return () => {
        unsub();
      };
    }
  }, [activeBroadcast.isBroadcasting, activeBroadcast.postId, loadPostComments]);

  // Listen to incoming live comments and reactions from WebSocket & BroadcastChannel
  useEffect(() => {
    const markStreamEnded = (postId: string) => {
      if (!postId) return;
      saveStoredEndedStreamId(postId);
      setEndedStreamMap((prev) => {
        if (prev[postId]) return prev;
        return { ...prev, [postId]: true };
      });
    };

    const handleIncomingComment = (postId: string, rawComment: any) => {
      if (!postId || !rawComment) return;
      let comment: any = rawComment;
      if (typeof rawComment === 'string') {
        try {
          comment = JSON.parse(rawComment);
        } catch {
          comment = {
            id: 'lc-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
            authorName: 'Người xem',
            content: rawComment,
            time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          };
        }
      }

      if (comment && typeof comment === 'object') {
        if (comment.payload && typeof comment.payload === 'object') {
          comment = { ...comment.payload, ...comment };
        }
        if (comment.comment && typeof comment.comment === 'object') {
          comment = { ...comment.comment, ...comment };
        }
      }

      let content = comment.content || (typeof comment === 'string' ? comment : '');
      if (!content || typeof content !== 'string') return;

      let replyToAuthor = comment.replyToAuthor;
      let replyToContent = comment.replyToContent;

      const bracketMatch = content.match(/^@\[([^\]]+)\]\s*(.*)$/);
      const simpleMatch = content.match(/^@([^\s:]+)[:\s]\s*(.*)$/);

      if (bracketMatch) {
        if (!replyToAuthor) replyToAuthor = bracketMatch[1];
        content = bracketMatch[2];
      } else if (simpleMatch) {
        if (!replyToAuthor) replyToAuthor = simpleMatch[1];
        content = simpleMatch[2];
      }

      setLiveCommentsMap((prev) => {
        const list = prev[postId] || [];
        if (replyToAuthor && !replyToContent) {
          const prevItem = [...list].reverse().find((item) => {
            const itemAuthor = (item.authorName || '').trim();
            return itemAuthor === replyToAuthor?.trim() || itemAuthor.includes(replyToAuthor!) || replyToAuthor!.includes(itemAuthor);
          });
          if (prevItem?.content) replyToContent = prevItem.content;
        }

        const validComment: LiveComment = {
          id: String(comment.id || ('lc-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6))),
          authorId: comment.authorId ? String(comment.authorId) : comment.senderId ? String(comment.senderId) : undefined,
          authorName: String(comment.authorName || comment.author?.fullName || 'Người xem'),
          authorAvatar: comment.authorAvatar || comment.author?.avatarUrl,
          content: content.trim(),
          time: comment.time || comment.createdAt || new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          replyToAuthor,
          replyToContent,
        };

        const existingIndex = list.findIndex(
          (c) =>
            c.id === validComment.id ||
            (c.authorName === validComment.authorName && c.content.trim() === validComment.content.trim())
        );

        if (existingIndex >= 0) {
          const updatedList = [...list];
          updatedList[existingIndex] = {
            ...updatedList[existingIndex],
            ...validComment,
            replyToAuthor: validComment.replyToAuthor || updatedList[existingIndex].replyToAuthor,
            replyToContent: validComment.replyToContent || updatedList[existingIndex].replyToContent,
          };
          return { ...prev, [postId]: updatedList };
        }

        return { ...prev, [postId]: [...list.slice(-30), validComment] };
      });
    };

    const handleIncomingReaction = (postId: string, rawReaction: any) => {
      if (!postId || !rawReaction) return;
      let reaction: any = rawReaction;
      if (typeof rawReaction === 'string') {
        try {
          reaction = JSON.parse(rawReaction);
        } catch {
          reaction = {
            id: 'lr-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
            emoji: rawReaction,
            x: 20 + (Date.now() % 60),
          };
        }
      }

      const emoji = reaction.emoji || (typeof reaction === 'string' ? reaction : '');
      if (!emoji || typeof emoji !== 'string') return;

      const validReaction: LiveReaction = {
        id: String(reaction.id || ('lr-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6))),
        emoji,
        x: typeof reaction.x === 'number' ? reaction.x : 20 + (Date.now() % 60),
      };

      setLiveReactionsMap((prev) => {
        const list = prev[postId] || [];
        if (list.some((r) => r.id === validReaction.id)) return prev;
        return { ...prev, [postId]: [...list.slice(-15), validReaction] };
      });

      setTimeout(() => {
        setLiveReactionsMap((prev) => {
          const current = prev[postId] || [];
          return {
            ...prev,
            [postId]: current.filter((r) => r.id !== validReaction.id),
          };
        });
      }, 2400);
    };

    const handleBroadcastChannelMessage = (e: MessageEvent) => {
      const data = e.data;
      if (!data || !data.postId) return;

      if (data.type === 'END_CALL') {
        markStreamEnded(data.postId);
      }

      if (data.type === 'LIVE_COMMENT') {
        const commentData = data.payload || data.comment;
        if (commentData) {
          handleIncomingComment(data.postId, commentData);
        }
      }

      if (data.type === 'LIVE_REACTION') {
        const reactionData = data.payload || data.reaction;
        if (reactionData) {
          handleIncomingReaction(data.postId, reactionData);
        }
      }
    };

    // Listen to WebSocket cross-device chat/reaction event
    const handleWsChatEvent = (e: Event) => {
      const customEvent = e as CustomEvent<any>;
      const sig = customEvent.detail;
      if (!sig) return;
      const targetPostId = sig.postId || sig.callSessionId;
      if (!targetPostId) return;

      const signalType = sig.signalType || sig.type;

      if (signalType === 'END_CALL') {
        markStreamEnded(targetPostId);
      }

      if (signalType === 'LIVE_COMMENT') {
        const commentData = sig.payload || sig.comment;
        if (commentData) {
          if (commentData.authorId && !commentData.authorName) {
            // Bình luận do máy chủ phát (sau khi đã lưu): chỉ có mã người gửi, tra tên/ảnh từ bộ nhớ đệm hồ sơ
            const authorId = String(commentData.authorId);
            const when = commentData.createdAt ? new Date(commentData.createdAt) : null;
            const time = when && !Number.isNaN(when.getTime())
              ? when.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
              : new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
            void fetchAuthorProfile(authorId)
              .catch(() => null)
              .then((profile) => {
                handleIncomingComment(targetPostId, {
                  ...commentData,
                  authorName: profile?.name || 'Người xem',
                  authorAvatar: profile?.avatar || undefined,
                  time,
                });
              });
          } else {
            handleIncomingComment(targetPostId, commentData);
          }
        }
      }

      if (signalType === 'LIVE_COMMENT_DELETED') {
        const deletedId = sig.payload?.id ? String(sig.payload.id) : '';
        if (deletedId) {
          setLiveCommentsMap((prev) => {
            const list = prev[targetPostId];
            if (!list || !list.some((c) => c.id === deletedId)) return prev;
            return { ...prev, [targetPostId]: list.filter((c) => c.id !== deletedId) };
          });
        }
      }

      if (signalType === 'LIVE_REACTION') {
        const reactionData = sig.payload || sig.reaction;
        if (reactionData) {
          handleIncomingReaction(targetPostId, reactionData);
        }
      }

      if (signalType === 'VIEWER_COUNT') {
        const count = typeof sig.viewerCount === 'number' ? sig.viewerCount : (sig.payload?.count || sig.payload?.viewerCount);
        if (typeof count === 'number') {
          setActiveBroadcast((prev) => {
            if (prev.postId === targetPostId) {
              return { ...prev, viewerCount: count };
            }
            return prev;
          });
        }
      }
    };

    window.addEventListener('kltn_live_chat_event', handleWsChatEvent);

    return () => {
      window.removeEventListener('kltn_live_chat_event', handleWsChatEvent);
    };
  }, []);

  const startBroadcast = useCallback(
    async (
      title: string,
      description: string,
      stream: MediaStream,
      privacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE',
      onPostCreated: (post: Post) => void
    ): Promise<Post> => {
      streamRef.current = stream;

      const liveContent = `🔴 [ĐANG PHÁT TRỰC TIẾP] ${title}${description ? `\n\n${description}` : ''}`;
      
      let createdPost: Post;
      try {
        createdPost = await postService.createPost(liveContent, privacy, []);
      } catch (err) {
        // Bị từ chối (vd điểm uy tín quá thấp để phát trực tiếp): không được tự phát cục bộ, để nơi gọi báo lý do
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 400 || status === 403 || status === 429) {
          throw err;
        }
        console.warn('Backend createPost for live stream fallback to optimistic post:', err);
        createdPost = {
          id: 'live-' + Date.now(),
          userId: user?.id || 'me',
          authorName: user?.fullName || user?.username || 'Bạn',
          authorAvatar: user?.avatar || '',
          content: liveContent,
          mediaUrls: [],
          mediaList: [],
          createdAt: 'Vừa xong',
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          isLiked: false,
          isLive: true,
          liveStatus: 'LIVE',
          privacy,
          comments: [],
        };
      }

      createdPost.isLive = true;
      createdPost.liveStatus = 'LIVE';

      // 1. Create Room Session on Backend Call Service
      try {
        await callService.initiateCall({
          channelType: 'GROUP',
          mediaType: 'VIDEO',
          conversationId: createdPost.id,
          targetUserIds: [],
        });
      } catch (err) {
        console.warn('[LiveStreamContext] Backend initiateCall notice:', err);
      }

      setActiveBroadcast({
        isBroadcasting: true,
        postId: createdPost.id,
        stream,
        title,
        description,
        startedAt: Date.now(),
        isCameraOn: true,
        isMicOn: true,
        viewerCount: 0,
      });

      // Automatically open dedicated Host Live Studio
      setIsStudioOpen(true);
      setIsStudioMinimized(false);

      onPostCreated(createdPost);
      return createdPost;
    },
    [user]
  );

  /** Kết thúc hẳn một buổi phát ở máy chủ và báo cho người xem (dùng khi chủ phòng bấm kết thúc hoặc hết thời gian chờ nối lại). */
  const endLivePost = useCallback(
    (pId: string, title: string, description: string) => {
      saveStoredEndedStreamId(pId);
      setEndedStreamMap((prev) => ({ ...prev, [pId]: true }));

      // 1. Notify Backend to end call room session in database
      callService.endCallByPost(pId).catch((err) => {
        console.warn('[LiveStreamContext] Backend endCall notice:', err);
      });

      // 2. Persist ended status to post-service database so reload & other users see ended immediately
      try {
        const titleLine = (title || '').trim();
        const updatedContent = `⏹ [ĐÃ KẾT THÚC] ${titleLine}${description ? `\n\n${description}` : ''}`;
        postService.updatePost(pId, { content: updatedContent }).catch((err) => {
          console.warn('[LiveStreamContext] Backend updatePost on end notice:', err);
        });
      } catch (err) {
        console.warn('[LiveStreamContext] updatePost failed:', err);
      }

      // 3. Send END_CALL signal across WebSocket & BroadcastChannel so all active viewers end immediately
      try {
        liveStreamWebSocketService.sendSignal(pId, user?.id || 'host', null, 'END_CALL');
      } catch {}

      try {
        const ch = new BroadcastChannel(`kltn_live_channel_${pId}`);
        ch.postMessage({ type: 'END_CALL', postId: pId });
        setTimeout(() => ch.close(), 100);
      } catch {}
    },
    [user]
  );

  const stopBroadcast = useCallback((targetPostId?: string) => {
    const pId = targetPostId || activeBroadcast.postId;

    // Đang chia sẻ màn hình: camera đã được tháo khỏi luồng nên phải tắt riêng, nếu không đèn camera vẫn sáng
    try { camTrackRef.current?.stop(); } catch {}
    try { screenTrackRef.current?.stop(); } catch {}
    camTrackRef.current = null;
    screenTrackRef.current = null;
    screenPostIdRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    // 2. Dừng tất cả MediaStream tracks trên activeBroadcast.stream nếu khác đối tượng
    if (activeBroadcast.stream) {
      activeBroadcast.stream.getTracks().forEach((track) => {
        try { track.stop(); } catch {}
      });
    }

    // 3. Giải phóng phiên WebRTC chủ phòng và dừng track trên RTCPeerConnection
    if (pId) {
      liveWebRtcService.endHostSession(pId);
    }
    // Chủ phòng chủ động kết thúc: không còn gì để chờ nối lại
    clearHostLiveSession();
    setResumableLive(null);

    if (pId) {
      endLivePost(pId, activeBroadcast.title, activeBroadcast.description);
    }

    setActiveBroadcast({
      isBroadcasting: false,
      postId: null,
      stream: null,
      title: '',
      description: '',
      startedAt: null,
      isCameraOn: true,
      isMicOn: true,
      viewerCount: 0,
    });

    setIsStudioOpen(false);
    setIsStudioMinimized(false);

    toast.showInfo('Đã kết thúc buổi phát trực tiếp!');
  }, [activeBroadcast.postId, activeBroadcast.title, activeBroadcast.description, endLivePost, toast]);

  // Ghi lại phiên đang phát (kèm nhịp sống) để nếu trang bị tải lại thì nối lại được trong thời gian chờ
  useEffect(() => {
    if (!activeBroadcast.isBroadcasting || !activeBroadcast.postId || !user?.id) return;
    const { postId, title, description, startedAt } = activeBroadcast;
    const userId = user.id;
    const save = () =>
      writeHostLiveSession({ postId, userId, title, description, startedAt: startedAt ?? Date.now(), heartbeatAt: Date.now() });
    save();
    const interval = setInterval(save, 5000);
    window.addEventListener('pagehide', save);
    window.addEventListener('beforeunload', save);
    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', save);
      window.removeEventListener('beforeunload', save);
    };
  }, [activeBroadcast, user?.id]);

  // Chủ phòng giữ quyền phát cài đặt phòng (chế độ chậm, thả cảm xúc) cho người xem
  useEffect(() => {
    if (activeBroadcast.isBroadcasting && activeBroadcast.postId && user?.id) {
      registerHostedRoom(activeBroadcast.postId, user.id);
    }
  }, [activeBroadcast.isBroadcasting, activeBroadcast.postId, user?.id]);

  // Chủ phòng phải luôn được đăng ký để trả lời người xem trong suốt buổi phát, kể cả khi thẻ bài không còn trên màn hình
  // (đang ở trang khác hoặc vừa tải lại trang). Thẻ bài cũng đăng ký cùng luồng này, phiên WebRTC được dùng chung.
  useEffect(() => {
    if (!activeBroadcast.isBroadcasting || !activeBroadcast.postId || !activeBroadcast.stream || !user?.id) return;
    const postId = activeBroadcast.postId;
    return liveWebRtcService.registerHostStream(postId, user.id, activeBroadcast.stream, (count) =>
      setActiveBroadcast((prev) => (prev.postId === postId ? { ...prev, viewerCount: count } : prev))
    );
  }, [activeBroadcast.isBroadcasting, activeBroadcast.postId, activeBroadcast.stream, user?.id]);

  // Mở lại camera/micro và phát tiếp buổi đang chờ (phòng gọi và bài viết ở máy chủ vẫn còn nên không tạo lại)
  const startResume = useCallback(
    async (session: HostLiveSession): Promise<boolean> => {
      setIsResumingLive(true);
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true }); // micro hỏng vẫn phát được hình
        } catch {
          stream = null;
        }
      }
      if (!stream) {
        setIsResumingLive(false);
        return false;
      }

      streamRef.current = stream;
      setActiveBroadcast({
        isBroadcasting: true,
        postId: session.postId,
        stream,
        title: session.title,
        description: session.description,
        startedAt: session.startedAt,
        isCameraOn: true,
        isMicOn: stream.getAudioTracks().length > 0,
        viewerCount: 0,
      });
      setResumableLive(null);
      setIsResumingLive(false);
      setIsStudioOpen(true);
      setIsStudioMinimized(false);
      toast.showInfo('Đã kết nối lại buổi phát trực tiếp của bạn.');
      return true;
    },
    [toast]
  );

  // Sau khi tải lại trang: tự thử nối lại ngay (trình duyệt thường đã nhớ quyền camera). Không được thì hiện hộp thoại để bấm tay.
  useEffect(() => {
    if (!resumableLive || activeBroadcast.isBroadcasting || !user?.id || autoResumeTriedRef.current) return;
    if (resumableLive.userId !== user.id) {
      clearHostLiveSession();
      setResumableLive(null);
      return;
    }
    autoResumeTriedRef.current = true;
    void startResume(resumableLive);
  }, [resumableLive, activeBroadcast.isBroadcasting, user?.id, startResume]);

  // Hết thời gian chờ mà chủ phòng chưa quay lại thì mới kết thúc buổi phát
  useEffect(() => {
    if (!resumableLive) return;
    const timer = setTimeout(() => {
      clearHostLiveSession();
      setResumableLive(null);
      endLivePost(resumableLive.postId, resumableLive.title, resumableLive.description);
      toast.showWarning('Buổi phát trực tiếp đã kết thúc vì bạn chưa kết nối lại kịp.');
    }, Math.max(0, hostResumeRemainingMs(resumableLive)));
    return () => clearTimeout(timer);
  }, [resumableLive, endLivePost, toast]);

  // Phiên đã quá hạn từ trước khi mở trang: dọn đi (bài viết sẽ được đánh dấu kết thúc khi chủ phòng xem lại bài của mình)
  useEffect(() => {
    if (!resumableLive && readHostLiveSession()) clearHostLiveSession();
  }, [resumableLive]);

  const resumeBroadcast = useCallback(async (): Promise<boolean> => {
    if (!resumableLive) return false;
    const ok = await startResume(resumableLive);
    if (!ok) toast.showError('Không mở được camera hoặc micro. Hãy cho phép trình duyệt dùng camera rồi thử lại.');
    return ok;
  }, [resumableLive, startResume, toast]);

  const discardResumableLive = useCallback(() => {
    if (!resumableLive) return;
    const session = resumableLive;
    clearHostLiveSession();
    setResumableLive(null);
    endLivePost(session.postId, session.title, session.description);
    toast.showInfo('Đã kết thúc buổi phát trực tiếp!');
  }, [resumableLive, endLivePost, toast]);

  const openStudio = useCallback(() => {
    setIsStudioOpen(true);
    setIsStudioMinimized(false);
  }, []);

  const closeStudio = useCallback(() => {
    setIsStudioOpen(false);
  }, []);

  const toggleStudioMinimize = useCallback(() => {
    setIsStudioMinimized((prev) => !prev);
  }, []);

  const stopScreenShare = useCallback(async () => {
    const screen = screenTrackRef.current;
    const cam = camTrackRef.current;
    const stream = streamRef.current;
    const pId = screenPostIdRef.current;
    if (!screen) return;
    screenTrackRef.current = null;
    camTrackRef.current = null;
    screenPostIdRef.current = null;
    screen.onended = null;
    screen.stop();
    if (stream && cam && cam.readyState === 'live') {
      stream.removeTrack(screen);
      stream.addTrack(cam);
      if (pId) await liveWebRtcService.replaceHostVideoTrack(pId, cam);
    }
    setActiveBroadcast((prev) => ({ ...prev, isScreenSharing: false }));
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (screenTrackRef.current) {
      await stopScreenShare();
      return;
    }
    const stream = streamRef.current;
    const pId = activeBroadcast.postId;
    if (!stream || !pId) return;
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screen = display.getVideoTracks()[0];
      if (!screen) return;
      const cam = stream.getVideoTracks()[0] || null;
      camTrackRef.current = cam;
      screenTrackRef.current = screen;
      screenPostIdRef.current = pId;
      // Người dùng bấm "Dừng chia sẻ" của trình duyệt
      screen.onended = () => {
        if (screenTrackRef.current === screen) void stopScreenShare();
      };
      if (cam) stream.removeTrack(cam);
      stream.addTrack(screen);
      await liveWebRtcService.replaceHostVideoTrack(pId, screen);
      setActiveBroadcast((prev) => ({ ...prev, isScreenSharing: true }));
    } catch (err) {
      // Người dùng đóng hộp chọn màn hình hoặc trình duyệt không cho phép
      console.warn('[LiveStreamContext] Screen share cancelled or rejected:', err);
      screenTrackRef.current = null;
      camTrackRef.current = null;
      screenPostIdRef.current = null;
    }
  }, [activeBroadcast.postId, stopScreenShare]);

  const switchCamera = useCallback(async () => {
    const stream = streamRef.current;
    const pId = activeBroadcast.postId;
    if (!stream || !pId || screenTrackRef.current) return;
    const old = stream.getVideoTracks()[0];
    if (!old) return;
    try {
      const track = await openNextCamera(old, { width: { ideal: 1280 }, height: { ideal: 720 } });
      if (!track) return;
      track.enabled = old.enabled; // giữ trạng thái đang tắt/bật hình
      stream.removeTrack(old);
      stream.addTrack(track);
      await liveWebRtcService.replaceHostVideoTrack(pId, track);
      setActiveBroadcast((prev) => ({ ...prev })); // để khung xem trước vẽ lại với track mới
    } catch (err) {
      console.warn('[LiveStreamContext] Could not switch camera:', err);
      toast.showError('Không thể đổi camera. Hãy thử lại.');
    }
  }, [activeBroadcast.postId, toast]);

  const toggleCamera = useCallback(() => {
    if (screenTrackRef.current) return; // đang chia sẻ màn hình, camera tạm tháo khỏi luồng
    if (!streamRef.current) return;
    const videoTracks = streamRef.current.getVideoTracks();
    if (videoTracks.length > 0) {
      const nextState = !activeBroadcast.isCameraOn;
      videoTracks.forEach((track) => {
        track.enabled = nextState;
      });
      setActiveBroadcast((prev) => ({ ...prev, isCameraOn: nextState }));
    }
  }, [activeBroadcast.isCameraOn]);

  const toggleMic = useCallback(() => {
    if (!streamRef.current) return;
    const audioTracks = streamRef.current.getAudioTracks();
    if (audioTracks.length > 0) {
      const nextState = !activeBroadcast.isMicOn;
      audioTracks.forEach((track) => {
        track.enabled = nextState;
      });
      setActiveBroadcast((prev) => ({ ...prev, isMicOn: nextState }));
    }
  }, [activeBroadcast.isMicOn]);

  const sendLiveComment = useCallback(
    (postId: string, content: string, replyTo?: { authorName: string; content: string }) => {
      if (!content.trim()) return;
      const newComment: LiveComment = {
        id: 'lc-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
        authorId: user?.id,
        authorName: user?.fullName || user?.username || 'Người xem',
        authorAvatar: user?.avatar,
        content: content.trim(),
        time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        replyToAuthor: replyTo?.authorName,
        replyToContent: replyTo?.content,
      };

      // 1. Update local state immediately with deduplication check
      setLiveCommentsMap((prev) => {
        const list = prev[postId] || [];
        const isDuplicate = list.some(
          (c) => c.id === newComment.id || (c.authorName === newComment.authorName && c.content.trim() === newComment.content.trim())
        );
        if (isDuplicate) return prev;
        return {
          ...prev,
          [postId]: [...list.slice(-30), newComment],
        };
      });

      // 2. Không còn tự phát qua WebSocket của mình: người khác có thấy bình luận hay không không được phụ thuộc vào
      // kết nối của người gửi (rớt mạng, token hết hạn...). Gửi REST; máy chủ lưu rồi phát qua Redis cho cả phòng.

      // 3. Broadcast to same browser tabs via BroadcastChannel
      try {
        const ch = new BroadcastChannel(`kltn_live_channel_${postId}`);
        ch.postMessage({ type: 'LIVE_COMMENT', postId, comment: newComment, payload: newComment });
        setTimeout(() => ch.close(), 100);
      } catch {}

      // 4. Persist comment to backend post-service database
      const dbContent = replyTo?.authorName ? `@[${replyTo.authorName}] ${content.trim()}` : content.trim();
      postService
        .addComment(postId, dbContent)
        .then((saved) => {
          // Thay mã tạm bằng mã máy chủ; nếu sự kiện do máy chủ phát đã tới trước thì bỏ bản tạm để không bị lặp
          setLiveCommentsMap((prev) => {
            const list = prev[postId] || [];
            const next = list.some((c) => c.id === saved.id)
              ? list.filter((c) => c.id !== newComment.id)
              : list.map((c) => (c.id === newComment.id ? { ...c, id: saved.id } : c));
            return { ...prev, [postId]: next };
          });
        })
        .catch((err) => {
          // Máy chủ từ chối (điểm uy tín thấp, bị khoá bình luận...): gỡ bình luận tạm và báo lý do
          setLiveCommentsMap((prev) => ({
            ...prev,
            [postId]: (prev[postId] || []).filter((c) => c.id !== newComment.id),
          }));
          toast.showError(getApiErrorMessage(err, 'Không gửi được bình luận. Vui lòng thử lại.'));
        });
    },
    [user, toast]
  );

  const sendLiveReaction = useCallback(
    (postId: string, emoji: string) => {
      const newReaction: LiveReaction = {
        id: 'lr-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
        emoji,
        x: 20 + (Date.now() % 60), // Clean deterministic horizontal spread from 20% to 80%
      };

      // 1. Update local state
      setLiveReactionsMap((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] || []).slice(-15), newReaction],
      }));

      setTimeout(() => {
        setLiveReactionsMap((prev) => {
          const current = prev[postId] || [];
          return {
            ...prev,
            [postId]: current.filter((r) => r.id !== newReaction.id),
          };
        });
      }, 2400);

      // 2. Broadcast to other browsers and devices via WebSocket
      try {
        liveStreamWebSocketService.sendSignal(
          postId,
          user?.id || 'viewer_' + Date.now(),
          null,
          'LIVE_REACTION',
          { payload: newReaction }
        );
      } catch {}

      // 3. Broadcast to same browser tabs via BroadcastChannel
      try {
        const ch = new BroadcastChannel(`kltn_live_channel_${postId}`);
        ch.postMessage({ type: 'LIVE_REACTION', postId, reaction: newReaction });
        setTimeout(() => ch.close(), 100);
      } catch {}
    },
    [user]
  );

  const incrementViewerCount = useCallback((postId: string) => {
    setActiveBroadcast((prev) => {
      if (prev.postId === postId) {
        return { ...prev, viewerCount: prev.viewerCount + 1 };
      }
      return prev;
    });
  }, []);

  const decrementViewerCount = useCallback((postId: string) => {
    setActiveBroadcast((prev) => {
      if (prev.postId === postId) {
        return { ...prev, viewerCount: Math.max(0, prev.viewerCount - 1) };
      }
      return prev;
    });
  }, []);

  const updateViewerCount = useCallback((postId: string, count: number) => {
    setActiveBroadcast((prev) => {
      if (prev.postId === postId || !prev.postId) {
        return { ...prev, viewerCount: count };
      }
      return prev;
    });
  }, []);

  const isPostLive = useCallback(
    (post: Post): boolean => {
      if (!post || !post.id) return false;
      if (endedStreamMap[post.id] || getStoredEndedStreamIds().has(post.id)) return false;
      if (post.liveStatus === 'ENDED') return false;
      if (
        post.content &&
        (post.content.includes('[ĐÃ KẾT THÚC]') || post.content.includes('⏹ [ĐÃ KẾT THÚC]'))
      ) {
        return false;
      }
      if (post.isLive || post.liveStatus === 'LIVE') return true;
      if (
        post.content &&
        (post.content.includes('[ĐANG PHÁT TRỰC TIẾP]') || post.content.includes('🔴 [ĐANG PHÁT TRỰC TIẾP]'))
      ) {
        return true;
      }
      return false;
    },
    [endedStreamMap]
  );

  return (
    <LiveStreamContext.Provider
      value={{
        activeBroadcast,
        liveCommentsMap,
        liveReactionsMap,
        endedStreamMap,
        isStudioOpen,
        isStudioMinimized,
        setIsStudioOpen,
        setIsStudioMinimized,
        openStudio,
        closeStudio,
        toggleStudioMinimize,
        loadPostComments,
        startBroadcast,
        stopBroadcast,
        toggleCamera,
        toggleMic,
        toggleScreenShare,
        switchCamera,
        sendLiveComment,
        sendLiveReaction,
        incrementViewerCount,
        decrementViewerCount,
        updateViewerCount,
        isPostLive,
        resumableLive,
        isResumingLive,
        resumeBroadcast,
        discardResumableLive,
      }}
    >
      {children}
    </LiveStreamContext.Provider>
  );
};

export const useLiveStream = (): LiveStreamContextType => {
  const context = useContext(LiveStreamContext);
  if (!context) {
    throw new Error('useLiveStream must be used within a LiveStreamProvider');
  }
  return context;
};

