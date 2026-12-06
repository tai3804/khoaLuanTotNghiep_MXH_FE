import React, { useState } from 'react';
import { Calendar, Clock, Send, Trash2, Loader2, Image, FileText } from 'lucide-react';
import { Post } from '../../../../types';
import { useConfirm } from '../../../../context/ConfirmContext';
import { useLanguage } from '../../../../context/LanguageContext';

interface ScheduledPostItemProps {
  post: Post;
  onPublishNow: (postId: string) => Promise<void>;
  onDelete: (postId: string) => Promise<void>;
}

export const ScheduledPostItem: React.FC<ScheduledPostItemProps> = ({
  post,
  onPublishNow,
  onDelete,
}) => {
  const { confirm } = useConfirm();
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const formatScheduledTime = (timeStr?: string) => {
    if (!timeStr) return isEn ? 'Scheduled' : 'Đang lên lịch';
    try {
      const date = new Date(timeStr);
      return date.toLocaleString(isEn ? 'en-US' : 'vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return timeStr;
    }
  };

  const calculateCountdown = (timeStr?: string) => {
    if (!timeStr) return '';
    try {
      const target = new Date(timeStr).getTime();
      const now = Date.now();
      const diffMinutes = Math.floor((target - now) / 60000);
      if (diffMinutes <= 0) return isEn ? 'Publishing soon' : 'Sắp được đăng';
      if (diffMinutes < 60) return isEn ? `${diffMinutes} min left` : `Còn ${diffMinutes} phút nữa`;
      const diffHours = Math.floor(diffMinutes / 60);
      const remainingMins = diffMinutes % 60;
      if (diffHours < 24) return isEn ? `${diffHours}h ${remainingMins}m left` : `Còn ${diffHours}h ${remainingMins}p`;
      const diffDays = Math.floor(diffHours / 24);
      return isEn ? `${diffDays} days left` : `Còn ${diffDays} ngày nữa`;
    } catch {
      return '';
    }
  };

  const handlePublishNow = async () => {
    if (publishing) return;
    try {
      setPublishing(true);
      await onPublishNow(post.id);
    } finally {
      setPublishing(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    const ok = await confirm({
      title: isEn ? 'Cancel scheduled post' : 'Hủy lịch đăng',
      message: isEn
        ? 'Are you sure you want to cancel the schedule and delete this post?'
        : 'Bạn có chắc muốn hủy lịch đăng và xóa bài viết này không?',
      confirmText: isEn ? 'Delete post' : 'Xóa bài viết',
      cancelText: isEn ? 'Cancel' : 'Hủy bỏ',
      type: 'danger',
    });
    if (!ok) return;
    try {
      setDeleting(true);
      await onDelete(post.id);
    } finally {
      setDeleting(false);
    }
  };

  const hasMedia = (post.mediaUrls && post.mediaUrls.length > 0) || (post.mediaList && post.mediaList.length > 0);
  const thumbnail = post.mediaUrls?.[0] || post.mediaList?.[0]?.fileUrl;

  return (
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-[#242526] border border-gray-200 dark:border-[#393a3b] shadow-xs">
      <div className="flex items-start gap-3.5 min-w-0 flex-1">
        {hasMedia && thumbnail ? (
          <img
            src={thumbnail}
            alt="Thumbnail"
            className="w-16 h-16 rounded-xl object-cover ring-1 ring-gray-200 dark:ring-[#393a3b] shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-xl bg-gray-100 dark:bg-[#3a3b3c] flex items-center justify-center text-gray-400 shrink-0">
            <FileText className="w-6 h-6" />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium text-gray-900 dark:text-[#e4e6eb] line-clamp-2">
            {post.content || (isEn ? 'Post without text' : 'Bài viết không có văn bản')}
          </p>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-gray-700 dark:text-[#e4e6eb] bg-gray-100 dark:bg-[#3a3b3c] px-2 py-0.5 rounded-md">
              <Calendar className="w-3 h-3" />
              {formatScheduledTime(post.scheduledPublishAt)}
            </span>
            <span className="inline-flex items-center gap-1 text-gray-500 dark:text-[#b0b3b8]">
              <Clock className="w-3 h-3" />
              {calculateCountdown(post.scheduledPublishAt)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
        <button
          onClick={handlePublishNow}
          disabled={publishing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#1877f2] hover:bg-[#166fe5] text-white transition-colors disabled:opacity-50 cursor-pointer"
          title={isEn ? 'Publish this post now' : 'Xuất bản bài viết ngay lập tức'}
        >
          {publishing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>{isEn ? 'Publish now' : 'Đăng ngay'}</span>
        </button>

        <button
          onClick={handleDelete}
          disabled={deleting}
          className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
          title={isEn ? 'Cancel schedule' : 'Hủy lịch đăng'}
        >
          {deleting ? (
            <Loader2 className="w-4 h-4 animate-spin text-red-500" />
          ) : (
            <Trash2 className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
};
