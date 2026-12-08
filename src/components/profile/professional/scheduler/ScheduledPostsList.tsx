import React, { useEffect, useState } from 'react';
import { CalendarClock, Loader2, Plus } from 'lucide-react';
import { Post } from '../../../../types';
import { postService } from '../../../../services/postService';
import { useLanguage } from '../../../../context/LanguageContext';
import { ScheduledPostItem } from './ScheduledPostItem';

interface ScheduledPostsListProps {
  onOpenCreatePost?: () => void;
}

export const ScheduledPostsList: React.FC<ScheduledPostsListProps> = ({
  onOpenCreatePost,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);

  const loadScheduledPosts = async () => {
    try {
      setLoading(true);
      const res = await postService.getScheduledPosts();
      setPosts(res.content || []);
    } catch (err) {
      console.error('Failed to load scheduled posts:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadScheduledPosts();
  }, []);

  const handlePublishNow = async (postId: string) => {
    try {
      await postService.publishPostNow(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch (err) {
      console.error('Failed to publish scheduled post now:', err);
      alert(isEn ? 'Could not publish the post now, please try again.' : 'Không thể xuất bản bài viết ngay, vui lòng thử lại.');
    }
  };

  const handleDelete = async (postId: string) => {
    try {
      await postService.deletePost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch (err) {
      console.error('Failed to delete scheduled post:', err);
      alert(isEn ? 'Could not cancel the scheduled post.' : 'Không thể hủy bài viết lên lịch.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Banner */}
      <div className="bg-white dark:bg-[#242526] p-5 rounded-2xl border border-gray-200 dark:border-[#393a3b] shadow-xs flex items-start justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          <div className="p-2.5 rounded-xl bg-gray-100 dark:bg-[#3a3b3c] text-gray-800 dark:text-[#e4e6eb] shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="text-xs space-y-1">
            <h4 className="font-bold text-gray-900 dark:text-[#e4e6eb] text-sm flex flex-wrap items-center gap-2">
              {isEn ? 'Scheduled posts' : 'Bài viết hẹn giờ đăng'}
              <span className="text-[11px] bg-gray-100 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#b0b3b8] font-semibold px-2.5 py-0.5 rounded-lg border border-gray-200/60 dark:border-[#393a3b]">
                Content Planner
              </span>
            </h4>
            <p className="text-gray-600 dark:text-[#b0b3b8] leading-relaxed">
              {isEn
                ? 'Prepare posts ahead of time and they will be published automatically at the time you choose.'
                : 'Chuẩn bị bài viết từ trước, hệ thống sẽ tự động đăng đúng thời điểm bạn chọn.'}
            </p>
          </div>
        </div>

        {onOpenCreatePost && (
          <button
            onClick={onOpenCreatePost}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#1877f2] hover:bg-[#166fe5] text-white transition-colors shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isEn ? 'New schedule' : 'Lên lịch mới'}</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2">
          <Loader2 className="w-8 h-8 text-[#1877f2] animate-spin" />
          <p className="text-xs text-gray-500 dark:text-[#b0b3b8]">
            {isEn ? 'Loading scheduled posts...' : 'Đang tải danh sách bài viết đã lên lịch...'}
          </p>
        </div>
      ) : posts.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-8 text-center bg-gray-50/50 dark:bg-[#1e1f20] rounded-2xl border border-dashed border-gray-200 dark:border-[#393a3b] my-4">
          <div className="w-14 h-14 rounded-full bg-gray-100 dark:bg-[#3a3b3c] text-gray-700 dark:text-[#e4e6eb] flex items-center justify-center mb-3">
            <CalendarClock className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-gray-900 dark:text-[#e4e6eb] mb-1">
            {isEn ? 'No scheduled posts yet' : 'Chưa có bài viết nào được lên lịch'}
          </h4>
          <p className="text-xs text-gray-500 dark:text-[#b0b3b8] max-w-sm leading-relaxed">
            {isEn
              ? 'Write a post and pick a publish date and time in the post composer to schedule it.'
              : 'Hãy soạn bài viết và chọn ngày giờ đăng trong công cụ tạo bài để lên lịch.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {posts.map((post) => (
            <ScheduledPostItem
              key={post.id}
              post={post}
              onPublishNow={handlePublishNow}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
};
