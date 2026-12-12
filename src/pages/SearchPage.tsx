import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Header } from '../components/layout/header-bar';
import { ChatUser } from '../components/chat/chat-box';
import { PostCard } from '../components/post/post-card';
import { userService, postService } from '../services/api';
import { groupService, GroupResponse } from '../services/groupService';
import { useGroupMembership } from '../components/groups/useGroupMembership';
import { Post } from '../types';
import { readSearchHistory, pushSearchHistory, removeSearchHistoryItem } from '../utils/searchHistory';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  Search,
  Users,
  FileText,
  LayoutGrid,
  Loader2,
  Hash,
  History,
  X,
  UserPlus,
  UserCheck,
  UserX,
  Users2,
  Globe,
  Lock,
  ArrowRight,
} from 'lucide-react';

interface SearchPageProps {
  activeNavTab: string;
  setActiveNavTab: (tab: string) => void;
  onNavigateSettings: () => void;
  onNavigateProfile: (userId?: string) => void;
  onNavigateAuth: () => void;
  activeChatUser: ChatUser | null;
  setActiveChatUser: (user: ChatUser | null) => void;
}

type FilterType = 'all' | 'users' | 'groups' | 'posts';

// Kết quả của các từ khoá vừa tìm, giữ trong bộ nhớ trang: quay lại hoặc bấm lại cùng từ khoá không phải tìm (và tốn lượt AI) lần nữa.
interface SearchSnapshot {
  users: any[];
  posts: Post[];
  groups: GroupResponse[];
  at: number;
}
const RESULT_CACHE_TTL_MS = 2 * 60 * 1000;
const RESULT_CACHE_MAX = 20;
const resultCache = new Map<string, SearchSnapshot>();

/** Khung chờ giữ đúng bố cục của kết quả để trang không giật khi dữ liệu về. */
const SearchSkeleton: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div className="space-y-4" role="status" aria-live="polite" aria-busy="true">
    <span className="sr-only">Đang tìm kiếm...</span>
    {Array.from({ length: rows }, (_, i) => i).map((i) => (
      <div
        key={i}
        className="bg-white dark:bg-[#242526] rounded-xl shadow-sm border border-gray-200 dark:border-[#393a3b] p-4 animate-pulse motion-reduce:animate-none"
      >
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-gray-200 dark:bg-[#3a3b3c] shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-[#3a3b3c]" />
            <div className="h-3 w-1/4 rounded bg-gray-200 dark:bg-[#3a3b3c]" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

export const SearchPage: React.FC<SearchPageProps> = ({
  activeNavTab,
  setActiveNavTab,
  onNavigateSettings,
  onNavigateProfile,
  onNavigateAuth,
  activeChatUser,
  setActiveChatUser,
}) => {
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const { user: currentUser } = useAuth();
  const { showSuccess, showError, showInfo, showWarning } = useToast();
  const [searchParams] = useSearchParams();
  const query = searchParams.get('q') || '';
  const navigate = useNavigate();

  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  // Người, nhóm và bài viết có trạng thái chờ riêng: phần nào xong trước thì hiện trước (tìm theo tên nhanh hơn tìm ngữ nghĩa bài viết)
  const [pending, setPending] = useState({ users: false, groups: false, posts: false });
  const anyPending = pending.users || pending.groups || pending.posts;
  const [users, setUsers] = useState<any[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [groups, setGroups] = useState<GroupResponse[]>([]);
  const [friendStatuses, setFriendStatuses] = useState<Record<string, {
    isFriend: boolean;
    hasPendingSent: boolean;
    hasPendingReceived: boolean;
    pendingRequestId?: string;
  }>>({});
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

  const [history, setHistory] = useState<string[]>(() => readSearchHistory());

  // Tìm theo từ khoá trên URL. Chỉ phụ thuộc vào `query`: đăng nhập xong (currentUser đổi) không được tìm lại, vì mỗi lần tìm
  // là nhiều request và có thể tốn lượt gọi AI.
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setUsers([]);
      setPosts([]);
      setGroups([]);
      setPending({ users: false, groups: false, posts: false });
      return;
    }
    const isHashtag = trimmed.startsWith('#');
    if (isHashtag) {
      setActiveFilter('posts');
    }

    // Quay lại trang hoặc bấm lại cùng một từ khoá thì dùng kết quả vừa có, không tìm lại
    const cacheKey = trimmed.toLocaleLowerCase();
    const cached = resultCache.get(cacheKey);
    if (cached && Date.now() - cached.at < RESULT_CACHE_TTL_MS) {
      setUsers(cached.users);
      setPosts(cached.posts);
      setGroups(cached.groups);
      setPending({ users: false, groups: false, posts: false });
      return;
    }

    // Người dùng tìm từ khoá khác trước khi lượt này xong thì bỏ kết quả của lượt cũ
    let cancelled = false;
    setUsers([]);
    setPosts([]);
    setGroups([]);
    setPending({ users: true, groups: true, posts: true });

    // Chỉ ghi vào bộ nhớ tạm khi cả ba phần đã xong
    const done: { users?: any[]; groups?: GroupResponse[]; posts?: Post[] } = {};
    const rememberWhenComplete = () => {
      if (cancelled || !done.users || !done.groups || !done.posts) return;
      resultCache.set(cacheKey, { users: done.users, posts: done.posts, groups: done.groups, at: Date.now() });
      if (resultCache.size > RESULT_CACHE_MAX) {
        const oldest = resultCache.keys().next().value;
        if (oldest !== undefined) resultCache.delete(oldest);
      }
    };

    // Mỗi phần tự cập nhật khi xong: người/nhóm (tìm theo tên, ~0,1 giây) hiện ngay, không phải đợi bài viết (tìm ngữ nghĩa)
    (!isHashtag ? userService.searchUsers(trimmed) : Promise.resolve([]))
      .catch(() => [])
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : [];
        done.users = list;
        setUsers(list);
        setPending((p) => ({ ...p, users: false }));
        rememberWhenComplete();
      });

    (!isHashtag ? groupService.searchGroups(trimmed) : Promise.resolve([]))
      .catch(() => [])
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : [];
        done.groups = list;
        setGroups(list);
        setPending((p) => ({ ...p, groups: false }));
        rememberWhenComplete();
      });

    Promise.all([
      // #hashtag đã có API tìm chính xác theo thẻ; không cần tìm ngữ nghĩa (tốn một lần gọi AI cho "#biển")
      !isHashtag && postService.searchPosts ? postService.searchPosts(trimmed, 1, 20).catch(() => []) : Promise.resolve([]),
      isHashtag && postService.getPostsByHashtag
        ? postService.getPostsByHashtag(trimmed).catch(() => ({ posts: [] }))
        : Promise.resolve({ posts: [] }),
    ])
      .catch(() => [[], { posts: [] }] as const)
      .then(([postsRes, hashtagPostsRes]) => {
        if (cancelled) return;
        const hashtagPosts = Array.isArray((hashtagPostsRes as any)?.posts) ? (hashtagPostsRes as any).posts : [];
        const regularPosts = Array.isArray(postsRes) ? postsRes : [];
        const seen = new Set<string>();
        const deduped: Post[] = [];
        for (const p of [...hashtagPosts, ...regularPosts]) {
          if (p?.id && !seen.has(String(p.id))) {
            seen.add(String(p.id));
            deduped.push(p);
          }
        }
        done.posts = deduped;
        setPosts(deduped);
        setPending((p) => ({ ...p, posts: false }));
        rememberWhenComplete();
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  // Trạng thái kết bạn của từng người trong kết quả. Tải sau khi kết quả đã hiện (không chặn màn hình) và chỉ khi danh sách đổi.
  useEffect(() => {
    if (!currentUser?.id || users.length === 0) return;
    let cancelled = false;
    const ids = users
      .map((u: any) => String(u.userId || u.id))
      .filter((uid) => uid && uid !== String(currentUser.id));
    Promise.all(
      ids.map((uid) =>
        userService
          .getConnectionStatus(uid)
          .then((st) => [uid, st] as const)
          .catch(() => null)
      )
    ).then((entries) => {
      if (cancelled) return;
      const statuses: Record<string, any> = {};
      for (const entry of entries) {
        if (entry && entry[1]) statuses[entry[0]] = entry[1];
      }
      setFriendStatuses(statuses);
    });
    return () => {
      cancelled = true;
    };
  }, [users, currentUser?.id]);

  useEffect(() => {
    const handleStatusUpdate = () => {
      if (!currentUser?.id || users.length === 0) return;
      users.forEach((u: any) => {
        const uid = String(u.userId || u.id);
        if (uid && uid !== String(currentUser.id)) {
          userService.getConnectionStatus(uid).then((st) => {
            if (st) {
              setFriendStatuses((prev) => ({ ...prev, [uid]: st }));
            }
          }).catch(() => {});
        }
      });
    };

    window.addEventListener('friend_status_updated', handleStatusUpdate);
    return () => {
      window.removeEventListener('friend_status_updated', handleStatusUpdate);
    };
  }, [users, currentUser?.id]);

  useEffect(() => {
    const keyword = query.trim();
    if (!keyword) return;
    setHistory(pushSearchHistory(keyword));
  }, [query]);

  const removeHistoryItem = (keyword: string) => {
    setHistory(removeSearchHistoryItem(keyword));
  };

  const handleSendFriendRequest = async (targetId: string) => {
    if (!currentUser) {
      showWarning(isEn ? 'Please log in to send a friend request' : 'Vui lòng đăng nhập để gửi lời mời kết bạn');
      return;
    }
    setActionLoading((prev) => ({ ...prev, [targetId]: true }));
    try {
      await userService.sendFriendRequest(targetId);
      setFriendStatuses((prev) => ({
        ...prev,
        [targetId]: { ...(prev[targetId] || { isFriend: false, hasPendingReceived: false }), hasPendingSent: true },
      }));
      showSuccess(isEn ? 'Friend request sent' : 'Đã gửi lời mời kết bạn');
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
    } catch (err: any) {
      showError(err.response?.data?.message || err.message || (isEn ? 'Could not send friend request' : 'Không thể gửi lời mời kết bạn'));
    } finally {
      setActionLoading((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  const handleCancelFriendRequest = async (targetId: string) => {
    setActionLoading((prev) => ({ ...prev, [targetId]: true }));
    try {
      await userService.cancelFriendRequest(targetId);
      setFriendStatuses((prev) => ({
        ...prev,
        [targetId]: { ...(prev[targetId] || { isFriend: false, hasPendingReceived: false }), hasPendingSent: false },
      }));
      showInfo(isEn ? 'Friend request cancelled' : 'Đã hủy lời mời kết bạn');
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
    } catch (err: any) {
      showError(err.response?.data?.message || err.message || (isEn ? 'Could not cancel the request' : 'Không thể hủy lời mời'));
    } finally {
      setActionLoading((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  const handleAcceptFriendRequest = async (targetId: string) => {
    setActionLoading((prev) => ({ ...prev, [targetId]: true }));
    try {
      await userService.acceptFriendRequest(targetId);
      setFriendStatuses((prev) => ({
        ...prev,
        [targetId]: { ...(prev[targetId] || { hasPendingSent: false }), isFriend: true, hasPendingReceived: false },
      }));
      showSuccess(isEn ? 'Friend request accepted' : 'Đã chấp nhận lời mời kết bạn');
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
    } catch (err: any) {
      showError(err.response?.data?.message || err.message || (isEn ? 'Could not accept the request' : 'Không thể chấp nhận lời mời'));
    } finally {
      setActionLoading((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  const handleRejectFriendRequest = async (targetId: string) => {
    setActionLoading((prev) => ({ ...prev, [targetId]: true }));
    try {
      await userService.rejectFriendRequest(targetId);
      setFriendStatuses((prev) => ({
        ...prev,
        [targetId]: { ...(prev[targetId] || { hasPendingSent: false, isFriend: false }), hasPendingReceived: false },
      }));
      showInfo(isEn ? 'Friend request declined' : 'Đã từ chối lời mời kết bạn');
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
    } catch (err: any) {
      showError(err.response?.data?.message || err.message || (isEn ? 'Could not decline the request' : 'Không thể từ chối lời mời'));
    } finally {
      setActionLoading((prev) => ({ ...prev, [targetId]: false }));
    }
  };

  // Tham gia / hủy yêu cầu / chấp nhận lời mời dùng chung với trang Nhóm (nhóm có câu hỏi sẽ mở hộp thoại trả lời)
  const { busyId: groupBusyId, requestJoin, cancelRequest, respondToInvitation, joinModal } = useGroupMembership((updated, previous) => {
    if (updated) setGroups((prev) => prev.map((g) => (g.id === previous.id ? updated : g)));
  });

  // Tab đang xem còn phần nào đang tìm không, và đã có gì để hiện chưa
  const waitingForView =
    activeFilter === 'all' ? anyPending : activeFilter === 'users' ? pending.users : activeFilter === 'groups' ? pending.groups : pending.posts;
  const countInView =
    activeFilter === 'all'
      ? users.length + groups.length + posts.length
      : activeFilter === 'users'
        ? users.length
        : activeFilter === 'groups'
          ? groups.length
          : posts.length;

  const requireLogin = (action: () => void) => {
    if (!currentUser) {
      showWarning(isEn ? 'Please log in to join a group' : 'Vui lòng đăng nhập để tham gia nhóm');
      return;
    }
    action();
  };

  const renderUsers = () => {
    if (users.length === 0) return null;
    return (
      <div className="bg-white dark:bg-[#242526] rounded-xl shadow-sm border border-gray-200 dark:border-[#393a3b] p-4 mb-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-gray-900 dark:text-[#e4e6eb]">{isEn ? 'People' : 'Mọi người'}</h3>
          {activeFilter === 'all' && users.length > 4 && (
            <button
              onClick={() => setActiveFilter('users')}
              className="text-xs font-semibold text-[#1877f2] dark:text-[#2d88ff] hover:underline flex items-center gap-1 cursor-pointer"
            >
              {isEn ? 'See all' : 'Xem tất cả'} ({users.length})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="space-y-3">
          {(activeFilter === 'all' ? users.slice(0, 4) : users).map((u: any) => {
            const uid = String(u.userId || u.id);
            const isMe = Boolean(
              currentUser && (
                String(currentUser.id) === uid ||
                String((currentUser as any).profileId || '') === uid
              )
            );
            const name = [u.lastName, u.middleName, u.firstName].filter(Boolean).join(' ').trim() || u.fullName || u.username || (isEn ? 'User' : 'Người dùng');
            const avatar = u.avatarUrl || u.avatar || '/default-avatar.png';
            const status = friendStatuses[uid];
            const isLoading = Boolean(actionLoading[uid]);

            return (
              <div
                key={uid}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3 hover:bg-gray-50 dark:hover:bg-[#3a3b3c] rounded-xl transition gap-3 border border-gray-100 dark:border-[#393a3b]/50"
              >
                <div
                  className="flex items-center space-x-3 cursor-pointer flex-1 min-w-0"
                  onClick={() => onNavigateProfile(uid)}
                >
                  <img
                    src={avatar}
                    alt={name}
                    className="w-12 h-12 rounded-full object-cover shrink-0"
                    onError={(e) => { (e.target as HTMLImageElement).src = '/default-avatar.png'; }}
                  />
                  <div className="min-w-0 flex-1">
                    <h4 className="font-semibold text-gray-900 dark:text-[#e4e6eb] text-sm truncate">{name}</h4>
                    <p className="text-xs text-gray-500 dark:text-[#b0b3b8] truncate">@{u.username || 'user'}</p>
                    {u.bio && (
                      <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 line-clamp-1">{u.bio}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  {isMe ? (
                    <span className="px-3 py-1.5 bg-gray-100 dark:bg-[#3a3b3c] text-gray-600 dark:text-[#b0b3b8] text-xs font-semibold rounded-lg">
                      {isEn ? 'You' : 'Bạn'}
                    </span>
                  ) : status?.isFriend ? (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold rounded-lg">
                      <UserCheck className="w-4 h-4" />
                      <span>{isEn ? 'Friends' : 'Bạn bè'}</span>
                    </div>
                  ) : status?.hasPendingSent ? (
                    <button
                      onClick={() => handleCancelFriendRequest(uid)}
                      disabled={isLoading}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-200 dark:bg-[#3a3b3c] hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-900/30 dark:hover:text-rose-400 text-gray-700 dark:text-[#e4e6eb] text-xs font-semibold rounded-lg transition cursor-pointer disabled:opacity-50"
                      title={isEn ? 'Click to cancel the sent request' : 'Bấm để hủy lời mời đã gửi'}
                    >
                      {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserX className="w-3.5 h-3.5" />}
                      <span>{isEn ? 'Request sent' : 'Đã gửi lời mời'}</span>
                    </button>
                  ) : status?.hasPendingReceived ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleAcceptFriendRequest(uid)}
                        disabled={isLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1877f2] hover:bg-blue-600 text-white text-xs font-semibold rounded-lg transition cursor-pointer disabled:opacity-50"
                      >
                        {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                        <span>{isEn ? 'Accept' : 'Chấp nhận'}</span>
                      </button>
                      <button
                        onClick={() => handleRejectFriendRequest(uid)}
                        disabled={isLoading}
                        className="px-2.5 py-1.5 bg-gray-200 dark:bg-[#3a3b3c] hover:bg-gray-300 dark:hover:bg-[#4e4f50] text-gray-700 dark:text-[#e4e6eb] text-xs font-semibold rounded-lg transition cursor-pointer disabled:opacity-50"
                      >
                        {isEn ? 'Decline' : 'Từ chối'}
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => handleSendFriendRequest(uid)}
                      disabled={isLoading}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1877f2] hover:bg-blue-600 text-white text-xs font-semibold rounded-lg transition cursor-pointer disabled:opacity-50"
                    >
                      {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isEn ? 'Add friend' : 'Thêm bạn bè'}</span>
                    </button>
                  )}

                  <button
                    onClick={() => onNavigateProfile(uid)}
                    className="px-3 py-1.5 bg-gray-100 dark:bg-[#3a3b3c] hover:bg-gray-200 dark:hover:bg-[#4e4f50] text-gray-800 dark:text-[#e4e6eb] text-xs font-semibold rounded-lg transition cursor-pointer"
                  >
                    Xem trang
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderGroups = () => {
    if (groups.length === 0) return null;
    return (
      <div className="bg-white dark:bg-[#242526] rounded-xl shadow-sm border border-gray-200 dark:border-[#393a3b] p-4 mb-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-gray-900 dark:text-[#e4e6eb]">{isEn ? 'Groups' : 'Nhóm'}</h3>
          {activeFilter === 'all' && groups.length > 3 && (
            <button
              onClick={() => setActiveFilter('groups')}
              className="text-xs font-semibold text-[#1877f2] dark:text-[#2d88ff] hover:underline flex items-center gap-1 cursor-pointer"
            >
              {isEn ? 'See all' : 'Xem tất cả'} ({groups.length})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="space-y-3">
          {(activeFilter === 'all' ? groups.slice(0, 3) : groups).map((group) => {
            const isLoading = groupBusyId === group.id;
            const cover = typeof group.coverUrl === 'string' && group.coverUrl.trim() && !group.coverUrl.includes('images.unsplash.com/photo-1522071820081')
              ? group.coverUrl.trim()
              : undefined;
            const isPrivate = group.privacy === 'PRIVATE';

            return (
              <div
                key={group.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3 hover:bg-gray-50 dark:hover:bg-[#3a3b3c] rounded-xl transition gap-3 border border-gray-100 dark:border-[#393a3b]/50"
              >
                <div
                  className="flex items-center space-x-3 cursor-pointer flex-1 min-w-0"
                  onClick={() => navigate(`/groups/${group.id}`)}
                >
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-gray-100 dark:bg-[#3a3b3c] flex items-center justify-center shrink-0 border border-gray-200/80 dark:border-[#393a3b]">
                    {cover ? (
                      <img
                        src={cover}
                        alt={group.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Users className="w-7 h-7 text-gray-400 dark:text-gray-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-gray-900 dark:text-[#e4e6eb] text-sm truncate">{group.name}</h4>
                      {group.isAdmin && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 font-bold shrink-0">
                          {isEn ? 'Admin' : 'Quản trị viên'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-[#b0b3b8] mt-0.5">
                      <span className="flex items-center gap-1">
                        {isPrivate ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                        {isPrivate ? (isEn ? 'Private group' : 'Nhóm riêng tư') : (isEn ? 'Public group' : 'Nhóm công khai')}
                      </span>
                      <span>•</span>
                      <span>{group.memberCount || 1} {isEn ? 'members' : 'thành viên'}</span>
                    </div>
                    {group.description && (
                      <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 line-clamp-1">{group.description}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  {group.isMember ? (
                    <span className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400">
                      {group.isOwner ? (isEn ? 'Owner' : 'Chủ nhóm') : group.isAdmin ? (isEn ? 'Admin' : 'Quản trị viên') : group.isModerator ? (isEn ? 'Moderator' : 'Người kiểm duyệt') : (isEn ? 'Joined' : 'Đã tham gia')}
                    </span>
                  ) : group.joinStatus === 'BANNED' ? (
                    <span className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-gray-100 dark:bg-[#3a3b3c] text-gray-500">
                      {isEn ? 'You are banned from this group' : 'Bạn bị cấm khỏi nhóm'}
                    </span>
                  ) : group.joinStatus === 'INVITED' ? (
                    <>
                      <button
                        onClick={() => requireLogin(() => respondToInvitation(group, true))}
                        disabled={isLoading}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 disabled:opacity-60 bg-[#1877f2] hover:bg-blue-600 text-white"
                      >
                        {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{isEn ? 'Accept' : 'Chấp nhận'}</span>
                      </button>
                      <button
                        onClick={() => requireLogin(() => respondToInvitation(group, false))}
                        disabled={isLoading}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer disabled:opacity-60 bg-gray-200 dark:bg-[#3a3b3c] hover:bg-gray-300 dark:hover:bg-[#4e4f50] text-gray-700 dark:text-[#e4e6eb]"
                      >
                        {isEn ? 'Decline' : 'Từ chối'}
                      </button>
                    </>
                  ) : group.joinStatus === 'PENDING' ? (
                    <button
                      onClick={() => requireLogin(() => cancelRequest(group))}
                      disabled={isLoading}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 disabled:opacity-60 bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200"
                      title={isEn ? 'Click to cancel the join request' : 'Bấm để hủy yêu cầu tham gia nhóm'}
                    >
                      {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isEn ? 'Cancel request' : 'Hủy yêu cầu'}</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => requireLogin(() => requestJoin(group))}
                      disabled={isLoading}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 disabled:opacity-60 bg-[#1877f2] hover:bg-blue-600 text-white"
                    >
                      {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isPrivate ? (isEn ? 'Request to join' : 'Gửi yêu cầu tham gia') : (isEn ? 'Join group' : 'Tham gia nhóm')}</span>
                    </button>
                  )}

                  <button
                    onClick={() => navigate(`/groups/${group.id}`)}
                    className="px-3 py-1.5 bg-gray-100 dark:bg-[#3a3b3c] hover:bg-gray-200 dark:hover:bg-[#4e4f50] text-gray-800 dark:text-[#e4e6eb] text-xs font-semibold rounded-lg transition cursor-pointer"
                  >
                    {isEn ? 'View group' : 'Xem nhóm'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderPosts = () => {
    if (posts.length === 0) return null;
    return (
      <div className="space-y-4">
        {activeFilter === 'posts' && (
          <h3 className="text-lg font-bold text-gray-900 dark:text-[#e4e6eb] mb-2 bg-white dark:bg-[#242526] rounded-xl shadow-sm border border-gray-200 dark:border-[#393a3b] p-4">
            {isEn ? 'Posts' : 'Bài viết'}
          </h3>
        )}
        {posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onDeletePost={() => {
              setPosts(posts.filter((p) => p.id !== post.id));
            }}
            onViewProfile={onNavigateProfile}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#f0f2f5] dark:bg-[#18191a] text-gray-900 dark:text-[#e4e6eb] transition-colors duration-200">
      <Header
        activeTab={activeNavTab}
        onTabChange={setActiveNavTab}
        onSelectChatUser={(u) => setActiveChatUser(u)}
        onNavigateSettings={onNavigateSettings}
        onNavigateProfile={onNavigateProfile}
        onNavigateAuth={onNavigateAuth}
      />

      <div className="flex justify-center pt-14 max-w-[1200px] mx-auto px-4">
        {/* Search Sidebar */}
        <div className="hidden md:block w-[360px] flex-shrink-0 pt-4 pr-4">
          <div className="bg-white dark:bg-[#242526] rounded-xl shadow-sm border border-gray-200 dark:border-[#393a3b] p-2 sticky top-20">
            <h2 className="text-xl font-bold p-3 border-b border-gray-100 dark:border-[#393a3b] mb-2">{isEn ? 'Search results' : 'Kết quả tìm kiếm'}</h2>
            <nav className="space-y-1">
              <button
                onClick={() => setActiveFilter('all')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition cursor-pointer ${
                  activeFilter === 'all'
                    ? 'bg-blue-50 dark:bg-blue-900/20 text-[#1877f2] dark:text-[#2d88ff]'
                    : 'hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className={`p-1.5 rounded-full ${activeFilter === 'all' ? 'bg-[#1877f2] text-white' : 'bg-gray-200 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb]'}`}>
                    <LayoutGrid className="w-4 h-4" />
                  </div>
                  <span className="font-semibold text-sm">{isEn ? 'All' : 'Tất cả'}</span>
                </div>
              </button>

              <button
                onClick={() => setActiveFilter('users')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition cursor-pointer ${
                  activeFilter === 'users'
                    ? 'bg-blue-50 dark:bg-blue-900/20 text-[#1877f2] dark:text-[#2d88ff]'
                    : 'hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className={`p-1.5 rounded-full ${activeFilter === 'users' ? 'bg-[#1877f2] text-white' : 'bg-gray-200 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb]'}`}>
                    <Users className="w-4 h-4" />
                  </div>
                  <span className="font-semibold text-sm">{isEn ? 'People' : 'Mọi người'}</span>
                </div>
                {users.length > 0 && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-[#3a3b3c] text-gray-600 dark:text-gray-300 font-semibold">
                    {users.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveFilter('groups')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition cursor-pointer ${
                  activeFilter === 'groups'
                    ? 'bg-blue-50 dark:bg-blue-900/20 text-[#1877f2] dark:text-[#2d88ff]'
                    : 'hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className={`p-1.5 rounded-full ${activeFilter === 'groups' ? 'bg-[#1877f2] text-white' : 'bg-gray-200 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb]'}`}>
                    <Users2 className="w-4 h-4" />
                  </div>
                  <span className="font-semibold text-sm">{isEn ? 'Groups' : 'Nhóm'}</span>
                </div>
                {groups.length > 0 && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-[#3a3b3c] text-gray-600 dark:text-gray-300 font-semibold">
                    {groups.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveFilter('posts')}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition cursor-pointer ${
                  activeFilter === 'posts'
                    ? 'bg-blue-50 dark:bg-blue-900/20 text-[#1877f2] dark:text-[#2d88ff]'
                    : 'hover:bg-gray-100 dark:hover:bg-[#3a3b3c]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <div className={`p-1.5 rounded-full ${activeFilter === 'posts' ? 'bg-[#1877f2] text-white' : 'bg-gray-200 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb]'}`}>
                    <FileText className="w-4 h-4" />
                  </div>
                  <span className="font-semibold text-sm">{isEn ? 'Posts' : 'Bài viết'}</span>
                </div>
                {posts.length > 0 && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-[#3a3b3c] text-gray-600 dark:text-gray-300 font-semibold">
                    {posts.length}
                  </span>
                )}
              </button>
            </nav>

            <div className="mt-3 border-t border-gray-100 dark:border-[#393a3b] pt-2">
              <div className="px-3 py-1.5 flex items-center gap-2 text-xs font-bold text-gray-500 dark:text-[#b0b3b8]">
                <History className="w-3.5 h-3.5" />
                {isEn ? 'Recent searches' : 'Tìm kiếm gần đây'}
              </div>
              {history.length === 0 ? (
                <p className="px-3 pb-2 text-xs text-gray-400">{isEn ? 'No search history yet' : 'Chưa có lịch sử tìm kiếm'}</p>
              ) : (
                history.map((item) => (
                  <div key={item} className="group flex items-center gap-2 px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#3a3b3c] rounded-lg">
                    {item.startsWith('#') ? <Hash className="w-3.5 h-3.5 text-blue-500" /> : <Search className="w-3.5 h-3.5 text-gray-400" />}
                    <button
                      onClick={() => navigate(`/search?q=${encodeURIComponent(item)}`)}
                      className="min-w-0 flex-1 truncate text-left text-xs text-gray-700 dark:text-[#e4e6eb]"
                    >
                      {item}
                    </button>
                    <button
                      onClick={() => removeHistoryItem(item)}
                      aria-label={isEn ? `Remove ${item}` : `Xóa ${item}`}
                      className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Search Results */}
        <div className="flex-1 min-w-0 max-w-[680px] pt-4 min-h-[calc(100vh-3.5rem)]">
          {waitingForView && countInView === 0 ? (
            <SearchSkeleton />
          ) : !anyPending && users.length === 0 && posts.length === 0 && groups.length === 0 && query ? (
            <div className="bg-white dark:bg-[#242526] rounded-xl shadow-sm border border-gray-200 dark:border-[#393a3b] p-10 flex flex-col items-center justify-center text-center">
              <div className="w-16 h-16 bg-gray-100 dark:bg-[#3a3b3c] rounded-full flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-gray-400" />
              </div>
              <h3 className="text-xl font-bold mb-2 text-gray-900 dark:text-[#e4e6eb]">{isEn ? 'No results found' : 'Không tìm thấy kết quả nào'}</h3>
              <p className="text-sm text-gray-500 dark:text-[#b0b3b8]">
                {isEn ? `We couldn't find any results for "${query}". Check your spelling or try different keywords.` : `Chúng tôi không tìm thấy kết quả nào cho "${query}". Hãy thử kiểm tra lỗi chính tả hoặc dùng các từ khóa khác.`}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {query.trim().startsWith('#') && (
                <div className="bg-white dark:bg-[#242526] rounded-xl p-4 shadow-sm border border-gray-200 dark:border-[#393a3b] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center text-[#1877f2] dark:text-[#2d88ff]">
                      <Hash className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-base text-gray-900 dark:text-[#e4e6eb]">{query.trim()}</h3>
                      <p className="text-xs text-gray-500 dark:text-[#b0b3b8]">
                        {posts.length > 0 ? (isEn ? `${posts.length} posts with this tag` : `${posts.length} bài viết gắn thẻ này`) : (isEn ? 'No posts with this tag yet' : 'Chưa có bài viết nào gắn thẻ này')}
                      </p>
                    </div>
                  </div>
                </div>
              )}
              {activeFilter === 'all' && (
                <>
                  {renderUsers()}
                  {renderGroups()}
                  {renderPosts()}
                </>
              )}
              {activeFilter === 'users' && (
                renderUsers() || (
                  <div className="bg-white dark:bg-[#242526] rounded-xl p-8 text-center text-gray-500 dark:text-[#b0b3b8]">
                    {isEn ? `No people match "${query}"` : `Không có người dùng nào khớp với "${query}"`}
                  </div>
                )
              )}
              {activeFilter === 'groups' && (
                renderGroups() || (
                  <div className="bg-white dark:bg-[#242526] rounded-xl p-8 text-center text-gray-500 dark:text-[#b0b3b8]">
                    {isEn ? `No groups match "${query}"` : `Không có nhóm nào khớp với "${query}"`}
                  </div>
                )
              )}
              {activeFilter === 'posts' && (
                renderPosts() || (
                  <div className="bg-white dark:bg-[#242526] rounded-xl p-8 text-center text-gray-500 dark:text-[#b0b3b8]">
                    {isEn ? `No posts match "${query}"` : `Không có bài viết nào khớp với "${query}"`}
                  </div>
                )
              )}
              {/* Phần còn lại (thường là bài viết) vẫn đang tìm: giữ chỗ ngay dưới kết quả đã có, không làm nhảy bố cục */}
              {waitingForView && countInView > 0 && <SearchSkeleton rows={1} />}
            </div>
          )}
        </div>
      </div>
      {joinModal}
    </div>
  );
};
