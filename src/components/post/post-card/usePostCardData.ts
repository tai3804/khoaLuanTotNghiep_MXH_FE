import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { Comment, Post } from '../../../types';
import { postService, userService, fetchAuthorProfile, fetchGroupMeta, groupMetaCache } from '../../../services/api';
import { useNearViewport } from '../../../utils/useNearViewport';
import { liveStreamWebSocketService, PostRealtimeEvent } from '../../../services/liveStreamWebSocket';
import { hidePostLocally, isPostHidden } from '../../../utils/hiddenPosts';
import { POST_MODERATED_HIDDEN_EVENT } from '../../../utils/moderationNotice';
import { getApiErrorMessage } from '../../../utils/apiError';

interface UsePostCardDataProps {
  post: Post;
  onDeletePost?: (postId: string) => void;
}

/**
 * Cảm xúc mà chính người dùng vừa thả/gỡ trên từng bài, kèm thời điểm. Danh sách bài (state của trang) không được cập nhật khi
 * thả cảm xúc, nên quay lại trang đó thẻ bài sẽ nhận lại dữ liệu cũ; ghi nhớ này dùng khi nó MỚI HƠN lúc dữ liệu được tải
 * (Post.fetchedAt), còn dữ liệu máy chủ tải sau đó thì luôn thắng.
 */
interface StoredReaction {
  liked: boolean;
  reaction: string;
  likesCount: number;
  activeReactions: string[];
  at: number;
}
const userReactionsMemoryCache: Record<string, Record<string, StoredReaction>> = {};

const getStoredReaction = (postId: string, userId?: string): StoredReaction | null =>
  userReactionsMemoryCache[userId || 'guest']?.[postId] || null;

const setStoredReaction = (
  postId: string,
  liked: boolean,
  reaction: string,
  userId: string | undefined,
  likesCount: number,
  activeReactions: string[],
) => {
  const userKey = userId || 'guest';
  if (!userReactionsMemoryCache[userKey]) userReactionsMemoryCache[userKey] = {};
  // Gỡ cảm xúc cũng phải nhớ (liked=false): nếu không, dữ liệu cũ vẫn báo "đã thích" khi quay lại
  userReactionsMemoryCache[userKey][postId] = { liked, reaction, likesCount, activeReactions, at: Date.now() };
};

/** Ghi nhớ cục bộ của người dùng này cho bài, chỉ khi mới hơn dữ liệu đang cầm. */
const newerLocalReaction = (post: { id: string; fetchedAt?: number }, userId?: string): StoredReaction | null => {
  const local = getStoredReaction(post.id, userId);
  return local && local.at > (post.fetchedAt ?? 0) ? local : null;
};

/** Số bình luận gốc hiện sẵn dưới bài viết, và số bình luận mở thêm mỗi lần bấm "Xem thêm bình luận". */
export const COMMENTS_PREVIEW_COUNT = 3;
export const COMMENTS_BATCH = 10;

export const usePostCardData = ({ post, onDeletePost }: UsePostCardDataProps) => {
  const { user, isAuthenticated, openLoginModal } = useAuth();
  const { t, language } = useLanguage();
  const toast = useToast();

  // Cảm xúc, trạng thái đã lưu và bình luận chỉ được nạp khi thẻ sắp vào màn hình (tránh hàng chục request ngay khi mở trang)
  const [cardRef, nearViewport] = useNearViewport<HTMLDivElement>();

  // Thao tác cảm xúc của chính mình mới hơn dữ liệu bài đang cầm (vd quay lại trang): dùng ngay từ lần vẽ đầu, không nháy trạng thái cũ
  const [liked, setLiked] = useState<boolean>(() => newerLocalReaction(post, user?.id)?.liked ?? (post.isLiked || false));
  const [likesCount, setLikesCount] = useState<number>(() => newerLocalReaction(post, user?.id)?.likesCount ?? (post.likesCount ?? 0));
  const [commentsCount, setCommentsCount] = useState<number>(post.commentsCount ?? 0);
  const [sharesCount, setSharesCount] = useState<number>(post.sharesCount ?? 0);
  const [reaction, setReaction] = useState<string>(() => newerLocalReaction(post, user?.id)?.reaction ?? '👍');
  const [activeReactions, setActiveReactions] = useState<string[]>(() => newerLocalReaction(post, user?.id)?.activeReactions ?? []);
  const [showReactionsMenu, setShowReactionsMenu] = useState<boolean>(false);
  const [saved, setSaved] = useState<boolean>(Boolean(post.isSaved));
  const [comments, setComments] = useState<Comment[]>(post.comments || []);
  const [loadingComments, setLoadingComments] = useState<boolean>(false);
  // Kiểu Facebook: thẻ bài chỉ hiện vài bình luận đầu, "Xem thêm bình luận" mở rộng ngay tại chỗ theo từng đợt
  const [visibleRootCount, setVisibleRootCount] = useState<number>(COMMENTS_PREVIEW_COUNT);
  const [loadingMoreComments, setLoadingMoreComments] = useState<boolean>(false);
  // Bình luận gốc do chính người dùng vừa gửi: luôn hiện (ở cuối phần đang mở) dù nằm ngoài số bình luận đang mở
  const [ownRootCommentIds, setOwnRootCommentIds] = useState<string[]>([]);
  // Bình luận hiện có là danh sách đầy đủ (kèm phản hồi) hay mới chỉ là phần xem trước do bảng tin gửi kèm
  const [allCommentsLoaded, setAllCommentsLoaded] = useState<boolean>(false);
  const [inlineCommentText, setInlineCommentText] = useState<string>('');
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);
  const [showCommentModal, setShowCommentModal] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isDeleted, setIsDeleted] = useState<boolean>(false);
  const [isHidden, setIsHidden] = useState<boolean>(() => isPostHidden(post.id));
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);

  const [groupInfo, setGroupInfo] = useState<{ id: string; name: string; coverUrl?: string; privacy?: string } | null>(() => {
    if (post.groupId) {
      return {
        id: post.groupId,
        name: post.groupName || groupMetaCache[post.groupId]?.name || '',
        coverUrl: post.groupAvatar || post.groupCover || groupMetaCache[post.groupId]?.coverUrl,
        privacy: post.groupPrivacy || groupMetaCache[post.groupId]?.privacy,
      };
    }
    return null;
  });

  useEffect(() => {
    if (post.groupId) {
      if (post.groupName && (post.groupAvatar || post.groupCover)) {
        setGroupInfo({
          id: post.groupId,
          name: post.groupName,
          coverUrl: post.groupAvatar || post.groupCover,
          privacy: post.groupPrivacy,
        });
      } else {
        fetchGroupMeta(post.groupId).then((meta) => {
          if (meta) setGroupInfo(meta);
        });
      }
    } else {
      setGroupInfo(null);
    }
  }, [post.groupId, post.groupName, post.groupAvatar, post.groupCover, post.groupPrivacy]);

  const [currentPost, setCurrentPost] = useState<Post>(post);
  const [showEditModal, setShowEditModal] = useState<boolean>(false);
  const [showAudienceModal, setShowAudienceModal] = useState<boolean>(false);
  const [showDateModal, setShowDateModal] = useState<boolean>(false);
  const [translationDisabled, setTranslationDisabled] = useState<boolean>(() => localStorage.getItem(`post_translation_disabled_${post.id}`) === 'true');
  const [isPinned, setIsPinned] = useState<boolean>(() => {
    try {
      const pins = JSON.parse(localStorage.getItem('pinned_posts') || '[]');
      return pins.includes(post.id);
    } catch {
      return false;
    }
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    try {
      const mutes = JSON.parse(localStorage.getItem('muted_posts') || '[]');
      return mutes.includes(post.id);
    } catch {
      return false;
    }
  });

  const [authorName, setAuthorName] = useState<string>(
    post.authorName && post.authorName !== 'Thành viên KLTN' ? post.authorName : ''
  );
  const [authorAvatar, setAuthorAvatar] = useState<string>(post.authorAvatar || '');

  useEffect(() => {
    setCurrentPost(post);
  }, [post]);

  useEffect(() => {
    setLikesCount(post.likesCount ?? 0);
  }, [post.likesCount]);

  useEffect(() => {
    setCommentsCount(post.commentsCount ?? 0);
  }, [post.commentsCount]);

  useEffect(() => {
    setSharesCount(post.sharesCount ?? 0);
  }, [post.sharesCount]);

  useEffect(() => {
    const currentUid = String(user?.id || (user as any)?.userId || '').toLowerCase().trim();
    const postUid = String(post.userId || (post as any)?.authorId || '').toLowerCase().trim();
    if (user && currentUid && postUid && currentUid !== 'me' && postUid !== 'me' && currentUid === postUid) {
      setAuthorName(user.fullName || user.username);
      if (user.avatar) setAuthorAvatar(user.avatar);
      return;
    }

    if (post.authorName && post.authorName !== 'Thành viên KLTN') {
      setAuthorName(post.authorName);
    }
    if (post.authorAvatar) {
      setAuthorAvatar(post.authorAvatar);
    }
    if (!authorName || authorName === 'Thành viên KLTN') {
      fetchAuthorProfile(post.userId).then((profile) => {
        if (profile) {
          if (profile.name) setAuthorName(profile.name);
          if (profile.avatar) setAuthorAvatar(profile.avatar);
        }
      });
    }
  }, [post.userId, post.authorName, post.authorAvatar, user]);

  const reactionTypeToEmoji: Record<string, string> = {
    LIKE: '👍',
    LOVE: '❤️',
    HAHA: '😆',
    WOW: '😮',
    SAD: '😢',
    ANGRY: '😡',
  };

  const reactionsMap: Record<string, 'LIKE' | 'LOVE' | 'HAHA' | 'WOW' | 'SAD' | 'ANGRY'> = {
    '👍': 'LIKE',
    '❤️': 'LOVE',
    '😆': 'HAHA',
    '😮': 'WOW',
    '😢': 'SAD',
    '😡': 'ANGRY',
  };
  const reactionsList = ['👍', '❤️', '😆', '😮', '😢', '😡'];

  useEffect(() => {
    // 0. Người dùng vừa thả/gỡ cảm xúc trên bài này SAU lúc dữ liệu bài được tải (vd rời trang rồi quay lại, danh sách vẫn là bản cũ):
    //    thao tác của họ là sự thật mới nhất. Dữ liệu máy chủ tải sau đó (fetchedAt mới hơn) thì thắng.
    const local = newerLocalReaction(post, user?.id);
    if (local) {
      setLiked(local.liked);
      setReaction(local.reaction);
      setLikesCount(local.likesCount);
      setActiveReactions(local.activeReactions);
      return;
    }

    // 1. Dùng luôn dữ liệu phản hồi All-in-One từ backend nếu có
    if (post.myReaction) {
      setLiked(true);
      const emoji = reactionTypeToEmoji[post.myReaction] || '👍';
      setReaction(emoji);
    } else if (post.isLiked) {
      setLiked(true);
    } else {
      setLiked(false);
    }

    if (Array.isArray(post.topReactionTypes) && post.topReactionTypes.length > 0) {
      const types = Array.from(new Set(post.topReactionTypes.map((t) => reactionTypeToEmoji[t] || '👍')));
      setActiveReactions(types);
      return; // Đã có dữ liệu trọn gói trong 1 request, KHÔNG gọi thêm API nữa!
    }

    // Short-circuit: Nếu bài viết không có lượt thích nào (likesCount === 0)
    if (!post.likesCount || post.likesCount === 0) {
      setActiveReactions([]);
      return;
    }

    // Fallback: chỉ gọi nếu backend chưa trả về dữ liệu gộp
    if (isAuthenticated && nearViewport && post.id && !post.isOptimistic && !post.id.startsWith('temp-') && post.topReactionTypes === undefined) {
      postService
        .getReactions(post.id)
        .then((reactions) => {
          if (Array.isArray(reactions) && reactions.length > 0) {
            const types = Array.from(
              new Set(reactions.map((r: any) => reactionTypeToEmoji[r.type] || '👍'))
            );
            setActiveReactions(types);
          } else {
            setActiveReactions([]);
          }
          const myReaction = reactions.find(
            (r: any) => String(r.userId || r.authorId) === String(user?.id)
          );
          if (myReaction) {
            setLiked(true);
            const emoji = reactionTypeToEmoji[myReaction.type] || '👍';
            setReaction(emoji);
            setActiveReactions((prev) => Array.from(new Set([...prev, emoji])));
          } else {
            setLiked(false);
          }
        })
        .catch(() => {});
    }
  }, [post.id, user?.id, isAuthenticated, post.isLiked, post.likesCount, post.myReaction, post.topReactionTypes, post.fetchedAt, nearViewport]);

  useEffect(() => {
    if (post.isSaved !== undefined) {
      setSaved(Boolean(post.isSaved));
    }
  }, [post.isSaved]);

  useEffect(() => {
    if (!isAuthenticated || !post.id || post.isOptimistic || post.id.startsWith('temp-')) return;

    // Short-circuit: Nếu post đã có sẵn trạng thái isSaved từ backend, dùng luôn không gọi API
    if (post.isSaved !== undefined) {
      setSaved(Boolean(post.isSaved));
      return;
    }

    if (nearViewport) {
      postService.isPostSaved(post.id).then(setSaved).catch(() => {});
    }

    const handleSavedChanged = (e: any) => {
      if (e?.detail && String(e.detail.postId) === String(post.id)) {
        setSaved(Boolean(e.detail.isSaved));
      }
    };
    window.addEventListener('saved_posts_changed', handleSavedChanged);
    return () => window.removeEventListener('saved_posts_changed', handleSavedChanged);
  }, [post.id, isAuthenticated, post.isOptimistic, post.isSaved, nearViewport]);

  useEffect(() => {
    // 1. Dùng luôn 3 bình luận xem trước đã được backend gộp sẵn trong 1 request
    if (Array.isArray(post.previewComments) && post.previewComments.length > 0) {
      setComments(post.previewComments);
      setLoadingComments(false);

      // Backend chỉ trả authorId cho bình luận (không có tên, ảnh), nên bình luận xem trước hiện "Thành viên KLTN" nếu không tra hồ sơ.
      // Tra một lượt hàng loạt (có cache dùng chung với danh sách bình luận) rồi thay tên và ảnh đại diện.
      const isPlaceholderName = (n?: string) => !n || n === 'Thành viên KLTN' || n === 'Thành viên' || n === 'Người dùng';
      const authorIds = Array.from(
        new Set(post.previewComments.filter((c) => c.userId && isPlaceholderName(c.authorName)).map((c) => c.userId))
      );
      let cancelled = false;
      if (authorIds.length > 0) {
        userService
          .getProfilesBatch(authorIds)
          .then((profiles) => {
            if (cancelled) return;
            setComments((prev) =>
              prev.map((c) => {
                const profile = profiles[c.userId];
                if (!profile || !isPlaceholderName(c.authorName)) return c;
                return { ...c, authorName: profile.name, authorAvatar: profile.avatar || c.authorAvatar };
              })
            );
          })
          .catch(() => {});
      }
      return () => {
        cancelled = true;
      }; // Không cần gọi API getComments nữa!
    }

    if (!nearViewport || !post.id || post.isOptimistic || post.id.startsWith('temp-')) return;

    // Short-circuit: Nếu bài viết không có bình luận nào (commentsCount === 0), không gọi API
    if (!post.commentsCount || post.commentsCount === 0) {
      setComments([]);
      setLoadingComments(false);
      return;
    }

    // Nếu đã có previewComments rỗng từ feed, không cần gọi lại
    if (post.previewComments !== undefined) {
      setComments([]);
      setLoadingComments(false);
      return;
    }

    let isMounted = true;
    setLoadingComments(true);
    postService
      .getComments(post.id)
      .then((fetched) => {
        if (isMounted && Array.isArray(fetched)) {
          setComments(fetched);
          setCommentsCount((prev) => Math.max(prev, fetched.length));
          if (fetched.length > 0) setAllCommentsLoaded(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setLoadingComments(false);
      });
    return () => {
      isMounted = false;
    };
  }, [post.id, post.commentsCount, post.previewComments, nearViewport]);

  // Tải sẵn đầy đủ bình luận + người thả cảm xúc khi bài viết sắp hiện ra (mở modal là có ngay)
  useEffect(() => {
    if (!nearViewport || !post.id || post.isOptimistic || post.id.startsWith('temp-')) return;
    // Chờ 1,5s: lướt nhanh qua bài thì không tải; ưu tiên cho bảng tin và các request chính trước
    const timer = window.setTimeout(() => {
      postService.prefetchEngagement(post.id, {
        reactions: post.likesCount ?? 0,
        comments: post.commentsCount ?? 0,
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [nearViewport, post.id, post.isOptimistic, post.likesCount, post.commentsCount]);

  // Tải bình luận khi người dùng mở modal bình luận nếu chưa có dữ liệu
  useEffect(() => {
    if (showCommentModal && comments.length === 0 && post.id && !post.isOptimistic && (post.commentsCount ?? 0) > 0) {
      setLoadingComments(true);
      postService
        .getComments(post.id)
        .then((fetched) => {
          if (Array.isArray(fetched)) {
            setComments(fetched);
            setCommentsCount((prev) => Math.max(prev, fetched.length));
            if (fetched.length > 0) setAllCommentsLoaded(true);
          }
        })
        .catch(() => {})
        .finally(() => setLoadingComments(false));
    }
  }, [showCommentModal, comments.length, post.id, post.isOptimistic, post.commentsCount]);

  // Thời gian thực: bình luận mới/xoá của bài viết đang hiện trên màn hình (máy chủ phát qua Redis -> call-service).
  // Sự kiện chỉ mang mã định danh + số đếm; nội dung được tải lại qua REST nên quyền xem bài vẫn được kiểm tra ở máy chủ.
  const commentsRef = useRef<Comment[]>(comments);
  commentsRef.current = comments;
  useEffect(() => {
    if (!nearViewport || !post.id || post.isOptimistic || post.id.startsWith('temp-')) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        postService
          .getComments(post.id)
          .then((fetched) => {
            if (cancelled || !Array.isArray(fetched)) return;
            if (fetched.length > 0) setAllCommentsLoaded(true);
            setComments((prev) => {
              const known = new Map(prev.map((c) => [c.id, c]));
              // Giữ nguyên tên/ảnh đã tra cho bình luận cũ, chỉ nhận bản mới nhất của nội dung
              return fetched.map((c) => {
                const old = known.get(c.id);
                return old ? { ...c, authorName: old.authorName || c.authorName, authorAvatar: old.authorAvatar || c.authorAvatar } : c;
              });
            });
            setCommentsCount((prev) => Math.max(0, Math.max(prev, fetched.length)));
          })
          .catch(() => {});
      }, 150);
    };

    const onEvent = (evt: PostRealtimeEvent) => {
      if (evt.event === 'REACTION_CHANGED') {
        // Người khác thả/bỏ cảm xúc: cập nhật số đếm. Thao tác của chính mình đã được áp dụng ngay khi bấm.
        if (typeof evt.likesCount === 'number' && evt.authorId !== user?.id) {
          setLikesCount(evt.likesCount);
          // Ghi nhớ cảm xúc cục bộ (nếu có) giữ số đếm mới nhất, kẻo quay lại trang lại hiện số cũ
          const stored = getStoredReaction(post.id, user?.id);
          if (stored) stored.likesCount = evt.likesCount;
        }
        return;
      }
      if (typeof evt.commentCount === 'number') setCommentsCount(evt.commentCount);
      if (evt.event === 'COMMENT_DELETED' && evt.commentId) {
        setComments((prev) => prev.filter((c) => c.id !== evt.commentId && c.parentCommentId !== evt.commentId));
        return;
      }
      // Bình luận do chính mình vừa gửi đã có sẵn trong danh sách: không cần tải lại
      if (evt.commentId && commentsRef.current.some((c) => c.id === evt.commentId)) return;
      refresh();
    };

    const unsubscribe = liveStreamWebSocketService.subscribePostEvents(post.id, onEvent);
    // Kênh rớt rồi nối lại: những bình luận phát lúc đó không được gửi lại
    const onReconnected = (e: Event) => {
      const posts = (e as CustomEvent<{ posts?: string[] }>).detail?.posts ?? [];
      if (posts.includes(post.id)) refresh();
    };
    window.addEventListener('kltn_post_ws_reconnected', onReconnected);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('kltn_post_ws_reconnected', onReconnected);
      unsubscribe();
    };
  }, [post.id, post.isOptimistic, nearViewport, user?.id]);

  const getReactionLabel = (emoji: string) => {
    switch (emoji) {
      case '❤️': return language === 'en' ? 'Love' : 'Yêu thích';
      case '😆': return 'Haha';
      case '😮': return 'Wow';
      case '😢': return language === 'en' ? 'Sad' : 'Buồn';
      case '😡': return language === 'en' ? 'Angry' : 'Phẫn nộ';
      default: return language === 'en' ? 'Like' : 'Thích';
    }
  };

  const handleLike = async () => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    if (post.isOptimistic || post.id.startsWith('temp-')) {
      toast.showInfo('Bài viết đang được tải lên, vui lòng chờ trong giây lát...');
      return;
    }
    const nextLiked = !liked;
    const nextCount = Math.max(0, likesCount + (nextLiked ? 1 : -1));
    const nextActive = nextLiked
      ? Array.from(new Set([...activeReactions, reaction]))
      : activeReactions.filter((r) => r !== reaction);
    setLiked(nextLiked);
    setLikesCount(nextCount);
    setActiveReactions(nextActive);
    setStoredReaction(post.id, nextLiked, reaction, user?.id, nextCount, nextActive);
    const type = reactionsMap[reaction] || 'LIKE';
    try {
      if (nextLiked) {
        await postService.reactPost(post.id, type);
      } else {
        await postService.removeReaction(post.id, type);
      }
    } catch {
      // optimistic update fallback
    }
  };

  const handleSelectReaction = async (reactEmoji: string) => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    if (post.isOptimistic || post.id.startsWith('temp-')) {
      toast.showInfo('Bài viết đang được tải lên, vui lòng chờ trong giây lát...');
      return;
    }
    const prevReaction = reaction;
    const nextCount = liked ? likesCount : likesCount + 1;
    // Đổi cảm xúc: bỏ biểu tượng cũ của chính mình khỏi tóm tắt; chưa thả gì thì 👍 mặc định không phải của mình nên giữ nguyên
    const nextActive = Array.from(new Set([...(liked ? activeReactions.filter((r) => r !== prevReaction) : activeReactions), reactEmoji]));
    setReaction(reactEmoji);
    setShowReactionsMenu(false);
    setLiked(true);
    setLikesCount(nextCount);
    setActiveReactions(nextActive);
    setStoredReaction(post.id, true, reactEmoji, user?.id, nextCount, nextActive);
    const type = reactionsMap[reactEmoji] || 'LIKE';
    try {
      await postService.reactPost(post.id, type);
    } catch {
      // ignore
    }
  };

  /** Trả về true nếu bình luận đã được gửi đi; false nếu chưa gửi (chưa đăng nhập, bị từ chối...) để nơi gọi giữ lại nội dung người dùng đã gõ. */
  const submitCommentText = async (text: string, parentCommentId?: string, file?: File): Promise<boolean> => {
    if (!isAuthenticated) {
      openLoginModal();
      return false;
    }
    if (!text.trim() && !file) return false;
    if (post.isOptimistic || post.id.startsWith('temp-')) {
      toast.showInfo('Bài viết đang được tải lên, vui lòng chờ trong giây lát...');
      return false;
    }

    try {
      const added = await postService.addComment(post.id, text.trim(), file, parentCommentId);
      setComments((prev) => [...prev, added]);
      setCommentsCount((prev) => prev + 1);
      if (!parentCommentId) setOwnRootCommentIds((ids) => [...ids, added.id]);
      return true;
    } catch (err) {
      // Bị từ chối (vd chứa từ cấm, điểm uy tín thấp: giãn cách bình luận, hết lượt trong ngày): báo lý do, không hiện bình luận giả
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 400 || status === 403 || status === 429 || file) {
        toast.showError(getApiErrorMessage(err, 'Không thể gửi bình luận lúc này.'));
        return false;
      }
      const fallback: Comment = {
        id: 'comment-' + Date.now(),
        postId: post.id,
        userId: user?.id || 'me',
        authorName: user?.fullName || user?.username || 'Bạn',
        authorAvatar: user?.avatar || '',
        content: text.trim(),
        createdAt: 'Vừa xong',
        createdAtRaw: new Date().toISOString(),
        likesCount: 0,
        parentCommentId,
      };
      setComments((prev) => [...prev, fallback]);
      setCommentsCount((prev) => prev + 1);
      if (!parentCommentId) setOwnRootCommentIds((ids) => [...ids, fallback.id]);
      return true;
    }
  };

  const handleInlineCommentSubmit = async (e: React.FormEvent, parentCommentId?: string): Promise<boolean> => {
    e.preventDefault();
    if (!inlineCommentText.trim()) return false;
    const text = inlineCommentText.trim();
    setInlineCommentText('');
    const sent = await submitCommentText(text, parentCommentId);
    // Không gửi được: trả lại chữ đã gõ để người dùng sửa, trừ khi họ đã bắt đầu gõ nội dung khác
    if (!sent) setInlineCommentText((current) => (current.trim() ? current : text));
    return sent;
  };

  const updateComment = async (commentId: string, content: string) => {
    const updated = await postService.updateComment(post.id, commentId, content);
    setComments((prev) => prev.map((comment) => comment.id === commentId ? { ...comment, ...updated, authorName: comment.authorName, authorAvatar: comment.authorAvatar } : comment));
  };

  const reactToComment = async (commentId: string, emoji: string) => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    try {
      const { reactions, myReaction } = await postService.reactComment(post.id, commentId, emoji);
      setComments((prev) => prev.map((c) => (c.id === commentId ? { ...c, reactions, myReaction } : c)));
    } catch (err) {
      toast.showError(getApiErrorMessage(err, 'Không thể thả cảm xúc lúc này.'));
    }
  };

  const deleteComment = async (commentId: string) => {
    await postService.deleteComment(post.id, commentId);
    setComments((prev) => prev.filter((comment) => comment.id !== commentId && comment.parentCommentId !== commentId));
    setCommentsCount((prev) => Math.max(0, prev - 1));
  };

  // Bài bị kiểm duyệt (tạm ẩn / gỡ bỏ): thẻ bài này tự biến mất ở mọi nơi đang hiển thị (bảng tin, trang cá nhân, nhóm...)
  useEffect(() => {
    const onModerated = (e: Event) => {
      const moderatedId = (e as CustomEvent<{ postId?: string }>).detail?.postId;
      if (moderatedId && String(moderatedId) === String(post.id)) setIsHidden(true);
    };
    window.addEventListener(POST_MODERATED_HIDDEN_EVENT, onModerated);
    return () => window.removeEventListener(POST_MODERATED_HIDDEN_EVENT, onModerated);
  }, [post.id]);

  const handleHidePost = () => {
    hidePostLocally(post.id);
    setIsHidden(true);
    if (onDeletePost) onDeletePost(post.id);
    toast.showSuccess(language === 'en' ? 'Post hidden from feed' : 'Đã ẩn bài viết khỏi bảng tin');
  };

  const handleDeletePost = () => {
    if (post.isOptimistic || post.id.startsWith('temp-')) {
      toast.showInfo('Bài viết đang được tải lên, vui lòng chờ trong giây lát...');
      return;
    }
    setShowOptionsMenu(false);
    setShowDeleteModal(true);
  };

  const confirmDeletePost = async () => {
    setIsDeleting(true);
    try {
      await postService.deletePost(post.id);
      setIsDeleted(true);
      setShowDeleteModal(false);
      if (onDeletePost) onDeletePost(post.id);
      toast.showSuccess(
        language === 'en' ? 'Post deleted successfully!' : 'Đã xóa bài viết thành công!'
      );
    } catch (err: any) {
      toast.showError(
        (language === 'en' ? 'Could not delete post: ' : 'Không thể xóa bài viết: ') +
          (err.response?.data?.message || err.message)
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSharePost = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setSharesCount((prev) => prev + 1);
    toast.showSuccess(
      language === 'en' ? 'Post link copied to clipboard!' : 'Đã sao chép liên kết bài viết!'
    );
    setTimeout(() => setCopied(false), 2000);
    setShowOptionsMenu(false);
  };

  const handleTogglePin = async () => {
    const nextPinned = !isPinned;
    setIsPinned(nextPinned);
    try {
      await postService.pinPost(post.id, nextPinned);
      toast.showSuccess(nextPinned ? 'Đã ghim bài viết lên đầu!' : 'Đã bỏ ghim bài viết.');
      window.dispatchEvent(new CustomEvent('feed_refresh_needed'));
    } catch (e) {
      console.error(e);
      // local fallback
      const pins: string[] = JSON.parse(localStorage.getItem('pinned_posts') || '[]');
      const updated = nextPinned ? [post.id, ...pins] : pins.filter((id) => id !== post.id);
      localStorage.setItem('pinned_posts', JSON.stringify(updated));
      toast.showSuccess(nextPinned ? 'Đã ghim bài viết lên đầu!' : 'Đã bỏ ghim bài viết.');
    }
  };

  const handleSavePost = async () => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    const nextSaved = !saved;
    setSaved(nextSaved);
    try {
      if (nextSaved) {
        await postService.savePost(post.id);
        toast.showSuccess('Đã lưu bài viết vào mục Đã lưu!');
      } else {
        await postService.unsavePost(post.id);
        toast.showSuccess('Đã gỡ bài viết khỏi mục Đã lưu.');
      }
    } catch {
      toast.showSuccess(nextSaved ? 'Đã lưu bài viết!' : 'Đã bỏ lưu bài viết.');
    }
  };

  const handleToggleMute = () => {
    try {
      const mutes: string[] = JSON.parse(localStorage.getItem('muted_posts') || '[]');
      let updated: string[];
      if (mutes.includes(post.id)) {
        updated = mutes.filter((id) => id !== post.id);
        setIsMuted(false);
        toast.showSuccess('Đã bật thông báo về bài viết này.');
      } else {
        updated = [...mutes, post.id];
        setIsMuted(true);
        toast.showSuccess('Đã tắt thông báo về bài viết này.');
      }
      localStorage.setItem('muted_posts', JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleTranslation = () => {
    const next = !translationDisabled;
    setTranslationDisabled(next);
    localStorage.setItem(`post_translation_disabled_${post.id}`, String(next));
    toast.showSuccess(next ? 'Đã tắt bản dịch cho bài viết này.' : 'Đã bật bản dịch cho bài viết này.');
  };

  const handleArchivePost = async () => {
    try {
      await postService.archivePost(post.id, true);
      if (onDeletePost) onDeletePost(post.id);
      toast.showSuccess('Đã chuyển bài viết vào kho lưu trữ.');
      window.dispatchEvent(new CustomEvent('feed_refresh_needed'));
    } catch (e: any) {
      console.error(e);
      if (onDeletePost) onDeletePost(post.id);
      toast.showSuccess('Đã chuyển bài viết vào kho lưu trữ.');
    }
  };

  const handlePostUpdated = (updated: Post) => {
    setCurrentPost(updated);
  };

  const handleUpdateAudience = async (newPrivacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE') => {
    try {
      const updated = await postService.updatePostPrivacy(post.id, newPrivacy);
      setCurrentPost(updated);
      toast.showSuccess('Đã cập nhật đối tượng xem bài viết!');
      window.dispatchEvent(new CustomEvent('feed_refresh_needed'));
    } catch (err: any) {
      console.error(err);
      try {
        const updated = await postService.updatePost(post.id, { privacy: newPrivacy });
        setCurrentPost(updated);
        toast.showSuccess('Đã cập nhật đối tượng xem bài viết!');
        window.dispatchEvent(new CustomEvent('feed_refresh_needed'));
      } catch (e2: any) {
        toast.showError('Không thể đổi đối tượng: ' + (e2.response?.data?.message || e2.message));
      }
    }
  };

  const topReactionIcons =
    activeReactions.length > 0
      ? activeReactions.slice(0, 3)
      : liked
      ? [reaction]
      : ['👍'];

  const rootComments = comments.filter((c) => !c.parentCommentId);
  const openedRoots = rootComments.slice(0, visibleRootCount);
  const openedIds = new Set(openedRoots.map((c) => c.id));
  const ownExtraRoots = ownRootCommentIds.length
    ? rootComments.filter((c) => ownRootCommentIds.includes(c.id) && !openedIds.has(c.id))
    : [];
  const displayedComments = ownExtraRoots.length ? [...openedRoots, ...ownExtraRoots] : openedRoots;
  const totalComments = Math.max(comments.length, commentsCount);
  // Còn bình luận chưa hiện: hoặc đã nạp rồi nhưng chưa mở ra, hoặc chưa nạp (bảng tin chỉ gửi kèm vài bình luận xem trước)
  const hasMoreComments = rootComments.length > displayedComments.length || (!allCommentsLoaded && totalComments > comments.length);

  /** Nạp danh sách đầy đủ (kèm phản hồi) một lần; dùng chung bộ nhớ đệm với modal nên thường trả về ngay. */
  const ensureAllComments = useCallback(async () => {
    if (allCommentsLoaded || !post.id || post.isOptimistic || post.id.startsWith('temp-')) return;
    setLoadingMoreComments(true);
    try {
      const fetched = await postService.getComments(post.id);
      if (Array.isArray(fetched) && fetched.length > 0) {
        setComments(fetched);
        setCommentsCount((prev) => Math.max(prev, fetched.length));
        setAllCommentsLoaded(true);
      }
    } catch {
      // Lỗi mạng: giữ nguyên phần đã có, người dùng bấm lại được
    } finally {
      setLoadingMoreComments(false);
    }
  }, [allCommentsLoaded, post.id, post.isOptimistic]);

  const showMoreComments = useCallback(async () => {
    await ensureAllComments();
    setVisibleRootCount((count) => count + COMMENTS_BATCH);
  }, [ensureAllComments]);

  const collapseComments = useCallback(() => {
    setVisibleRootCount(COMMENTS_PREVIEW_COUNT);
    setOwnRootCommentIds([]);
  }, []);

  return {
    cardRef,
    user,
    isAuthenticated,
    openLoginModal,
    t,
    language,
    currentPost,
    setCurrentPost,
    isPinned,
    isMuted,
    showEditModal,
    setShowEditModal,
    showAudienceModal,
    setShowAudienceModal,
    showDateModal,
    setShowDateModal,
    handleTogglePin,
    handleSavePost,
    handleToggleMute,
    translationDisabled,
    handleToggleTranslation,
    handleArchivePost,
    handlePostUpdated,
    handleUpdateAudience,
    liked,
    likesCount,
    commentsCount,
    sharesCount,
    reaction,
    saved,
    setSaved,
    comments,
    loadingComments,
    inlineCommentText,
    setInlineCommentText,
    showOptionsMenu,
    setShowOptionsMenu,
    showCommentModal,
    setShowCommentModal,
    copied,
    isDeleting,
    isDeleted,
    isHidden,
    showDeleteModal,
    setShowDeleteModal,
    confirmDeletePost,
    authorName,
    authorAvatar,
    reactionsList,
    topReactionIcons,
    displayedComments,
    rootComments,
    totalComments,
    hasMoreComments,
    loadingMoreComments,
    ensureAllComments,
    showMoreComments,
    collapseComments,
    getReactionLabel,
    handleLike,
    handleSelectReaction,
    submitCommentText,
    updateComment,
    reactToComment,
    deleteComment,
    handleInlineCommentSubmit,
    handleHidePost,
    handleDeletePost,
    handleSharePost,
    showReactionsMenu,
    setShowReactionsMenu,
    groupInfo,
  };
};
