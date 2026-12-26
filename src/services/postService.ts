import { api } from './axiosClient';
import { Post, Comment, PostInsights } from '../types';
import { authorProfileCache, fetchAuthorProfile, userService } from './userService';
import { groupMetaCache, fetchGroupMeta } from './groupService';
import { dedupeInFlight } from '../utils/inFlight';

export const savedPostStatusCache: Record<string, boolean> = {};
const inFlightSavedStatus = new Map<string, Promise<boolean>>();
const inFlightReactions = new Map<string, Promise<any[]>>();
const inFlightComments = new Map<string, Promise<Comment[]>>();
const inFlightPostSearch = new Map<string, Promise<Post[]>>();

// Cache kết quả ngắn hạn: tải sẵn bình luận/cảm xúc khi bài viết hiện ra để mở modal là có ngay.
const ENGAGEMENT_CACHE_TTL_MS = 60_000;
const prefetchedPosts = new Set<string>();
const prefetchQueue: Array<() => Promise<void>> = [];
let prefetchRunning = 0;
const drainPrefetchQueue = () => {
  while (prefetchRunning < 1 && prefetchQueue.length > 0) {
    const job = prefetchQueue.shift()!;
    prefetchRunning++;
    job().catch(() => {}).finally(() => {
      prefetchRunning--;
      drainPrefetchQueue();
    });
  }
};
const reactionsCache = new Map<string, { ts: number; data: any[] }>();
const commentsCache = new Map<string, { ts: number; data: Comment[] }>();
const readFresh = <T,>(m: Map<string, { ts: number; data: T }>, k: string): T | undefined => {
  const hit = m.get(k);
  return hit && Date.now() - hit.ts < ENGAGEMENT_CACHE_TTL_MS ? hit.data : undefined;
};

export const normalizePost = (p: any): Post => {
  const rawMediaUrls: string[] = [];
  const rawMediaList: { id?: string; fileUrl: string; fileKey?: string; mediaType?: string }[] = [];

  if (Array.isArray(p.mediaList) && p.mediaList.length > 0) {
    p.mediaList.forEach((m: any) => {
      const url = typeof m === 'string' ? m : m.fileUrl || m.mediaUrl || m.url || '';
      const mediaType = typeof m === 'string' ? undefined : (m.mediaType || (m.type ? String(m.type).toUpperCase() : undefined));
      if (url) {
        rawMediaUrls.push(url);
        rawMediaList.push({
          id: m.id ? String(m.id) : undefined,
          fileUrl: url,
          fileKey: m.fileKey,
          mediaType: mediaType || (url.match(/\.(mp4|webm|ogg|mov|m4v|mkv)(\?.*)?$/i) ? 'VIDEO' : 'IMAGE'),
        });
      }
    });
  } else if (Array.isArray(p.mediaUrls) && p.mediaUrls.length > 0) {
    p.mediaUrls.forEach((m: any) => {
      const url = typeof m === 'string' ? m : m.fileUrl || m.mediaUrl || m.url || '';
      const mediaType = typeof m === 'string' ? undefined : m.mediaType;
      if (url) {
        rawMediaUrls.push(url);
        rawMediaList.push({
          fileUrl: url,
          mediaType: mediaType || (url.match(/\.(mp4|webm|ogg|mov|m4v|mkv)(\?.*)?$/i) ? 'VIDEO' : 'IMAGE'),
        });
      }
    });
  }

  // Deduplicate media entries by fileUrl to prevent duplicated images/videos
  const seenUrls = new Set<string>();
  const mediaUrls: string[] = [];
  const mediaList: { id?: string; fileUrl: string; fileKey?: string; mediaType?: string }[] = [];

  for (let i = 0; i < rawMediaUrls.length; i++) {
    const u = rawMediaUrls[i];
    if (u && !seenUrls.has(u)) {
      seenUrls.add(u);
      mediaUrls.push(u);
      if (rawMediaList[i]) {
        mediaList.push(rawMediaList[i]);
      }
    }
  }

  const rawAuthorId =
    p.authorId ||
    p.userId ||
    p.postDetail?.authorId ||
    p.author?.id ||
    p.author?.userId ||
    p.creatorId ||
    p.createdBy ||
    p.user?.id ||
    '';
  const authorId = rawAuthorId ? String(rawAuthorId) : '';
  const cached = authorId ? authorProfileCache[authorId] : undefined;

  let currentUserName = '';
  let currentUserAvatar = '';
  try {
    const uStr = localStorage.getItem('user');
    if (uStr && authorId && authorId !== 'me') {
      const u = JSON.parse(uStr);
      if (u.id === authorId || u.userId === authorId) {
        currentUserName = u.fullName || u.username;
        currentUserAvatar = u.avatar || '';
      }
    }
  } catch {}

  const authorName =
    currentUserName ||
    p.authorName ||
    cached?.name ||
    (p.author ? [p.author.lastName, p.author.middleName, p.author.firstName].filter(Boolean).join(' ').trim() : 'Thành viên KLTN');

  const authorAvatar =
    currentUserAvatar ||
    p.authorAvatar ||
    cached?.avatar ||
    p.author?.avatarUrl ||
    '/default-avatar.png';

  const groupId = p.groupId ? String(p.groupId) : undefined;
  const cachedGroup = groupId ? groupMetaCache[groupId] : undefined;
  const groupName = p.groupName || cachedGroup?.name || undefined;
  const groupAvatar = p.groupAvatar || cachedGroup?.coverUrl || undefined;
  const groupCover = p.groupCover || cachedGroup?.coverUrl || undefined;
  const groupPrivacy = p.groupPrivacy || cachedGroup?.privacy || undefined;

  const contentStr = typeof p.content === 'string' ? p.content : '';
  const isLivePostFlag = Boolean(
    p.isLive ||
    p.liveStatus === 'LIVE' ||
    p.liveStatus === 'ENDED' ||
    (contentStr && (
      contentStr.includes('[ĐANG PHÁT TRỰC TIẾP]') ||
      contentStr.includes('🔴 [ĐANG PHÁT TRỰC TIẾP]') ||
      contentStr.includes('[ĐÃ KẾT THÚC]') ||
      contentStr.includes('⏹ [ĐÃ KẾT THÚC]') ||
      /\[(?:ĐANG PHÁT TRỰC TIẾP|ĐÃ KẾT THÚC)\]/i.test(contentStr)
    ))
  );

  const liveStatus = p.liveStatus || (
    contentStr.includes('[ĐANG PHÁT TRỰC TIẾP]') || contentStr.includes('🔴 [ĐANG PHÁT TRỰC TIẾP]')
      ? 'LIVE'
      : contentStr.includes('[ĐÃ KẾT THÚC]') || contentStr.includes('⏹ [ĐÃ KẾT THÚC]')
      ? 'ENDED'
      : undefined
  );

  return {
    isLive: isLivePostFlag,
    liveStatus,
    id: p.id ? String(p.id) : 'post-' + Date.now(),
    userId: authorId,
    authorName: authorName || 'Thành viên KLTN',
    authorAvatar,
    content: p.content || '',
    summary: typeof p.summary === 'string' && p.summary.trim() ? p.summary : undefined,
    mediaUrls,
    mediaList,
    createdAt: p.createdAt ? new Date(p.createdAt).toLocaleDateString('vi-VN') : 'Vừa xong',
    createdAtRaw: p.createdAt ? String(p.createdAt) : undefined,
    likesCount: Number(p.likeCount ?? p.likesCount ?? 0),
    commentsCount: Number(p.commentCount ?? p.commentsCount ?? 0),
    sharesCount: Number(p.shareCount ?? p.sharesCount ?? 0),
    viewsCount: Number(p.viewCount ?? p.viewsCount ?? 0),
    isLiked: Boolean(p.isLiked ?? p.liked),
    myReaction: p.myReaction || undefined,
    // Giữ undefined khi máy chủ không gửi kèm cảm xúc: thẻ bài sẽ tự hỏi riêng. Ép thành [] thì thẻ tưởng "chưa ai thả cảm xúc"
    // và hiện 👍 / "chưa thích" dù người dùng đã thả cảm xúc khác.
    topReactionTypes: Array.isArray(p.topReactionTypes) ? p.topReactionTypes : undefined,
    fetchedAt: Date.now(),
    isSaved: Boolean(p.isSaved ?? p.saved),
    previewComments: Array.isArray(p.previewComments)
      ? p.previewComments.map((c: any) => ({
          id: String(c.id),
          postId: String(c.postId || p.id),
          userId: String(c.authorId || c.userId || ''),
          authorName: c.authorName || 'Thành viên KLTN',
          authorAvatar: c.authorAvatar || '/default-avatar.png',
          content: c.content || '',
          mediaUrl: c.mediaUrl || '',
          createdAt: c.createdAt ? new Date(c.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'Vừa xong',
          likesCount: Number(c.likeCount || 0),
          parentCommentId: c.parentCommentId ? String(c.parentCommentId) : undefined,
        }))
      : [],
    isPinned: Boolean(p.isPinned),
    groupPinned: Boolean(p.groupPinned),
    isArchived: Boolean(p.isArchived),
    isTrending: Boolean(p.isTrending ?? ((Number(p.viewCount ?? p.viewsCount ?? 0) >= 50) || ((Number(p.likeCount ?? p.likesCount ?? 0) + Number(p.commentCount ?? p.commentsCount ?? 0)) >= 10))),
    scheduledPublishAt: p.scheduledPublishAt,
    status: p.status || 'PUBLISHED',
    privacy: p.privacy || 'PUBLIC',
    groupId,
    groupName,
    groupAvatar,
    groupCover,
    groupPrivacy,
    originalPostId: p.originalPostId ? String(p.originalPostId) : undefined,
    comments: p.comments || [],
    taggedUserIds: Array.isArray(p.taggedUserIds) ? p.taggedUserIds.map(String) : [],
    hashtags: Array.isArray(p.hashtags) ? p.hashtags.map(String) : [],
    relevanceReason: typeof p.relevanceReason === 'string' ? p.relevanceReason : undefined,
    poll: p.poll || undefined,
  };
};

export type FeedMode = 'relevance' | 'recent' | 'trending';

/** Thứ tự bài trong nhóm: 'activity' = hoạt động gần đây, 'newest' = bài mới đăng. */
export type GroupPostSort = 'activity' | 'newest';

/** Bài viết bị thành viên báo cáo cho quản trị viên nhóm, kèm các lý do. */
export interface GroupReportedPost {
  post: Post;
  reportCount: number;
  reasons: { reason: string; count: number }[];
  reports: { reporterId: string; reporterName: string; reason: string; detail?: string; createdAt: string }[];
}

export interface GroupPostStats {
  postsToday: number;
  postsThisWeek: number;
  totalPosts: number;
}

export interface GroupModerationCounts {
  pendingPosts: number;
  pendingAppeals: number;
  reportedPosts: number;
}

/** Một ảnh/video trong tab "Ảnh & video" của nhóm; postId để mở bài viết gốc. */
export interface GroupMediaItem {
  id: string;
  postId: string;
  url: string;
  type: 'IMAGE' | 'VIDEO';
  authorId: string;
  createdAt: string;
}

export interface PagedPostsResponse {
  posts: Post[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  last: boolean;
  nextCursor?: string | null;
}

export const postDetailCache: Record<string, Post> = {};
const inFlightGroupsFeed = new Map<string, Promise<{ posts: Post[]; last: boolean; total: number }>>();
const inFlightFeedPaged = new Map<string, Promise<PagedPostsResponse>>();

const inFlightSearchPosts = new Map<string, Promise<Post[]>>();

export const postService = {
  getPostById: async (postId: string): Promise<Post | null> => {
    if (!postId) return null;
    if (postDetailCache[postId]) return postDetailCache[postId];

    try {
      const res = await api.get(`/posts/${postId}`);
      const data = res.data?.data || res.data?.result || res.data;
      if (data) {
        if (data.authorId) {
          await fetchAuthorProfile(String(data.authorId)).catch(() => {});
        }
        const normalized = normalizePost(data);
        postDetailCache[postId] = normalized;
        return normalized;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * mode:
   *  - 'relevance' (Tất cả): bảng tin xếp hạng theo độ liên quan, phân trang theo số trang
   *  - 'trending'  (Nổi bật): xếp theo tốc độ tương tác, phân trang theo số trang
   *  - 'recent'    (Mới nhất): thứ tự thời gian, phân trang theo cursor
   */
  getFeedPaged: async (
    page = 1,
    size = 10,
    cursor?: string | null,
    mode: FeedMode = 'recent',
    // true: máy chủ bỏ các bài người dùng đã xem (giống Facebook không bắt xem lại sau khi tải lại trang)
    unseenOnly = false,
  ): Promise<PagedPostsResponse> => {
    const ranked = mode === 'relevance' || mode === 'trending';
    const cacheKey = `${page}:${size}:${cursor || ''}:${mode}:${unseenOnly}`;

    if (inFlightFeedPaged.has(cacheKey)) {
      return inFlightFeedPaged.get(cacheKey)!;
    }

    const fetchPromise = (async () => {
      try {
        const params: Record<string, any> = {
          page,
          size,
          sortBy: ranked ? mode : 'createdAt',
          sortDirection: 'DESC',
        };
        if (!ranked && cursor) {
          params.cursor = cursor;
        }
        if (unseenOnly) {
          params.unseenOnly = true;
        }

        // Bảng tin tính xếp hạng khá nặng, nhất là khi DB ở xa: cho chờ lâu hơn mặc định (10s) và thử lại 1 lần nếu quá hạn
        let res;
        try {
          res = await api.get('/posts', { params, timeout: 30000 });
        } catch (firstErr: any) {
          if (firstErr?.code !== 'ECONNABORTED' && firstErr?.code !== 'ERR_NETWORK') throw firstErr;
          res = await api.get('/posts', { params, timeout: 30000 });
        }
        const rawData = res.data;
        const rawPosts = Array.isArray(rawData?.data)
          ? rawData.data
          : (rawData?.data?.content || rawData?.result || rawData?.content || []);

        if (Array.isArray(rawPosts) && rawPosts.length > 0) {
          const authorIds = Array.from(
            new Set(rawPosts.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))
          ) as string[];
          if (authorIds.length > 0) {
            Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
          }

          const groupIds = Array.from(
            new Set(rawPosts.map((p: any) => (p.groupId ? String(p.groupId) : null)).filter(Boolean))
          ) as string[];
          if (groupIds.length > 0) {
            Promise.all(groupIds.map((gid) => fetchGroupMeta(gid))).catch(() => {});
          }
        }

        const posts = Array.isArray(rawPosts) ? rawPosts.map(normalizePost) : [];

        let nextCursor: string | null = null;
        if (!ranked && Array.isArray(rawPosts) && rawPosts.length > 0) {
          const lastRaw = rawPosts[rawPosts.length - 1];
          if (lastRaw?.createdAt) {
            nextCursor = lastRaw.createdAt;
          }
        }

        const isLast = rawData?.last !== undefined ? Boolean(rawData.last) : (posts.length < size);

        return {
          posts,
          page: rawData?.page ?? page,
          size: rawData?.size ?? size,
          totalElements: rawData?.totalElements ?? posts.length,
          totalPages: rawData?.totalPages ?? 1,
          last: isLast,
          nextCursor,
        };
      } catch (err: any) {
        console.error('getFeedPaged error:', err);
        return {
          posts: [],
          page,
          size,
          totalElements: 0,
          totalPages: 0,
          last: true,
          nextCursor: null,
        };
      } finally {
        inFlightFeedPaged.delete(cacheKey);
      }
    })();

    inFlightFeedPaged.set(cacheKey, fetchPromise);
    return fetchPromise;
  },

  getWatchFeed: async (
    page = 1,
    size = 10,
    cursor?: string | null,
    // true: máy chủ bỏ các video người dùng đã xem (không bắt xem lại sau khi tải lại trang)
    unseenOnly = false,
  ): Promise<PagedPostsResponse> => {
    try {
      const params: Record<string, any> = {
        page,
        size,
        sortBy: 'createdAt',
        sortDirection: 'DESC',
        'filters[hasVideo]': 'true'
      };
      if (cursor) {
        params.cursor = cursor;
      }
      if (unseenOnly) {
        params.unseenOnly = true;
      }

      const res = await api.get('/posts', { params });
      const rawData = res.data;
      const rawPosts = Array.isArray(rawData?.data)
        ? rawData.data
        : (rawData?.data?.content || rawData?.result || rawData?.content || []);

      if (Array.isArray(rawPosts) && rawPosts.length > 0) {
        const authorIds = Array.from(
          new Set(rawPosts.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))
        ) as string[];
        if (authorIds.length > 0) {
          Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
        }
      }

      const posts = Array.isArray(rawPosts) ? rawPosts.map(normalizePost) : [];

      let nextCursor: string | null = null;
      if (Array.isArray(rawPosts) && rawPosts.length > 0) {
        const lastRaw = rawPosts[rawPosts.length - 1];
        if (lastRaw?.createdAt) {
          nextCursor = lastRaw.createdAt;
        }
      }

      const isLast = rawData?.last !== undefined ? Boolean(rawData.last) : (posts.length < size);

      return {
        posts,
        page: rawData?.page ?? page,
        size: rawData?.size ?? size,
        totalElements: rawData?.totalElements ?? posts.length,
        totalPages: rawData?.totalPages ?? 1,
        last: isLast,
        nextCursor,
      };
    } catch (err: any) {
      console.error('getWatchFeed error:', err);
      return {
        posts: [],
        page,
        size,
        totalElements: 0,
        totalPages: 0,
        last: true,
        nextCursor: null,
      };
    }
  },

  getFeed: async (page = 1, size = 10): Promise<Post[]> => {
    const res = await postService.getFeedPaged(page, size);
    return res.posts;
  },

  getAllPosts: async (page = 1, size = 100): Promise<Post[]> => {
    try {
      const res = await api.get('/posts', {
        params: { page, size, sortBy: 'createdAt', sortDirection: 'DESC' },
      });
      const raw = res.data?.data?.content || res.data?.data || res.data?.result || [];
      if (Array.isArray(raw)) {
        const authorIds = Array.from(new Set(raw.map((p) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))) as string[];
        await Promise.all(authorIds.map((id) => fetchAuthorProfile(id)));
        return raw.map(normalizePost);
      }
      return [];
    } catch {
      return [];
    }
  },

  createPost: async (
    content: string,
    privacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' = 'PUBLIC',
    files: File[] = [],
    mediaUrls?: string[],
    groupId?: string,
    taggedUserIds?: string[],
    scheduledPublishAt?: string,
    poll?: { question: string; options: string[]; multipleChoice?: boolean; closedAt?: string }
  ): Promise<Post> => {
    const formData = new FormData();
    formData.append('content', content);
    formData.append('privacy', privacy);
    if (groupId) {
      formData.append('groupId', groupId);
    }
    if (scheduledPublishAt) {
      formData.append('scheduledPublishAt', scheduledPublishAt);
    }
    if (taggedUserIds && taggedUserIds.length > 0) {
      taggedUserIds.forEach((id) => {
        formData.append('taggedUserIds', id);
      });
    }
    if (poll && poll.question && poll.options?.length >= 2) {
      formData.append('pollJson', JSON.stringify(poll));
    }

    files.forEach((file) => {
      formData.append('files', file);
    });
    if (mediaUrls && mediaUrls.length > 0) {
      mediaUrls.forEach((url) => {
        formData.append('mediaUrls', url);
      });
    }

    const res = await api.post('/posts', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    const data = res.data?.data || res.data;
    return normalizePost(data);
  },

  votePoll: async (postId: string, optionIds: string[]): Promise<Post> => {
    const res = await api.post(`/posts/${postId}/poll/vote`, { optionIds });
    const postData = res.data?.data || res.data;
    const normalized = normalizePost(postData);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  getUserPosts: async (userId: string, page = 0, size = 100): Promise<Post[]> => {
    try {
      const res = await api.get(`/posts/user/${userId}`, {
        params: { page, size, sortBy: 'createdAt', sortDirection: 'DESC' },
      });
      const raw = res.data?.data?.content || res.data?.data || res.data?.result || res.data || [];
      if (Array.isArray(raw)) {
        const authorIds = Array.from(new Set(raw.map((p) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))) as string[];
        await Promise.all(authorIds.map((id) => fetchAuthorProfile(id)));
        return raw.map(normalizePost);
      }
      return [];
    } catch {
      return [];
    }
  },

  deletePost: async (postId: string) => {
    const res = await api.delete(`/posts/${postId}`);
    return res.data;
  },

  updatePost: async (
    postId: string,
    data: {
      content?: string;
      privacy?: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' | string;
      allowedUserIds?: string[];
      isPinned?: boolean;
      isArchived?: boolean;
      mediaUrls?: string[];
    }
  ): Promise<Post> => {
    const res = await api.put(`/posts/${postId}`, data);
    const postData = res.data?.data || res.data;
    const normalized = normalizePost(postData);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  pinPost: async (postId: string, isPinned = true): Promise<Post> => {
    const res = await api.patch(`/posts/${postId}/pin`, null, { params: { isPinned } });
    const postData = res.data?.data || res.data;
    const normalized = normalizePost(postData);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  archivePost: async (postId: string, isArchived = true): Promise<Post> => {
    const res = await api.patch(`/posts/${postId}/archive`, null, { params: { isArchived } });
    const postData = res.data?.data || res.data;
    const normalized = normalizePost(postData);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  getUserArchivedPosts: async (userId: string, page = 0, size = 20): Promise<Post[]> => {
    if (!userId || userId === 'me') {
      const stored = localStorage.getItem('user');
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed.id) userId = parsed.id;
        } catch {}
      }
    }
    try {
      const res = await api.get(`/posts/user/${userId}/archived`, { params: { page, size } });
      const raw = res.data?.data?.content || (Array.isArray(res.data?.data) ? res.data?.data : []) || res.data?.result || [];
      if (Array.isArray(raw)) {
        return raw.map(normalizePost);
      }
      return [];
    } catch (e) {
      console.warn('Failed to fetch user archived posts from backend:', e);
      return [];
    }
  },

  updatePostPrivacy: async (postId: string, privacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' | string): Promise<Post> => {
    const res = await api.patch(`/posts/${postId}/privacy`, null, { params: { privacy } });
    const postData = res.data?.data || res.data;
    const normalized = normalizePost(postData);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  getGroupPosts: async (groupId: string, page = 1, size = 30): Promise<Post[]> => {
    if (!groupId) return [];
    try {
      const res = await api.get(`/posts/group/${groupId}`, { params: { page, size, sortBy: 'createdAt', sortDirection: 'DESC' } });
      const raw = res.data?.data?.content || (Array.isArray(res.data?.data) ? res.data?.data : []) || res.data?.result || [];
      if (Array.isArray(raw) && raw.length > 0) {
        const authorIds = Array.from(
          new Set(raw.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))
        ) as string[];
        if (authorIds.length > 0) {
          Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
        }
        return raw.map(normalizePost);
      }
      return [];
    } catch (e) {
      console.warn('Failed to fetch group posts from backend:', e);
      return [];
    }
  },

  /**
   * Một trang bài viết của nhóm (page từ 1); bài quản trị viên ghim luôn ở đầu trang 1.
   * sort: 'activity' = hoạt động gần đây (mặc định như Facebook), 'newest' = bài mới đăng.
   * Ném lỗi khi gọi thất bại để giao diện hiện đúng trạng thái lỗi.
   */
  getGroupPostsPage: async (groupId: string, page = 1, size = 10, sort: GroupPostSort = 'activity', keyword = ''): Promise<{ posts: Post[]; last: boolean }> => {
    const res = await api.get(`/posts/group/${groupId}`, {
      params: { page, size, sortBy: sort === 'newest' ? 'createdAt' : 'lastActivityAt', sortDirection: 'DESC', keyword: keyword.trim() || undefined },
    });
    const raw = res.data?.data?.content || (Array.isArray(res.data?.data) ? res.data.data : []);
    const list: any[] = Array.isArray(raw) ? raw : [];
    const authorIds = Array.from(new Set(list.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))) as string[];
    if (authorIds.length > 0) {
      Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
    }
    const lastFlag = res.data?.last ?? res.data?.data?.last;
    return { posts: list.map(normalizePost), last: typeof lastFlag === 'boolean' ? lastFlag : list.length < size };
  },

  /** Số bài viết của nhóm hôm nay / 7 ngày qua / tổng cộng (thẻ "Hoạt động của nhóm"). */
  getGroupStats: async (groupId: string): Promise<GroupPostStats> => {
    const res = await api.get(`/posts/group/${groupId}/stats`);
    const d = res.data?.data || {};
    return { postsToday: Number(d.postsToday ?? 0), postsThisWeek: Number(d.postsThisWeek ?? 0), totalPosts: Number(d.totalPosts ?? 0) };
  },

  /** Bảng tin "Nhóm của bạn": bài mới trong mọi nhóm mình là thành viên. */
  getGroupsFeedPage: async (page = 1, size = 10, sort: GroupPostSort = 'activity'): Promise<{ posts: Post[]; last: boolean; total: number }> => {
    const cacheKey = `${page}:${size}:${sort}`;
    if (inFlightGroupsFeed.has(cacheKey)) {
      return inFlightGroupsFeed.get(cacheKey)!;
    }

    const fetchPromise = (async () => {
      try {
        const res = await api.get('/posts/groups/feed', { params: { page, size, sort } });
        const raw = res.data?.data?.content || (Array.isArray(res.data?.data) ? res.data.data : []);
        const list: any[] = Array.isArray(raw) ? raw : [];
        const authorIds = Array.from(new Set(list.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))) as string[];
        const groupIds = Array.from(new Set(list.map((p: any) => (p.groupId ? String(p.groupId) : null)).filter(Boolean))) as string[];
        // Nạp thông tin tác giả và nhóm trước khi vẽ để thẻ bài không nhấp nháy tên "Nhóm"/"Thành viên"
        await Promise.all([...authorIds.map((id) => fetchAuthorProfile(id)), ...groupIds.map((id) => fetchGroupMeta(id))]).catch(() => {});
        const lastFlag = res.data?.last ?? res.data?.data?.last;
        return {
          posts: list.map(normalizePost),
          last: typeof lastFlag === 'boolean' ? lastFlag : list.length < size,
          total: Number(res.data?.totalElements ?? res.data?.data?.totalElements ?? list.length),
        };
      } finally {
        inFlightGroupsFeed.delete(cacheKey);
      }
    })();

    inFlightGroupsFeed.set(cacheKey, fetchPromise);
    return fetchPromise;
  },

  /** Ảnh và video của nhóm, phân trang (page từ 1). type: all | image | video. */
  getGroupMediaPage: async (groupId: string, type: 'all' | 'image' | 'video' = 'all', page = 1, size = 24): Promise<{ items: GroupMediaItem[]; last: boolean; total: number }> => {
    const res = await api.get(`/posts/group/${groupId}/media`, { params: { type, page, size } });
    const raw = res.data?.data?.content || (Array.isArray(res.data?.data) ? res.data.data : []);
    const items: GroupMediaItem[] = (Array.isArray(raw) ? raw : []).map((m: any) => ({
      id: String(m.id),
      postId: String(m.postId),
      url: String(m.url),
      type: (m.type === 'VIDEO' || (typeof m.url === 'string' && m.url.match(/\.(mp4|webm|ogg|mov|m4v|mkv)(\?.*)?$/i))) ? 'VIDEO' : 'IMAGE',
      authorId: m.authorId ? String(m.authorId) : '',
      createdAt: m.createdAt ? String(m.createdAt) : '',
    }));
    const lastFlag = res.data?.last ?? res.data?.data?.last;
    return {
      items,
      last: typeof lastFlag === 'boolean' ? lastFlag : items.length < size,
      total: Number(res.data?.totalElements ?? res.data?.data?.totalElements ?? items.length),
    };
  },

  /** Quản trị/kiểm duyệt viên ghim (hoặc bỏ ghim) bài lên đầu nhóm; tối đa 5 bài. */
  pinGroupPost: async (postId: string, pinned: boolean): Promise<Post> => {
    const res = await api.patch(`/posts/${postId}/group-pin`, null, { params: { pinned } });
    const normalized = normalizePost(res.data?.data || res.data);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  /** Bài của chính mình trong nhóm đang chờ quản trị viên duyệt. */
  getMyPendingGroupPosts: async (groupId: string): Promise<Post[]> => {
    if (!groupId) return [];
    try {
      const res = await api.get(`/posts/group/${groupId}/my-pending`);
      const raw = res.data?.data || [];
      return Array.isArray(raw) ? raw.map(normalizePost) : [];
    } catch (e) {
      console.warn('Failed to fetch my pending group posts:', e);
      return [];
    }
  },

  getPendingGroupPosts: async (groupId: string): Promise<Post[]> => {
    if (!groupId) return [];
    try {
      const res = await api.get(`/posts/group/${groupId}/pending`);
      const raw = res.data?.data || res.data?.result || res.data || [];
      return Array.isArray(raw) ? raw.map(normalizePost) : [];
    } catch (e) {
      console.warn('Failed to fetch pending group posts:', e);
      return [];
    }
  },

  reviewGroupPost: async (postId: string, approved: boolean): Promise<Post> => {
    const res = await api.patch(`/posts/${postId}/group-review`, null, { params: { approved } });
    return normalizePost(res.data?.data || res.data);
  },

  removeGroupPost: async (postId: string, reason?: string): Promise<void> => {
    await api.delete(`/posts/${postId}/group-moderation`, { params: reason?.trim() ? { reason: reason.trim() } : undefined });
  },

  getMyGroupAppeals: async (groupId: string): Promise<any[]> => {
    const res = await api.get(`/posts/group/${groupId}/my-appeals`);
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  appealGroupPost: async (postId: string, message: string) => {
    const res = await api.post(`/posts/${postId}/group-appeal`, { message });
    return res.data?.data || res.data;
  },

  getGroupAppeals: async (groupId: string): Promise<any[]> => {
    const res = await api.get(`/posts/group/${groupId}/appeals`);
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  reviewGroupAppeal: async (postId: string, approved: boolean, note?: string) => {
    const res = await api.patch(`/posts/${postId}/group-appeal/review`, { note }, { params: { approved } });
    return res.data?.data || res.data;
  },

  /** Thành viên báo cáo một bài viết cho quản trị viên nhóm. */
  reportGroupPost: async (postId: string, reason: string, detail?: string): Promise<void> => {
    await api.post(`/posts/${postId}/group-report`, { reason, detail: detail?.trim() || undefined });
  },

  /** Hàng đợi bài viết bị báo cáo của nhóm (chỉ quản trị/kiểm duyệt viên). */
  getGroupReports: async (groupId: string): Promise<GroupReportedPost[]> => {
    const res = await api.get(`/posts/group/${groupId}/reports`);
    const raw = Array.isArray(res.data?.data) ? res.data.data : [];
    const reporterIds = Array.from(new Set(raw.flatMap((r: any) => (r.reports || []).map((x: any) => String(x.reporterId))))) as string[];
    const authorIds = Array.from(new Set(raw.map((r: any) => (r.post?.authorId ? String(r.post.authorId) : null)).filter(Boolean))) as string[];
    await Promise.all([...reporterIds, ...authorIds].map((id) => fetchAuthorProfile(id))).catch(() => {});
    return raw.map((r: any) => ({
      post: normalizePost(r.post),
      reportCount: Number(r.reportCount ?? 0),
      reasons: (r.reasons || []).map((x: any) => ({ reason: String(x.reason), count: Number(x.count) })),
      reports: (r.reports || []).map((x: any) => ({
        reporterId: String(x.reporterId),
        reporterName: authorProfileCache[String(x.reporterId)]?.name || 'Thành viên',
        reason: String(x.reason),
        detail: x.detail ? String(x.detail) : undefined,
        createdAt: x.createdAt ? String(x.createdAt) : '',
      })),
    }));
  },

  /** action = 'dismiss' giữ bài viết, 'remove' gỡ bài khỏi nhóm (reason gửi cho tác giả). */
  resolveGroupReports: async (groupId: string, postId: string, action: 'dismiss' | 'remove', reason?: string): Promise<void> => {
    await api.patch(`/posts/group/${groupId}/reports/${postId}`, null, { params: { action, reason: reason?.trim() || undefined } });
  },

  /** Số việc đang chờ quản trị viên nhóm xử lý (huy hiệu ở thanh tab). */
  getGroupModerationCounts: async (groupId: string): Promise<GroupModerationCounts> => {
    const res = await api.get(`/posts/group/${groupId}/moderation-counts`);
    const d = res.data?.data || {};
    return { pendingPosts: Number(d.pendingPosts ?? 0), pendingAppeals: Number(d.pendingAppeals ?? 0), reportedPosts: Number(d.reportedPosts ?? 0) };
  },

  getMyModerationAppeals: async (): Promise<any[]> => {
    const res = await api.get('/posts/moderation-appeals/mine');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  appealModeratedPost: async (postId: string, message: string) => {
    const res = await api.post(`/posts/${postId}/appeal`, { message });
    return res.data?.data || res.data;
  },

  getModerationAppeals: async (): Promise<any[]> => {
    const res = await api.get('/posts/moderation-appeals');
    return Array.isArray(res.data?.data) ? res.data.data : [];
  },

  reviewModerationAppeal: async (postId: string, approved: boolean, note?: string) => {
    const res = await api.patch(`/posts/${postId}/appeal/review`, { note }, { params: { approved } });
    return res.data?.data || res.data;
  },

  updatePostDate: async (postId: string, createdAt: string): Promise<Post> => {
    const res = await api.patch(`/posts/${postId}/date`, { createdAt });
    const normalized = normalizePost(res.data?.data || res.data);
    window.dispatchEvent(new CustomEvent('post_updated', { detail: normalized }));
    return normalized;
  },

  updateAllMyPostsPrivacy: async (privacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE'): Promise<number> => {
    const res = await api.patch('/posts/privacy/batch', null, { params: { privacy } });
    return Number(res.data?.data ?? res.data ?? 0);
  },

  savePost: async (postId: string, collectionName?: string) => {
    try {
      const res = await api.post('/posts/saved', { postId, collectionName });
      window.dispatchEvent(new CustomEvent('saved_posts_changed', { detail: { postId, isSaved: true } }));
      return res.data;
    } catch {
      window.dispatchEvent(new CustomEvent('saved_posts_changed', { detail: { postId, isSaved: true } }));
      return { success: true };
    }
  },

  unsavePost: async (postId: string) => {
    try {
      const res = await api.delete(`/posts/saved/${postId}`);
      window.dispatchEvent(new CustomEvent('saved_posts_changed', { detail: { postId, isSaved: false } }));
      return res.data;
    } catch {
      window.dispatchEvent(new CustomEvent('saved_posts_changed', { detail: { postId, isSaved: false } }));
      return { success: true };
    }
  },

  isPostSaved: async (postId: string): Promise<boolean> => {
    if (!postId) return false;
    if (savedPostStatusCache[postId] !== undefined) {
      return savedPostStatusCache[postId];
    }
    if (inFlightSavedStatus.has(postId)) {
      return inFlightSavedStatus.get(postId)!;
    }
    const fetchPromise = (async () => {
      try {
        const res = await api.get(`/posts/saved/${postId}/status`);
        const status = Boolean(res.data?.data ?? res.data?.result ?? res.data);
        savedPostStatusCache[postId] = status;
        return status;
      } catch {
        return false;
      } finally {
        inFlightSavedStatus.delete(postId);
      }
    })();
    inFlightSavedStatus.set(postId, fetchPromise);
    return fetchPromise;
  },

  getSavedPosts: async (page = 1, size = 20): Promise<Post[]> => {
    try {
      const res = await api.get('/posts/saved', { params: { page, size, sortBy: 'createdAt', sortDirection: 'DESC' } });
      const raw = res.data?.data?.content || (Array.isArray(res.data?.data) ? res.data?.data : []) || res.data?.result || [];
      if (Array.isArray(raw) && raw.length > 0) {
        const authorIds = Array.from(
          new Set(raw.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))
        ) as string[];
        if (authorIds.length > 0) {
          await Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
        }
        return raw.map((p: any) => {
          const norm = normalizePost(p);
          norm.isSaved = true;
          return norm;
        });
      }
      return [];
    } catch (e) {
      console.warn('Failed to fetch saved posts from server:', e);
      return [];
    }
  },

  reactPost: async (postId: string, type: 'LIKE' | 'LOVE' | 'HAHA' | 'WOW' | 'SAD' | 'ANGRY' = 'LIKE') => {
    reactionsCache.delete(postId);
    const res = await api.post(`/posts/${postId}/reactions`, { type });
    reactionsCache.delete(postId);
    return res.data;
  },

  removeReaction: async (postId: string, type: 'LIKE' | 'LOVE' | 'HAHA' | 'WOW' | 'SAD' | 'ANGRY' = 'LIKE') => {
    reactionsCache.delete(postId);
    const res = await api.post(`/posts/${postId}/reactions`, { type });
    reactionsCache.delete(postId);
    return res.data;
  },

  getComments: async (postId: string): Promise<Comment[]> => {
    if (!postId) return [];
    const cachedComments = readFresh(commentsCache, postId);
    if (cachedComments) return cachedComments;
    if (inFlightComments.has(postId)) {
      return inFlightComments.get(postId)!;
    }
    const fetchPromise = (async () => {
      try {
        const res = await api.get(`/posts/${postId}/comments`, { params: { size: 100 } });
        const data = res.data?.data?.content || res.data?.data || res.data?.result || [];
        if (Array.isArray(data)) {
          const authorIds = Array.from(new Set(data.map((c: any) => (c.authorId ? String(c.authorId) : null)).filter(Boolean))) as string[];
          await userService.getProfilesBatch(authorIds);

          let currentUser: any = null;
          try {
            const uStr = localStorage.getItem('user');
            if (uStr) currentUser = JSON.parse(uStr);
          } catch {}

          const parsedComments: Comment[] = data.map((c: any) => {
            const authorId = String(c.authorId || c.userId || '');
            const cached = authorProfileCache[authorId];
            let authorName = c.authorName;
            let authorAvatar = c.authorAvatar || c.author?.avatarUrl || '';

            if (!authorName || authorName === 'Người dùng' || authorName === 'Thành viên' || authorName === 'Thành viên KLTN') {
              if (currentUser && currentUser.id && authorId && authorId !== 'me' && currentUser.id === authorId) {
                authorName = currentUser.fullName || currentUser.username;
                if (!authorAvatar) authorAvatar = currentUser.avatar;
              } else if (cached?.name) {
                authorName = cached.name;
                if (!authorAvatar) authorAvatar = cached.avatar;
              } else if (c.author) {
                authorName = [c.author.lastName, c.author.middleName, c.author.firstName].filter(Boolean).join(' ').trim();
              }
            }

            return {
              id: String(c.id),
              postId: String(c.postId || postId),
              userId: authorId || 'user',
              authorName: authorName || 'Thành viên KLTN',
              authorAvatar: authorAvatar || cached?.avatar || '',
              content: c.content || '',
              mediaUrl: c.mediaUrl || undefined,
              reactions: c.reactionsCount && typeof c.reactionsCount === 'object' ? c.reactionsCount : undefined,
              myReaction: c.currentUserReaction || null,
              createdAt: c.createdAt ? new Date(c.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'Vừa xong',
              createdAtRaw: c.createdAt ? String(c.createdAt) : undefined,
              likesCount: Number(c.likeCount || 0),
              parentCommentId: c.parentCommentId ? String(c.parentCommentId) : undefined,
              taggedUserIds: Array.isArray(c.taggedUserIds) ? c.taggedUserIds.map(String) : [],
              isTopFan: Boolean(c.isTopFan ?? c.topFan ?? (Number(c.likeCount || 0) >= 2)),
            };
          });

          // Automatically fetch replies for each top-level comment
          const topLevelComments = parsedComments.filter(c => !c.parentCommentId);
          const replyPromises = topLevelComments.map(async (parent) => {
            try {
              const repliesRes = await api.get(`/posts/${postId}/comments`, {
                params: { parentCommentId: parent.id, size: 100 },
              });
              const repliesData = repliesRes.data?.data?.content || repliesRes.data?.data || repliesRes.data?.result || [];
              if (Array.isArray(repliesData) && repliesData.length > 0) {
                const rAuthorIds = Array.from(new Set(repliesData.map((rc: any) => (rc.authorId ? String(rc.authorId) : null)).filter(Boolean))) as string[];
                await userService.getProfilesBatch(rAuthorIds);

                return repliesData.map((rc: any) => {
                  const rAuthorId = String(rc.authorId || rc.userId || '');
                  const rCached = authorProfileCache[rAuthorId];
                  let rName = rc.authorName;
                  let rAvatar = rc.authorAvatar || rc.author?.avatarUrl || '';

                  if (!rName || rName === 'Người dùng' || rName === 'Thành viên' || rName === 'Thành viên KLTN') {
                    if (currentUser && currentUser.id && rAuthorId && rAuthorId !== 'me' && currentUser.id === rAuthorId) {
                      rName = currentUser.fullName || currentUser.username;
                      if (!rAvatar) rAvatar = currentUser.avatar;
                    } else if (rCached?.name) {
                      rName = rCached.name;
                      if (!rAvatar) rAvatar = rCached.avatar;
                    } else if (rc.author) {
                      rName = [rc.author.lastName, rc.author.middleName, rc.author.firstName].filter(Boolean).join(' ').trim();
                    }
                  }

                  return {
                    id: String(rc.id),
                    postId: String(rc.postId || postId),
                    userId: rAuthorId || 'user',
                    authorName: rName || 'Thành viên KLTN',
                    authorAvatar: rAvatar || rCached?.avatar || '',
                    content: rc.content || '',
                    mediaUrl: rc.mediaUrl || undefined,
                    reactions: rc.reactionsCount && typeof rc.reactionsCount === 'object' ? rc.reactionsCount : undefined,
                    myReaction: rc.currentUserReaction || null,
                    createdAt: rc.createdAt ? new Date(rc.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'Vừa xong',
                    createdAtRaw: rc.createdAt ? String(rc.createdAt) : undefined,
                    likesCount: Number(rc.likeCount || 0),
                    parentCommentId: String(parent.id),
                    taggedUserIds: Array.isArray(rc.taggedUserIds) ? rc.taggedUserIds.map(String) : [],
                  };
                });
              }
            } catch {}
            return [];
          });

          const repliesArrays = await Promise.all(replyPromises);
          const allReplies = repliesArrays.flat();

          const combinedMap = new Map<string, Comment>();
          parsedComments.forEach((c) => combinedMap.set(c.id, c));
          allReplies.forEach((c) => combinedMap.set(c.id, c));

          const merged = Array.from(combinedMap.values());
          commentsCache.set(postId, { ts: Date.now(), data: merged });
          return merged;
        }
        return [];
      } catch {
        return [];
      } finally {
        inFlightComments.delete(postId);
      }
    })();
    inFlightComments.set(postId, fetchPromise);
    return fetchPromise;
  },

  addComment: async (
    postId: string,
    content: string,
    file?: File,
    parentCommentId?: string,
    taggedUserIds?: string[]
  ): Promise<Comment> => {
    let currentUser: any = null;
    try {
      const uStr = localStorage.getItem('user');
      if (uStr) currentUser = JSON.parse(uStr);
    } catch {}

    const formData = new FormData();
    // Bình luận chỉ có ảnh thì không gửi trường content
    if (content.trim()) formData.append('content', content);
    if (parentCommentId) {
      formData.append('parentCommentId', parentCommentId);
    }
    if (file) {
      formData.append('file', file);
    }
    if (taggedUserIds && taggedUserIds.length > 0) {
      taggedUserIds.forEach((id) => {
        formData.append('taggedUserIds', id);
      });
    }
    const res = await api.post(`/posts/${postId}/comments`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    commentsCache.delete(postId);
    const c = res.data?.data || res.data;
    const authorId = String(c.authorId || c.userId || currentUser?.id || '');
    const cached = authorId ? authorProfileCache[authorId] : undefined;

    return {
      id: String(c.id),
      postId: String(c.postId || postId),
      userId: authorId,
      authorName: currentUser?.fullName || cached?.name || c.authorName || 'Bạn',
      authorAvatar: currentUser?.avatar || cached?.avatar || c.authorAvatar || '',
      content: c.content || content,
      mediaUrl: c.mediaUrl || undefined,
      createdAt: 'Vừa xong',
      createdAtRaw: c.createdAt ? String(c.createdAt) : new Date().toISOString(),
      likesCount: 0,
      parentCommentId: c?.parentCommentId ? String(c.parentCommentId) : parentCommentId,
      taggedUserIds: Array.isArray(c.taggedUserIds) ? c.taggedUserIds.map(String) : (taggedUserIds || []),
    };
  },

  deleteComment: async (postId: string, commentId: string) => {
    const res = await api.delete(`/posts/${postId}/comments/${commentId}`);
    commentsCache.delete(postId);
    return res.data;
  },

  /** Thả / đổi / bỏ cảm xúc trên bình luận; trả về số đếm mới và cảm xúc hiện tại của mình. */
  reactComment: async (postId: string, commentId: string, emoji: string): Promise<{ reactions: Record<string, number>; myReaction: string | null }> => {
    const res = await api.post(`/posts/${postId}/comments/${commentId}/reactions`, { emoji });
    const d = res.data?.data || {};
    return { reactions: d.reactionsCount || {}, myReaction: d.currentUserReaction || null };
  },

  updateComment: async (postId: string, commentId: string, content: string): Promise<Comment> => {
    const res = await api.put(`/posts/${postId}/comments/${commentId}`, { content });
    commentsCache.delete(postId);
    const c = res.data?.data || res.data;
    return {
      id: String(c.id), postId: String(c.postId || postId), userId: String(c.authorId || c.userId || ''),
      authorName: c.authorName || '', authorAvatar: c.authorAvatar || '', content: c.content || content,
      createdAt: c.createdAt ? new Date(c.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'Vừa xong',
      createdAtRaw: c.createdAt ? String(c.createdAt) : undefined,
      likesCount: Number(c.likeCount || 0), parentCommentId: c.parentCommentId ? String(c.parentCommentId) : undefined,
    };
  },

  /**
   * Tải sẵn đầy đủ bình luận + danh sách người thả cảm xúc (kèm hồ sơ) khi bài viết sắp hiện ra,
   * để bấm mở modal là có dữ liệu ngay. Chạy lần lượt từng bài để không làm nghẽn feed.
   */
  prefetchEngagement: (postId: string, opts: { reactions: number; comments: number }) => {
    if (!postId || postId.startsWith('temp-')) return;
    if (prefetchedPosts.has(postId)) return;
    prefetchedPosts.add(postId);
    prefetchQueue.push(async () => {
      const jobs: Promise<unknown>[] = [];
      if (opts.reactions > 0) {
        jobs.push(
          postService.getReactions(postId).then((list) =>
            Promise.all(
              Array.from(new Set(list.map((r: any) => String(r.userId || '')).filter(Boolean))).map((uid) =>
                fetchAuthorProfile(uid as string).catch(() => null)
              )
            )
          )
        );
      }
      if (opts.comments > 0) jobs.push(postService.getComments(postId));
      await Promise.allSettled(jobs);
    });
    drainPrefetchQueue();
  },

  getReactions: async (postId: string) => {
    if (!postId) return [];
    const cachedReactions = readFresh(reactionsCache, postId);
    if (cachedReactions) return cachedReactions;
    if (inFlightReactions.has(postId)) {
      return inFlightReactions.get(postId)!;
    }
    const fetchPromise = (async () => {
      try {
        const res = await api.get(`/posts/${postId}/reactions`);
        const data = res.data?.data?.content || res.data?.data || res.data?.result || [];
        const list = Array.isArray(data) ? data : [];
        reactionsCache.set(postId, { ts: Date.now(), data: list });
        return list;
      } catch {
        return [];
      } finally {
        inFlightReactions.delete(postId);
      }
    })();
    inFlightReactions.set(postId, fetchPromise);
    return fetchPromise;
  },

  searchPosts: (query: string, page = 1, size = 20): Promise<Post[]> => {
    if (!query.trim()) return Promise.resolve([]);
    // Tìm bài viết là phép tìm ngữ nghĩa tốn lượt gọi AI: cùng từ khoá đang tìm dở thì dùng chung một request
    return dedupeInFlight(inFlightPostSearch, `${query}|${page}|${size}`, async () => {
      try {
        const res = await api.get('/posts/search', { params: { query, page, size } });
        const raw = Array.isArray(res.data?.data)
          ? res.data.data
          : (res.data?.data?.content || res.data?.result || res.data || []);
        if (Array.isArray(raw) && raw.length > 0) {
          const authorIds = Array.from(new Set(raw.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))) as string[];
          Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
          return raw.map(normalizePost);
        }
        return [];
      } catch {
        return [];
      }
    });
  },

  // post-service đánh số trang từ 1 (page >= 1); gửi 0 bị lỗi 400 và trang hashtag luôn rỗng
  getPostsByHashtag: async (hashtag: string, page = 1, size = 20): Promise<PagedPostsResponse> => {
    try {
      const cleanTag = hashtag.replace(/^#/, '').trim().toLowerCase();
      const requestHashtag = () =>
        api.get(`/posts/hashtag/${encodeURIComponent(cleanTag)}`, {
          params: { page, size, sortBy: 'createdAt', sortDirection: 'DESC' },
          timeout: 30000,
        });
      let res;
      try {
        res = await requestHashtag();
      } catch (firstErr: any) {
        // Lần đầu sau khi khởi động lại dịch vụ thường chậm (nạp lớp, mở kết nối DB từ xa): thử lại một lần
        if (firstErr?.code === 'ECONNABORTED' || firstErr?.code === 'ERR_NETWORK') res = await requestHashtag();
        else throw firstErr;
      }
      const rawData = res.data;
      const rawPosts = Array.isArray(rawData?.data?.content)
        ? rawData.data.content
        : (Array.isArray(rawData?.data) ? rawData.data : (rawData?.result || []));

      if (Array.isArray(rawPosts) && rawPosts.length > 0) {
        const authorIds = Array.from(new Set(rawPosts.map((p: any) => (p.authorId ? String(p.authorId) : null)).filter(Boolean))) as string[];
        Promise.all(authorIds.map((id) => fetchAuthorProfile(id))).catch(() => {});
      }

      const posts = Array.isArray(rawPosts) ? rawPosts.map(normalizePost) : [];
      return {
        posts,
        page: rawData?.data?.page ?? page,
        size: rawData?.data?.size ?? size,
        totalElements: rawData?.data?.totalElements ?? posts.length,
        totalPages: rawData?.data?.totalPages ?? 1,
        last: rawData?.data?.last ?? (posts.length < size),
      };
    } catch (err) {
      console.error('getPostsByHashtag error:', err);
      return {
        posts: [],
        page,
        size,
        totalElements: 0,
        totalPages: 0,
        last: true,
      };
    }
  },

  /**
   * Chia sẻ bài viết lên Bảng tin / Trang cá nhân (Share Post Request)
   */
  sharePost: async (
    postId: string,
    caption?: string,
    privacy: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' = 'PUBLIC'
  ): Promise<Post> => {
    const res = await api.post(`/posts/${postId}/share`, {
      originalPostId: postId,
      caption: caption || '',
      privacy: privacy || 'PUBLIC',
    });
    const data = res.data?.data || res.data?.result || res.data;
    return normalizePost(data);
  },

  /**
   * Ghi nhận lượt xem bài viết
   */
  recordPostView: async (postId: string): Promise<number | null> => {
    if (!postId || postId.startsWith('temp-')) return null;
    try {
      const res = await api.post(`/posts/${postId}/view`);
      return res.data?.data ?? 1;
    } catch {
      return null;
    }
  },

  /**
   * Lấy số liệu phân tích người sáng tạo (Creator Analytics)
   */
  getCreatorAnalytics: async (period: '7d' | '28d' | '60d' = '28d'): Promise<any> => {
    try {
      const res = await api.get('/posts/analytics/me', { params: { period } });
      return res.data?.data || res.data?.result || res.data;
    } catch (err) {
      console.error('getCreatorAnalytics error:', err);
      throw err;
    }
  },

  /**
   * Lấy thông tin chi tiết hiệu suất bài viết (Facebook style Insights)
   */
  getPostInsights: async (postId: string): Promise<PostInsights | null> => {
    if (!postId) return null;
    try {
      const res = await api.get(`/posts/${postId}/insights`);
      return res.data?.data || res.data?.result || res.data;
    } catch (err) {
      console.error('getPostInsights error:', err);
      return null;
    }
  },

  /**
   * Lấy danh sách bài viết đã lên lịch của tôi
   */
  getScheduledPosts: async (page = 0, size = 15): Promise<{ content: Post[]; totalElements: number; totalPages: number }> => {
    try {
      const res = await api.get('/posts/scheduled/me', { params: { page, size } });
      const raw = res.data?.data?.content || res.data?.data || res.data?.result || [];
      const totalElements = Number(res.data?.totalElements ?? res.data?.data?.totalElements ?? (Array.isArray(raw) ? raw.length : 0));
      const totalPages = Number(res.data?.totalPages ?? res.data?.data?.totalPages ?? 1);
      return {
        content: Array.isArray(raw) ? raw.map(normalizePost) : [],
        totalElements,
        totalPages,
      };
    } catch {
      return { content: [], totalElements: 0, totalPages: 0 };
    }
  },

  /**
   * Xuất bản ngay một bài viết đang lên lịch
   */
  publishPostNow: async (postId: string): Promise<Post> => {
    const res = await api.post(`/posts/${postId}/publish-now`);
    const data = res.data?.data || res.data?.result || res.data;
    return normalizePost(data);
  },
};
