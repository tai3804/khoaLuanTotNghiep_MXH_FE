import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useToast } from '../../../context/ToastContext';
import { useLiveStream } from '../../../context/LiveStreamContext';
import { useSystemConfig } from '../../../context/SystemConfigContext';
import { Post } from '../../../types';
import { postService } from '../../../services/api';
import { mediaService } from '../../../services/mediaService';
import { TaggedFriend } from './tag-friends';

interface UseCreatePostProps {
  onPostCreated: (newPost: Post) => void;
  groupId?: string;
}

/** Một ảnh/video người dùng đã chọn từ máy, đang chờ đăng. */
export interface PendingPostMedia {
  id: string;
  file: File;
  type: 'image' | 'video';
  /** Địa chỉ blob để xem trước ngay, không cần tải lên trước. */
  previewUrl: string;
}

/** Số ảnh/video tối đa trong một bài viết. */
export const MAX_POST_MEDIA = 10;
/** Tổng dung lượng tối đa của một lần đăng (máy chủ giới hạn 160MB cho cả yêu cầu, chừa lề cho phần còn lại). */
const MAX_POST_MEDIA_TOTAL_BYTES = 150 * 1024 * 1024;

const isVideoFile = (file: File) => file.type.startsWith('video/') || /\.(mp4|webm|ogg|mov|m4v|mkv)$/i.test(file.name);
const isVideoUrl = (url: string) => /\.(mp4|webm|ogg|mov|m4v|mkv)(\?.*)?$/i.test(url);

export const useCreatePost = ({ onPostCreated, groupId }: UseCreatePostProps) => {
  const { user, isAuthenticated, openLoginModal } = useAuth();
  const { maxUploadSizeMb } = useSystemConfig();
  const { t } = useLanguage();
  const toast = useToast();
  const { startBroadcast } = useLiveStream();
  const navigate = useNavigate();

  const [isOpenModal, setIsOpenModal] = useState(false);
  const [isLiveModalOpen, setIsLiveModalOpen] = useState(false);
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [mediaItems, setMediaItems] = useState<PendingPostMedia[]>([]);
  const mediaItemsRef = useRef<PendingPostMedia[]>([]);
  mediaItemsRef.current = mediaItems;
  const [taggedFriends, setTaggedFriends] = useState<TaggedFriend[]>([]);
  const [showTagFriendsModal, setShowTagFriendsModal] = useState(false);
  const [privacy, setPrivacy] = useState<'public' | 'friends' | 'private'>(() => {
    const saved = localStorage.getItem('default_post_privacy');
    if (saved === 'FRIENDS') return 'friends';
    if (saved === 'PRIVATE') return 'private';
    return 'public';
  });

  useEffect(() => {
    const handlePrivacyChange = (e: any) => {
      const val = e.detail;
      if (val === 'FRIENDS') setPrivacy('friends');
      else if (val === 'PRIVATE') setPrivacy('private');
      else setPrivacy('public');
    };
    window.addEventListener('default_post_privacy_changed', handlePrivacyChange);
    return () => window.removeEventListener('default_post_privacy_changed', handlePrivacyChange);
  }, []);

  // Rời khỏi trang mà chưa đăng: giải phóng các địa chỉ xem trước còn giữ
  useEffect(() => {
    return () => {
      mediaItemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const [showImageInput, setShowImageInput] = useState(false);
  const [showPoll, setShowPoll] = useState(false);
  const [pollDraft, setPollDraft] = useState<{
    question: string;
    options: string[];
    multipleChoice: boolean;
  }>({
    question: '',
    options: ['', ''],
    multipleChoice: false,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [scheduledPublishAt, setScheduledPublishAt] = useState<string | undefined>(undefined);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const userFirstName = user?.fullName
    ? user.fullName.trim().split(' ').pop() || 'bạn'
    : user?.username || 'bạn';

  const handleOpen = () => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    setIsOpenModal(true);
  };

  const handleOpenLive = () => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    setIsLiveModalOpen(true);
  };

  const handleOpenFilePicker = () => {
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    setIsOpenModal(true);
    setTimeout(() => {
      fileInputRef.current?.click();
    }, 150);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const picked = Array.from(input.files || []);
    // Xoá giá trị ô chọn tệp để chọn lại đúng tệp vừa gỡ vẫn kích hoạt sự kiện
    input.value = '';
    if (picked.length === 0) return;

    // Cùng giới hạn với máy chủ: "Dung lượng tệp tải lên tối đa" do quản trị viên đặt, áp dụng cho mọi tệp (cả video)
    const maxAllowedMb = maxUploadSizeMb || 25;
    const maxSizeBytes = maxAllowedMb * 1024 * 1024;

    const accepted: PendingPostMedia[] = [];
    let oversized: File | null = null;
    let oversizedCount = 0;
    let overLimitCount = 0;
    let totalBytes = mediaItems.reduce((sum, item) => sum + item.file.size, 0);
    let totalExceeded = false;

    for (const file of picked) {
      if (file.size > maxSizeBytes) {
        oversized = oversized || file;
        oversizedCount++;
        continue;
      }
      if (mediaItems.length + accepted.length >= MAX_POST_MEDIA) {
        overLimitCount++;
        continue;
      }
      if (totalBytes + file.size > MAX_POST_MEDIA_TOTAL_BYTES) {
        totalExceeded = true;
        continue;
      }
      totalBytes += file.size;
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        type: isVideoFile(file) ? 'video' : 'image',
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (oversized) {
      const isVid = isVideoFile(oversized);
      toast.showError(
        `Dung lượng ${isVid ? 'video' : 'tệp'} "${oversized.name}" (${(oversized.size / (1024 * 1024)).toFixed(1)}MB) vượt quá giới hạn cho phép của hệ thống (${maxAllowedMb}MB)` +
          `${oversizedCount > 1 ? ` — ${oversizedCount} tệp bị bỏ qua` : ''}. Vui lòng chọn tệp nhỏ hơn!`
      );
    }
    if (overLimitCount > 0) {
      toast.showWarning(`Mỗi bài viết tối đa ${MAX_POST_MEDIA} ảnh/video, đã bỏ qua ${overLimitCount} tệp.`);
    }
    if (totalExceeded) {
      toast.showWarning('Tổng dung lượng ảnh/video của bài viết quá lớn, một số tệp đã bị bỏ qua. Hãy đăng thành nhiều bài.');
    }

    if (accepted.length > 0) {
      setImageUrl('');
      setShowImageInput(false);
      setMediaItems((prev) => [...prev, ...accepted]);
    }
  };

  const handleRemoveMedia = useCallback((id: string) => {
    setMediaItems((prev) => {
      const removed = prev.find((item) => item.id === id);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  const handleClearFile = () => {
    mediaItems.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setMediaItems([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleStartLiveStream = async (liveTitle: string, liveDescription: string, stream?: MediaStream | null) => {
    const postPrivacy =
      privacy === 'friends' ? 'FRIENDS' : privacy === 'private' ? 'PRIVATE' : 'PUBLIC';

    if (stream) {
      setIsLiveModalOpen(false);
      setIsOpenModal(false);
      const createdLivePost = await startBroadcast(liveTitle, liveDescription, stream, postPrivacy, onPostCreated);
      if (createdLivePost && createdLivePost.id) {
        navigate('/live/' + createdLivePost.id);
      }
    } else {
      const liveContent = `🔴 [ĐANG PHÁT TRỰC TIẾP] ${liveTitle}${liveDescription ? `\n\n${liveDescription}` : ''}`;
      const createdPost = await postService.createPost(liveContent, postPrivacy, []);
      createdPost.isLive = true;
      createdPost.liveStatus = 'LIVE';
      onPostCreated(createdPost);
      window.dispatchEvent(new CustomEvent('feed_post_created', { detail: createdPost }));
      setIsLiveModalOpen(false);
      setIsOpenModal(false);
      if (createdPost.id) {
        navigate('/live/' + createdPost.id);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    const hasValidPoll = Boolean(showPoll && pollDraft.question.trim() && pollDraft.options.filter(Boolean).length >= 2);
    if (!content.trim() && !imageUrl.trim() && mediaItems.length === 0 && !hasValidPoll) return;

    const fullContent = content.trim();
    const targetGroupId = groupId;
    const postPrivacy = targetGroupId
      ? 'PUBLIC'
      : (privacy === 'friends' ? 'FRIENDS' : privacy === 'private' ? 'PRIVATE' : 'PUBLIC');

    const itemsToUpload = mediaItems;
    const uploadedUrl = imageUrl.trim();
    const urlIsVideo = Boolean(uploadedUrl) && isVideoUrl(uploadedUrl);
    const onlyVideos = itemsToUpload.length > 0 ? itemsToUpload.every((item) => item.type === 'video') : urlIsVideo;

    // Create unique temporary ID for optimistic UI
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

    // Build optimistic media items for instant preview
    const optimisticMediaList = itemsToUpload.length > 0
      ? itemsToUpload.map((item) => ({ fileUrl: item.previewUrl, mediaType: item.type === 'video' ? 'VIDEO' : 'IMAGE' }))
      : (uploadedUrl ? [{ fileUrl: uploadedUrl, mediaType: urlIsVideo ? 'VIDEO' : 'IMAGE' }] : []);
    const optimisticMediaUrls = optimisticMediaList.map((m) => m.fileUrl);

    const taggedUserIds = Array.from(new Set(taggedFriends.map((f) => f.id || f.userId)));

    const optimisticPoll = hasValidPoll
      ? {
          question: pollDraft.question.trim(),
          options: pollDraft.options.filter(Boolean).map((t, idx) => ({
            id: 'opt_' + (idx + 1),
            text: t.trim(),
            voteCount: 0,
            votePercentage: 0,
          })),
          totalVotes: 0,
          multipleChoice: pollDraft.multipleChoice,
        }
      : undefined;

    const pollPayload = hasValidPoll
      ? {
          question: pollDraft.question.trim(),
          options: pollDraft.options.filter(Boolean).map((t) => t.trim()),
          multipleChoice: pollDraft.multipleChoice,
        }
      : undefined;

    // Build temporary optimistic post object
    const optimisticPost: Post = {
      id: tempId,
      userId: user?.id || (user as any)?.userId || 'me',
      authorName: user?.fullName || user?.username || 'Bạn',
      authorAvatar: user?.avatar || '',
      content: fullContent,
      mediaUrls: optimisticMediaUrls,
      mediaList: optimisticMediaList,
      createdAt: 'Vừa xong',
      createdAtRaw: new Date().toISOString(),
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      isLiked: false,
      isSaved: false,
      privacy: postPrivacy,
      groupId: targetGroupId,
      isOptimistic: true,
      taggedUserIds,
      poll: optimisticPoll,
    };

    // 1. Instantly display in feed
    onPostCreated(optimisticPost);
    window.dispatchEvent(new CustomEvent('feed_post_created', { detail: optimisticPost }));

    // 2. Immediately close modal and reset form
    setContent('');
    setImageUrl('');
    // Địa chỉ xem trước (blob) vẫn được bài đăng tạm dùng, chỉ thu hồi sau khi bài thật thay thế
    setMediaItems([]);
    setShowImageInput(false);
    setShowPoll(false);
    setPollDraft({ question: '', options: ['', ''], multipleChoice: false });
    setTaggedFriends([]);
    setShowTagFriendsModal(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setIsOpenModal(false);
    setIsSubmitting(false);

    // 3. Perform file upload and database persistence in the background
    (async () => {
      try {
        let mediaUrls: string[] = [];
        if (itemsToUpload.length > 0) {
          try {
            // Một yêu cầu cho tất cả tệp (nhiều yêu cầu song song dễ vướng giới hạn tần suất của cổng API)
            const uploaded = itemsToUpload.length === 1
              ? [await mediaService.uploadMedia(itemsToUpload[0].file, 'posts')]
              : await mediaService.uploadMultipleMedia(itemsToUpload.map((item) => item.file), 'posts');
            const urls = uploaded.map((item) => item?.fileUrl).filter((url): url is string => Boolean(url));
            // Thiếu tệp nào thì không dùng kết quả một phần: để máy chủ bài viết tự tải lên toàn bộ
            if (urls.length === itemsToUpload.length) {
              mediaUrls = urls;
            }
          } catch (uploadErr) {
            console.warn('Failed to upload files to media service, attempting direct multipart fallback:', uploadErr);
          }
        } else if (uploadedUrl) {
          mediaUrls = [uploadedUrl];
        }

        const files: File[] = (itemsToUpload.length > 0 && mediaUrls.length === 0) ? itemsToUpload.map((item) => item.file) : [];
        const createdPost = await postService.createPost(
          fullContent,
          postPrivacy,
          files,
          mediaUrls,
          targetGroupId,
          taggedUserIds,
          scheduledPublishAt,
          pollPayload
        );
        setScheduledPublishAt(undefined);

        if ((!createdPost.mediaUrls || createdPost.mediaUrls.length === 0) && mediaUrls.length > 0) {
          createdPost.mediaUrls = mediaUrls;
          createdPost.mediaList = mediaUrls.map((url, index) => ({
            fileUrl: url,
            mediaType: (itemsToUpload.length > 0 ? itemsToUpload[index]?.type === 'video' : urlIsVideo) ? 'VIDEO' : 'IMAGE',
          }));
        }

        if (!createdPost.authorName || createdPost.authorName === 'Thành viên KLTN') {
          createdPost.authorName = user?.fullName || user?.username || 'Bạn';
        }
        if (!createdPost.authorAvatar && user?.avatar) {
          createdPost.authorAvatar = user.avatar;
        }

        // Notify all views to seamlessly swap the temp post with the real persisted post
        window.dispatchEvent(
          new CustomEvent('optimistic_post_settled', {
            detail: { tempId, realPost: createdPost },
          })
        );

        itemsToUpload.forEach((item) => URL.revokeObjectURL(item.previewUrl));

        toast.showSuccess(onlyVideos ? 'Đã đăng video thành công!' : 'Đã đăng bài viết mới thành công!');
      } catch (err: any) {
        console.error('Failed to create post in background:', err);
        window.dispatchEvent(
          new CustomEvent('optimistic_post_failed', {
            detail: { tempId },
          })
        );
        itemsToUpload.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        const errorMsg = err?.response?.data?.message || err?.message || 'Không thể đăng bài viết. Vui lòng thử lại sau.';
        toast.showError(errorMsg);
      }
    })();
  };

  return {
    user,
    isAuthenticated,
    t,
    userFirstName,
    isOpenModal,
    setIsOpenModal,
    isLiveModalOpen,
    setIsLiveModalOpen,
    content,
    setContent,
    imageUrl,
    setImageUrl,
    mediaItems,
    handleRemoveMedia,
    taggedFriends,
    setTaggedFriends,
    showTagFriendsModal,
    setShowTagFriendsModal,
    privacy,
    setPrivacy,
    showImageInput,
    setShowImageInput,
    isSubmitting,
    scheduledPublishAt,
    setScheduledPublishAt,
    fileInputRef,
    handleOpen,
    handleOpenLive,
    handleOpenFilePicker,
    handleFileChange,
    handleClearFile,
    handleStartLiveStream,
    handleSubmit,
    showPoll,
    setShowPoll,
    pollDraft,
    setPollDraft,
  };
};
