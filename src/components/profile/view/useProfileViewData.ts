import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useConfirm } from '../../../context/ConfirmContext';
import { userService, postService } from '../../../services/api';
import { optimisticFriendIds } from '../../../services/userService';
import { useSelector } from 'react-redux';
import { RootState } from '../../../store/store';
import { mediaService, preloadImage } from '../../../services/mediaService';
import { Post, UserProfile } from '../../../types';
import { isLivePost } from '../../post/post-card/PostCardContent';


export const isImageUrl = (url?: string, mediaType?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (mediaType && (mediaType.toUpperCase() === 'VIDEO' || mediaType.toLowerCase() === 'video')) return false;
  if (trimmed.startsWith('data:video/') || trimmed.startsWith('data:audio/')) return false;
  if (trimmed.match(/\.(mp4|webm|ogg|mov|m4v|mkv|avi|flv|wmv)(\?.*)?$/i)) return false;
  if (trimmed.match(/\.(mp3|wav|ogg|aac|flac|m4a)(\?.*)?$/i)) return false;
  if (trimmed.includes('/video/') || trimmed.includes('format=mp4') || trimmed.includes('mediaType=VIDEO')) return false;
  if (
    !trimmed.startsWith('http://') &&
    !trimmed.startsWith('https://') &&
    !trimmed.startsWith('/') &&
    !trimmed.startsWith('./') &&
    !trimmed.startsWith('blob:') &&
    !trimmed.startsWith('data:image/')
  ) {
    return false;
  }
  return true;
};
interface UseProfileViewDataProps {
  userId?: string | null;
}

export const useProfileViewData = ({ userId }: UseProfileViewDataProps) => {
  const navigate = useNavigate();
  const { user: currentUser, refreshUserProfile, updateUser } = useAuth();
  const toast = useToast();
  const { language } = useLanguage();
  const isEn = language === 'en';
  const { confirm } = useConfirm();

  const isOwnProfileInitial = !userId || userId === 'me' || Boolean(
    currentUser && (
      String(userId).toLowerCase() === String(currentUser.id).toLowerCase() ||
      String(userId).toLowerCase() === String((currentUser as any).profileId || '').toLowerCase()
    )
  );

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [friends, setFriends] = useState<any[]>([]);
  const [myFriends, setMyFriends] = useState<any[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<{
    isFriend: boolean;
    isFollowing: boolean;
    isFollowedBy: boolean;
    hasPendingSent: boolean;
    hasPendingReceived: boolean;
    pendingRequestId: string | null;
    isBlockedByMe?: boolean;
    isBlockedByTarget?: boolean;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'posts' | 'about' | 'friends' | 'photos'>('posts');
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioInput, setBioInput] = useState('');
  const [coverError, setCoverError] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [userMediaPhotos, setUserMediaPhotos] = useState<string[]>([]);
  const [friendRequested, setFriendRequested] = useState(false);
  const [selectedHobbies, setSelectedHobbies] = useState<string[]>([
    '🎧 Nghe nhạc',
    '✈️ Du lịch',
    '💻 Lập trình',
  ]);

  const isOwnProfileByData = Boolean(
    currentUser && profile && (
      (profile.userId && String(currentUser.id).toLowerCase() === String(profile.userId).toLowerCase()) ||
      (profile.id && String(currentUser.id).toLowerCase() === String(profile.id).toLowerCase()) ||
      (currentUser.email && profile.email && currentUser.email.toLowerCase() === profile.email.toLowerCase()) ||
      (currentUser.fullName && (
        `${profile.lastName || ''} ${profile.firstName || ''}`.trim().toLowerCase() === currentUser.fullName.trim().toLowerCase() ||
        (profile.fullName && profile.fullName.trim().toLowerCase() === currentUser.fullName.trim().toLowerCase())
      ))
    )
  );

  const isOwnProfile = isOwnProfileInitial || isOwnProfileByData;
  const targetUserId = isOwnProfile ? (currentUser?.id || 'me') : userId;

  useEffect(() => {
    try {
      const uId = currentUser?.id || 'default';
      const saved = localStorage.getItem(`user_hobbies_${uId}`);
      if (saved) {
        setSelectedHobbies(JSON.parse(saved));
      }
    } catch {}
  }, [currentUser?.id]);

  useEffect(() => {
    let isMounted = true;
    const loadProfileData = async () => {
      setLoading(true);
      setFriendRequested(false);
      setConnectionStatus(null);
      setProfile(null);
      try {
        let userProf: any = null;
        if (isOwnProfileInitial) {
          userProf = await userService.getMyProfile();
        } else if (userId) {
          try {
            userProf = await userService.getUserProfile(userId);
          } catch (e) {
            if (currentUser && (
              String(userId).toLowerCase() === String(currentUser.id).toLowerCase() ||
              String(userId).toLowerCase() === String((currentUser as any).profileId || '').toLowerCase()
            )) {
              userProf = await userService.getMyProfile();
            }
          }
        }

        if (isMounted && userProf) {
          setProfile(userProf);
          setBioInput(userProf.bio || '');
          setCoverError(false);
        }

        const postOwnerId = userProf?.userId || userProf?.id || (isOwnProfileInitial ? currentUser?.id : userId);
        if (postOwnerId && postOwnerId !== 'me') {
          const userPosts = await postService.getUserPosts(postOwnerId);
          if (isMounted) setPosts(userPosts);
        } else if (currentUser?.id) {
          const userPosts = await postService.getUserPosts(currentUser.id);
          if (isMounted) setPosts(userPosts);
        }

        try {
          const mf = await userService.getFriends();
          if (isMounted) setMyFriends(Array.isArray(mf) ? mf : []);
        } catch {}

        if (!isOwnProfileInitial && postOwnerId && postOwnerId !== 'me') {
          try {
            const st = await userService.getConnectionStatus(postOwnerId);
            if (isMounted && st) setConnectionStatus(st);
          } catch {}
        }

        try {
          const fList = isOwnProfileInitial
            ? await userService.getFriends()
            : await userService.getUserFriends(postOwnerId);
          if (isMounted) setFriends(Array.isArray(fList) ? fList : []);
        } catch {}

        try {
          const gallery = await mediaService.getUserMediaGallery(postOwnerId || 'me', 0, 50);
          if (isMounted && gallery && Array.isArray(gallery.content)) {
            const galleryPhotos = gallery.content
              .filter((m) => m && m.fileUrl && isImageUrl(m.fileUrl, m.mediaType))
              .map((m) => m.fileUrl);
            setUserMediaPhotos(galleryPhotos);
          }
        } catch {}
      } catch (e) {
        console.error('Error loading profile:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadProfileData();

    const handleRealtimeFriendUpdate = () => {
      userService.getFriends().then((mf) => {
        if (isMounted) setMyFriends(Array.isArray(mf) ? mf : []);
      }).catch(() => {});

      const postOwnerId = profile?.userId || profile?.id || (!isOwnProfileInitial ? userId : currentUser?.id);
      if (isOwnProfileInitial) {
        userService.getFriends().then((fList) => {
          if (isMounted) setFriends(Array.isArray(fList) ? fList : []);
        }).catch(() => {});
      } else if (postOwnerId && postOwnerId !== 'me') {
        userService.getUserFriends(postOwnerId).then((fList) => {
          if (isMounted) setFriends(Array.isArray(fList) ? fList : []);
        }).catch(() => {});
        userService.getConnectionStatus(postOwnerId).then((st) => {
          if (isMounted && st) setConnectionStatus(st);
        }).catch(() => {});
      }
    };

    window.addEventListener('friend_status_updated', handleRealtimeFriendUpdate);

    return () => {
      isMounted = false;
      window.removeEventListener('friend_status_updated', handleRealtimeFriendUpdate);
    };
  }, [userId, isOwnProfileInitial, currentUser?.id]);

  const [selectedCropFile, setSelectedCropFile] = useState<File | null>(null);
  const [cropMode, setCropMode] = useState<'avatar' | 'cover' | null>(null);

  const handleAvatarFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedCropFile(file);
    setCropMode('avatar');
    if (e.target) e.target.value = '';
  };

  const handleCoverFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedCropFile(file);
    setCropMode('cover');
    if (e.target) e.target.value = '';
  };

  // Đóng cropper ngay; ảnh được tải lên ở nền (không chặn giao diện)
  const handleCropComplete = (croppedFile: File) => {
    const mode = cropMode;
    setSelectedCropFile(null);
    setCropMode(null);
    if (mode === 'avatar') void performAvatarUpload(croppedFile);
    else if (mode === 'cover') void performCoverUpload(croppedFile);
  };

  const handleCropClose = () => {
    setSelectedCropFile(null);
    setCropMode(null);
  };

  const performAvatarUpload = async (file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const prevAvatar = profile?.avatarUrl;
    // Hiện ngay ảnh xem trước, upload chạy nền
    setProfile((prev: any) => ({ ...(prev || {}), avatarUrl: previewUrl }));
    toast.showInfo((isEn ? 'Uploading profile picture...' : 'Đang tải ảnh đại diện lên...'));
    try {
      const uploaded = await mediaService.uploadMedia(file, 'avatars');
      const newAvatarUrl = uploaded.fileUrl || (uploaded as any);

      let updated: any = null;
      try {
        updated = await userService.updateAvatar(newAvatarUrl);
      } catch (e) {
        console.warn('updateAvatar failed, falling back to updateMyProfile:', e);
        try {
          updated = await userService.updateMyProfile({ avatarUrl: newAvatarUrl });
        } catch {}
      }

      const finalAvatarUrl = updated?.avatarUrl || newAvatarUrl;
      await preloadImage(finalAvatarUrl);
      setProfile((prev: any) => ({
        ...(prev || {}),
        ...(updated || {}),
        avatarUrl: finalAvatarUrl,
      }));
      setUserMediaPhotos((prev) => [finalAvatarUrl, ...prev.filter((u) => u !== finalAvatarUrl)]);

      if (updateUser) {
        updateUser({ avatar: finalAvatarUrl });
      }
      if (refreshUserProfile) refreshUserProfile();

      window.dispatchEvent(new CustomEvent('user_avatar_changed', { detail: { avatarUrl: finalAvatarUrl } }));
      toast.showSuccess((isEn ? 'Profile picture updated!' : 'Cập nhật ảnh đại diện thành công!'));
    } catch (err: any) {
      setProfile((prev: any) => ({ ...(prev || {}), avatarUrl: prevAvatar }));
      toast.showError((isEn ? 'Failed to upload profile picture: ' : 'Tải ảnh đại diện thất bại: ') + (err.response?.data?.message || err.message));
    } finally {
      URL.revokeObjectURL(previewUrl);
    }
  };

  const performCoverUpload = async (file: File) => {
    const previewUrl = URL.createObjectURL(file);
    const prevCover = profile?.coverUrl;
    setCoverError(false);
    setProfile((prev: any) => ({ ...(prev || {}), coverUrl: previewUrl }));
    toast.showInfo((isEn ? 'Uploading cover photo...' : 'Đang tải ảnh bìa lên...'));
    try {
      const uploaded = await mediaService.uploadMedia(file, 'covers');
      const newCoverUrl = uploaded.fileUrl || (uploaded as any);

      let updated: any = null;
      try {
        updated = await userService.updateCover(newCoverUrl);
      } catch (e) {
        console.warn('updateCover failed, falling back to updateMyProfile:', e);
        try {
          updated = await userService.updateMyProfile({ coverUrl: newCoverUrl });
        } catch {}
      }

      const finalCoverUrl = updated?.coverUrl || newCoverUrl;
      await preloadImage(finalCoverUrl);
      setProfile((prev: any) => ({
        ...(prev || {}),
        ...(updated || {}),
        coverUrl: finalCoverUrl,
      }));
      setUserMediaPhotos((prev) => [finalCoverUrl, ...prev.filter((u) => u !== finalCoverUrl)]);
      setCoverError(false);

      if (updateUser) {
        updateUser({ coverUrl: finalCoverUrl } as any);
      }
      if (refreshUserProfile) refreshUserProfile();
      toast.showSuccess((isEn ? 'Cover photo updated!' : 'Cập nhật ảnh bìa thành công!'));
    } catch (err: any) {
      setProfile((prev: any) => ({ ...(prev || {}), coverUrl: prevCover }));
      toast.showError((isEn ? 'Failed to upload cover photo: ' : 'Tải ảnh bìa thất bại: ') + (err.response?.data?.message || err.message));
    } finally {
      URL.revokeObjectURL(previewUrl);
    }
  };

  const handleSaveBio = async () => {
    try {
      await userService.updateMyProfile({
        firstName: profile?.firstName || '',
        lastName: profile?.lastName || '',
        bio: bioInput.trim(),
      });
      setProfile((prev) => (prev ? { ...prev, bio: bioInput.trim() } : prev));
      setIsEditingBio(false);
      if (updateUser) updateUser({ bio: bioInput.trim() });
      if (refreshUserProfile) refreshUserProfile();
      toast.showSuccess((isEn ? 'Bio updated' : 'Đã cập nhật tiểu sử thành công'));
    } catch (err) {
      toast.showError((isEn ? 'Could not save bio' : 'Không thể lưu tiểu sử'));
    }
  };

  useEffect(() => {
    const handleGlobalPostCreated = (e: any) => {
      const newPost = e.detail;
      if (newPost && newPost.id && isOwnProfile) {
        setPosts((prev) => {
          if (prev.some((p) => p.id === newPost.id)) return prev;
          return [newPost, ...prev];
        });
      }
    };

    const handleOptimisticSettled = (e: any) => {
      const { tempId, realPost } = e.detail || {};
      if (!tempId || !realPost) return;
      if (isOwnProfile) {
        setPosts((prev) => {
          if (prev.some((p) => p.id === realPost.id)) {
            return prev.filter((p) => p.id !== tempId);
          }
          return prev.map((p) => (p.id === tempId ? realPost : p));
        });
      }
    };

    const handleOptimisticFailed = (e: any) => {
      const { tempId } = e.detail || {};
      if (!tempId) return;
      setPosts((prev) => prev.filter((p) => p.id !== tempId));
    };

    window.addEventListener('feed_post_created', handleGlobalPostCreated);
    window.addEventListener('optimistic_post_settled', handleOptimisticSettled);
    window.addEventListener('optimistic_post_failed', handleOptimisticFailed);
    return () => {
      window.removeEventListener('feed_post_created', handleGlobalPostCreated);
      window.removeEventListener('optimistic_post_settled', handleOptimisticSettled);
      window.removeEventListener('optimistic_post_failed', handleOptimisticFailed);
    };
  }, [isOwnProfile]);

  const handlePostCreated = (newPost: Post) => {
    setPosts((prev) => {
      if (prev.some((p) => p.id === newPost.id)) return prev;
      return [newPost, ...prev];
    });
  };

  const handlePostDeleted = (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  };

  const handleAddFriendProfile = async () => {
    if (isOwnProfile || !targetUserId || targetUserId === 'me' || targetUserId === currentUser?.id || (profile?.userId && profile.userId === currentUser?.id)) {
      toast.showInfo((isEn ? 'This is your own profile!' : 'Đây là trang cá nhân của bạn!'));
      return;
    }
    if (connectionStatus?.isBlockedByMe) {
      toast.showInfo((isEn ? 'You have blocked this user. Unblock them before sending a friend request.' : 'Bạn đang chặn người dùng này. Vui lòng bỏ chặn trước khi gửi lời mời kết bạn.'));
      return;
    }
    if (connectionStatus?.isBlockedByTarget) {
      toast.showError((isEn ? 'Cannot send a friend request to this user.' : 'Không thể gửi lời mời kết bạn đến người dùng này.'));
      return;
    }
    try {
      const resolvedTarget = profile?.userId || profile?.id || targetUserId;
      await userService.sendFriendRequest(resolvedTarget);
      setFriendRequested(true);
      setConnectionStatus((prev: any) => ({ ...prev, hasPendingSent: true, isFriend: false }));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
      toast.showSuccess((isEn ? 'Friend request sent!' : 'Đã gửi lời mời kết bạn thành công!'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || e.message || (isEn ? 'Could not send friend request' : 'Không thể gửi lời mời kết bạn'));
    }
  };

  const handleBlockUser = async () => {
    const resolvedTarget = profile?.userId || profile?.id || targetUserId;
    if (!resolvedTarget) return;
    try {
      await userService.blockUser(resolvedTarget);
      setConnectionStatus((prev: any) => ({ ...prev, isBlockedByMe: true, isFriend: false, hasPendingSent: false, hasPendingReceived: false }));
      toast.showSuccess((isEn ? 'User blocked.' : 'Đã chặn người dùng này thành công.'));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || (isEn ? 'Could not block user' : 'Không thể chặn người dùng'));
    }
  };

  const handleUnblockUser = async () => {
    const resolvedTarget = profile?.userId || profile?.id || targetUserId;
    if (!resolvedTarget) return;
    try {
      await userService.unblockUser(resolvedTarget);
      setConnectionStatus((prev: any) => ({ ...prev, isBlockedByMe: false }));
      toast.showSuccess((isEn ? 'User unblocked.' : 'Đã bỏ chặn người dùng này thành công.'));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || (isEn ? 'Could not unblock' : 'Không thể bỏ chặn'));
    }
  };

  const handleCancelSentRequest = async () => {
    try {
      const resolvedTarget = profile?.userId || profile?.id || targetUserId;
      await userService.unfriend(resolvedTarget);
      setFriendRequested(false);
      setConnectionStatus((prev: any) => ({
        ...prev,
        hasPendingSent: false,
        isFriend: false,
      }));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
      toast.showSuccess((isEn ? 'Friend request withdrawn.' : 'Đã thu hồi lời mời kết bạn thành công.'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || e.message || (isEn ? 'Could not withdraw the request' : 'Không thể thu hồi lời mời'));
    }
  };

  const handleAcceptFriendRequest = async () => {
    try {
      const reqId = connectionStatus?.pendingRequestId;
      const resolvedTarget = profile?.userId || profile?.id || targetUserId;
      if (reqId) {
        await userService.acceptFriendRequest(reqId);
      } else {
        await userService.acceptFriendRequest(resolvedTarget);
      }
      setConnectionStatus((prev: any) => ({ ...prev, isFriend: true, hasPendingReceived: false }));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
      toast.showSuccess((isEn ? 'Friend request accepted!' : 'Đã chấp nhận lời mời kết bạn!'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || e.message || (isEn ? 'Could not accept the request' : 'Không thể chấp nhận kết bạn'));
    }
  };

  const handleRejectFriendRequest = async () => {
    try {
      const reqId = connectionStatus?.pendingRequestId;
      const resolvedTarget = profile?.userId || profile?.id || targetUserId;
      if (reqId) {
        await userService.rejectFriendRequest(reqId);
      } else {
        await userService.rejectFriendRequest(resolvedTarget);
      }
      setConnectionStatus((prev: any) => ({ ...prev, hasPendingReceived: false }));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
      toast.showInfo((isEn ? 'Friend request declined.' : 'Đã từ chối lời mời kết bạn.'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || e.message || (isEn ? 'Could not decline' : 'Không thể từ chối'));
    }
  };

  const handleUnfriendProfile = async () => {
    const fullNameStr = profile
      ? `${profile.lastName || ''} ${profile.firstName || ''}`.trim() || profile.fullName || 'người dùng này'
      : 'người dùng này';
    const ok = await confirm({
      title: 'Hủy kết bạn',
      message: `Bạn có chắc muốn hủy kết bạn với ${fullNameStr}?`,
      confirmText: 'Hủy kết bạn',
      cancelText: 'Hủy bỏ',
      type: 'danger',
    });
    if (!ok) return;
    try {
      const resolvedTarget = profile?.userId || profile?.id || targetUserId;
      await userService.unfriend(resolvedTarget);
      setFriends((prev) => prev.filter((f) => f.userId !== resolvedTarget && f.id !== resolvedTarget));
      setMyFriends((prev) => prev.filter((f) => f.userId !== resolvedTarget && f.id !== resolvedTarget));
      setFriendRequested(false);
      setConnectionStatus((prev: any) => ({ ...prev, isFriend: false, hasPendingSent: false, hasPendingReceived: false }));
      window.dispatchEvent(new CustomEvent('friend_status_updated'));
      toast.showSuccess((isEn ? 'Unfriended.' : 'Đã hủy kết bạn thành công.'));
    } catch (e: any) {
      toast.showError(e.response?.data?.message || e.message || (isEn ? 'Could not unfriend' : 'Không thể hủy kết bạn'));
    }
  };

  // Store chung với thông báo: bạn bè và lời mời đang chờ mình
  const friendStore = useSelector((state: RootState) => state.friend);
  const profileIds = [profile?.userId, profile?.id, targetUserId, userId].filter(Boolean).map((id) => String(id).toLowerCase());
  const isStoreFriend = profileIds.some((id) => friendStore.friendIds.includes(id));
  const hasStoreRequest = friendStore.pendingRequests.some((r) => profileIds.includes(r.requesterId.toLowerCase()));

  // Vừa bấm chấp nhận ở thông báo/danh sách nhưng server chưa xong: coi là bạn bè ngay
  const isOptimisticFriend = [profile?.userId, profile?.id, targetUserId, userId].some(
    (id) => id && optimisticFriendIds.has(String(id).toLowerCase())
  );

  const isFriend = Boolean(
    isOptimisticFriend ||
    isStoreFriend ||
    connectionStatus?.isFriend ||
    (profile && myFriends.some((f: any) => {
      const fId = String(f.userId || f.id || '').toLowerCase();
      const pUserId = String(profile.userId || '').toLowerCase();
      const pId = String(profile.id || '').toLowerCase();
      const tId = String(targetUserId || '').toLowerCase();
      return fId && (fId === pUserId || fId === pId || fId === tId);
    })) ||
    (currentUser && friends.some((f: any) => {
      const fId = String(f.userId || f.id || '').toLowerCase();
      const myId = String(currentUser.id || '').toLowerCase();
      return fId && fId === myId;
    }))
  );

  const hasPendingSent = !isOptimisticFriend && Boolean(connectionStatus?.hasPendingSent || friendRequested);
  const hasPendingReceived = !isOptimisticFriend && !isStoreFriend &&
    (friendStore.loaded ? hasStoreRequest : Boolean(connectionStatus?.hasPendingReceived));

  // Chỉ mượn tên người đang đăng nhập khi đây là trang của chính họ.
  // Với trang người khác, chưa tải xong thì để trống (header hiện khung chờ) thay vì hiện nhầm tên mình.
  const ownFallbackName = isOwnProfile ? currentUser?.fullName || '' : '';
  const fullName = profile
    ? `${profile.lastName || ''} ${profile.firstName || ''}`.trim() || profile.fullName || ownFallbackName || 'Người dùng'
    : ownFallbackName;

  // Never use the viewer's avatar as a fallback on somebody else's profile.
  // That made profiles without an avatar appear to own the current user's photo.
  const avatarUrl = profile?.avatarUrl || (profile as any)?.avatar || (isOwnProfile ? currentUser?.avatar : '') || '';
  const coverUrl =
    profile?.coverUrl ||
    (profile as any)?.cover ||
    (profile as any)?.coverPhoto ||
    (profile as any)?.coverImage ||
    (isOwnProfile ? (currentUser as any)?.coverUrl || (currentUser as any)?.cover : '') ||
    '';

  useEffect(() => {
    setCoverError(false);
  }, [coverUrl]);

  const allPostPhotos: string[] = [];
  const addedSet = new Set<string>();

  const addPhoto = (url?: string) => {
    if (url && typeof url === 'string') {
      const trimmed = url.trim();
      if (trimmed.length > 0 && isImageUrl(trimmed) && !addedSet.has(trimmed)) {
        addedSet.add(trimmed);
        allPostPhotos.push(trimmed);
      }
    }
  };

  if (coverUrl && isImageUrl(coverUrl)) addPhoto(coverUrl);
  if (avatarUrl && isImageUrl(avatarUrl)) addPhoto(avatarUrl);
  userMediaPhotos.forEach((url) => addPhoto(url));
  posts.forEach((p) => {
    // Exclude live stream posts from photo galleries
    if (isLivePost(p)) return;

    if (p.mediaList && p.mediaList.length > 0) {
      p.mediaList.forEach((m) => {
        if (m.fileUrl && isImageUrl(m.fileUrl, m.mediaType)) {
          addPhoto(m.fileUrl);
        }
      });
    } else if (p.mediaUrls && p.mediaUrls.length > 0) {
      p.mediaUrls.forEach((m) => {
        if (isImageUrl(m)) {
          addPhoto(m);
        }
      });
    }
  });

  return {
    navigate,
    currentUser,
    profile,
    setProfile,
    posts,
    friends,
    myFriends,
    connectionStatus,
    loading,
    activeTab,
    setActiveTab,
    isEditingBio,
    setIsEditingBio,
    bioInput,
    setBioInput,
    coverError,
    setCoverError,
    showEditModal,
    setShowEditModal,
    selectedHobbies,
    isOwnProfile,
    targetUserId,
    isFriend,
    hasPendingSent,
    hasPendingReceived,
    fullName,
    avatarUrl,
    coverUrl,
    allPostPhotos,
    selectedCropFile,
    cropMode,
    handleCropComplete,
    handleCropClose,
    handleAvatarFileSelect,
    handleCoverFileSelect,
    handleSaveBio,
    handlePostCreated,
    handlePostDeleted,
    handleAddFriendProfile,
    handleCancelSentRequest,
    handleAcceptFriendRequest,
    handleRejectFriendRequest,
    handleUnfriendProfile,
    isBlockedByMe: Boolean(connectionStatus?.isBlockedByMe),
    isBlockedByTarget: Boolean(connectionStatus?.isBlockedByTarget),
    handleBlockUser,
    handleUnblockUser,
  };
};
