import { api } from './axiosClient';
import { store } from '../store/store';
import { requestAccepted, requestRejected, friendRemoved } from '../store/slices/friendSlice';
import { dedupeInFlight } from '../utils/inFlight';

const inFlightUserSearch = new Map<string, Promise<any[]>>();

/** Quyền hạn / mức phạt của một bậc uy tín. */
export interface ReputationTier {
  level: string;
  levelLabel: string;
  minScore: number;
  maxScore: number;
  /** Các hạn chế bằng tiếng Việt; rỗng nếu bậc này không bị hạn chế. */
  restrictions: string[];
  accountLocked: boolean;
}

export interface MyReputation {
  userId: string;
  score: number;
  maxScore: number;
  /** EXCELLENT | GOOD | CAUTION | WEAK | VERY_WEAK | LOCKED */
  level: string;
  levelLabel: string;
  /** Điểm tối thiểu của bậc kế tiếp phía trên, null nếu đã ở bậc cao nhất */
  nextLevelScore: number | null;
  /** Quyền hạn của bậc hiện tại */
  policy?: ReputationTier;
  /** Bảng quyền hạn của mọi bậc, từ cao xuống thấp */
  tiers?: ReputationTier[];
  /** Số điểm tự hồi phục mỗi ngày không bị trừ điểm */
  recoveryPerDay?: number;
  /** Lúc được cộng điểm hồi phục kế tiếp (ISO, giờ máy chủ); null nếu đã đủ điểm */
  nextRecoveryAt?: string | null;
  /** Tài khoản bị khóa tới lúc này (ISO); null nếu không bị khóa */
  lockedUntil?: string | null;
}

/** Một dòng lịch sử điểm uy tín. */
export interface ReputationHistoryItem {
  id: string;
  /** PENALTY (bị trừ) | REFUND (được hoàn) | RECOVERY (tự hồi phục) | LOCK | UNLOCK */
  type: string;
  /** WARN_USER | AUTO_HIDE | HIDE_POST | DELETE_POST; null với các loại không do một bài viết gây ra */
  action?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  points: number;
  scoreBefore: number;
  scoreAfter: number;
  reason?: string | null;
  /** Lần trừ này đã được hoàn lại (khôi phục bài, kháng nghị thành công...) */
  reverted: boolean;
  /** Giờ máy chủ, LocalDateTime không kèm múi giờ */
  createdAt: string;
}

export interface ReputationHistoryPage {
  items: ReputationHistoryItem[];
  /** Đã là trang cuối */
  last: boolean;
  total: number;
}

export const authorProfileCache: Record<string, { name: string; avatar: string }> = {};
export const myFriendIdsMemoryCache = new Set<string>();
/** Người vừa được chấp nhận kết bạn nhưng server chưa trả lời xong: giao diện coi là bạn bè ngay (lạc quan). */
export const optimisticFriendIds = new Set<string>();
export let cachedFriendsList: any[] = [];
export let cachedPendingRequests: any[] = [];
export let cachedSuggestedFriends: any[] = [];
let lastFriendsFetchTime = 0;
let lastPendingRequestsFetchTime = 0;
let lastSuggestedFriendsFetchTime = 0;
const FRIENDS_CACHE_TTL_MS = 60 * 1000; // 60s cache TTL

let inFlightFriendsPromise: Promise<any[]> | null = null;
let inFlightPendingRequestsPromise: Promise<any[]> | null = null;
let inFlightSuggestedFriendsPromise: Promise<any[]> | null = null;

export const clearFriendsCache = () => {
  cachedFriendsList = [];
  cachedPendingRequests = [];
  cachedSuggestedFriends = [];
  lastFriendsFetchTime = 0;
  lastPendingRequestsFetchTime = 0;
  lastSuggestedFriendsFetchTime = 0;
};
const authorProfilePendingMap = new Map<string, Promise<{ name: string; avatar: string } | null>>();

export const fetchAuthorProfile = async (userId: string) => {
  if (!userId || userId === 'me') return null;

  // Check if user is current authenticated user
  try {
    const storedUser = localStorage.getItem('user');
    if (storedUser) {
      const parsed = JSON.parse(storedUser);
      if (parsed && (parsed.id === userId || parsed.userId === userId) && parsed.fullName) {
        authorProfileCache[userId] = { name: parsed.fullName, avatar: parsed.avatar || '' };
        return authorProfileCache[userId];
      }
    }
  } catch {}

  if (
    authorProfileCache[userId] &&
    authorProfileCache[userId].name !== 'Thành viên KLTN' &&
    authorProfileCache[userId].name !== 'Người dùng' &&
    authorProfileCache[userId].name !== 'Người Dùng'
  ) {
    return authorProfileCache[userId];
  }

  // Deduplicate in-flight concurrent requests for the same author
  if (authorProfilePendingMap.has(userId)) {
    return authorProfilePendingMap.get(userId)!;
  }

  const token = store.getState().auth.accessToken;
  if (!token) return null;

  const fetchPromise = (async () => {
    try {
      const profile = await userService.getUserProfile(userId);
      if (profile) {
        const parts = [profile.lastName, profile.middleName, profile.firstName].filter(Boolean);
        let name = profile.fullName || parts.join(' ').trim() || profile.name || profile.username;
        if (!name || name === 'Người Dùng' || name === 'Người dùng' || name === 'Dùng Người') {
          if (profile.username) name = profile.username;
          else if (profile.email) name = profile.email.split('@')[0];
        }
        if (!name) name = 'Thành viên KLTN';
        const avatar = profile.avatarUrl || profile.avatar || '/default-avatar.png';
        authorProfileCache[userId] = { name, avatar };
        return authorProfileCache[userId];
      }
    } catch {
      // ignore
    } finally {
      authorProfilePendingMap.delete(userId);
    }
    return null;
  })();

  authorProfilePendingMap.set(userId, fetchPromise);
  return fetchPromise;
};

export const getStoredCurrentUserId = (): string => {
  try {
    const token = store.getState().auth.accessToken;
    if (token) {
      const payloadStr = token.split('.')[1];
      if (payloadStr) {
        const base64 = payloadStr.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(
          atob(base64)
            .split('')
            .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
            .join('')
        );
        const payload = JSON.parse(jsonPayload);
        const sub = payload.sub || payload.userId || payload.id;
        if (sub) return String(sub).toLowerCase().trim();
      }
    }
    const raw = localStorage.getItem('user');
    if (raw) {
      const u = JSON.parse(raw);
      const uid = u.id || u.userId || u.profileId;
      if (uid) return String(uid).toLowerCase().trim();
    }
  } catch {}
  return '';
};

let myProfileCache: any = null;
let lastMyProfileFetchTime = 0;
let inFlightMyProfilePromise: Promise<any> | null = null;
const MY_PROFILE_CACHE_TTL_MS = 60_000;

const inFlightBatchProfilesMap = new Map<string, Promise<Record<string, { name: string; avatar: string }>>>();

export const userService = {
  getMyProfile: async (forceRefresh = false) => {
    if (!forceRefresh && myProfileCache && Date.now() - lastMyProfileFetchTime < MY_PROFILE_CACHE_TTL_MS) {
      return myProfileCache;
    }
    if (inFlightMyProfilePromise && !forceRefresh) {
      return inFlightMyProfilePromise;
    }

    inFlightMyProfilePromise = (async () => {
      try {
        const res = await api.get('/users/profile/me');
        const data = res.data?.data || res.data?.result || res.data;
        myProfileCache = data;
        lastMyProfileFetchTime = Date.now();
        return data;
      } finally {
        inFlightMyProfilePromise = null;
      }
    })();

    return inFlightMyProfilePromise;
  },

  /** Xoá cache hồ sơ của chính mình — gọi khi đăng nhập/đăng xuất để tài khoản sau không nhận lại hồ sơ của tài khoản trước. */
  clearMyProfileCache: () => {
    myProfileCache = null;
    lastMyProfileFetchTime = 0;
    inFlightMyProfilePromise = null;
  },

  getProfilesBatch: async (userIds: string[]): Promise<Record<string, { name: string; avatar: string }>> => {
    if (!userIds || userIds.length === 0) return {};
    const validIds = Array.from(new Set(userIds.filter((id) => Boolean(id && id !== 'me'))));
    if (validIds.length === 0) return {};

    const result: Record<string, { name: string; avatar: string }> = {};
    const missingIds: string[] = [];

    validIds.forEach((id) => {
      if (authorProfileCache[id]) {
        result[id] = authorProfileCache[id];
      } else {
        missingIds.push(id);
      }
    });

    if (missingIds.length === 0) {
      return result;
    }

    const cacheKey = missingIds.slice().sort().join(',');
    if (inFlightBatchProfilesMap.has(cacheKey)) {
      const fetched = await inFlightBatchProfilesMap.get(cacheKey)!;
      return { ...result, ...fetched };
    }

    const fetchPromise = (async () => {
      try {
        const res = await api.post('/users/profile/batch', missingIds);
        const data = res.data?.data || res.data?.result || res.data || [];

        if (Array.isArray(data)) {
          data.forEach((profile: any) => {
            const uid = String(profile.userId || profile.id);
            const parts = [profile.lastName, profile.middleName, profile.firstName].filter(Boolean);
            let name = profile.fullName || parts.join(' ').trim() || profile.name || profile.username;
            if (!name || name === 'Người Dùng' || name === 'Người dùng' || name === 'Dùng Người') {
              if (profile.username) name = profile.username;
              else if (profile.email) name = profile.email.split('@')[0];
            }
            if (!name) name = 'Thành viên KLTN';
            const avatar = profile.avatarUrl || profile.avatar || '/default-avatar.png';
            const cached = { name, avatar };
            authorProfileCache[uid] = cached;
            result[uid] = cached;
          });
        }
        return result;
      } catch (err) {
        console.warn('[userService] Failed to batch load profiles:', err);
        return result;
      } finally {
        inFlightBatchProfilesMap.delete(cacheKey);
      }
    })();

    inFlightBatchProfilesMap.set(cacheKey, fetchPromise);
    return fetchPromise;
  },
  getUserProfile: async (userId: string) => {
    if (!userId || userId === 'me') {
      return userService.getMyProfile();
    }
    try {
      const res = await api.get(`/users/profile/${userId}`);
      return res.data?.data || res.data?.result || res.data;
    } catch (err: any) {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (String(parsed.id) === String(userId) || String(parsed.userId) === String(userId)) {
            return parsed;
          }
        }
      } catch {}
      throw err;
    }
  },

  updateMyProfile: async (data: {
    firstName?: string;
    lastName?: string;
    middleName?: string;
    fullName?: string;
    avatarUrl?: string;
    coverUrl?: string;
    bio?: string;
    dateOfBirth?: string;
    gender?: string;
    location?: string;
    website?: string;
  }) => {
    myProfileCache = null;
    const res = await api.put('/users/profile/me', data);
    return res.data?.data || res.data;
  },

  updateAvatar: async (avatarUrl: string) => {
    myProfileCache = null;
    try {
      const res = await api.patch('/users/profile/avatar', { avatarUrl });
      return res.data?.data || res.data;
    } catch {
      const res = await api.put('/users/profile/me', { avatarUrl });
      return res.data?.data || res.data;
    }
  },

  updateCover: async (coverUrl: string) => {
    myProfileCache = null;
    try {
      const res = await api.patch('/users/profile/cover', { coverUrl });
      return res.data?.data || res.data;
    } catch {
      const res = await api.put('/users/profile/me', { coverUrl });
      return res.data?.data || res.data;
    }
  },

  updateProfile: async (data: any) => {
    myProfileCache = null;
    const res = await api.put('/users/profile/me', data);
    return res.data?.data || res.data;
  },

  getFriends: async (page = 0, size = 50, forceRefresh = false) => {
    // 1. Dùng chung cache trong RAM nếu còn hạn và không ép refresh
    if (!forceRefresh && page === 0 && lastFriendsFetchTime > 0 && Date.now() - lastFriendsFetchTime < FRIENDS_CACHE_TTL_MS) {
      return cachedFriendsList;
    }

    // 2. Tái sử dụng request đang bay (in-flight deduplication) để các component gọi cùng lúc không bắn nhiều request
    if (inFlightFriendsPromise && !forceRefresh) {
      return inFlightFriendsPromise;
    }

    inFlightFriendsPromise = (async () => {
      try {
        const res = await api.get('/users/connections/friends', { params: { page, size } });
        const data = res.data?.data?.content || res.data?.data || res.data?.result || [];
        if (Array.isArray(data)) {
          const currentUserId = getStoredCurrentUserId();
          const friendIdSet = new Set<string>();

          data.forEach((c: any) => {
            const reqId = String(c.requesterId || '').toLowerCase().trim();
            const tgtId = String(c.targetId || '').toLowerCase().trim();
            const uId = String(c.userId || '').toLowerCase().trim();

            let fid = '';
            if (reqId && reqId === currentUserId && tgtId && tgtId !== currentUserId) {
              fid = String(c.targetId);
            } else if (tgtId && tgtId === currentUserId && reqId && reqId !== currentUserId) {
              fid = String(c.requesterId);
            } else if (uId && uId !== currentUserId) {
              fid = String(c.userId);
            } else if (tgtId && tgtId !== currentUserId) {
              fid = String(c.targetId);
            } else if (reqId && reqId !== currentUserId) {
              fid = String(c.requesterId);
            }

            if (fid && fid.toLowerCase() !== currentUserId && fid !== 'undefined' && fid !== 'null') {
              friendIdSet.add(fid);
            }
          });

          const friendIds = Array.from(friendIdSet);
          friendIds.forEach((id) => myFriendIdsMemoryCache.add(id.toLowerCase()));
          data.forEach((c: any) => {
            if (c.id) myFriendIdsMemoryCache.add(String(c.id).toLowerCase());
            if (c.userId) myFriendIdsMemoryCache.add(String(c.userId).toLowerCase());
            if (c.requesterId && String(c.requesterId).toLowerCase() !== currentUserId) {
              myFriendIdsMemoryCache.add(String(c.requesterId).toLowerCase());
            }
            if (c.targetId && String(c.targetId).toLowerCase() !== currentUserId) {
              myFriendIdsMemoryCache.add(String(c.targetId).toLowerCase());
            }
          });
          try { localStorage.removeItem('my_friend_ids'); } catch {}

          const missingFriendIds = friendIds.filter((id) => !authorProfileCache[id]);
          if (missingFriendIds.length > 0) {
            await userService.getProfilesBatch(missingFriendIds);
          }

          const friendsList = friendIds.map((fid) => {
            const connection = data.find((item: any) =>
              String(item.userId || '').toLowerCase() === fid.toLowerCase() ||
              String(item.requesterId || '').toLowerCase() === fid.toLowerCase() ||
              String(item.targetId || '').toLowerCase() === fid.toLowerCase()
            ) || {};
            const profile = authorProfileCache[fid];
            const name = profile?.name || connection.name || connection.fullName || connection.username || 'Người dùng';
            const avatar = profile?.avatar || connection.avatarUrl || connection.avatar || '/default-avatar.png';
            return {
              id: fid,
              userId: fid,
              connectionId: String(connection.id || connection.connectionId || fid),
              name: name,
              fullName: name,
              avatar: avatar,
              avatarUrl: avatar,
              online: false,
              createdAt: connection.createdAt,
            };
          });

          if (page === 0) {
            cachedFriendsList = friendsList;
            lastFriendsFetchTime = Date.now();
          }
          return friendsList;
        }
        return [];
      } catch {
        return [];
      } finally {
        inFlightFriendsPromise = null;
      }
    })();

    return inFlightFriendsPromise;
  },

  getConnectionStatus: async (targetUserId: string) => {
    try {
      const res = await api.get(`/users/connections/status/${targetUserId}`);
      return res.data?.data || res.data?.result || null;
    } catch {
      return null;
    }
  },

  getUserFriends: async (targetUserId: string, page = 0, size = 50) => {
    try {
      // The server route is /friends/user/{id}; the old URL returned 404 and
      // was silently converted to an empty list on another person's profile.
      const res = await api.get(`/users/connections/friends/user/${targetUserId}`, { params: { page, size } });
      const data = res.data?.data?.content || res.data?.data || res.data?.result || [];
      if (!Array.isArray(data)) return [];
      const ownerId = String(targetUserId).toLowerCase();
      const normalized = data.map((connection: any) => {
        const requesterId = String(connection.requesterId || '');
        const targetId = String(connection.targetId || '');
        // A connection has two IDs. For another person's profile, display the
        // ID at the opposite end of that person's friendship.
        const friendId = requesterId.toLowerCase() === ownerId
          ? targetId
          : targetId.toLowerCase() === ownerId
            ? requesterId
            : String(connection.userId || targetId || requesterId || '');
        return { connection, friendId };
      }).filter(({ friendId }) => Boolean(friendId));

      const missingFriendIds = normalized.map(({ friendId }) => friendId).filter((id) => !authorProfileCache[id]);
      if (missingFriendIds.length > 0) {
        await userService.getProfilesBatch(missingFriendIds);
      }

      return normalized.map(({ connection, friendId }) => {
        const profile = authorProfileCache[friendId];
        const name = profile?.name || connection.fullName || connection.name || connection.username || 'Bạn bè';
        const avatar = profile?.avatar || connection.avatarUrl || connection.avatar || '/default-avatar.png';
        return {
          id: friendId,
          userId: friendId,
          connectionId: String(connection.id || ''),
          name,
          fullName: name,
          avatar,
          avatarUrl: avatar,
          online: Boolean(connection.isOnline),
        };
      });
    } catch {
      return [];
    }
  },

  getFollowers: async (page = 0, size = 20) => {
    try {
      const res = await api.get('/users/connections/followers', { params: { page, size } });
      const data = res.data?.data?.content || res.data?.data || [];
      if (Array.isArray(data)) {
        const followerIds = Array.from(
          new Set(data.map((c: any) => (c.requesterId ? String(c.requesterId) : null)).filter(Boolean))
        ) as string[];

        const missingFollowerIds = followerIds.filter((id) => !authorProfileCache[id]);
        if (missingFollowerIds.length > 0) {
          await userService.getProfilesBatch(missingFollowerIds);
        }

        const reqsList = data.map((c: any) => {
          const fid = String(c.requesterId || c.userId || c.id);
          const profile = authorProfileCache[fid];
          return {
            id: fid,
            connectionId: String(c.id),
            userId: fid,
            name: profile?.name || c.name || 'Người dùng',
            avatar: profile?.avatar || c.avatar || '/default-avatar.png',
            bio: 'Đang theo dõi bạn',
            createdAt: c.createdAt,
          };
        });
        return reqsList;
      }
      return [];
    } catch {
      return [];
    }
  },

  getFollowing: async (page = 0, size = 20) => {
    try {
      const res = await api.get('/users/connections/following', { params: { page, size } });
      const data = res.data?.data?.content || res.data?.data || [];
      if (Array.isArray(data)) {
        const followingIds = Array.from(
          new Set(data.map((c: any) => (c.targetId ? String(c.targetId) : null)).filter(Boolean))
        ) as string[];

        const missingFollowingIds = followingIds.filter((id) => !authorProfileCache[id]);
        if (missingFollowingIds.length > 0) {
          await userService.getProfilesBatch(missingFollowingIds);
        }

        return data.map((c: any) => {
          const fid = String(c.targetId || c.userId || c.id);
          const profile = authorProfileCache[fid];
          return {
            id: fid,
            connectionId: String(c.id),
            userId: fid,
            name: profile?.name || c.name || 'Người dùng',
            avatar: profile?.avatar || c.avatar || '/default-avatar.png',
            bio: 'Bạn đang theo dõi',
            createdAt: c.createdAt,
          };
        });
      }
      return [];
    } catch {
      return [];
    }
  },

  getPendingRequests: async (page = 0, size = 50, forceRefresh = false) => {
    // 1. Dùng chung cache trong RAM nếu còn hạn và không ép refresh
    if (!forceRefresh && page === 0 && lastPendingRequestsFetchTime > 0 && Date.now() - lastPendingRequestsFetchTime < FRIENDS_CACHE_TTL_MS) {
      return cachedPendingRequests;
    }

    // 2. Tái sử dụng request đang bay (in-flight deduplication)
    if (inFlightPendingRequestsPromise && !forceRefresh) {
      return inFlightPendingRequestsPromise;
    }

    inFlightPendingRequestsPromise = (async () => {
      try {
        const res = await api.get('/users/connections/friend-requests/pending', { params: { page, size } });
        const data = res.data?.data?.content || res.data?.data || [];
        if (Array.isArray(data)) {
          const requesterIds = Array.from(
            new Set(data.map((c: any) => (c.requesterId ? String(c.requesterId) : null)).filter(Boolean))
          ) as string[];

          const missingReqIds = requesterIds.filter((id) => !authorProfileCache[id]);
          if (missingReqIds.length > 0) {
            await userService.getProfilesBatch(missingReqIds);
          }

          const mapped = data.map((c: any) => {
            const reqId = String(c.requesterId || c.userId || c.id);
            const profile = authorProfileCache[reqId];
            return {
              id: String(c.id),
              requestId: String(c.id),
              requesterId: reqId,
              userId: reqId,
              name: profile?.name || c.name || 'Người dùng',
              avatar: profile?.avatar || c.avatar || '',
              createdAt: c.createdAt,
            };
          });

          if (page === 0) {
            cachedPendingRequests = mapped;
            lastPendingRequestsFetchTime = Date.now();
          }
          return mapped;
        }
        return [];
      } catch {
        return [];
      } finally {
        inFlightPendingRequestsPromise = null;
      }
    })();

    return inFlightPendingRequestsPromise;
  },

  getSuggestedFriends: async (forceRefresh = false) => {
    // 1. Dùng chung cache trong RAM nếu còn hạn và không ép refresh
    if (!forceRefresh && lastSuggestedFriendsFetchTime > 0 && Date.now() - lastSuggestedFriendsFetchTime < FRIENDS_CACHE_TTL_MS) {
      return cachedSuggestedFriends;
    }

    // 2. Tái sử dụng request đang bay (in-flight deduplication)
    if (inFlightSuggestedFriendsPromise && !forceRefresh) {
      return inFlightSuggestedFriendsPromise;
    }

    inFlightSuggestedFriendsPromise = (async () => {
      try {
        const currentUserId = getStoredCurrentUserId();
        const myFriendIds = new Set<string>(myFriendIdsMemoryCache);

        let data: any[] = [];
        try {
          // Ưu tiên lấy gợi ý bạn bè thông minh bằng AI Vector Semantic (dựa trên tiểu sử, chuyên môn tương đồng)
          const aiRes = await api.get('/users/profile/recommended-similar', { params: { limit: 10 } });
          const aiRaw = aiRes.data?.data || aiRes.data?.result || [];
          if (Array.isArray(aiRaw) && aiRaw.length > 0) {
            data = aiRaw;
          }
        } catch {}

        if (!data || data.length === 0) {
          try {
            const res = await api.get('/users/connections/suggestions');
            const raw = res.data?.data?.content || res.data?.data || res.data?.result || [];
            if (Array.isArray(raw)) {
              data = raw;
            }
          } catch (err) {
            console.warn('Backend suggestions endpoint warning:', err);
          }
        }

        // Fallback: If backend suggestions array is empty, query search API to suggest active platform users
        if (!data || data.length === 0) {
          try {
            const searchRes = await api.get('/users/profile/search', { params: { keyword: '', page: 1, size: 20 } });
            const searchRaw = searchRes.data?.data?.content || searchRes.data?.data || searchRes.data?.result || [];
            if (Array.isArray(searchRaw)) {
              data = searchRaw;
            }
          } catch {}
        }

        if (Array.isArray(data) && data.length > 0) {
          const seenIds = new Set<string>();
          const uniqueSuggestions: any[] = [];

          for (const s of data) {
            const uid = String(s.userId || s.id || '').trim();
            const uidLower = uid.toLowerCase();
            if (!uid || uidLower === currentUserId || myFriendIds.has(uidLower) || seenIds.has(uidLower)) {
              continue;
            }
            seenIds.add(uidLower);

            const nameParts = [s.lastName, s.middleName, s.firstName].filter(Boolean);
            const name = s.fullName || (nameParts.length > 0 ? nameParts.join(' ').trim() : s.username) || 'Thành viên KLTN';
            const avatar = s.avatarUrl || s.avatar || '/default-avatar.png';
            const mutual = Number(s.mutualFriendsCount || 0);

            uniqueSuggestions.push({
              id: uid,
              userId: uid,
              name,
              fullName: name,
              avatar,
              avatarUrl: avatar,
              mutualFriendsCount: mutual,
              // Lý do gợi ý do máy chủ chấm điểm (bạn chung, cùng nhóm, đang theo dõi...), đã sắp theo mức quan trọng
              reasons: Array.isArray(s.reasons) ? s.reasons.map(String) : [],
              bio: s.bio || '',
            });
          }

          cachedSuggestedFriends = uniqueSuggestions;
          lastSuggestedFriendsFetchTime = Date.now();
          return uniqueSuggestions;
        }

        cachedSuggestedFriends = [];
        lastSuggestedFriendsFetchTime = Date.now();
        return [];
      } catch {
        return [];
      } finally {
        inFlightSuggestedFriendsPromise = null;
      }
    })();

    return inFlightSuggestedFriendsPromise;
  },

  getMutualFriends: async (targetId: string, page = 0, size = 20) => {
    try {
      const res = await api.get(`/users/connections/mutual-friends/${targetId}`, { params: { page, size } });
      const data = res.data?.data?.content || res.data?.data || res.data?.result || [];
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },

  searchUsers: (keyword: string, page = 1, size = 20): Promise<any[]> => {
    if (!keyword.trim()) return Promise.resolve([]);
    // Cùng từ khoá đang tìm dở thì dùng chung một request (StrictMode chạy effect hai lần, bấm Enter hai lần...)
    return dedupeInFlight(inFlightUserSearch, `${keyword}|${page}|${size}`, async () => {
      try {
        const res = await api.get('/users/profile/search', { params: { keyword, page, size } });
        const raw = res.data?.data;
        const data = Array.isArray(raw) ? raw : (raw?.content || res.data?.result || []);
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    });
  },

  sendFriendRequest: async (targetId: string) => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const u = JSON.parse(stored);
        if (u.id === targetId || u.profileId === targetId) {
          throw new Error('Bạn không thể gửi lời mời kết bạn cho chính mình');
        }
      }
    } catch (err: any) {
      if (err.message?.includes('chính mình')) throw err;
    }
    const res = await api.post(`/users/connections/friend-requests/${targetId}`);
    clearFriendsCache();
    return res.data;
  },

  acceptFriendRequest: async (requestId: string) => {
    // Hiện "Bạn bè" ngay cho trang cá nhân đang mở/sắp mở, không đợi server (server còn đồng bộ bộ đếm, có thể mất vài giây)
    const key = String(requestId).toLowerCase();
    optimisticFriendIds.add(key);
    window.dispatchEvent(new CustomEvent('friend_status_updated'));
    try {
      const res = await api.post(`/users/connections/friend-requests/${requestId}/accept`);
      clearFriendsCache();
      store.dispatch(requestAccepted(requestId));
      // Giữ trạng thái lạc quan thêm vài giây để các nơi kịp tải lại dữ liệu thật, tránh nháy về "Thêm bạn bè"
      setTimeout(() => optimisticFriendIds.delete(key), 5000);
      return res.data;
    } catch (err) {
      optimisticFriendIds.delete(key);
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
      throw err;
    }
  },

  rejectFriendRequest: async (requestId: string) => {
    const res = await api.post(`/users/connections/friend-requests/${requestId}/reject`);
    clearFriendsCache();
    store.dispatch(requestRejected(requestId));
    return res.data;
  },

  unfriend: async (friendId: string) => {
    const res = await api.delete(`/users/connections/friends/${friendId}`);
    clearFriendsCache();
    store.dispatch(friendRemoved(friendId));
    return res.data;
  },

  cancelFriendRequest: async (targetId: string) => {
    const res = await api.delete(`/users/connections/friends/${targetId}`);
    clearFriendsCache();
    return res.data;
  },

  follow: async (targetId: string) => {
    const res = await api.post(`/users/connections/follow/${targetId}`);
    return res.data;
  },

  unfollow: async (targetId: string) => {
    const res = await api.post(`/users/connections/unfollow/${targetId}`);
    return res.data;
  },

  getMyReputation: async (): Promise<MyReputation | null> => {
    try {
      const res = await api.get('/users/reputation/me');
      return res.data?.data ?? null;
    } catch {
      return null;
    }
  },

  /** Lịch sử cộng/trừ điểm uy tín của chính mình, mới nhất trước. page bắt đầu từ 1. */
  getMyReputationHistory: async (page = 1, size = 10): Promise<ReputationHistoryPage | null> => {
    try {
      const res = await api.get('/users/reputation/me/history', { params: { page, size } });
      const items: ReputationHistoryItem[] = Array.isArray(res.data?.data) ? res.data.data : [];
      return { items, last: res.data?.last ?? items.length < size, total: res.data?.totalElements ?? items.length };
    } catch {
      return null;
    }
  },

  getPrivacySettings: async () => {
    try {
      const res = await api.get('/users/privacy');
      return res.data?.data || res.data?.result || res.data;
    } catch {
      return null;
    }
  },

  updatePrivacySettings: async (settings: {
    defaultPostPrivacy?: string;
    friendRequestPrivacy?: string;
    friendListPrivacy?: string;
    searchPrivacy?: string;
  }) => {
    const res = await api.put('/users/privacy', settings);
    return res.data?.data || res.data?.result || res.data;
  },

  updateProfessionalMode: async (payload: { isProfessionalMode: boolean; creatorCategory?: string }) => {
    const res = await api.patch('/users/profile/professional-mode', payload);
    return res.data?.data || res.data?.result || res.data;
  },

  recordProfileView: async (userId: string) => {
    if (!userId) return;
    try {
      const res = await api.post(`/users/profile/${userId}/view`);
      return res.data?.data;
    } catch {
      return null;
    }
  },

  getProfileVisitors: async (page = 0, size = 15) => {
    try {
      const res = await api.get('/users/profile/visitors', { params: { page, size } });
      return res.data?.data || res.data?.result || res.data;
    } catch {
      return { content: [], totalElements: 0, totalPages: 0, last: true };
    }
  },

  getAudienceInsights: async () => {
    try {
      const res = await api.get('/users/profile/audience-insights');
      return res.data?.data || res.data?.result || res.data;
    } catch {
      return null;
    }
  },

  blockUser: async (targetUserId: string, reason?: string) => {
    const res = await api.post(`/users/blocks/${targetUserId}`, reason ? { reason } : {});
    return res.data;
  },

  unblockUser: async (targetUserId: string) => {
    const res = await api.delete(`/users/blocks/${targetUserId}`);
    return res.data;
  },

  // /users/blocks đánh số trang từ 1 (page >= 1)
  getBlockedUsers: async (page = 1, size = 20) => {
    try {
      const res = await api.get('/users/blocks', { params: { page, size } });
      return res.data?.data || res.data?.result || res.data;
    } catch {
      return { content: [], totalElements: 0, totalPages: 0, last: true };
    }
  },

  checkBlockStatus: async (targetUserId: string) => {
    try {
      const res = await api.get(`/users/blocks/check/${targetUserId}`);
      return res.data?.data || res.data?.result || null;
    } catch {
      return null;
    }
  },
};
